using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;

namespace TextStack.IntegrationTests.Sync;

/// <summary>
/// Who may use the friends and grants routes, and who may read whose book, over HTTP (#1758, #1763). Each test makes
/// its own accounts: the daily limits (10 requests, 30 grants) are per user, so the tests need no raised limit.
/// </summary>
public class FriendsEndpointTests(SyncApiFixture v2) : IClassFixture<SyncApiFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private sealed record Reader(SyncSession Session, Guid Id);

    private async Task<Reader> NewReaderAsync()
    {
        var (session, response) = await v2.SignInAsync("/auth/test-login", new { email = $"friends-{Guid.NewGuid():N}@textstack.test" });
        return new Reader(session, response.Body.GetProperty("user").GetProperty("id").GetGuid());
    }

    private Task<SyncResponse> GetAsync(Reader who, string path) => v2.SendAsync(who.Session, HttpMethod.Get, path);

    private async Task ShowOnCardsAsync(Reader who, bool on = true) => Assert.Equal(HttpStatusCode.NoContent,
        (await v2.SendAsync(who.Session, HttpMethod.Put, "/me/v2/friends/discoverable", new { discoverable = on })).Status);

    private Task<SyncResponse> AskAsync(Reader from, Reader to, Guid id, string? bookTitle = null) =>
        v2.SendAsync(from.Session, HttpMethod.Put, $"/me/v2/friend-requests/{id}", new { toUserId = to.Id, bookTitle });

    private Task<SyncResponse> DecideAsync(Reader who, Guid id, string decision) =>
        v2.SendAsync(who.Session, HttpMethod.Post, $"/me/v2/friend-requests/{id}/decide", new { decision });

    private async Task BefriendAsync(Reader from, Reader to)
    {
        await ShowOnCardsAsync(to);
        var id = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created, (await AskAsync(from, to, id)).Status);
        Assert.Equal("accepted", (await DecideAsync(to, id, "friends")).Body.GetProperty("status").GetString());
    }

    /// <summary>A book of the reader with its bytes on the server.</summary>
    private async Task<(Guid Book, Guid File, string Title)> StoredBookAsync(Reader owner)
    {
        var (book, file, title) = (Guid.NewGuid(), Guid.NewGuid(), $"Dune {Guid.NewGuid():N}");
        var bytes = SyncApiFixture.Epub("One", "Two");
        var created = await v2.SendAsync(owner.Session, HttpMethod.Put, $"/me/v2/books/{book}", new
        {
            title,
            file = new { id = file, sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes)), byteSize = bytes.Length, originalName = "book.epub", format = "epub" },
        });
        Assert.Equal(HttpStatusCode.Created, created.Status);
        Assert.Equal(HttpStatusCode.OK, (await v2.UploadAsync(owner.Session, book, file, bytes)).Status);
        return (book, file, title);
    }

    private static string Grant(Guid book, Reader friend) => $"/me/v2/books/{book}/grants/{friend.Id}";

    private static List<JsonElement> Items(SyncResponse response)
    {
        Assert.Equal(HttpStatusCode.OK, response.Status);
        return [.. response.Body.GetProperty("items").EnumerateArray()];
    }

    /// <summary>The live books in the reader's library.</summary>
    private async Task<List<JsonElement>> LibraryAsync(Reader who) =>
        [.. Items(await GetAsync(who, "/me/v2/library/changes")).Where(b => b.GetProperty("removedAt").ValueKind == JsonValueKind.Null)];

    private async Task<HttpStatusCode> ContentAsync(Reader who, Guid book, Guid file)
    {
        using var response = await v2.SendRawAsync(who.Session, HttpMethod.Get, $"/me/v2/books/{book}/files/{file}/content");
        return response.StatusCode;
    }

    private async Task<JsonElement> OnCardAsync(Reader caller, string title, Reader reader) =>
        Items(await GetAsync(caller, $"/me/v2/catalog/readers?title={title}")).Single(r => r.GetProperty("userId").GetGuid() == reader.Id);

    // Every route of FriendsEndpoints, and the suggestions of other readers' books. A new route comes here too.
    private static readonly (HttpMethod Method, string Path, object? Body)[] Routes =
    [
        (HttpMethod.Get, "/me/v2/friends", null),
        (HttpMethod.Put, "/me/v2/friends/discoverable", new { discoverable = true }),
        (HttpMethod.Delete, $"/me/v2/friends/{Guid.NewGuid()}", null),
        (HttpMethod.Put, $"/me/v2/friends/{Guid.NewGuid()}/block", null),
        (HttpMethod.Delete, $"/me/v2/friends/{Guid.NewGuid()}/block", null),
        (HttpMethod.Post, "/me/v2/reports", new { userId = Guid.NewGuid(), reason = "other" }),
        (HttpMethod.Put, "/me/v2/friends/invite", null),
        (HttpMethod.Delete, "/me/v2/friends/invite", null),
        (HttpMethod.Put, "/me/v2/messages/read", new { through = 1 }),
        (HttpMethod.Get, "/me/v2/catalog/works/OL893415W/readers?title=Dune", null),
        (HttpMethod.Get, "/me/v2/catalog/readers?title=Dune", null),
        (HttpMethod.Post, "/me/v2/catalog/readers/counts", new { works = Array.Empty<object>() }),
        (HttpMethod.Put, $"/me/v2/friend-requests/{Guid.NewGuid()}", new { toUserId = Guid.NewGuid() }),
        (HttpMethod.Post, $"/me/v2/friend-requests/{Guid.NewGuid()}/decide", new { decision = "friends" }),
        (HttpMethod.Put, "/me/v2/push-token", new { token = "t", refreshToken = "r" }),
        (HttpMethod.Get, $"/me/v2/books/{Guid.NewGuid()}/grants", null),
        (HttpMethod.Put, $"/me/v2/books/{Guid.NewGuid()}/grants/{Guid.NewGuid()}", null),
        (HttpMethod.Delete, $"/me/v2/books/{Guid.NewGuid()}/grants/{Guid.NewGuid()}", null),
        (HttpMethod.Get, $"/me/v2/books/{Guid.NewGuid()}/shared-materials", null),
        (HttpMethod.Get, $"/me/v2/books/{Guid.NewGuid()}/companions", null),
        (HttpMethod.Get, $"/me/v2/books/{Guid.NewGuid()}/link", null),
        (HttpMethod.Put, $"/me/v2/books/{Guid.NewGuid()}/publication", null),
        (HttpMethod.Delete, $"/me/v2/books/{Guid.NewGuid()}/publication", null),
    ];

    [Fact]
    public async Task EveryRoute_AssistantKey_403InsufficientScopeAndNothingChanges()
    {
        v2.Require();
        var reader = await NewReaderAsync();
        var created = await v2.SendAsync(reader.Session, HttpMethod.Post, "/me/mcp/keys", new { name = "Friends probe" });
        Assert.SkipWhen(created.Status == HttpStatusCode.TooManyRequests, "mcp-keys rate limit hit (MCP_KEYS_PERMIT_LIMIT)");
        var key = created.Body.GetProperty("key").GetString();

        async Task<(HttpStatusCode Status, string Text)> WithKeyAsync(HttpMethod method, string path, object? body)
        {
            using var response = await v2.SendRawAsync(reader.Session, method, path, body is null ? null : JsonContent.Create(body), r =>
            {
                r.Headers.Remove("Cookie");
                r.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            });
            return (response.StatusCode, await response.Content.ReadAsStringAsync(Ct));
        }

        foreach (var (method, path, body) in Routes.Append((HttpMethod.Get, "/me/v2/catalog/suggest/readers?q=dune", null)))
        {
            var (status, text) = await WithKeyAsync(method, path, body);
            Assert.True(status == HttpStatusCode.Forbidden && text.Contains("insufficient_scope"), $"{method} {path} → {(int)status} {text}");
        }

        Assert.False((await GetAsync(reader, "/me/v2/friends")).Body.GetProperty("discoverable").GetBoolean());
        // The library is what the key is for.
        Assert.Equal(HttpStatusCode.OK, (await WithKeyAsync(HttpMethod.Get, "/me/v2/library/changes", null)).Status);
    }

    [Fact]
    public async Task EveryRoute_GuestAndNoSession_403AccountRequiredAnd401()
    {
        v2.Require();
        var guest = await v2.NewGuestAsync();
        foreach (var (method, path, body) in Routes)
        {
            var asGuest = await v2.SendAsync(guest, method, path, body);
            Assert.True(asGuest is { Status: HttpStatusCode.Forbidden, Code: "account_required" }, $"guest {method} {path} → {(int)asGuest.Status} {asGuest.Code}");

            using var anonymous = await v2.SendRawAsync(guest, method, path, body is null ? null : JsonContent.Create(body), r => r.Headers.Remove("Cookie"));
            Assert.True(anonymous.StatusCode == HttpStatusCode.Unauthorized, $"no session {method} {path} → {(int)anonymous.StatusCode}");
        }
    }

    [Fact]
    public async Task FriendRequest_OnlyTheReceiverDecides_AndAnAcceptMakesBothFriendsButSharesNoBook()
    {
        v2.Require();
        var (anya, vasyl, mallory) = (await NewReaderAsync(), await NewReaderAsync(), await NewReaderAsync());
        await StoredBookAsync(vasyl);
        var id = Guid.NewGuid();

        // A reader who does not show on book cards gets no request from a stranger.
        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync(anya, vasyl, id)).Status);
        await ShowOnCardsAsync(vasyl);
        Assert.Equal(HttpStatusCode.Created, (await AskAsync(anya, vasyl, id)).Status);

        Assert.Equal(HttpStatusCode.NotFound, (await DecideAsync(mallory, id, "friends")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await DecideAsync(anya, id, "friends")).Status);
        Assert.Empty((await GetAsync(anya, "/me/v2/friends")).Body.GetProperty("friends").EnumerateArray());

        var accepted = await DecideAsync(vasyl, id, "friends");

        Assert.Equal(("accepted", JsonValueKind.Null), (accepted.Body.GetProperty("status").GetString(), accepted.Body.GetProperty("share").ValueKind));
        foreach (var (who, friend) in new[] { (anya, vasyl), (vasyl, anya) })
            Assert.Equal(friend.Id, Assert.Single((await GetAsync(who, "/me/v2/friends")).Body.GetProperty("friends").EnumerateArray()).GetProperty("userId").GetGuid());
        Assert.Empty(await LibraryAsync(anya));
    }

    [Fact]
    public async Task FriendRequest_Declined_NoFriendsAndNoBook()
    {
        v2.Require();
        var (anya, vasyl, id) = (await NewReaderAsync(), await NewReaderAsync(), Guid.NewGuid());
        var (_, _, title) = await StoredBookAsync(vasyl);
        await ShowOnCardsAsync(vasyl);
        await AskAsync(anya, vasyl, id, title);

        Assert.Equal("cancelled", (await DecideAsync(vasyl, id, "cancel")).Body.GetProperty("status").GetString());

        Assert.Empty((await GetAsync(anya, "/me/v2/friends")).Body.GetProperty("friends").EnumerateArray());
        Assert.Empty(await LibraryAsync(anya));
    }

    [Fact]
    public async Task FriendRequest_ThatNamesABook_AcceptSharesThatBookOnly()
    {
        v2.Require();
        var (anya, vasyl, id) = (await NewReaderAsync(), await NewReaderAsync(), Guid.NewGuid());
        var (_, _, title) = await StoredBookAsync(vasyl);
        await StoredBookAsync(vasyl);
        await ShowOnCardsAsync(vasyl);
        await AskAsync(anya, vasyl, id, title);

        Assert.Equal("shared", (await DecideAsync(vasyl, id, "friends")).Body.GetProperty("share").GetString());

        Assert.Equal(title, Assert.Single(await LibraryAsync(anya)).GetProperty("title").GetString());
    }

    // Owner decision 2026-12-30: a friend follows the switch "Show me on book cards" as any other reader.
    [Fact]
    public async Task FriendWhoTurnsOffBookCards_NoRouteTellsTheirTitles_AndASharedBookStaysShared()
    {
        v2.Require();
        var (anya, vasyl) = (await NewReaderAsync(), await NewReaderAsync());
        var (_, _, title) = await StoredBookAsync(vasyl);
        var (shared, _, _) = await StoredBookAsync(vasyl);
        await BefriendAsync(anya, vasyl);
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(shared, anya))).Status);

        async Task<(int Search, int Card, int Count)> SeenAsync() => (
            Items(await GetAsync(anya, $"/me/v2/catalog/suggest/readers?q={title}")).Count,
            Items(await GetAsync(anya, $"/me/v2/catalog/readers?title={title}")).Count,
            Items(await v2.SendAsync(anya.Session, HttpMethod.Post, "/me/v2/catalog/readers/counts",
                new { works = new[] { new { workKey = "OL893415W", title } } })).Single().GetProperty("readers").GetInt32());
        Assert.Equal((1, 1, 1), await SeenAsync());

        await ShowOnCardsAsync(vasyl, on: false);

        Assert.Equal((0, 0, 0), await SeenAsync());
        var ask = await v2.SendAsync(anya.Session, HttpMethod.Put, $"/me/v2/friend-requests/{Guid.NewGuid()}", new { toUserId = vasyl.Id, bookTitle = title, ask = true });
        Assert.Equal((HttpStatusCode.Conflict, "already_friends"), (ask.Status, ask.Code));
        var copy = Assert.Single(await LibraryAsync(anya)).GetProperty("id").GetGuid();
        Assert.Equal(vasyl.Id, Assert.Single(Items(await GetAsync(anya, $"/me/v2/books/{copy}/companions"))).GetProperty("userId").GetGuid());
    }

    [Fact]
    public async Task RemoveFriend_ByTheOneWhoReads_BooksGoOnBothSidesAndOtherFriendsStay()
    {
        v2.Require();
        var (anya, vasyl, olga) = (await NewReaderAsync(), await NewReaderAsync(), await NewReaderAsync());
        var (book, file, _) = await StoredBookAsync(vasyl);
        var (anyas, _, _) = await StoredBookAsync(anya);
        await BefriendAsync(anya, vasyl);
        await BefriendAsync(olga, vasyl);
        foreach (var friend in new[] { anya, olga })
            Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, friend))).Status);
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(anya.Session, HttpMethod.Put, Grant(anyas, vasyl))).Status);
        var copy = (await LibraryAsync(anya)).Single(b => b.GetProperty("id").GetGuid() != anyas);
        var (copyId, copyFile) = (copy.GetProperty("id").GetGuid(), copy.GetProperty("currentFile").GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));

        foreach (var _ in new[] { 1, 2 }) // idempotent
            Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(anya.Session, HttpMethod.Delete, $"/me/v2/friends/{vasyl.Id}")).Status);

        Assert.Empty((await GetAsync(anya, "/me/v2/friends")).Body.GetProperty("friends").EnumerateArray());
        Assert.Equal(olga.Id, Assert.Single((await GetAsync(vasyl, "/me/v2/friends")).Body.GetProperty("friends").EnumerateArray()).GetProperty("userId").GetGuid());
        // Each keeps the own book only; the granted file is closed.
        Assert.Equal(anyas, Assert.Single(await LibraryAsync(anya)).GetProperty("id").GetGuid());
        Assert.Equal(book, Assert.Single(await LibraryAsync(vasyl)).GetProperty("id").GetGuid());
        Assert.NotEqual(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));
        Assert.Equal(HttpStatusCode.OK, await ContentAsync(vasyl, book, file));
        Assert.Single(await LibraryAsync(olga));
        // No new grant without a new friendship; and a new request is possible at once.
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya))).Status);
        Assert.Equal(HttpStatusCode.Created, (await AskAsync(anya, vasyl, Guid.NewGuid())).Status);
    }

    [Fact]
    public async Task Block_AFriendWhoReads_TheBookGoes_AndNoRequestPasses_UntilTheUnblock()
    {
        v2.Require();
        var (anya, vasyl) = (await NewReaderAsync(), await NewReaderAsync());
        var (book, _, title) = await StoredBookAsync(vasyl);
        await BefriendAsync(anya, vasyl);
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya))).Status);
        var copy = Assert.Single(await LibraryAsync(anya));
        var (copyId, copyFile) = (copy.GetProperty("id").GetGuid(), copy.GetProperty("currentFile").GetProperty("id").GetGuid());

        Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, $"/me/v2/friends/{anya.Id}/block")).Status);

        Assert.Empty(await LibraryAsync(anya));
        Assert.NotEqual(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));
        Assert.Empty(Items(await GetAsync(anya, $"/me/v2/catalog/readers?title={title}")));
        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync(anya, vasyl, Guid.NewGuid())).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya))).Status);
        Assert.Equal(anya.Id, Assert.Single((await GetAsync(vasyl, "/me/v2/friends")).Body.GetProperty("blocked").EnumerateArray()).GetProperty("userId").GetGuid());
        Assert.Empty((await GetAsync(anya, "/me/v2/friends")).Body.GetProperty("blocked").EnumerateArray());

        Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(vasyl.Session, HttpMethod.Delete, $"/me/v2/friends/{anya.Id}/block")).Status);
        Assert.Empty(await LibraryAsync(anya)); // the book does not come back by itself
        Assert.Equal(HttpStatusCode.Created, (await AskAsync(anya, vasyl, Guid.NewGuid())).Status);
    }

    [Fact]
    public async Task Grant_OnlyTheOwnerToAFriend_AndTheFriendCannotGiveTheBookOn()
    {
        v2.Require();
        var (anya, vasyl, mallory) = (await NewReaderAsync(), await NewReaderAsync(), await NewReaderAsync());
        var (book, file, _) = await StoredBookAsync(vasyl);
        await BefriendAsync(anya, vasyl);
        await BefriendAsync(mallory, anya);

        // Not a friend of the owner; and not the owner.
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, mallory))).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(anya.Session, HttpMethod.Put, Grant(book, mallory))).Status);
        foreach (var path in new[] { "grants", "companions" })
            Assert.Equal(HttpStatusCode.NotFound, (await GetAsync(anya, $"/me/v2/books/{book}/{path}")).Status);
        // Friendship alone opens no file.
        Assert.Equal(HttpStatusCode.NotFound, await ContentAsync(anya, book, file));

        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya))).Status);

        var copy = Assert.Single(await LibraryAsync(anya)).GetProperty("id").GetGuid();
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(anya.Session, HttpMethod.Put, Grant(copy, mallory))).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await GetAsync(anya, $"/me/v2/books/{copy}/grants")).Status);
        Assert.Empty(await LibraryAsync(mallory));
    }

    [Fact]
    public async Task Grant_ThenRevoke_TheFriendReadsTheFileAndBothSeeProgress_UntilTheRevoke()
    {
        v2.Require();
        var (anya, vasyl, olga) = (await NewReaderAsync(), await NewReaderAsync(), await NewReaderAsync());
        var (book, file, title) = await StoredBookAsync(vasyl);
        await BefriendAsync(anya, vasyl);
        await BefriendAsync(olga, vasyl);
        await v2.WriteStateAsync(vasyl.Session, book, SyncApiFixture.State(file, null, step: 4));

        // Friends, and the book is not shared: the card shows Vasyl, not his progress.
        Assert.Equal(JsonValueKind.Null, (await OnCardAsync(anya, title, vasyl)).GetProperty("fraction").ValueKind);

        foreach (var friend in new[] { anya, olga })
            Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, friend))).Status);

        var copy = Assert.Single(await LibraryAsync(anya));
        var (copyId, copyFile) = (copy.GetProperty("id").GetGuid(), copy.GetProperty("currentFile").GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));
        Assert.Equal(0.4m, (await OnCardAsync(anya, title, vasyl)).GetProperty("fraction").GetDecimal());
        // Anya sees the owner, never his other friend; and the place only, not when he read.
        var companion = Assert.Single(Items(await GetAsync(anya, $"/me/v2/books/{copyId}/companions")));
        Assert.Equal((vasyl.Id, 0.4m), (companion.GetProperty("userId").GetGuid(), companion.GetProperty("fraction").GetDecimal()));
        Assert.False(companion.TryGetProperty("updatedAt", out _));

        // Only the owner revokes; the friend's call changes nothing.
        await v2.SendAsync(anya.Session, HttpMethod.Delete, Grant(book, olga));
        Assert.Single(await LibraryAsync(olga));
        Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(vasyl.Session, HttpMethod.Delete, Grant(book, anya))).Status);

        Assert.Empty(await LibraryAsync(anya));
        Assert.NotEqual(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));
        Assert.Equal(JsonValueKind.Null, (await OnCardAsync(anya, title, vasyl)).GetProperty("fraction").ValueKind);
        Assert.Empty(Items(await GetAsync(anya, $"/me/v2/books/{copyId}/companions")));
        Assert.Single(await LibraryAsync(olga));

        // Shared again: the same book comes back, and its file opens.
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya))).Status);
        Assert.Equal(copyId, Assert.Single(await LibraryAsync(anya)).GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.OK, await ContentAsync(anya, copyId, copyFile));
    }

    // "Read together" (ADR-036).
    [Fact]
    public async Task SharedMaterials_OnlyInTheModeTogether_AndOnlyTheListedFields()
    {
        v2.Require();
        var (anya, vasyl) = (await NewReaderAsync(), await NewReaderAsync());
        var (book, _, _) = await StoredBookAsync(vasyl);
        await BefriendAsync(anya, vasyl);
        var annotation = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, $"/me/v2/annotations/{annotation}",
            new { bookId = book, selectedText = "Fear is the mind-killer", noteText = "Read it again" })).Status);

        Assert.Equal(HttpStatusCode.BadRequest, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya), new { mode = "everything" })).Status);
        Assert.Empty(await LibraryAsync(anya));

        // No body, as an older app sends it: the book only.
        var granted = await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya));
        Assert.Equal((HttpStatusCode.Created, "book"), (granted.Status, granted.Body.GetProperty("mode").GetString()));
        var materials = $"/me/v2/books/{Assert.Single(await LibraryAsync(anya)).GetProperty("id").GetGuid()}/shared-materials";
        Assert.Equal(HttpStatusCode.NotFound, (await GetAsync(anya, materials)).Status);

        Assert.Equal(HttpStatusCode.OK, (await v2.SendAsync(vasyl.Session, HttpMethod.Put, Grant(book, anya), new { mode = "together" })).Status);
        using (var response = await v2.SendRawAsync(anya.Session, HttpMethod.Get, materials))
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl!.NoStore);
            var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
            Assert.Equal(["highlights", "notes", "flashcards"], body.EnumerateObject().Select(p => p.Name));
            var highlight = Assert.Single(body.GetProperty("highlights").EnumerateArray());
            Assert.Equal(annotation, highlight.GetProperty("id").GetGuid());
            Assert.Equal(["id", "selectedText", "noteText", "color", "cfi", "createdAt"], highlight.EnumerateObject().Select(p => p.Name));
        }
        Assert.Equal(HttpStatusCode.NotFound, (await GetAsync(vasyl, materials)).Status);

        Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(vasyl.Session, HttpMethod.Delete, Grant(book, anya))).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await GetAsync(anya, materials)).Status);
    }

    [Fact]
    public async Task Invite_AVisitorSeesTheNameAndThePhotoOnly_AndARequestWithTheCodeReachesAHiddenReader()
    {
        v2.Require();
        var (vasyl, anya) = (await NewReaderAsync(), await NewReaderAsync());
        var invite = await v2.SendAsync(vasyl.Session, HttpMethod.Put, "/me/v2/friends/invite");
        Assert.Equal(HttpStatusCode.OK, invite.Status);
        var code = invite.Body.GetProperty("code").GetGuid();

        async Task<HttpResponseMessage> Visit(object value) =>
            await v2.SendRawAsync(v2.Alice, HttpMethod.Get, $"/invite?code={value}", configure: r => r.Headers.Remove("Cookie"));

        using var seen = await Visit(code);
        Assert.Equal(HttpStatusCode.OK, seen.StatusCode);
        Assert.Equal("noindex", Assert.Single(seen.Headers.GetValues("X-Robots-Tag")));
        Assert.True(seen.Headers.CacheControl!.NoStore);
        var body = JsonDocument.Parse(await seen.Content.ReadAsStringAsync(Ct)).RootElement;
        // The whole of what a link shows. A new field here is a decision (ADR-036), not a detail.
        Assert.Equal(["avatarUrl", "name", "userId"], body.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        using (var unknown = await Visit(Guid.NewGuid())) Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync(anya, vasyl, Guid.NewGuid())).Status);
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(anya.Session, HttpMethod.Put, $"/me/v2/friend-requests/{Guid.NewGuid()}",
            new { toUserId = vasyl.Id, inviteCode = code })).Status);

        Assert.Equal(HttpStatusCode.NoContent, (await v2.SendAsync(vasyl.Session, HttpMethod.Delete, "/me/v2/friends/invite")).Status);
        using var off = await Visit(code);
        Assert.Equal(HttpStatusCode.NotFound, off.StatusCode);
    }
}
