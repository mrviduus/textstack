using System.Text.Json;
using Contracts.Mcp;
using Contracts.Sync;
using TextStack.Ai.Mcp.Http;

namespace TextStack.Ai.Mcp.Tools;

/// <summary>
/// The flashcards of a book (question cards, ADR-040). The schemas repeat the server's caps (<see cref="SyncLimits"/>);
/// the server re-checks.
/// </summary>
public sealed partial class McpToolCatalog
{
    private static readonly JsonElement ListMyFlashcardsSchema = JsonDocument.Parse(
        """
        {
          "type": "object",
          "properties": {
            "bookId": { "type": "string", "format": "uuid" }
          },
          "required": ["bookId"],
          "additionalProperties": false
        }
        """).RootElement;

    // ponytail: the whole list in one answer, as the server gives it; add limit and offset when a book has hundreds of cards.
    private McpToolDescriptor BuildListMyFlashcards(TextStackApiClient api) => new()
    {
        Name = "list_my_flashcards",
        Title = "List the flashcards of a book",
        ReadOnly = true,
        Description = McpManifestCatalog.Describe("list_my_flashcards"),
        InputSchema = ListMyFlashcardsSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("list_my_flashcards", ct, async () =>
            {
                var listed = await api.GetFlashcardsAsync(bookId, ct);
                return Refused("list_my_flashcards", listed, bookId) ?? Flashcards(listed.Value!);
            });
        },
    };

    private static ModelContextProtocol.Protocol.CallToolResult Flashcards(List<QuestionCardDto> cards) =>
        Text(JsonSerializer.Serialize(new
        {
            total = cards.Count,
            flashcards = cards.Select(c => new
            {
                id = c.Id,
                chapterSlug = c.ChapterKey,
                question = c.Question,
                answer = c.Answer,
                known = c.RetiredAt is not null,
                due = c.RetiredAt is null && c.NextReviewAt <= DateTimeOffset.UtcNow,
                nextReviewAt = c.NextReviewAt,
            }),
        }, UnescapedJson));

    private static readonly JsonElement AddFlashcardsSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "bookId": { "type": "string", "format": "uuid" },
            "flashcards": {
              "type": "array", "minItems": 1, "maxItems": {{SyncLimits.MaxCardsPerCall}},
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": ["question", "answer"],
                "properties": {
                  "question": { "type": "string", "minLength": 1, "maxLength": {{SyncLimits.MaxCardQuestion}} },
                  "answer": { "type": "string", "minLength": 1, "maxLength": {{SyncLimits.MaxCardAnswer}} },
                  "chapterSlug": { "type": "string", "maxLength": {{SyncLimits.MaxChapterKey}} }
                }
              }
            },
            "operationId": { "type": "string", "format": "uuid" }
          },
          "required": ["bookId", "flashcards", "operationId"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildAddFlashcards(TextStackApiClient api) => new()
    {
        Name = "add_flashcards",
        Title = "Add flashcards to a book",
        ReadOnly = false,
        Destructive = false,
        Idempotent = true,
        Description = McpManifestCatalog.Describe("add_flashcards"),
        InputSchema = AddFlashcardsSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId", "flashcards", "operationId")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err)
                || !ArgReader.TryRequiredGuid(obj, "operationId", out var operationId, out err)
                || !TryReadFlashcards(obj, out var cards, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("add_flashcards", ct, async () =>
            {
                var saved = await api.AddFlashcardsAsync(bookId, new AddQuestionCardsRequest(operationId, cards), ct);
                return Refused("add_flashcards", saved, bookId) ?? Flashcards(saved.Value!);
            });
        },
    };

    private static bool TryReadFlashcards(JsonElement obj, out List<NewQuestionCard> cards, out string error)
    {
        cards = [];
        if (!obj.TryGetProperty("flashcards", out var sent) || sent.ValueKind != JsonValueKind.Array
            || sent.GetArrayLength() is < 1 or > SyncLimits.MaxCardsPerCall)
        {
            error = $"'flashcards' is required and must hold between 1 and {SyncLimits.MaxCardsPerCall} items.";
            return false;
        }

        error = "";
        foreach (var item in sent.EnumerateArray())
        {
            if (!ArgReader.TryObject(item, out var c, out error, "question", "answer", "chapterSlug")
                || !ArgReader.TryRequiredString(c, "question", 1, SyncLimits.MaxCardQuestion, out var question, out error)
                || !ArgReader.TryRequiredString(c, "answer", 1, SyncLimits.MaxCardAnswer, out var answer, out error)
                || !ArgReader.TryOptionalString(c, "chapterSlug", SyncLimits.MaxChapterKey, out var chapterSlug, out error))
            {
                error = $"flashcards[{cards.Count}]: {error}";
                return false;
            }
            cards.Add(new NewQuestionCard(chapterSlug, question, answer));
        }
        return true;
    }

    private static readonly JsonElement UpdateFlashcardSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "bookId": { "type": "string", "format": "uuid" },
            "id": { "type": "string", "format": "uuid" },
            "question": { "type": "string", "minLength": 1, "maxLength": {{SyncLimits.MaxCardQuestion}} },
            "answer": { "type": "string", "minLength": 1, "maxLength": {{SyncLimits.MaxCardAnswer}} }
          },
          "required": ["bookId", "id"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildUpdateFlashcard(TextStackApiClient api) => new()
    {
        Name = "update_flashcard",
        Title = "Edit a flashcard",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = McpManifestCatalog.Describe("update_flashcard"),
        InputSchema = UpdateFlashcardSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId", "id", "question", "answer")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err)
                || !ArgReader.TryRequiredGuid(obj, "id", out var id, out err)
                || !ArgReader.TryOptionalString(obj, "question", SyncLimits.MaxCardQuestion, out var question, out err)
                || !ArgReader.TryOptionalString(obj, "answer", SyncLimits.MaxCardAnswer, out var answer, out err))
                return Task.FromResult(Error(err));
            if (question is null && answer is null)
                return Task.FromResult(Error("Pass at least one of 'question' or 'answer'."));

            return InvokeAsync("update_flashcard", ct, async () =>
            {
                var saved = await api.UpdateFlashcardAsync(bookId, id, question, answer, ct);
                if (saved.Code == "not_found") return Error("update_flashcard: no such flashcard in this book; get ids from list_my_flashcards");
                if (Refused("update_flashcard", saved, bookId) is { } refused) return refused;
                var card = saved.Value.Deserialize<QuestionCardDto>(JsonSerializerOptions.Web)!;
                return Text(JsonSerializer.Serialize(new { id, question = card.Question, answer = card.Answer, updated = true }, UnescapedJson));
            });
        },
    };

    private static readonly JsonElement DeleteFlashcardsSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "ids": { "type": "array", "minItems": 1, "maxItems": {{SyncLimits.MaxCardsPerCall}}, "items": { "type": "string", "format": "uuid" } }
          },
          "required": ["ids"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildDeleteFlashcards(TextStackApiClient api) => new()
    {
        Name = "delete_flashcards",
        Title = "Delete flashcards",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = McpManifestCatalog.Describe("delete_flashcards"),
        InputSchema = DeleteFlashcardsSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "ids")
                || !ArgReader.TryOptionalStringArray(obj, "ids", SyncLimits.MaxCardsPerCall, out var sent, out err))
                return Task.FromResult(Error(err));
            // Every id is checked before the first delete: a delete cannot be undone.
            var ids = new List<Guid>(sent.Length);
            foreach (var s in sent)
            {
                if (!Guid.TryParse(s, out var id)) return Task.FromResult(Error($"'ids[{ids.Count}]' must be a UUID."));
                ids.Add(id);
            }
            if (ids.Count == 0) return Task.FromResult(Error("'ids' is required and must hold at least one flashcard id."));

            return InvokeAsync("delete_flashcards", ct, async () =>
            {
                var results = new List<object>(ids.Count);
                foreach (var id in ids.Distinct())
                {
                    ApiResult<JsonElement> result;
                    // A fault after the first delete must not hide what is gone already: the results so far go back.
                    try { result = await api.DeleteFlashcardAsync(id, ct); }
                    catch (Exception ex) when (results.Count > 0 && !ct.IsCancellationRequested
                        && ex is HttpRequestException or OperationCanceledException or McpUnauthorizedException)
                    {
                        return Text(JsonSerializer.Serialize(new
                        {
                            results,
                            stopped = $"no answer for {id}; it and the ids after it may still be there. Check list_my_flashcards, and tell the user what is deleted.",
                        }, UnescapedJson));
                    }
                    results.Add(result.Error is not { } error ? new { id, deleted = true }
                        : new { id, deleted = false, message = result.Code == "not_found" ? "no flashcard with this id; ids come from list_my_flashcards" : error });
                }
                return Text(JsonSerializer.Serialize(new { results }, UnescapedJson));
            });
        },
    };
}
