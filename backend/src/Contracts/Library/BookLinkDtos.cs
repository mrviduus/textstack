namespace Contracts.Library;

/// <summary>
/// The key of a book link, <c>/b?k={Key}&amp;v={Version}</c>. The key opens the book for anyone who has it. The version
/// opens nothing: it changes with what the link shows, so a chat, which keeps its preview by the address, reads it again.
/// </summary>
public sealed record BookLinkDto(string Key, string Version);

/// <summary>
/// What a book link shows (ADR-042). A new member here is a new fact that anyone with the link sees: change the ADR
/// first. <c>FileName</c> is the name of the download. The sender is the owner; no name when the account has none.
/// </summary>
public sealed record LinkedBookDto(string Title, string? Author, string? Description, string FileName, long ByteSize, bool HasCover,
    string? SenderName, string? SenderAvatarUrl);
