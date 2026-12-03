namespace Domain.Discussion;

/// <summary>
/// An assistant's conclusion about a book or one of its chapters
/// (V2 table <c>book_insight</c>; ADR-031). One per user, book and chapter: saving again
/// replaces it.
/// </summary>
public class BookInsight
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }

    /// <summary>The chapter this is about; null for the whole book.</summary>
    public string? ChapterSlug { get; set; }

    /// <summary>The conclusion as Markdown.</summary>
    public string Text { get; set; } = "";

    /// <summary>The question this answers, when there was one.</summary>
    public string? Question { get; set; }

    public string Source { get; set; } = "mcp";

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
