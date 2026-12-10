namespace TextStack.Search.Domain;

/// <summary>One book of a catalog search: a work, with its first author. <c>Subtitle</c>: Open Library keeps it apart.</summary>
public sealed record CatalogBook(string WorkKey, string Title, string? Author, int? CoverId, int? FirstPublishYear, string? Subtitle = null);

/// <summary>The book card: the search fields plus the work's description.</summary>
public sealed record CatalogWork(string WorkKey, string Title, string? Author, int? CoverId, int? FirstPublishYear, string? Description);

/// <summary>The catalog did not answer: an error, or no answer in time. The reader's own cancel is not this.</summary>
public sealed class CatalogUnavailableException(string message, Exception? inner = null) : Exception(message, inner);
