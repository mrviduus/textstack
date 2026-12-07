using System.Text.Json;
using Contracts.Catalog;
using TextStack.Ai.Mcp.Http;

namespace TextStack.Ai.Mcp.Tools;

/// <summary>
/// The Open Library search and the reader's "Want to read" list (#1752). The schemas repeat the server's caps
/// (<c>OpenLibraryCatalog.MaxQuery</c>, <c>WishlistService.MaxTitle</c>, <c>WorkKeyPattern</c>); the server re-checks.
/// </summary>
public sealed partial class McpToolCatalog
{
    private const int MaxCatalogQuery = 200;
    private const int MaxWishlistTitle = 500;

    private static readonly JsonElement FindBookSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "query": { "type": "string", "minLength": 1, "maxLength": {{MaxCatalogQuery}} }
          },
          "required": ["query"],
          "additionalProperties": false
        }
        """).RootElement;

    private McpToolDescriptor BuildFindBook(TextStackApiClient api) => new()
    {
        Name = "find_book",
        Title = "Find a book",
        ReadOnly = true,
        OpenWorld = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("find_book"),
        InputSchema = FindBookSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "query")
                || !ArgReader.TryRequiredString(obj, "query", 1, MaxCatalogQuery, out var query, out err))
                return Task.FromResult(Error(err));
            if (string.IsNullOrWhiteSpace(query)) return Task.FromResult(Error("'query' must not be blank."));

            return InvokeAsync("find_book", ct, async () =>
            {
                var found = await api.FindBookAsync(query.Trim(), ct);
                return Refused("find_book", found) ?? Text(JsonSerializer.Serialize(found.Value, UnescapedJson));
            });
        },
    };

    private static readonly JsonElement AddToWantToReadSchema = JsonDocument.Parse(
        $$"""
        {
          "type": "object",
          "properties": {
            "workKey": { "type": "string", "pattern": "^OL[0-9]{1,12}W$" },
            "title": { "type": "string", "minLength": 1, "maxLength": {{MaxWishlistTitle}} },
            "author": { "type": "string", "maxLength": {{MaxWishlistTitle}} },
            "coverId": { "type": "integer", "minimum": 1 }
          },
          "required": ["workKey", "title"],
          "additionalProperties": false
        }
        """).RootElement;

    /// <summary>Not destructive: it only adds. Idempotent: the id comes from the work key, and the server keeps one item per work.</summary>
    private McpToolDescriptor BuildAddToWantToRead(TextStackApiClient api) => new()
    {
        Name = "add_to_want_to_read",
        Title = "Add a book to Want to read",
        ReadOnly = false,
        Idempotent = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("add_to_want_to_read"),
        InputSchema = AddToWantToReadSchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "workKey", "title", "author", "coverId")
                || !ArgReader.TryRequiredString(obj, "workKey", 4, 15, out var workKey, out err)
                || !ArgReader.TryRequiredString(obj, "title", 1, MaxWishlistTitle, out var title, out err)
                || !ArgReader.TryOptionalString(obj, "author", MaxWishlistTitle, out var author, out err)
                || !ArgReader.TryOptionalInt(obj, "coverId", 1, int.MaxValue, out var coverId, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("add_to_want_to_read", ct, async () =>
            {
                var added = await api.AddToWantToReadAsync(new WishlistItemRequest(workKey, title, author, coverId), ct);
                return Refused("add_to_want_to_read", added) ?? Text(JsonSerializer.Serialize(added.Value, UnescapedJson));
            });
        },
    };

    private McpToolDescriptor BuildListWantToRead(TextStackApiClient api) => new()
    {
        Name = "list_want_to_read",
        Title = "List my Want to read books",
        ReadOnly = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("list_want_to_read"),
        InputSchema = GetMyReadingSchema, // no arguments
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out _, out var err))
                return Task.FromResult(Error(err));

            return InvokeAsync("list_want_to_read", ct, async () =>
            {
                var listed = await api.ListWantToReadAsync(ct);
                return Refused("list_want_to_read", listed) ?? Text(JsonSerializer.Serialize(listed.Value, UnescapedJson));
            });
        },
    };

    /// <summary>As the other deletes: an id not on the list answers <c>removed: false</c>, so a retry after a lost response does not fail.</summary>
    private McpToolDescriptor BuildRemoveFromWantToRead(TextStackApiClient api) => new()
    {
        Name = "remove_from_want_to_read",
        Title = "Remove a book from Want to read",
        ReadOnly = false,
        Destructive = true,
        Idempotent = true,
        Description = global::Contracts.Mcp.McpManifestCatalog.Describe("remove_from_want_to_read"),
        InputSchema = IdOnlySchema,
        Handler = (args, ct) =>
        {
            if (!ArgReader.TryObject(args, out var obj, out var err, "id")
                || !ArgReader.TryRequiredGuid(obj, "id", out var id, out err))
                return Task.FromResult(Error(err));

            return InvokeAsync("remove_from_want_to_read", ct, async () =>
            {
                var result = await api.RemoveFromWantToReadAsync(id, ct);
                if (result.Code == "not_found")
                    return Text(JsonSerializer.Serialize(new { id, removed = false, note = "No book with this id is on the Want to read list. list_want_to_read gives the ids." }));
                return Refused("remove_from_want_to_read", result) ?? Text(JsonSerializer.Serialize(new { id, removed = true }));
            });
        },
    };
}
