namespace Domain.Vocabulary;

/// <summary>
/// A question and an answer that the reader wrote about a book (table <c>words.question_cards</c>, ADR-040), with the
/// review schedule of a word. The app calls it a flashcard. It is deleted with its book.
/// </summary>
public class QuestionCard
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid BookId { get; set; }

    /// <summary>The TOC key of its chapter; null: the whole book.</summary>
    public string? ChapterKey { get; set; }
    public string Question { get; set; } = "";
    public string Answer { get; set; } = "";

    /// <summary>Who wrote it: <c>reader</c>, or later <c>mcp</c> (the assistant).</summary>
    public string Source { get; set; } = "reader";

    // The schedule and what follows are the server's; ignored on save.
    public int Stage { get; set; }
    public decimal IntervalDays { get; set; }
    public int ConsecutiveCorrect { get; set; }
    public DateTimeOffset NextReviewAt { get; set; }
    public DateTimeOffset? LastReviewedAt { get; set; }

    /// <summary>The last answer's operation id, so the same answer again is not applied twice.</summary>
    public Guid? LastReviewOperationId { get; set; }

    /// <summary>Set when the reader knows the card: it leaves the review but stays.</summary>
    public DateTimeOffset? RetiredAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>1 on creation, +1 on each edit (not on an answer).</summary>
    public long Revision { get; set; }
}
