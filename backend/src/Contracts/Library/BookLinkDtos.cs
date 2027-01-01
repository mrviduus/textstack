namespace Contracts.Library;

/// <summary>The key of a book link, <c>/b?k={Key}</c>. It opens the book for anyone who has it.</summary>
public sealed record BookLinkDto(string Key);

/// <summary>
/// What a book link shows (ADR-042). A new member here is a new fact that anyone with the link sees: change the ADR
/// first. <c>FileName</c> is the name of the download. The sender is the owner; no name when the account has none.
/// </summary>
public sealed record LinkedBookDto(string Title, string? Author, string? Description, string FileName, long ByteSize, bool HasCover,
    string? SenderName, string? SenderAvatarUrl);
