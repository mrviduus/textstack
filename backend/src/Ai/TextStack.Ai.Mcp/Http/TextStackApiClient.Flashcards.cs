using System.Text.Json;
using Contracts.Sync;

namespace TextStack.Ai.Mcp.Http;

/// <summary>The flashcards of a book (question cards, ADR-040), on the V2 sync API.</summary>
public sealed partial class TextStackApiClient
{
    /// <summary><c>GET /me/v2/books/{id}/cards</c>: every card of the book, the oldest first.</summary>
    public async Task<ApiResult<List<QuestionCardDto>>> GetFlashcardsAsync(Guid bookId, CancellationToken ct)
    {
        var listed = await SendAsync<object>(HttpMethod.Get, $"/me/v2/books/{bookId}/cards", null, ct);
        return new(listed.Error is null ? listed.Value.Deserialize<List<QuestionCardDto>>(JsonOptions) : null, listed.Error, listed.Status, listed.Code);
    }

    /// <summary><c>POST /me/v2/books/{id}/cards</c>: 201, or 200 for a retry, with the stored cards.</summary>
    public async Task<ApiResult<List<QuestionCardDto>>> AddFlashcardsAsync(Guid bookId, AddQuestionCardsRequest request, CancellationToken ct)
    {
        var saved = await SendAsync(HttpMethod.Post, $"/me/v2/books/{bookId}/cards", request, ct);
        return new(saved.Error is null ? saved.Value.Deserialize<List<QuestionCardDto>>(JsonOptions) : null, saved.Error, saved.Status, saved.Code);
    }

    /// <summary>
    /// <c>PUT /me/v2/books/{id}/cards/{cardId}</c> on the revision just read: the bridge holds no copy of the card.
    /// A null field keeps its text. <c>not_found</c> when the book has no such card.
    /// </summary>
    public async Task<ApiResult<JsonElement>> UpdateFlashcardAsync(Guid bookId, Guid id, string? question, string? answer, CancellationToken ct)
    {
        var listed = await GetFlashcardsAsync(bookId, ct);
        if (listed.Error is { } refused) return new(default, refused, listed.Status, listed.Code);
        if (listed.Value!.FirstOrDefault(c => c.Id == id) is not { } card) return new(default, "no such flashcard", Code: "not_found");
        return await SendAsync(HttpMethod.Put, $"/me/v2/books/{bookId}/cards/{id}",
            new QuestionCardRequest(card.ChapterKey, question ?? card.Question, answer ?? card.Answer, card.Revision), ct);
    }

    /// <summary>
    /// <c>POST /me/v2/cards/{id}/reviews</c>: one answer; the server makes the schedule and gives the card. The card keeps
    /// only its last operation id, so a retry is safe until another answer to the same card comes.
    /// </summary>
    public Task<ApiResult<JsonElement>> RecordFlashcardReviewAsync(Guid id, bool correct, Guid operationId, CancellationToken ct) =>
        SendAsync(HttpMethod.Post, $"/me/v2/cards/{id}/reviews", new QuestionCardReviewRequest(operationId, correct), ct);

    /// <summary><c>DELETE /me/v2/cards/{id}</c>: 204, or 404 <c>not_found</c>.</summary>
    public Task<ApiResult<JsonElement>> DeleteFlashcardAsync(Guid id, CancellationToken ct) =>
        SendAsync<object>(HttpMethod.Delete, $"/me/v2/cards/{id}", null, ct);
}
