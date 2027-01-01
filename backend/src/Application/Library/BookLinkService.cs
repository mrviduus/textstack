using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Application.Identity;
using Application.Sync;
using Contracts.Library;
using Domain.Identity;
using Domain.Library;
using Microsoft.Extensions.Options;

namespace Application.Library;

/// <summary>
/// Book links (ADR-042): the owner sends one, and anyone who opens it can read and download the book. No table: the key
/// is the two ids and a signature, so nobody can make one from the ids alone. A book that is removed stops its link.
/// </summary>
// ponytail: one key per book for ever, signed with the JWT secret. To stop one link and keep the book, or to change the
// secret and keep the links, the key needs a stored part.
public sealed class BookLinkService(ILibraryRepository library, LibraryContentService content, IAccountLookup users, IOptions<JwtSettings> jwt)
{
    private const int IdsLength = 32, MacLength = 16;

    private readonly byte[] _secret = HMACSHA256.HashData(Encoding.UTF8.GetBytes(jwt.Value.SecretKey), "textstack-book-link"u8);

    /// <summary>404 for a book that is not the reader's own, also a friend's; 404 <c>no_content</c> when the server has no file.</summary>
    public async Task<SyncResult> CreateAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        var book = await library.GetAsync(userId, bookId, ct);
        if (book is null || book.IsGrant) return SyncResult.BookNotFound;
        if (book.RemovedAt is not null) return SyncResult.BookRemoved(book);
        if (book.CurrentFile?.ServerStorageKey is null) return SyncResult.Fail(SyncCodes.NoContent);
        return SyncResult.Ok(new BookLinkDto(Key(userId, bookId), Version(book, await users.GetAsync(userId, ct))));
    }

    /// <summary>Changes when the preview does. The time of the cover, not its key: a new cover has the same key.</summary>
    private static string Version(Book book, UserAccount? sender)
    {
        var shown = JsonSerializer.SerializeToUtf8Bytes(new object?[] { book.Title, book.Author, book.Description, book.CoverKey, book.CoverUpdatedAt, sender?.Name });
        return Base64Url.EncodeToString(SHA256.HashData(shown).AsSpan(0, 6));
    }

    public string Key(Guid ownerId, Guid bookId)
    {
        var bytes = new byte[IdsLength + MacLength];
        ownerId.TryWriteBytes(bytes);
        bookId.TryWriteBytes(bytes.AsSpan(16));
        HMACSHA256.HashData(_secret, bytes.AsSpan(0, IdsLength)).AsSpan(0, MacLength).CopyTo(bytes.AsSpan(IdsLength));
        return Base64Url.EncodeToString(bytes);
    }

    /// <summary>The book of the link; null for a wrong key and for a book that is gone: a visitor does not see which.</summary>
    public async Task<LinkedBookDto?> FindAsync(string? key, CancellationToken ct)
    {
        if (await OpenAsync(key, ct) is not { } book) return null;
        var sender = await users.GetAsync(book.UserId, ct);
        var name = string.IsNullOrWhiteSpace(sender?.Name) ? null : sender.Name;
        return new LinkedBookDto(book.Title, book.Author, book.Description,
            SendToKindleService.FileName(book.Title, book.CurrentFile!.Format), book.CurrentFile.ByteSize, book.CoverKey is not null,
            name, name is null ? null : sender!.Picture);
    }

    public async Task<SyncResult> GetCoverAsync(string? key, CancellationToken ct) =>
        await OpenAsync(key, ct) is { } book ? await content.GetCoverAsync(book.UserId, book.Id, ct) : SyncResult.NotFound;

    public async Task<SyncResult> ReadAsync(string? key, CancellationToken ct) =>
        await OpenAsync(key, ct) is { } book ? await content.ReadAsync(book.UserId, book.Id, book.CurrentFile!.Id, ct) : SyncResult.NotFound;

    private async Task<Book?> OpenAsync(string? key, CancellationToken ct)
    {
        var bytes = new byte[IdsLength + MacLength];
        if (key is null || !Base64Url.IsValid(key, out var length) || length != bytes.Length) return null;
        Base64Url.DecodeFromChars(key, bytes);
        var mac = HMACSHA256.HashData(_secret, bytes.AsSpan(0, IdsLength)).AsSpan(0, MacLength);
        if (!CryptographicOperations.FixedTimeEquals(mac, bytes.AsSpan(IdsLength))) return null;
        var book = await library.GetAsync(new Guid(bytes.AsSpan(0, 16)), new Guid(bytes.AsSpan(16, 16)), ct);
        return book is { RemovedAt: null, IsGrant: false, CurrentFile.ServerStorageKey: not null } ? book : null;
    }
}
