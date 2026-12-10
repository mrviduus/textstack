using System.Security.Claims;
using Application.Identity;

namespace Application.Library;

/// <summary>Whose file a book file link opens: the reader, the book and the file version.</summary>
public sealed record BookFileLinkTarget(Guid UserId, Guid BookId, Guid FileId);

/// <summary>
/// A link that opens one book file with no sign-in, for a short time: the reader's assistant downloads the book
/// itself (internal feedback #7). A signed token, as the OAuth server's (<see cref="OAuthSigned"/>): nothing is stored,
/// and its own purpose keeps it from being read as any other token. The file streams from disk; the server parses nothing.
/// </summary>
public static class BookFileLink
{
    public const string Purpose = "textstack-book-file";

    // ponytail: no revoke; a link works until it expires, also after the assistant's grant is revoked or the
    // account is reset. A stored, revocable link (or an account check here) if a link ever leaks.
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(1);

    public static string MintBookFileLink(this JwtTokens tokens, BookFileLinkTarget target) =>
        tokens.MintSigned(Purpose, [new("uid", target.UserId.ToString()), new("bid", target.BookId.ToString()), new("fid", target.FileId.ToString())], Lifetime);

    /// <summary>The file the link opens; null when it is forged, garbled, another kind of token, or expired.</summary>
    public static BookFileLinkTarget? ReadBookFileLink(this JwtTokens tokens, string? token) =>
        tokens.ReadSigned(token, Purpose) is { } t
        && Guid.TryParse(t["uid"], out var user) && Guid.TryParse(t["bid"], out var book) && Guid.TryParse(t["fid"], out var file)
            ? new BookFileLinkTarget(user, book, file)
            : null;
}
