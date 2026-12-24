using System.Security.Cryptography;
using System.Text;
using Application.Library;
using Application.Sync;
using Application.Transitional;
using Contracts.Sync;
using Domain.Vocabulary;
using TextStack.Vocabulary;
using static Application.Sync.SyncValidation;
using static Contracts.Sync.SyncLimits;

namespace Application.Vocabulary;

/// <summary>
/// The /me/v2 question cards of a book (ADR-040): the reader or their assistant writes them, and
/// <see cref="ISrsEngine"/> schedules them as words.
/// </summary>
public sealed class QuestionCardService(IBookAccess library, IQuestionCardRepository cards, IChapterLookup chapters, ISrsEngine srs)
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

    /// <summary>
    /// The assistant's new cards, all or none. A chapter must be in the TOC of the book's current file, as for an
    /// insight: a key it lacks is usually a guessed one.
    /// </summary>
    public async Task<SyncResult> AddFromAssistantAsync(Guid userId, Guid bookId, AddQuestionCardsRequest r, CancellationToken ct)
    {
        if (ClientId(r.OperationId, "operationId") is { } noOperation) return noOperation;
        if (r.Cards is not { Count: > 0 and <= MaxCardsPerCall } sent) return SyncResult.Invalid("cards", $"cards must hold 1 to {MaxCardsPerCall} cards.");
        var added = new List<QuestionCard>(sent.Count);
        for (var i = 0; i < sent.Count; i++)
        {
            var c = sent[i];
            var chapterKey = string.IsNullOrWhiteSpace(c?.ChapterKey) ? null : c.ChapterKey.Trim();
            if ((RequiredText(c?.Question, $"cards[{i}].question", MaxCardQuestion) ?? RequiredText(c?.Answer, $"cards[{i}].answer", MaxCardAnswer)
                 ?? Text(chapterKey, $"cards[{i}].chapterKey", MaxChapterKey)) is { } invalid) return invalid;
            added.Add(new QuestionCard
            {
                Id = AssistantCardId(userId, bookId, r.OperationId!.Value, chapterKey, c!.Question!, c.Answer!),
                UserId = userId,
                BookId = bookId,
                ChapterKey = chapterKey,
                Question = c.Question!,
                Answer = c.Answer!,
                Source = QuestionCard.FromAssistant,
            });
        }

        if (await library.GetAsync(userId, bookId, ct) is not { } book) return SyncResult.BookNotFound;
        if (book.RemovedAt is not null) return SyncResult.BookRemoved(book);
        if (added.Any(c => c.ChapterKey is not null))
        {
            if (book.CurrentFile is not { } file) return SyncResult.ChapterNotFound;
            if (await chapters.ListTocAsync(userId, bookId, file.Id, ct) is not { } toc) return SyncResult.TocNotSynced;
            var keys = toc.Select(c => c.ChapterKey).ToHashSet(StringComparer.Ordinal);
            if (added.Any(c => c.ChapterKey is { } key && !keys.Contains(key))) return SyncResult.ChapterNotFound;
        }

        var (stored, count) = await cards.AddAsync(added, ct);
        return SyncResult.Written(count > 0, stored.Select(ToDto).ToList());
    }

    /// <summary>
    /// The same card in the same operation has the same id, so a retry adds nothing, and an assistant that uses an
    /// operation id again for other cards loses none.
    /// </summary>
    private static Guid AssistantCardId(Guid userId, Guid bookId, Guid operationId, string? chapterKey, string question, string answer) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes(
            $"{userId:D}\n{bookId:D}\n{operationId:D}\n{chapterKey}\0{question}\0{answer}")).AsSpan(0, 16));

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
