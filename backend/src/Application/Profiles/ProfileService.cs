using Application.Identity;
using Application.Library;
using Application.Sync;
using Contracts.Profiles;

namespace Application.Profiles;

/// <summary>
/// Public profiles (ADR-041): a reader publishes a book, and anyone with the link sees the reader's name, photo and
/// published books. A profile is public while it has a published book. "No such reader" and "nothing published" are the
/// same 404, so the answer never tells that an account exists. The endpoints refuse a guest's publish before they call here.
/// </summary>
public sealed class ProfileService(IPublicationRepository publications, IAccountLookup users, ILibraryFileStore files)
{
    /// <summary>In the browser of the visitor only, and short: a book taken back is gone from it in 5 minutes.</summary>
    private const string CoverCache = "private, max-age=300";

    public async Task<SyncResult> PublishAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await publications.PublishAsync(userId, bookId, ct) is { } at ? SyncResult.Ok(new PublicationDto(at)) : SyncResult.NotFound;

    /// <summary>Idempotent: 204 also when the book is not published.</summary>
    public async Task<SyncResult> UnpublishAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await publications.UnpublishAsync(userId, bookId, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> GetAsync(Guid userId, CancellationToken ct)
    {
        var books = await publications.ListAsync(userId, ct);
        if (books.Count == 0 || await users.GetAsync(userId, ct) is not { IsGuest: false } reader) return SyncResult.NotFound;
        return SyncResult.Ok(new PublicProfileDto(reader.Id, reader.Name, reader.Picture,
            [.. books.Select(b => new PublishedBookDto(b.Id, b.Title, b.Author, b.CoverVersion))]));
    }

    public async Task<SyncResult> GetCoverAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        if (await publications.GetAsync(userId, bookId, ct) is not { CoverKey: { } key, CoverVersion: { } version }
            || LibraryContentService.CoverContentType(key) is not { } type || files.Locate(key) is not { } path)
            return SyncResult.NotFound;
        return SyncResult.Bytes(new StoredBytes(path, type, $"\"{version.UtcTicks}\"", CoverCache));
    }
}
