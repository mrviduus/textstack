using System.Text.Json;
using Api.Extensions;
using Api.Sync;
using Application.Annotations;
using Application.Identity;
using Application.Discussion;
using Application.Library;
using Application.Reading;
using Application.Sync;
using Application.Transitional;
using Application.Vocabulary;
using Contracts.Sync;
using Domain.Discussion;
using Microsoft.Net.Http.Headers;

namespace Api.Endpoints;

/// <summary>
/// The V2 sync API, the M2.2–M2.6 rows of v2-sync-protocol.md "Endpoints": library, reading,
/// annotations, vocabulary, shares, checkpoints and file bytes under <c>/me/v2</c>.
/// Every route sits behind <see cref="SyncGate"/>: V2 readiness (#1053), then the session's account.
/// A user or guest session is required (PathGates, ADR-014). Handlers write a use
/// case's <see cref="SyncResult"/> and nothing else. Bytes routes read the raw body (no JSON binder).
/// </summary>
public static class SyncEndpoints
{
    /// <summary>PDD "File sync upload protocol": a part fits one request under Cloudflare's cap.</summary>
    private const long DefaultMaxPartBytes = 80L * 1024 * 1024;

    public static void MapSyncEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("V2 sync").AddEndpointFilter<SyncGate>();
        var maxPartBytes = app.Configuration.GetValue("V2:MaxPartBytes", DefaultMaxPartBytes);
        var status = Results.Ok(new SyncStatusDto(maxPartBytes));
        v2.MapGet("/status", () => status);

        v2.MapGet("/library/changes", (HttpContext h, IAuthService a, LibrarySyncService s, string? cursor, string? limit, CancellationToken ct) =>
            Send(s.ChangesAsync(User(h, a), cursor, limit, ct)));
        v2.MapGet("/books/by-sha256/{sha256}", (HttpContext h, IAuthService a, LibrarySyncService s, string sha256, CancellationToken ct) =>
            Send(s.FindBySha256Async(User(h, a), sha256, ct)));
        v2.MapPut("/books/{bookId:guid}", (HttpContext h, IAuthService a, LibrarySyncService s, Guid bookId, ImportBookRequest body, CancellationToken ct) =>
            Send(s.ImportAsync(User(h, a), bookId, body, ct)));
        v2.MapPatch("/books/{bookId:guid}", (HttpContext h, IAuthService a, LibrarySyncService s, Guid bookId, PatchBookRequest body, CancellationToken ct) =>
            Send(s.UpdateMetadataAsync(User(h, a), bookId, body, ct)));
        v2.MapDelete("/books/{bookId:guid}", (HttpContext h, IAuthService a, LibrarySyncService s, Guid bookId, CancellationToken ct) =>
            Send(s.RemoveAsync(User(h, a), bookId, ct)));

        // The quota and size checks run on the declared length before a byte is stored.
        v2.MapPut("/books/{bookId:guid}/files/{fileId:guid}/parts/{index:int}", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, Guid fileId, int index, CancellationToken ct) =>
            Send(h.Request.ContentLength is { } length
                ? s.SavePartAsync(User(h, a), bookId, fileId, index, length, h.Request.Body, maxPartBytes, ct)
                : Task.FromResult(SyncResult.Fail(SyncCodes.LengthRequired))));
        v2.MapGet("/books/{bookId:guid}/files/{fileId:guid}/parts", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, Guid fileId, CancellationToken ct) =>
            Send(s.ListPartsAsync(User(h, a), bookId, fileId, ct)));
        v2.MapPost("/books/{bookId:guid}/files/{fileId:guid}/content", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, Guid fileId, CompleteContentRequest body, CancellationToken ct) =>
            Send(s.CompleteAsync(User(h, a), bookId, fileId, body, ct)));
        v2.MapGet("/books/{bookId:guid}/files/{fileId:guid}/content", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, Guid fileId, CancellationToken ct) =>
            SendBytes(h, s.ReadAsync(User(h, a), bookId, fileId, ct)));
        v2.MapPut("/books/{bookId:guid}/cover", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, CancellationToken ct) =>
            Send(s.PutCoverAsync(User(h, a), bookId, h.Request.ContentType, h.Request.ContentLength, h.Request.Body, ct)));
        v2.MapGet("/books/{bookId:guid}/cover", (HttpContext h, IAuthService a, LibraryContentService s, Guid bookId, CancellationToken ct) =>
            SendBytes(h, s.GetCoverAsync(User(h, a), bookId, ct)));
        v2.MapPut("/books/{bookId:guid}/files/{fileId:guid}/toc", (HttpContext h, IAuthService a, LibrarySyncService s, Guid bookId, Guid fileId, JsonElement body, CancellationToken ct) =>
            Send(s.SetTocAsync(User(h, a), bookId, fileId, body, ct)));
        // The file's TOC: the reader's (above) once written, else the server-extracted chapters (transitional). No chapter text (ADR-033 P4).
        v2.MapGet("/books/{bookId:guid}/files/{fileId:guid}/chapters", (HttpContext h, IAuthService a, ChapterReadService s, Guid bookId, Guid fileId, CancellationToken ct) =>
            Send(s.ListAsync(User(h, a), bookId, fileId, ct)));
        // ADR-043: one chapter's text for the assistant, read from the EPUB now and kept nowhere.
        v2.MapGet("/books/{bookId:guid}/chapters/{chapterKey}/text", (HttpContext h, IAuthService a, ChapterTextService s, Guid bookId, string chapterKey, bool? ahead, CancellationToken ct) =>
            Send(s.GetAsync(User(h, a), bookId, chapterKey, ahead ?? false, ct))).RequireRateLimiting("chapter-text");

        v2.MapGet("/reading/changes", (HttpContext h, IAuthService a, ReadingSyncService s, string? cursor, string? limit, CancellationToken ct) =>
            Send(s.ChangesAsync(User(h, a), cursor, limit, ct)));
        v2.MapGet("/books/{bookId:guid}/reading-state", (HttpContext h, IAuthService a, ReadingSyncService s, Guid bookId, CancellationToken ct) =>
            Send(s.GetAsync(User(h, a), bookId, ct)));
        v2.MapPut("/books/{bookId:guid}/reading-state", (HttpContext h, IAuthService a, ReadingSyncService s, Guid bookId, ReadingStateRequest body, CancellationToken ct) =>
            Send(s.WriteAsync(User(h, a), bookId, body, ct)));
        v2.MapPost("/books/{bookId:guid}/reading-state/reset", (HttpContext h, IAuthService a, ReadingSyncService s, Guid bookId, ResetReadingStateRequest body, CancellationToken ct) =>
            Send(s.ResetAsync(User(h, a), bookId, body, ct)));
        v2.MapPut("/reading/sessions/{clientSessionId:guid}", (HttpContext h, IAuthService a, ReadingSyncService s, Guid clientSessionId, ReadingSessionRequest body, CancellationToken ct) =>
            Send(s.SaveSessionAsync(User(h, a), clientSessionId, body, ct)));
        v2.MapGet("/stats", (HttpContext h, IAuthService a, ReadingSyncService s, string? period, string? tz, CancellationToken ct) =>
            Send(s.StatsAsync(User(h, a), period, tz, ct)));

        v2.MapGet("/annotations/changes", (HttpContext h, IAuthService a, AnnotationSyncService s, string? cursor, string? limit, CancellationToken ct) =>
            Send(s.ChangesAsync(User(h, a), cursor, limit, ct)));
        v2.MapPut("/annotations/{id:guid}", (HttpContext h, IAuthService a, AnnotationSyncService s, Guid id, AnnotationRequest body, CancellationToken ct) =>
            Send(s.SaveAsync(User(h, a), id, body, ct))).RequireRateLimiting("assistant-write");
        v2.MapDelete("/annotations/{id:guid}", (HttpContext h, IAuthService a, AnnotationSyncService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteAsync(User(h, a), id, ct)));

        v2.MapGet("/vocabulary/changes", (HttpContext h, IAuthService a, VocabularySyncService s, string? cursor, string? limit, CancellationToken ct) =>
            Send(s.ChangesAsync(User(h, a), cursor, limit, ct)));
        v2.MapGet("/vocabulary/due", (HttpContext h, IAuthService a, VocabularySyncService s, string? limit, CancellationToken ct) =>
            Send(s.DueAsync(User(h, a), limit, ct)));
        v2.MapPut("/vocabulary/words", (HttpContext h, IAuthService a, VocabularySyncService s, SaveVocabularyWordRequest body, CancellationToken ct) =>
            Send(s.SaveWordAsync(User(h, a), body, ct))).RequireRateLimiting("assistant-write");
        v2.MapGet("/vocabulary/words/{id:guid}", (HttpContext h, IAuthService a, VocabularySyncService s, Guid id, CancellationToken ct) =>
            Send(s.GetWordAsync(User(h, a), id, ct)));
        v2.MapPatch("/vocabulary/words/{id:guid}", (HttpContext h, IAuthService a, VocabularySyncService s, Guid id, PatchVocabularyWordRequest body, CancellationToken ct) =>
            Send(s.UpdateWordAsync(User(h, a), id, body, ct)));
        v2.MapDelete("/vocabulary/words/{id:guid}", (HttpContext h, IAuthService a, VocabularySyncService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteWordAsync(User(h, a), id, ct)));
        v2.MapPost("/vocabulary/words/{id:guid}/restore", (HttpContext h, IAuthService a, VocabularySyncService s, Guid id, RestoreVocabularyWordRequest body, CancellationToken ct) =>
            Send(s.RestoreWordAsync(User(h, a), id, body, ct))).RequireRateLimiting("assistant-write");
        v2.MapPost("/vocabulary/reviews", (HttpContext h, IAuthService a, VocabularySyncService s, VocabularyReviewRequest body, CancellationToken ct) =>
            Send(s.RecordReviewAsync(User(h, a), body, ct)));

        // ADR-040: the question cards of a book ("Flashcards").
        v2.MapGet("/books/{bookId:guid}/cards", (HttpContext h, IAuthService a, QuestionCardService s, Guid bookId, CancellationToken ct) =>
            Send(s.ListAsync(User(h, a), bookId, ct)));
        v2.MapPut("/books/{bookId:guid}/cards/{id:guid}", (HttpContext h, IAuthService a, QuestionCardService s, Guid bookId, Guid id, QuestionCardRequest body, CancellationToken ct) =>
            Send(s.SaveAsync(User(h, a), bookId, id, body, ct))).RequireRateLimiting("insights");
        // The assistant's cards: the route sets their source, as for the insights.
        v2.MapPost("/books/{bookId:guid}/cards", (HttpContext h, IAuthService a, QuestionCardService s, Guid bookId, AddQuestionCardsRequest body, CancellationToken ct) =>
            Send(s.AddFromAssistantAsync(User(h, a), bookId, body, ct))).RequireRateLimiting("insights");
        v2.MapDelete("/cards/{id:guid}", (HttpContext h, IAuthService a, QuestionCardService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteAsync(User(h, a), id, ct)));
        v2.MapPost("/cards/{id:guid}/reviews", (HttpContext h, IAuthService a, QuestionCardService s, Guid id, QuestionCardReviewRequest body, CancellationToken ct) =>
            Send(s.RecordReviewAsync(User(h, a), id, body, ct)));

        v2.MapPost("/books/{bookId:guid}/shares", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid bookId, ShareChapterRequest body, CancellationToken ct) =>
            Send(s.ShareAsync(User(h, a), bookId, body, ct)));
        v2.MapGet("/books/{bookId:guid}/shares", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid bookId, CancellationToken ct) =>
            Send(s.ListSharesAsync(User(h, a), bookId, ct)));
        v2.MapGet("/shares/{id:guid}", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid id, CancellationToken ct) =>
            Send(s.GetShareAsync(User(h, a), id, ct)));
        v2.MapDelete("/shares/{id:guid}", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteShareAsync(User(h, a), id, ct)));
        v2.MapPost("/books/{bookId:guid}/checkpoints", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid bookId, CheckpointRequest body, CancellationToken ct) =>
            Send(s.SaveCheckpointAsync(User(h, a), bookId, body, ct)));
        v2.MapGet("/books/{bookId:guid}/checkpoints", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid bookId, string? chapterKey, string? cursor, string? limit, CancellationToken ct) =>
            Send(s.ListCheckpointsAsync(User(h, a), bookId, chapterKey, cursor, limit, ct)));
        v2.MapDelete("/checkpoints/{id:guid}", (HttpContext h, IAuthService a, DiscussionSyncService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteCheckpointAsync(User(h, a), id, ct)));
        v2.MapGet("/books/{bookId:guid}/insights", (HttpContext h, IAuthService a, InsightSyncService s, Guid bookId, CancellationToken ct) =>
            Send(s.ListAsync(User(h, a), bookId, ct)));
        v2.MapPost("/books/{bookId:guid}/insights", (HttpContext h, IAuthService a, InsightSyncService s, Guid bookId, InsightRequest body, CancellationToken ct) =>
            Send(s.SaveAsync(User(h, a), bookId, body, BookInsight.FromAssistant, ct))).RequireRateLimiting("insights");
        // #1959: the reader's own note, one per chapter and one for the whole book; saving again edits it.
        v2.MapPost("/books/{bookId:guid}/notes", (HttpContext h, IAuthService a, InsightSyncService s, Guid bookId, InsightRequest body, CancellationToken ct) =>
            Send(s.SaveAsync(User(h, a), bookId, body, BookInsight.FromReader, ct))).RequireRateLimiting("insights");
        v2.MapDelete("/insights/{id:guid}", (HttpContext h, IAuthService a, InsightSyncService s, Guid id, CancellationToken ct) =>
            Send(s.DeleteAsync(User(h, a), id, ct)));
    }

    // PathGates and SyncGate resolved it already; GetUserId answers from the request's memo.
    private static Guid User(HttpContext http, IAuthService auth) => http.GetUserId(auth)!.Value;

    private static async Task<IResult> Send(Task<SyncResult> pending) => Write(await pending);

    internal static IResult Write(SyncResult result) =>
        result.Status == StatusCodes.Status204NoContent ? Results.NoContent() : Results.Json(result.Body, statusCode: result.Status);

    /// <summary>Stored bytes with range support; a failure as JSON.</summary>
    internal static async Task<IResult> SendBytes(HttpContext http, Task<SyncResult> pending)
    {
        var result = await pending;
        if (result.Body is not StoredBytes bytes) return Write(result);
        // A reader's file never runs as a page on this origin (a clip is HTML), as /storage serves them.
        UserStoragePolicy.ApplyStoredFileHeaders(http.Response.Headers);
        if (bytes.CacheControl is not null) http.Response.Headers.CacheControl = bytes.CacheControl;
        return Results.File(bytes.Path, bytes.ContentType,
            entityTag: bytes.ETag is null ? null : new EntityTagHeaderValue(bytes.ETag), enableRangeProcessing: true);
    }
}
