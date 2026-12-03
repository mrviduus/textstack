using Application.Discussion;
using Dapper;
using Domain.Discussion;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IBookInsightRepository"/> on <c>textstack_v2</c>; the legacy table
/// keeps its own <c>InsightRepository</c> until M2.4. One row per (user, book, chapter) is the
/// single unique index <c>ix_book_insight_user_id_book_id_chapter_slug</c>, NULLS NOT DISTINCT so the
/// book-level row is one row too; the upserts use it as their conflict target.
/// </summary>
public sealed class BookInsightRepository(AppDataSource dataSource) : IBookInsightRepository
{
    private const string Columns =
        "id, user_id, book_id, chapter_slug, text, question, source, created_at, updated_at";

    private const string InsertIntoSlot = """
        INSERT INTO book_insight (id, user_id, book_id, chapter_slug, text, question, source, created_at, updated_at)
        VALUES (@Id, @UserId, @BookId, @ChapterSlug, @Text, @Question, @Source, now(), now())
        ON CONFLICT (user_id, book_id, chapter_slug)
        """;

    private const string SelectForBook = $"SELECT {Columns} FROM book_insight WHERE user_id = @userId AND book_id = @bookId";

    public Task<IReadOnlyList<BookInsight>> ListForBookAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        ListAsync(SelectForBook, new { userId, bookId }, ct);

    // review_json = NULL: a retired chapter review never stays beside new text. The column drops in #1777 S1b.
    private const string UpsertInsight = $"""
        {InsertIntoSlot}
        DO UPDATE SET text = EXCLUDED.text, question = EXCLUDED.question, review_json = NULL, updated_at = now()
        RETURNING {Columns}
        """;

    public async Task<BookInsight> SaveAsync(BookInsight insight, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleAsync<BookInsight>(new CommandDefinition(UpsertInsight, insight, cancellationToken: ct));
    }

    private const string DeleteInsight = "DELETE FROM book_insight WHERE user_id = @userId AND id = @id";

    public async Task<bool> DeleteAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteInsight, new { userId, id }, cancellationToken: ct)) > 0;
    }

    private async Task<IReadOnlyList<BookInsight>> ListAsync(string select, object args, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<BookInsight>(new CommandDefinition(select, args, cancellationToken: ct))).AsList();
    }
}
