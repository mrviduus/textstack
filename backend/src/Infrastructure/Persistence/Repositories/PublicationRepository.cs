using Application.Profiles;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="IPublicationRepository"/> over <c>reading.books.published_at</c> (0044).</summary>
public sealed class PublicationRepository(AppDataSource dataSource) : IPublicationRepository
{
    // updated_at, not revision: the library feed carries publishedAt, and a metadata edit in progress still lands.
    private const string Publish = $"""
        UPDATE reading.books b SET published_at = COALESCE(b.published_at, now()),
            updated_at = CASE WHEN b.published_at IS NULL THEN now() ELSE b.updated_at END
        WHERE b.user_id = @userId AND b.id = @bookId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
        RETURNING b.published_at
        """;

    public async Task<DateTimeOffset?> PublishAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<DateTimeOffset?>(new CommandDefinition(Publish, new { userId, bookId }, cancellationToken: ct));
    }

    private const string Unpublish =
        "UPDATE reading.books SET published_at = NULL, updated_at = now() WHERE user_id = @userId AND id = @bookId AND published_at IS NOT NULL";

    public async Task UnpublishAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Unpublish, new { userId, bookId }, cancellationToken: ct));
    }

    // removed_at and the grant are checked again: an older Api (a rollback) removes a book and leaves published_at.
    private const string Published = $"""
        SELECT b.id, b.title, b.author, b.cover_key,
               CASE WHEN b.cover_key IS NOT NULL THEN COALESCE(b.cover_updated_at, b.published_at) END AS cover_version
        FROM reading.books b
        WHERE b.user_id = @userId AND b.published_at IS NOT NULL AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
        """;

    // ponytail: no page and no limit: a reader publishes books one at a time. Add a page when a profile has hundreds.
    private const string List = Published + " ORDER BY b.published_at DESC, b.id";

    public async Task<IReadOnlyList<PublishedBook>> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<PublishedBook>(new CommandDefinition(List, new { userId }, cancellationToken: ct))).AsList();
    }

    private const string One = Published + " AND b.id = @bookId";

    public async Task<PublishedBook?> GetAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<PublishedBook>(new CommandDefinition(One, new { userId, bookId }, cancellationToken: ct));
    }
}
