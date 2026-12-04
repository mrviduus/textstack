using Application.Common;
using Application.Vocabulary;
using Dapper;
using Domain.Vocabulary;
using Npgsql;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IVocabularyRepository"/> on <c>textstack_v2</c>. The rules it
/// leans on live in the schema (database/migrations/0000_baseline.up.sql, "Vocabulary"): one card
/// per <c>(user_id, language, word_key)</c>, tombstones included, so a retried save cannot make a
/// second card; one example per <c>(user_id, operation_id)</c>; and composite FKs that keep
/// every row on its own user's card, book and file. Split by concern: this file writes (cards,
/// examples, the answers to a card); <c>VocabularyRepository.Reads.cs</c> reads one card or a page of them.
/// </summary>
public sealed partial class VocabularyRepository(AppDataSource dataSource) : IVocabularyRepository
{
    private const string WordColumns =
        "id, user_id, language, word, word_key, translation, definition, stage, interval_days, consecutive_correct, next_review_at, last_reviewed_at, created_at, updated_at, deleted_at, retired_at, revision";
    // The example insert's column list is this one minus deleted_at; the two must agree.
    private const string ExampleColumns =
        "id, user_id, word_id, book_id, file_id, chapter_key, book_title, sentence, contextual_translation, operation_id, payload_sha256, created_at, deleted_at";
    // What a read shows of an example: no owner, hash or tombstone (reads return live examples only).
    private const string ExampleReadColumns =
        "id, word_id, book_id, file_id, chapter_key, book_title, sentence, contextual_translation, operation_id, created_at";

    private const string SelectWordById = $"SELECT {WordColumns} FROM vocabulary_words WHERE user_id = @userId AND id = @wordId";

    // Any state: a tombstone still answers replays. The lock serializes every append to one card
    // with its delete and with other appends, so each sees the last one's result.
    private const string LockWord = $"SELECT {WordColumns} FROM vocabulary_words WHERE user_id = @UserId AND id = @WordId FOR UPDATE";

    // No arbiter, so every unique key turns into "no row": the word key (the card exists), and the
    // id, which a retry still in flight holds (it waits for it, then finds the card by key) or
    // another card holds (no card under the key: an id conflict).
    private const string InsertWord = $"""
        INSERT INTO vocabulary_words (id, user_id, language, word, word_key, translation, definition, created_at, updated_at)
        VALUES (@Id, @UserId, @Language, @Word, @WordKey, @Translation, @Definition, now(), now())
        ON CONFLICT DO NOTHING
        RETURNING {WordColumns}
        """;

    private const string SelectWordByKey = $"""
        SELECT {WordColumns} FROM vocabulary_words
        WHERE user_id = @UserId AND language = @Language AND word_key = @WordKey
        """;

    public async Task<SavedWord> SaveWordAsync(Guid userId, VocabularyWord word, CancellationToken ct)
    {
        var args = new DynamicParameters(word);
        args.Add("UserId", userId);
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        if (await conn.QuerySingleOrDefaultAsync<VocabularyWord>(new CommandDefinition(InsertWord, args, cancellationToken: ct)) is { } created)
            return new SavedWord(WordSaveOutcome.Created, created);
        var stored = await conn.QuerySingleOrDefaultAsync<VocabularyWord>(new CommandDefinition(SelectWordByKey, args, cancellationToken: ct));
        return stored switch
        {
            null => new SavedWord(WordSaveOutcome.IdConflict, null),
            { DeletedAt: not null } => new SavedWord(WordSaveOutcome.Deleted, stored),
            _ => new SavedWord(WordSaveOutcome.Existing, stored),
        };
    }

    private const string UpdateWordGuarded = $"""
        UPDATE vocabulary_words SET translation = @translation, definition = @definition, updated_at = now(), revision = revision + 1
        WHERE user_id = @userId AND id = @wordId AND revision = @expectedRevision AND deleted_at IS NULL
        RETURNING {WordColumns}
        """;

    public Task<RevisionedWrite<VocabularyWord>> UpdateWordAsync(
        Guid userId, Guid wordId, string? translation, string? definition, long expectedRevision, CancellationToken ct) =>
        GuardedAsync(UpdateWordGuarded, new { userId, wordId, translation, definition, expectedRevision }, ct);

    /// <summary>A revision-guarded write returning the card; on a loss, the card as stored (null when not the user's).</summary>
    private async Task<RevisionedWrite<VocabularyWord>> GuardedAsync(string guardedWrite, object args, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var written = await conn.QuerySingleOrDefaultAsync<VocabularyWord>(new CommandDefinition(guardedWrite, args, cancellationToken: ct));
        return written is not null
            ? new RevisionedWrite<VocabularyWord>(true, written)
            : new RevisionedWrite<VocabularyWord>(false, await conn.QuerySingleOrDefaultAsync<VocabularyWord>(
                new CommandDefinition(SelectWordById, args, cancellationToken: ct)));
    }

    private const string SoftDeleteWord = """
        UPDATE vocabulary_words SET deleted_at = now(), updated_at = now(), revision = revision + 1
        WHERE user_id = @userId AND id = @wordId AND deleted_at IS NULL
        """;

    public async Task<bool> DeleteWordAsync(Guid userId, Guid wordId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(SoftDeleteWord, new { userId, wordId }, cancellationToken: ct)) > 0;
    }

    private const string RestoreDeletedWordGuarded = $"""
        UPDATE vocabulary_words SET deleted_at = NULL, updated_at = now(), revision = revision + 1
        WHERE user_id = @userId AND id = @wordId AND revision = @expectedRevision AND deleted_at IS NOT NULL
        RETURNING {WordColumns}
        """;

    public Task<RevisionedWrite<VocabularyWord>> RestoreWordAsync(Guid userId, Guid wordId, long expectedRevision, CancellationToken ct) =>
        GuardedAsync(RestoreDeletedWordGuarded, new { userId, wordId, expectedRevision }, ct);

    private const string UpsertExample = $"""
        WITH ins AS (
            INSERT INTO vocabulary_examples (id, user_id, word_id, book_id, file_id, chapter_key, book_title, sentence, contextual_translation, operation_id, payload_sha256, created_at)
            VALUES (@Id, @UserId, @WordId, @BookId, @FileId, @ChapterKey, @BookTitle, @Sentence, @ContextualTranslation, @OperationId, @PayloadSha256, now())
            ON CONFLICT (user_id, operation_id) DO UPDATE SET operation_id = EXCLUDED.operation_id
            RETURNING {ExampleColumns}, (xmax = 0) AS inserted
        ), touch AS (
            UPDATE vocabulary_words SET updated_at = now()
            WHERE user_id = @UserId AND id = @WordId AND EXISTS (SELECT FROM ins WHERE inserted)
        )
        SELECT {ExampleColumns}, inserted FROM ins
        """;

    private const string SelectExampleByOperation =
        $"SELECT {ExampleColumns} FROM vocabulary_examples WHERE user_id = @UserId AND operation_id = @OperationId";

    public async Task<WriteResult<VocabularyExample>> AddExampleAsync(Guid userId, VocabularyExample example, CancellationToken ct)
    {
        var args = new DynamicParameters(example);
        args.Add("UserId", userId);

        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        var card = await conn.QuerySingleOrDefaultAsync<VocabularyWord>(new CommandDefinition(LockWord, args, tx, cancellationToken: ct));
        var result = card switch
        {
            null => new WriteResult<VocabularyExample>(WriteOutcome.NotFound, null),
            { DeletedAt: not null } => await ReplayAsync<VocabularyExample>(conn, tx, SelectExampleByOperation, args, example.PayloadSha256, e => e.PayloadSha256, ct)
                ?? new WriteResult<VocabularyExample>(WriteOutcome.Deleted, null),
            _ => await UpsertOnceAsync<VocabularyExample>(conn, tx, UpsertExample, args, example.PayloadSha256, e => e.PayloadSha256, ct),
        };
        await tx.CommitAsync(ct);
        return result;
    }

    // The card with its last answers (0025), locked: the answer applies after any other in flight on the card.
    private const string LockWordForReview = $"""
        SELECT {WordColumns}, last_review_operation_ids, last_review_sha256, last_review_stage_before
        FROM vocabulary_words WHERE user_id = @UserId AND id = @WordId FOR UPDATE
        """;

    // The due time is the server's: its clock plus the interval (ADR-031 rule 7). An answer recorded
    // offline and synced late does not move last_reviewed_at back, and a clock ahead of the server's
    // cannot move it past now() (a far-future one would pin it forever).
    private const string ApplyReview = """
        UPDATE vocabulary_words SET
            stage = @Stage,
            interval_days = @IntervalDays,
            consecutive_correct = @ConsecutiveCorrect,
            next_review_at = now() + CAST(@IntervalDays AS double precision) * interval '1 day',
            last_reviewed_at = GREATEST(last_reviewed_at, LEAST(@ClientRecordedAt, now())),
            -- Retired once, and only a first retire bumps the revision (PDD S3, owner decision 1).
            retired_at = COALESCE(retired_at, CASE WHEN @Retire THEN now() END),
            revision = revision + CASE WHEN @Retire AND retired_at IS NULL THEN 1 ELSE 0 END,
            last_review_operation_ids = (ARRAY[@OperationId] || last_review_operation_ids)[1:20],
            last_review_sha256 = @PayloadSha256,
            last_review_stage_before = @StageBefore,
            updated_at = now()
        WHERE user_id = @UserId AND id = @WordId
        RETURNING now()
        """;

    public async Task<WriteResult<VocabularyReview>> RecordReviewAsync(
        Guid userId, VocabularyReview review, Func<VocabularyWord, ReviewSchedule> schedule, CancellationToken ct)
    {
        // A template, so the stage set below is read when the update runs.
        var args = new DynamicParameters(review);
        args.Add("UserId", userId);

        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        var card = await conn.QuerySingleOrDefaultAsync<VocabularyWord>(new CommandDefinition(LockWordForReview, args, tx, cancellationToken: ct));
        WriteOutcome outcome;
        if (card is null)
            outcome = WriteOutcome.NotFound;
        else if (card.LastReviewOperationIds is [var newest, ..] && newest == review.OperationId)
        {
            // The newest answer again: what it did, and the card as it is now.
            (review.StageBefore, review.StageAfter, review.CreatedAt) = (card.LastReviewStageBefore!.Value, card.Stage, card.UpdatedAt);
            outcome = card.LastReviewSha256 == review.PayloadSha256 ? WriteOutcome.Replayed : WriteOutcome.OperationConflict;
        }
        else if (card.LastReviewOperationIds.Contains(review.OperationId))
        {
            // An older answer again (a lost response): applied once already. Only the card as it is now is known.
            (review.StageBefore, review.StageAfter, review.CreatedAt) = (card.Stage, card.Stage, card.UpdatedAt);
            outcome = WriteOutcome.Replayed;
        }
        else if (card.DeletedAt is not null)
            outcome = WriteOutcome.Deleted;
        else
        {
            var next = schedule(card);
            (review.StageBefore, review.StageAfter) = (card.Stage, next.Stage);
            args.AddDynamicParams(next);
            review.CreatedAt = await conn.ExecuteScalarAsync<DateTimeOffset>(new CommandDefinition(ApplyReview, args, tx, cancellationToken: ct));
            outcome = WriteOutcome.Created;
        }
        await tx.CommitAsync(ct);
        review.UserId = userId;
        return new WriteResult<VocabularyReview>(outcome, outcome is WriteOutcome.NotFound or WriteOutcome.Deleted ? null : review);
    }

    /// <summary>
    /// Runs an upsert keyed by <c>(user_id, operation_id)</c> whose no-op <c>DO UPDATE</c> returns the
    /// stored row when the key is taken, and whose <c>inserted</c> column (<c>xmax = 0</c>) says
    /// whether this statement created it; a taken key is a replay or, by its payload hash, a conflict.
    /// </summary>
    private static async Task<WriteResult<T>> UpsertOnceAsync<T>(
        NpgsqlConnection conn, NpgsqlTransaction tx, string upsert, object args,
        string payloadSha256, Func<T, string> storedSha256, CancellationToken ct)
    {
        await using var reader = await conn.ExecuteReaderAsync(new CommandDefinition(upsert, args, tx, cancellationToken: ct));
        var parse = reader.GetRowParser<T>();
        await reader.ReadAsync(ct);
        var row = parse(reader);
        var outcome = reader.GetBoolean(reader.GetOrdinal("inserted")) ? WriteOutcome.Created
            : storedSha256(row) == payloadSha256 ? WriteOutcome.Replayed
            : WriteOutcome.OperationConflict;
        return new WriteResult<T>(outcome, row);
    }

    /// <summary>The stored row under the operation id, told apart from a reused id by its payload hash; null when none.</summary>
    private static async Task<WriteResult<T>?> ReplayAsync<T>(
        NpgsqlConnection conn, NpgsqlTransaction tx, string selectByOperation, object args,
        string payloadSha256, Func<T, string> storedSha256, CancellationToken ct) where T : class
    {
        var stored = await conn.QuerySingleOrDefaultAsync<T>(new CommandDefinition(selectByOperation, args, tx, cancellationToken: ct));
        if (stored is null) return null;
        var outcome = storedSha256(stored) == payloadSha256 ? WriteOutcome.Replayed : WriteOutcome.OperationConflict;
        return new WriteResult<T>(outcome, stored);
    }
}
