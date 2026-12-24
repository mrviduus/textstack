using Application.Common;
using Domain.Vocabulary;

namespace Application.Vocabulary;

/// <summary>
/// The question cards (table <c>words.question_cards</c>, ADR-040). Every method is scoped to <c>userId</c>
/// (docs/architecture/data-access.md rule 7).
/// </summary>
public interface IQuestionCardRepository
{
    /// <summary>The user's cards of one book, the oldest first.</summary>
    Task<IReadOnlyList<QuestionCard>> ListForBookAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>
    /// Inserts the card. When its id is taken: not accepted, with the user's card of this book under that id, or null
    /// when the id is another one's.
    /// </summary>
    Task<RevisionedWrite<QuestionCard>> CreateAsync(QuestionCard card, CancellationToken ct);

    /// <summary>
    /// Inserts the cards of one book, all or none, in their order; an id that is there already stays as it is.
    /// Returns the stored cards of these ids, and how many are new.
    /// </summary>
    Task<(IReadOnlyList<QuestionCard> Cards, int Added)> AddAsync(IReadOnlyList<QuestionCard> cards, CancellationToken ct);

    /// <summary>
    /// New chapter, question and answer; the schedule stays. A stale <paramref name="expectedRevision"/> loses, with
    /// the stored card (null when the user has no such card in this book).
    /// </summary>
    Task<RevisionedWrite<QuestionCard>> UpdateAsync(QuestionCard card, long expectedRevision, CancellationToken ct);

    /// <summary>False when not the user's.</summary>
    Task<bool> DeleteAsync(Guid userId, Guid id, CancellationToken ct);

    /// <summary>
    /// Applies an answer, once per <paramref name="operationId"/>: with the card locked, <paramref name="schedule"/>
    /// computes the next schedule. Returns the card as it is now; null when not the user's.
    /// </summary>
    Task<QuestionCard?> RecordReviewAsync(Guid userId, Guid id, Guid operationId, Func<QuestionCard, ReviewSchedule> schedule, CancellationToken ct);
}
