namespace Contracts.Friends;

// The friends wire shapes (#1758). Only an account has friends: a guest gets 403 account_required.

/// <summary>A friend. <c>AvatarUrl</c> is the account's picture, as the profile gives it.</summary>
public sealed record FriendDto(Guid UserId, string? Name, string? AvatarUrl);

/// <summary>A pending request to the caller.</summary>
public sealed record IncomingFriendRequestDto(Guid Id, Guid FromUserId, string? FromName, string? FromAvatarUrl, string? BookTitle, DateTimeOffset CreatedAt);

/// <summary>A pending request from the caller.</summary>
public sealed record OutgoingFriendRequestDto(Guid Id, Guid ToUserId);

public sealed record FriendsDto(bool Discoverable, IReadOnlyList<FriendDto> Friends,
    IReadOnlyList<IncomingFriendRequestDto> Incoming, IReadOnlyList<OutgoingFriendRequestDto> Outgoing, MessagesDto? Messages, IReadOnlyList<FriendDto> Blocked);

/// <summary>
/// The messages of TextStack to the caller (story 19). The texts are in the app, each with a rising id. Null on
/// <see cref="FriendsDto"/>: no messages (an account from before them, the founder's own, or a server with no founder).
/// </summary>
public sealed record MessagesDto(int ReadThrough, FounderDto Founder);

/// <summary>Who the welcome is from. <c>HasProfile</c>: the public profile shows a book.</summary>
public sealed record FounderDto(Guid UserId, string? Name, string? AvatarUrl, bool HasProfile);

/// <summary><c>Through</c>: the id of the message that the reader opened.</summary>
public sealed record MessagesReadRequest(int? Through);

/// <summary>A report about another reader. <c>Reason</c>: <c>harassment</c>, <c>impersonation</c>, <c>content</c> or <c>other</c>.</summary>
public sealed record ReportRequest(Guid? UserId, string? Reason, string? Text)
{
    public const int MaxText = 2000;
}

public sealed record DiscoverableRequest(bool? Discoverable);

/// <summary>
/// A reader with the book in the library: a discoverable account, a friend or not. <c>Requested</c>: the caller's request
/// to them is pending. <c>Fraction</c> (0 to 1): a friend's place in a book the two share (a live grant either way); null for any other book, and for a stranger.
/// <c>BookTitle</c> (#1875): the title of their matching book. The match is soft, so it can differ from the card's.
/// </summary>
public sealed record BookReaderDto(Guid UserId, string? Name, string? AvatarUrl, bool IsFriend, bool Requested, decimal? Fraction, bool CanAsk = false, string? BookTitle = null);

public sealed record BookReadersDto(IReadOnlyList<BookReaderDto> Items);

/// <summary>One search result to count readers for. <c>Author</c> is checked, not matched (as the readers list).</summary>
public sealed record ReaderCountWorkRequest(string? WorkKey, string? Title, string? Author);

/// <summary>At most 50 works.</summary>
public sealed record ReaderCountsRequest(IReadOnlyList<ReaderCountWorkRequest>? Works);

/// <summary><c>Readers</c>: the length of the work's readers list. <c>Friends</c>: how many of them are friends.</summary>
public sealed record ReaderCountDto(string WorkKey, int Readers, int Friends);

/// <summary>One item per work of the request, in its order.</summary>
public sealed record ReaderCountsDto(IReadOnlyList<ReaderCountDto> Items);

/// <summary>
/// A new request. <c>WorkKey</c> and <c>BookTitle</c> name the book it is about. <c>InviteCode</c>: the code of the
/// receiver's invite link, for a receiver who is not on book cards (ADR-036).
/// </summary>
public sealed record FriendRequestRequest(Guid? ToUserId, string? WorkKey, string? BookTitle, bool? Ask = null, Guid? InviteCode = null);

/// <summary>The caller's invite link: the app puts <c>Code</c> in the address of the invite page.</summary>
public sealed record InviteDto(Guid Code);

/// <summary><c>friends</c> or <c>cancel</c>.</summary>
public sealed record FriendDecisionRequest(string? Decision);

/// <summary>
/// A request as stored. <c>Status</c>: <c>pending</c>, <c>accepted</c> or <c>cancelled</c>. <c>BookTitle</c>: the
/// receiver's own book of that title, else null (the sender's text is never stored). <c>Share</c>: only on the call that
/// accepted a request for a book (#1798), <c>shared</c> (the sender can read the book now), <c>limit</c> (the book has
/// its readers) or <c>no_content</c> (no bytes on the server); null otherwise.
/// </summary>
public sealed record FriendRequestDto(Guid Id, Guid FromUserId, Guid ToUserId, string Status, string? BookTitle, string? Share = null);

/// <summary>
/// A friend of the book's owner. <c>CanRead</c>: the friend has the book now (#1763). <c>Mode</c>: <c>book</c> or
/// <c>together</c> (the friend also reads the owner's materials, ADR-036); null when the friend cannot read the book.
/// </summary>
public sealed record BookGrantDto(Guid UserId, string? Name, string? AvatarUrl, bool CanRead, string? Mode = null);

/// <summary><c>Mode</c>: <c>book</c> or <c>together</c>. None: a new grant is <c>book</c>, and a live one stays as it is.</summary>
public sealed record BookGrantRequest(string? Mode);

public sealed record BookGrantsDto(IReadOnlyList<BookGrantDto> Items);

/// <summary>The owner's materials of a shared book in the mode <c>together</c>. A new field needs a change of ADR-036.</summary>
public sealed record SharedMaterialsDto(IReadOnlyList<SharedHighlightDto> Highlights, IReadOnlyList<SharedNoteDto> Notes,
    IReadOnlyList<SharedFlashcardDto> Flashcards);

/// <summary><c>Cfi</c>: where the text is in the book, for the reading screen; null for a highlight with no EPUB place.</summary>
public sealed record SharedHighlightDto(Guid Id, string SelectedText, string? NoteText, string Color, string? Cfi, DateTimeOffset CreatedAt);

/// <summary><c>Source</c>: <c>reader</c> (the owner's own note) or <c>mcp</c> (an insight of the assistant). No <c>ChapterKey</c>: the whole book.</summary>
public sealed record SharedNoteDto(Guid Id, string? ChapterKey, string Text, string Source, DateTimeOffset CreatedAt);

public sealed record SharedFlashcardDto(Guid Id, string? ChapterKey, string Question, string Answer, DateTimeOffset CreatedAt);

/// <summary>Another reader of a shared book. <c>Fraction</c> (0 to 1): where they are in their copy; null before they open it.</summary>
public sealed record CompanionDto(Guid UserId, string? Name, string? AvatarUrl, decimal? Fraction);

public sealed record CompanionsDto(IReadOnlyList<CompanionDto> Items);

/// <summary>
/// The Android app's push token (FCM) for the sign-in of <c>RefreshToken</c> (#1796). A guest gets 403: no pushes.
/// </summary>
public sealed record PushTokenRequest(string? Token, string? RefreshToken)
{
    public const int MaxTokenLength = 4096;
}
