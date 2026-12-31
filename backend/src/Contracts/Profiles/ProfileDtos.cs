namespace Contracts.Profiles;

/// <summary>A published book, as its owner gets it.</summary>
public sealed record PublicationDto(DateTimeOffset PublishedAt);

/// <summary>
/// A public profile (ADR-041): all that anyone with the link sees. A new member here is a new public fact about a
/// reader: change the ADR first. <c>Name</c> is null when the account has none.
/// </summary>
public sealed record PublicProfileDto(Guid UserId, string? Name, string? AvatarUrl, IReadOnlyList<PublishedBookDto> Books);

/// <summary>A book on a public profile. <c>CoverVersion</c> is the <c>?v=</c> of its cover; null: no cover.</summary>
public sealed record PublishedBookDto(Guid BookId, string Title, string? Author, DateTimeOffset? CoverVersion);
