using System.Net;
using System.Text.Json;
using Contracts.Mcp;
using Contracts.Sync;
using ModelContextProtocol.Protocol;
using TextStack.Ai.Mcp.Auth;
using TextStack.Ai.Mcp.Http;

namespace TextStack.Ai.Mcp.Tools;

/// <summary>The review of saved words and flashcards in a chat: what is due, and how the reader answered.</summary>
public sealed partial class McpToolCatalog
{
    private const int DefaultDueWords = 10;
    private const int MaxDueWords = 50;
    private const int MaxReviewsPerCall = 50;

    private static readonly JsonElement ListDueWordsSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "limit": { "type": "integer", "minimum": 1, "maximum": {{MaxDueWords}} }
          },
          "required": [],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildListDueWords(TextStackApiClient api) => new()
    {
        Name = "list_due_words",
        Title = "List the words to review now",
        ReadOnly = true,
        Description = McpManifestCatalog.Describe("list_due_words"),
        InputSchema = ListDueWordsSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "limit")
                || !ArgReader.TryOptionalInt(obj, "limit", 1, MaxDueWords, out var limit, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("list_due_words", ct, async () =>
            {
                var take = limit ?? DefaultDueWords;
                // One more than asked: the route gives no total.
                var due = await api.GetDueWordsAsync(take + 1, ct);
                if (Refused("list_due_words", due) is { } refused) return refused;
                var words = due.Value!.Take(take).Select(w => new
                {
                    id = w.Id,
                    word = w.Word,
                    language = w.Language,
                    translation = w.Translation,
                    definition = w.Definition,
                    sentence = w.Examples.FirstOrDefault()?.Sentence,
                    bookTitle = w.Examples.FirstOrDefault()?.BookTitle,
                    stage = w.Stage,
                });
                return Text(JsonSerializer.Serialize(new { words, hasMore = due.Value!.Count > take }, UnescapedJson));
            });
        },
    };

    private static readonly JsonElement RecordReviewsSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "reviews": {
              "type": "array", "minItems": 1, "maxItems": {{MaxReviewsPerCall}},
              "items": {
                "type": "object",
                "properties": {
                  "id": { "type": "string", "format": "uuid" },
                  "correct": { "type": "boolean" }
                },
                "required": ["id", "correct"],
                "additionalProperties": false
              }
            },
            "operationId": { "type": "string", "format": "uuid" }
          },
          "required": ["reviews", "operationId"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildRecordWordReviews(TextStackApiClient api) =>
        BuildRecordReviews("record_word_reviews", "Record word review answers", async (id, correct, operationId, ct) =>
        {
            var (applied, result) = await api.RecordReviewAsync(id, correct, operationId, ct);
            return (result, ToReviewResult(id, applied, result));
        });

    private McpToolDescriptor BuildRecordFlashcardReviews(TextStackApiClient api) =>
        BuildRecordReviews("record_flashcard_reviews", "Record flashcard review answers", async (id, correct, operationId, ct) =>
        {
            var result = await api.RecordFlashcardReviewAsync(id, correct, operationId, ct);
            return (result, ToFlashcardReviewResult(id, result));
        });

    /// <summary><paramref name="send"/> gives the answer of the server and the line for the assistant.</summary>
    private McpToolDescriptor BuildRecordReviews(string name, string title, Func<Guid, bool, Guid, CancellationToken, Task<(ApiResult<JsonElement> Result, object Line)>> send) => new()
    {
        Name = name,
        Title = title,
        ReadOnly = false,
        Idempotent = true,
        Description = McpManifestCatalog.Describe(name),
        InputSchema = RecordReviewsSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "reviews", "operationId")
                || !ArgReader.TryRequiredGuid(obj, "operationId", out var operationId, out err)
                || !TryReadReviews(obj, out var reviews, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync(name, ct, async () =>
            {
                var results = new List<object>(reviews.Count);
                foreach (var (id, correct) in reviews)
                {
                    // A fault after the first answer must not hide the ones recorded: the results so far go back.
                    try
                    {
                        var (result, line) = await send(id, correct, operationId, ct);
                        // Not a refusal: after a 5xx the answer can be stored, and a 429 holds for the next words too.
                        if (result.Error is not null && (result.Status is HttpStatusCode.TooManyRequests || (int)result.Status >= 500))
                            return Stopped(results, id);
                        results.Add(line);
                    }
                    catch (Exception ex) when (results.Count > 0 && !ct.IsCancellationRequested
                        && ex is HttpRequestException or IOException or JsonException or OperationCanceledException or McpUnauthorizedException)
                    {
                        return Stopped(results, id);
                    }
                }
                return Text(JsonSerializer.Serialize(new { results }, UnescapedJson));
            });
        },
    };

    private static CallToolResult Stopped(List<object> results, Guid id) => Text(JsonSerializer.Serialize(new
    {
        results,
        stopped = $"no answer for {id}; send the same call again with the same operationId.",
    }, UnescapedJson));

    private static object ToReviewResult(Guid id, bool applied, ApiResult<JsonElement> result)
    {
        if (result.Error is { } error)
            return new { id, status = "refused", message = result.Code is "not_found" or "deleted" ? "no such word in the vocabulary; ids come from list_due_words" : error };
        if (!applied) return new { id, status = "already_recorded" };
        var word = result.Value.Deserialize<RecordedReviewDto>(JsonSerializerOptions.Web)!.Word;
        return new { id, status = "recorded", stage = word.Stage, nextReviewAt = word.NextReviewAt };
    }

    /// <summary>The server does not say that an answer was recorded before: it gives the card as it is now.</summary>
    private static object ToFlashcardReviewResult(Guid id, ApiResult<JsonElement> result)
    {
        if (result.Error is { } error)
            return new { id, status = "refused", message = result.Code == "not_found" ? "no flashcard with this id; ids come from list_my_flashcards" : error };
        var card = result.Value.Deserialize<QuestionCardDto>(JsonSerializerOptions.Web)!;
        return new { id, status = "recorded", known = card.RetiredAt is not null, nextReviewAt = card.NextReviewAt };
    }

    /// <summary>Every answer is checked before the first is sent: a review cannot be undone. One answer for each id.</summary>
    private static bool TryReadReviews(JsonElement obj, out List<(Guid Id, bool Correct)> reviews, out string error)
    {
        reviews = [];
        error = "";
        if (!obj.TryGetProperty("reviews", out var list) || list.ValueKind != JsonValueKind.Array
            || list.GetArrayLength() is < 1 or > MaxReviewsPerCall)
        {
            error = $"'reviews' is required and must be an array of 1 to {MaxReviewsPerCall} answers.";
            return false;
        }

        foreach (var item in list.EnumerateArray())
        {
            var at = $"'reviews[{reviews.Count}]'";
            if (!ArgReader.TryObject(item, out var review, out var why, "id", "correct")
                || !ArgReader.TryRequiredGuid(review, "id", out var id, out why))
            {
                error = $"{at}: {why}";
                return false;
            }
            if (!review.TryGetProperty("correct", out var correct) || correct.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            {
                error = $"{at}: 'correct' is required and must be true or false.";
                return false;
            }
            if (reviews.Any(r => r.Id == id))
            {
                error = $"{at}: this id has an answer already in this call.";
                return false;
            }
            reviews.Add((id, correct.GetBoolean()));
        }
        return true;
    }
}
