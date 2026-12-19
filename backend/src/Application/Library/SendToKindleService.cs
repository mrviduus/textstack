using System.Text.RegularExpressions;
using Application.Identity;
using Application.Sync;
using Contracts.Kindle;
using Microsoft.Extensions.Logging;

namespace Application.Library;

/// <summary>
/// "Send to Kindle" (#2018): the current file of a book goes by email to the reader's Kindle address.
/// Amazon takes EPUB and PDF by email; the email service takes 40 MB a mail after base64, so 28 MB a file.
/// </summary>
public sealed class SendToKindleService(
    ILibraryRepository library, IAccountLookup users, ILibraryFileStore files, IEmailService email, ILogger<SendToKindleService> logger)
{
    public const string AddressInvalid = "kindle_address_invalid";
    public const string AddressMissing = "kindle_address_missing";
    public const string FormatNotAccepted = "format_not_accepted";
    public const string FileTooLarge = "file_too_large";
    public const string SendFailed = "send_failed";
    public const string NotOwnBook = "not_own_book";
    public const long MaxFileBytes = 28L * 1024 * 1024;

    // ponytail: the local part allows the usual characters only; widen it if a real Kindle address is refused.
    private static readonly Regex AddressPattern = new(@"^[a-z0-9._%+\-]+@(free\.)?kindle\.com$", RegexOptions.Compiled | RegexOptions.CultureInvariant);
    private static readonly Regex UnsafeInName = new(@"[^\p{L}\p{N} ._()'\-]+", RegexOptions.Compiled);
    private static readonly Regex Spaces = new(@"\s+", RegexOptions.Compiled);

    /// <summary>The address trimmed and lower-case; null when it is not a Kindle address (…@kindle.com or …@free.kindle.com, 254 characters at most).</summary>
    public static string? NormalizeAddress(string? address)
    {
        var a = address?.Trim().ToLowerInvariant();
        return a is { Length: > 0 and <= 254 } && AddressPattern.IsMatch(a) ? a : null;
    }

    /// <summary>The attachment's name: the title with only safe characters, at most 100 of them, and the format's extension.</summary>
    public static string FileName(string title, string format)
    {
        var name = Spaces.Replace(UnsafeInName.Replace(title, " "), " ").Trim(' ', '.');
        if (name.Length > 100) name = name[..100].TrimEnd(' ', '.');
        return $"{(name.Length == 0 ? "book" : name)}.{format}";
    }

    /// <summary>
    /// 204 when the mail is sent (or skipped on a server with no email key). 404 when the book is not the reader's;
    /// 409 <see cref="AddressMissing"/> or <c>no_content</c>; 422 <see cref="FormatNotAccepted"/>;
    /// 413 <see cref="FileTooLarge"/>; 502 <see cref="SendFailed"/>.
    /// </summary>
    public async Task<SyncResult> SendAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        var book = await library.GetAsync(userId, bookId, ct);
        if (book is null) return SyncResult.BookNotFound;
        if (book.RemovedAt is not null) return SyncResult.BookRemoved(book);
        // A friend's granted book stays the owner's: it is read here, never sent out of the app (#1763).
        if (book.IsGrant) return Error(403, NotOwnBook);
        if (book.CurrentFile is not { } file) return Error(409, SyncCodes.NoContent);
        if (file.Format is not ("epub" or "pdf")) return Error(422, FormatNotAccepted);
        if (file.ByteSize > MaxFileBytes) return Error(413, FileTooLarge);
        if (await users.GetKindleAddressAsync(userId, ct) is not { } to) return Error(409, AddressMissing);
        if (file.ServerStorageKey is not { } key || files.Locate(key) is not { } path) return Error(409, SyncCodes.NoContent);

        // One key per file, address and 10 minutes: a send again after a timeout is the same mail; a send to a corrected
        // address, or the next day, is a new one.
        var toHash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(to)))[..12];
        var key10 = $"kindle-{userId:N}-{file.Id:N}-{toHash}-{DateTime.UtcNow.Ticks / TimeSpan.FromMinutes(10).Ticks}";
        var outcome = await email.SendFileAsync(to, book.Title, $"\"{book.Title}\", sent from TextStack.", FileName(book.Title, file.Format), path, key10, ct);
        if (outcome == EmailOutcome.Failed)
        {
            logger.LogWarning("Send to Kindle failed for book {BookId} of user {UserId}", bookId, userId);
            return Error(502, SendFailed);
        }
        return SyncResult.NoContent;
    }

    public static SyncResult Error(int status, string code) => new(status, new KindleError(code));
}
