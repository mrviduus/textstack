using Application.Common;
using Application.Discussion;
using Dapper;
using Domain.Discussion;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="ICheckpointRepository"/> on <c>textstack_v2</c>. The schema
/// holds one row per <c>(user_id, operation_id)</c> and refuses a checkpoint with all four sections
/// empty (<c>ck_discussion_checkpoints_not_empty</c>). Its share FK checks owner and book only; that
/// the share is of the same chapter and file version is checked by the insert itself (table comment).
/// </summary>
public sealed class CheckpointRepository(AppDataSource dataSource) : ICheckpointRepository
{
    private const string Columns =
        "id, user_id, book_id, file_id, chapter_key, shared_chapter_id, topic, reader_thoughts, assistant_suggestions, conclusions, open_questions, language, operation_id, payload_sha256, created_at";
    // What a page answers: the owner is the caller and the hash is the write path's.
    private const string ListColumns =
        "id, book_id, file_id, chapter_key, shared_chapter_id, topic, reader_thoughts, assistant_suggestions, conclusions, open_questions, language, operation_id, created_at";

    // Inserts only when the named share (if any) matches: the user's own, of this book and chapter, and of the
    // file the checkpoint names. A checkpoint that names no file takes its share's (#1316: an assistant knows the
    // share, not file versions), in this one statement. The no-op DO UPDATE returns the stored
    // row when the operation id is taken; xmax = 0 only on a row this statement inserted.
    // FOR KEY SHARE holds the share until this insert commits: a share delete in flight makes it
    // wait and then find the share gone (a mismatch, not an FK error at commit), and a delete
    // that comes later waits for this row to commit and unlinks it.
    private const string UpsertCheckpoint = $"""
        INSERT INTO assistant.discussion_checkpoints (id, user_id, book_id, file_id, chapter_key, shared_chapter_id, topic, reader_thoughts, assistant_suggestions, conclusions, open_questions, language, operation_id, payload_sha256, created_at)
        SELECT @Id, @UserId, @BookId, COALESCE(@FileId, share.file_id), @ChapterKey, @SharedChapterId, @Topic,
               CAST(@ReaderThoughts AS jsonb), CAST(@AssistantSuggestions AS jsonb), CAST(@Conclusions AS jsonb), CAST(@OpenQuestions AS jsonb),
               @Language, @OperationId, @PayloadSha256, now()
        FROM (SELECT 1) one
        LEFT JOIN LATERAL (
            SELECT true AS found, s.file_id FROM assistant.shared_chapters s
            WHERE s.user_id = @UserId AND s.book_id = @BookId AND s.id = @SharedChapterId
              AND s.chapter_key = @ChapterKey AND (CAST(@FileId AS uuid) IS NULL OR s.file_id = @FileId)
            FOR KEY SHARE) share ON true
        WHERE CAST(@SharedChapterId AS uuid) IS NULL OR share.found
        ON CONFLICT (user_id, operation_id) DO UPDATE SET operation_id = EXCLUDED.operation_id
        RETURNING {Columns}, xmax = 0 AS inserted
        """;

    private const string SelectByOperation = $"SELECT {Columns} FROM assistant.discussion_checkpoints WHERE user_id = @UserId AND operation_id = @OperationId";

    public async Task<WriteResult<DiscussionCheckpoint>> AppendAsync(DiscussionCheckpoint checkpoint, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var written = (await conn.QueryAsync<DiscussionCheckpoint, bool, (DiscussionCheckpoint Row, bool Inserted)>(
            new CommandDefinition(UpsertCheckpoint, checkpoint, cancellationToken: ct), (row, isNew) => (row, isNew), splitOn: "inserted")).SingleOrDefault();
        if (written.Inserted) return new(WriteOutcome.Created, written.Row);
        // No row: the share does not match. A retry is still answered from the stored row, even
        // if its share has been deleted since.
        var stored = written.Row
            ?? await conn.QuerySingleOrDefaultAsync<DiscussionCheckpoint>(new CommandDefinition(SelectByOperation, checkpoint, cancellationToken: ct));
        if (stored is null) return new(WriteOutcome.ShareMismatch, null);
        return new(stored.PayloadSha256 == checkpoint.PayloadSha256 ? WriteOutcome.Replayed : WriteOutcome.OperationConflict, stored);
    }

    // Keyset on the (user_id, book_id, created_at, id) index; one row past the page says whether
    // another page exists. The CAST types a null cursor, which Dapper sends untyped.
    private const string SelectPage = $"""
        SELECT {ListColumns} FROM assistant.discussion_checkpoints
        WHERE user_id = @userId AND book_id = @bookId
          AND (@chapterKey IS NULL OR chapter_key = @chapterKey)
          AND (CAST(@afterCreatedAt AS timestamptz) IS NULL OR (created_at, id) > (@afterCreatedAt, @afterId))
        ORDER BY created_at, id
        LIMIT @take
        """;

    public async Task<CheckpointPage> ListAsync(
        Guid userId, Guid bookId, string? chapterKey, int limit, CheckpointCursor? after, CancellationToken ct)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        var args = new { userId, bookId, chapterKey, afterCreatedAt = after?.CreatedAt, afterId = after?.Id, take = (long)limit + 1 };
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = (await conn.QueryAsync<DiscussionCheckpoint>(new CommandDefinition(SelectPage, args, cancellationToken: ct))).AsList();
        if (rows.Count <= limit) return new(rows, null);
        rows.RemoveAt(limit);
        var last = rows[^1];
        return new(rows, new(last.CreatedAt, last.Id));
    }

    // ponytail: a hard delete also drops the row that made the save idempotent by (user_id, operation_id), so a
    // save_checkpoint retried with the same operationId after a delete saves it again; keep a tombstone if that bites.
    private const string DeleteCheckpoint = "DELETE FROM assistant.discussion_checkpoints WHERE user_id = @userId AND id = @id";

    public async Task<bool> DeleteAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteCheckpoint, new { userId, id }, cancellationToken: ct)) > 0;
    }
}
