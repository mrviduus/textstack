namespace TextStack.Search.Domain;

/// <summary>A book with no description, claimed for one look in the catalog (#1877).</summary>
public sealed record BookToDescribe(Guid UserId, Guid BookId, string Title, string? Author);
