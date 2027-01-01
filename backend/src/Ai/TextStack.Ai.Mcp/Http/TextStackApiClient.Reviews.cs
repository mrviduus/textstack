using System.Net;
using System.Text.Json;
using Contracts.Sync;

namespace TextStack.Ai.Mcp.Http;

/// <summary>Word reviews on the V2 sync API: the words due now, and the reader's answers.</summary>
public sealed partial class TextStackApiClient
{
    /// <summary><c>GET /me/v2/vocabulary/due</c>: the longest overdue first.</summary>
    public async Task<ApiResult<List<VocabularyWordDto>>> GetDueWordsAsync(int limit, CancellationToken ct)
    {
        var due = await SendAsync<object>(HttpMethod.Get, $"/me/v2/vocabulary/due?limit={limit}", null, ct);
        return new(due.Error is null ? due.Value.Deserialize<List<VocabularyWordDto>>(JsonOptions) : null, due.Error, due.Status, due.Code);
    }

    /// <summary>
    /// <c>POST /me/v2/vocabulary/reviews</c>: one answer; the server makes the schedule. The card keeps its last operation
    /// ids, so one id serves every word of a call. <c>Applied</c> false: this operation was recorded before. The server
    /// says so with a 200, or with <c>operation_conflict</c> (a retry has a new time), and changes nothing.
    /// </summary>
    public async Task<(bool Applied, ApiResult<JsonElement> Result)> RecordReviewAsync(Guid wordId, bool correct, Guid operationId, CancellationToken ct)
    {
        var result = await SendAsync(HttpMethod.Post, "/me/v2/vocabulary/reviews",
            new VocabularyReviewRequest(operationId, wordId, "assistant", correct, null, DateTimeOffset.UtcNow), ct);
        return result.Code == "operation_conflict"
            ? (false, new(default, null, result.Status))
            : (result.Status is HttpStatusCode.Created, result);
    }
}
