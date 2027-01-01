using System.Text.Json;
using TextStack.Ai.Mcp.Http;

namespace TextStack.Ai.Mcp.Tools;

/// <summary>
/// The assistant tags the reader's books (internal feedback #8) and puts a discussion into a highlight the reader has.
/// </summary>
public sealed partial class McpToolCatalog
{
    private const int MaxTagChanges = 50;
    private const int MaxTagsPerChange = 20;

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

    private const int MaxBookField = 500, MaxBookDescription = 4000, MinBookYear = -3000, MaxBookYear = 2100;

    private static readonly JsonElement UpdateMyBookSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "bookId": { "type": "string", "format": "uuid" },
            "title": { "type": "string", "minLength": 1, "maxLength": {{MaxBookField}} },
            "author": { "type": "string", "maxLength": {{MaxBookField}} },
            "description": { "type": "string", "maxLength": {{MaxBookDescription}} },
            "genre": { "type": "string", "maxLength": {{MaxBookField}} },
            "publishedYear": { "type": "integer", "minimum": {{MinBookYear}}, "maximum": {{MaxBookYear}} }
          },
          "required": ["bookId"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildUpdateMyBook(TextStackApiClient api) => new()
    {
        Name = "update_my_book",
        Title = "Edit my book's details",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("update_my_book"),
        InputSchema = UpdateMyBookSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "bookId", "title", "author", "description", "genre", "publishedYear")
                || !ArgReader.TryRequiredGuid(obj, "bookId", out var bookId, out err)
                || !ArgReader.TryOptionalString(obj, "title", MaxBookField, out var title, out err)
                || !ArgReader.TryOptionalString(obj, "author", MaxBookField, out var author, out err)
                || !ArgReader.TryOptionalString(obj, "description", MaxBookDescription, out var description, out err)
                || !ArgReader.TryOptionalString(obj, "genre", MaxBookField, out var genre, out err)
                || !ArgReader.TryOptionalInt(obj, "publishedYear", MinBookYear, MaxBookYear, out var year, out err))
                return Task.FromResult(Error(err));
            if (title is not null && string.IsNullOrWhiteSpace(title))
                return Task.FromResult(Error("'title' must not be blank."));
            if ((title ?? author ?? description ?? genre) is null && year is null)
                return Task.FromResult(Error("Pass at least one of title, author, description, genre, publishedYear."));

            return InvokeAsync("update_my_book", ct, async () =>
            {
                var updated = await api.UpdateBookAsync(bookId, title, author, description, genre, year, ct);
                if (updated is null) return Error($"update_my_book: no uploaded book found with id '{bookId}'");
                return Refused("update_my_book", updated, bookId) ?? Text(JsonSerializer.Serialize(updated.Value, WordResultJson));
            });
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
