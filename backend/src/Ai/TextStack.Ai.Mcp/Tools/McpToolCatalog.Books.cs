using System.Text.Json;
using ModelContextProtocol.Protocol;
using TextStack.Ai.Mcp.Http;

namespace TextStack.Ai.Mcp.Tools;

/// <summary>
/// The whole book for the assistant (internal feedback #7) and its tags (#8). The file goes as the reader uploaded it:
/// the server parses nothing and keeps no text (ADR-033); the assistant reads the file itself.
/// </summary>
public sealed partial class McpToolCatalog
{
    // ponytail: the whole file in one result, base64; over the cap the tool says so. A link or parts if real books
    // are bigger than what the clients take.
    internal const long MaxBookFileBytes = 20 * 1024 * 1024;

    private const int MaxTagChanges = 50;
    private const int MaxTagsPerChange = 20;

    private McpToolDescriptor BuildGetMyBookFile(TextStackApiClient api) => new()
    {
        Name = "get_my_book_file",
        Title = "Get the file of one of my books",
        ReadOnly = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("get_my_book_file"),
        InputSchema = GetMyBookSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("get_my_book_file", ct, async () =>
            {
                var file = await api.GetBookFileAsync(bookId, MaxBookFileBytes, ct);
                if (file is null)
                    return Error($"get_my_book_file: no uploaded book with a file found with id '{bookId}'");
                if (file.Bytes is null)
                    return Error($"get_my_book_file: the file is {file.ByteSize / (1024 * 1024)} MB, over the "
                        + $"{MaxBookFileBytes / (1024 * 1024)} MB limit. Ask the user to share a chapter from the TextStack reader.");

                return new CallToolResult
                {
                    Content =
                    [
                        new TextContentBlock
                        {
                            Text = JsonSerializer.Serialize(new
                            {
                                bookId,
                                fileName = file.OriginalName,
                                format = file.Format,
                                byteSize = file.ByteSize,
                                note = "The whole book file is attached. Read the chapter the user asks about. Do not "
                                    + "reveal what comes after the user's position (get_book_progress) unless they ask.",
                            }),
                        },
                        new EmbeddedResourceBlock
                        {
                            Resource = BlobResourceContents.FromBytes(file.Bytes, $"textstack://books/{bookId}/file", file.MediaType),
                        },
                    ],
                };
            });
        },
    };

    private static readonly JsonElement UpdateMyHighlightSchema = JsonDocument.Parse(
        """
        {
          "type": "object",
          "properties": {
            "bookId": { "type": "string", "format": "uuid" },
            "highlightId": { "type": "string", "format": "uuid" },
            "noteText": { "type": "string", "maxLength": 2000 },
            "color": { "type": "string", "enum": ["yellow", "green", "blue", "pink"] }
          },
          "required": ["bookId", "highlightId"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildUpdateMyHighlight(TextStackApiClient api) => new()
    {
        Name = "update_my_highlight",
        Title = "Change the note or color of my highlight",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("update_my_highlight"),
        InputSchema = UpdateMyHighlightSchema,
        Handler = (args, ct) =>
        {
            string? color = null;
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId", "highlightId", "noteText", "color")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err)
                || !ArgReader.TryRequiredGuid(obj, "highlightId", out var highlightId, out err)
                || !ArgReader.TryOptionalString(obj, "noteText", 2000, out var noteText, out err)
                || (obj.TryGetProperty("color", out var c) && c.ValueKind != JsonValueKind.Null && !TryReadColor(obj, out color, out err)))
                return Task.FromResult(Error(err));
            if (noteText is null && color is null)
                return Task.FromResult(Error("Pass noteText, color or both."));

            return InvokeAsync("update_my_highlight", ct, async () =>
            {
                var updated = await api.UpdateHighlightAsync(bookId, highlightId, noteText, color, ct);
                if (updated is null)
                    return Error($"update_my_highlight: no highlight '{highlightId}' in this book; ids come from list_my_book_highlights");
                if (Refused("update_my_highlight", updated, bookId) is { } refused) return refused;
                var h = updated.Value!;
                return Text(JsonSerializer.Serialize(new
                {
                    id = h.Id,
                    bookId,
                    chapterId = h.ChapterId,
                    color = h.Color,
                    selectedText = h.SelectedText,
                    noteText = h.NoteText,
                    updated = true,
                }));
            });
        },
    };

    private static readonly JsonElement TagMyBooksSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "changes": {
              "type": "array", "minItems": 1, "maxItems": {{MaxTagChanges}},
              "items": {
                "type": "object",
                "properties": {
                  "bookId": { "type": "string", "format": "uuid" },
                  "add": { "type": "array", "maxItems": {{MaxTagsPerChange}}, "items": { "type": "string", "minLength": 1, "maxLength": 100 } },
                  "remove": { "type": "array", "maxItems": {{MaxTagsPerChange}}, "items": { "type": "string", "minLength": 1, "maxLength": 100 } }
                },
                "required": ["bookId"],
                "additionalProperties": false
              }
            }
          },
          "required": ["changes"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildTagMyBooks(TextStackApiClient api) => new()
    {
        Name = "tag_my_books",
        Title = "Tag my books",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("tag_my_books"),
        InputSchema = TagMyBooksSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "changes")
                || !TryReadTagChanges(obj, out var changes, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("tag_my_books", ct, async () =>
                Text(JsonSerializer.Serialize(new { results = await api.ChangeTagsAsync(changes, ct) }, WordResultJson)));
        },
    };

    private static bool TryReadTagChanges(
        JsonElement obj, out List<(Guid BookId, string[] Add, string[] Remove)> changes, out string error)
    {
        changes = [];
        error = "";
        if (!obj.TryGetProperty("changes", out var list) || list.ValueKind != JsonValueKind.Array
            || list.GetArrayLength() is 0 or > MaxTagChanges)
        {
            error = $"'changes' must be an array of 1 to {MaxTagChanges} items.";
            return false;
        }
        foreach (var item in list.EnumerateArray())
        {
            if (!ArgReader.TryObject(item, out var change, out error, "bookId", "add", "remove")
                || !ArgReader.TryRequiredGuid(change, "bookId", out var bookId, out error)
                || !ArgReader.TryOptionalStringArray(change, "add", MaxTagsPerChange, out var add, out error)
                || !ArgReader.TryOptionalStringArray(change, "remove", MaxTagsPerChange, out var remove, out error))
                return false;
            if (add.Concat(remove).FirstOrDefault(t => t.Length > 100) is { } tooLong)
            {
                error = $"tag '{tooLong[..20]}…' must be at most 100 characters.";
                return false;
            }
            changes.Add((bookId, add.Select(t => t.Trim()).ToArray(), remove.Select(t => t.Trim()).ToArray()));
        }
        return true;
    }
}
