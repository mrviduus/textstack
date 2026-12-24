using Application.Library;
using Application.Sync;
using Contracts.Sync;
using Domain.Vocabulary;
using TextStack.Vocabulary;
using static Application.Sync.SyncValidation;
using static Contracts.Sync.SyncLimits;

namespace Application.Vocabulary;

/// <summary>The /me/v2 question cards of a book (ADR-040): the reader writes them, and <see cref="ISrsEngine"/> schedules them as words.</summary>
public sealed class QuestionCardService(IBookAccess library, IQuestionCardRepository cards, ISrsEngine srs)
{
    public async Task<SyncResult> ListAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await library.MissingBookOrFileAsync(userId, bookId, null, ct) is { } missing
            ? missing
            : SyncResult.Ok((await cards.ListForBookAsync(userId, bookId, ct)).Select(ToDto).ToList());

    /// <summary>
    /// Without <c>expectedRevision</c>, a new card; with it, an edit. The same content again answers 200, so a retry
    /// whose response was lost makes no second card and is no conflict.
    /// </summary>
    public async Task<SyncResult> SaveAsync(Guid userId, Guid bookId, Guid id, QuestionCardRequest r, CancellationToken ct)
    {
        // "" means the whole book, as null.
        var chapterKey = string.IsNullOrWhiteSpace(r.ChapterKey) ? null : r.ChapterKey;
        if ((ClientId(id, "id") ?? RequiredText(r.Question, "question", MaxCardQuestion) ?? RequiredText(r.Answer, "answer", MaxCardAnswer)
             ?? Text(chapterKey, "chapterKey", MaxChapterKey)) is { } invalid) return invalid;
        if (await library.GetAsync(userId, bookId, ct) is not { } book) return SyncResult.BookNotFound;
        // Deleted on another device while the form was open: its cards went with it, and no new one comes.
        if (book.RemovedAt is not null) return SyncResult.BookRemoved(book);

        var card = new QuestionCard { Id = id, UserId = userId, BookId = bookId, ChapterKey = chapterKey, Question = r.Question!, Answer = r.Answer! };
        var result = r.ExpectedRevision is { } expected ? await cards.UpdateAsync(card, expected, ct) : await cards.CreateAsync(card, ct);
        if (result.Current is not { } stored) return r.ExpectedRevision is null ? SyncResult.IdConflict : SyncResult.NotFound;
        if (result.Accepted) return SyncResult.Written(r.ExpectedRevision is null, ToDto(stored));
        return (stored.ChapterKey, stored.Question, stored.Answer) == (card.ChapterKey, card.Question, card.Answer)
            ? SyncResult.Ok(ToDto(stored))
            : SyncResult.StaleRevision(stored.Revision, ToDto(stored));
    }

    public async Task<SyncResult> DeleteAsync(Guid userId, Guid id, CancellationToken ct) =>
        await cards.DeleteAsync(userId, id, ct) ? SyncResult.NoContent : SyncResult.NotFound;

    public async Task<SyncResult> RecordReviewAsync(Guid userId, Guid id, QuestionCardReviewRequest r, CancellationToken ct)
    {
        if ((ClientId(r.OperationId, "operationId") ?? Required(r.IsCorrect, "isCorrect")) is { } invalid) return invalid;
        var card = await cards.RecordReviewAsync(userId, id, r.OperationId!.Value, c =>
        {
            var (stage, interval, consecutive) = srs.Calculate(c.Stage, c.ConsecutiveCorrect, (double)c.IntervalDays, r.IsCorrect!.Value);
            return new ReviewSchedule(stage, Math.Round((decimal)interval, 6), consecutive, srs.ShouldAutoRetire(stage, consecutive, interval));
        }, ct);
        return card is null ? SyncResult.NotFound : SyncResult.Ok(ToDto(card));
    }

    private static QuestionCardDto ToDto(QuestionCard c) => new(
        c.Id, c.BookId, c.ChapterKey, c.Question, c.Answer, c.Source, c.Stage, c.NextReviewAt, c.LastReviewedAt, c.RetiredAt,
        c.CreatedAt, c.UpdatedAt, c.Revision);
}
