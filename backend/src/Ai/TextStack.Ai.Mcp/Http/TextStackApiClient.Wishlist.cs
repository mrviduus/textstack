using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Contracts.Catalog;

namespace TextStack.Ai.Mcp.Http;

/// <summary>
/// The Open Library search and the reader's "Want to read" list (#1752), on the V2 sync API.
/// </summary>
public sealed partial class TextStackApiClient
{
    /// <summary><c>GET /me/v2/catalog/search?q=</c>: Open Library works. A 502 <c>catalog_unavailable</c> is a refusal with its message.</summary>
    public Task<ApiResult<JsonElement>> FindBookAsync(string query, CancellationToken ct) =>
        SendAsync<object>(HttpMethod.Get, $"/me/v2/catalog/search?q={Uri.EscapeDataString(query)}", null, ct);

    /// <summary><c>GET /me/v2/wishlist</c>: the reader's list, newest first.</summary>
    public Task<ApiResult<JsonElement>> ListWantToReadAsync(CancellationToken ct) =>
        SendAsync<object>(HttpMethod.Get, "/me/v2/wishlist", null, ct);

    /// <summary>
    /// <c>PUT /me/v2/wishlist/{id}</c> under an id from the work key, so a retry sends the same PUT. The server
    /// keeps one item per work: 201 = added now, 200 = the work was already on the list (its own item answers).
    /// </summary>
    public async Task<ApiResult<JsonElement>> AddToWantToReadAsync(WishlistItemRequest item, CancellationToken ct)
    {
        var result = await SendAsync(HttpMethod.Put, $"/me/v2/wishlist/{WishlistId(item.WorkKey!)}", item, ct);
        if (result.Error is not null) return result;
        var outcome = result.Status == HttpStatusCode.Created ? "added" : "already_on_list";
        return result with { Value = JsonSerializer.SerializeToElement(new { outcome, item = result.Value }) };
    }

    /// <summary><c>DELETE /me/v2/wishlist/{id}</c>: 204, or 404 <c>not_found</c>.</summary>
    public Task<ApiResult<JsonElement>> RemoveFromWantToReadAsync(Guid id, CancellationToken ct) =>
        SendAsync<object>(HttpMethod.Delete, $"/me/v2/wishlist/{id}", null, ct);

    // Ids are unique per reader only, and the server finds a work by its key before the id: one id per work is enough.
    private static Guid WishlistId(string workKey) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes($"wishlist\n{workKey}")).AsSpan(0, 16));
}
