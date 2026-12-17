namespace Domain.Discussion;

/// <summary>
/// A conclusion about a book or one of its chapters (V2 table <c>book_insight</c>; ADR-031): an assistant's
/// (source <c>mcp</c>) or the reader's own note (source <c>reader</c>, #1959). One per user, book, source and
/// chapter: saving again replaces it.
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

    /// <summary><see cref="FromAssistant"/> or <see cref="FromReader"/>.</summary>
    public string Source { get; set; } = FromAssistant;

    public const string FromAssistant = "mcp";
    public const string FromReader = "reader";

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
