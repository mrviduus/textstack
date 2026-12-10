namespace Contracts.Catalog;

// The catalog and "Want to read" wire shapes (#1752). The catalog is Open Library; TextStack keeps no catalog of its own.

/// <summary>One book of an Open Library search: a work, with its first author.</summary>
public sealed record CatalogBookDto(string WorkKey, string Title, string? Author, int? CoverId, int? FirstPublishYear);

public sealed record CatalogSearchDto(IReadOnlyList<CatalogBookDto> Items);

/// <summary>A book that other readers have (#1876): one title, how many readers show it, how many are friends.</summary>
public sealed record ReaderBookDto(string Title, string? Author, int Readers, int Friends);

public sealed record ReaderBooksDto(IReadOnlyList<ReaderBookDto> Items);

/// <summary>The book card: the search fields plus the work's description.</summary>
public sealed record CatalogWorkDto(string WorkKey, string Title, string? Author, int? CoverId, int? FirstPublishYear, string? Description);

/// <summary>A book the reader wants to read. Its id is the client's: a replay of the same PUT answers the same row.</summary>
public sealed record WishlistItemDto(Guid Id, string WorkKey, string Title, string? Author, int? CoverId, DateTimeOffset CreatedAt);

public sealed record WishlistDto(IReadOnlyList<WishlistItemDto> Items);

public sealed record WishlistItemRequest(string? WorkKey, string? Title, string? Author, int? CoverId);
