using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace TextStack.IntegrationTests.Sync;

/// <summary>
/// What a visitor with no account sees of a reader (ADR-041), over HTTP. Who may publish (no guest, no assistant) is in
/// <see cref="FriendsEndpointTests"/>, with the other routes of that group.
/// </summary>
public class PublicProfileEndpointTests(SyncApiFixture v2) : IClassFixture<SyncApiFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly byte[] Png = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    private async Task<(SyncSession Session, Guid Id, string Email)> NewReaderAsync()
    {
        var email = $"profile-{Guid.NewGuid():N}@textstack.test";
        var (session, response) = await v2.SignInAsync("/auth/test-login", new { email });
        return (session, response.Body.GetProperty("user").GetProperty("id").GetGuid(), email);
    }

    /// <summary>A visitor: no cookie.</summary>
    private Task<HttpResponseMessage> VisitAsync(string path) =>
        v2.SendRawAsync(v2.Alice, HttpMethod.Get, path, configure: r => r.Headers.Remove("Cookie"));

    private async Task<(HttpStatusCode Status, string Text)> TextAsync(string path)
    {
        using var response = await VisitAsync(path);
        return (response.StatusCode, await response.Content.ReadAsStringAsync(Ct));
    }

    private Task<SyncResponse> PublishAsync(SyncSession who, Guid book, bool on = true) =>
        v2.SendAsync(who, on ? HttpMethod.Put : HttpMethod.Delete, $"/me/v2/books/{book}/publication");

    private static string[] Names(JsonElement e) => [.. e.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal)];

    [Fact]
    public async Task Profile_OnePublishedBookOfTwo_AVisitorSeesThatBookAndNothingElse_UntilItIsTakenBack()
    {
        v2.Require();
        var reader = await NewReaderAsync();
        var (book, file, _) = await v2.ImportAsync(reader.Session);
        var (hidden, _, _) = await v2.ImportAsync(reader.Session);
        foreach (var id in (Guid[])[book, hidden])
        {
            var png = new ByteArrayContent(Png);
            png.Headers.ContentType = new MediaTypeHeaderValue("image/png");
            using var put = await v2.SendRawAsync(reader.Session, HttpMethod.Put, $"/me/v2/books/{id}/cover", png);
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        }
        var (profile, cover) = ($"/profiles/{reader.Id}", $"/profiles/{reader.Id}/books/{book}/cover");

        // Nothing published: the same answer as for a reader who does not exist.
        var unknown = await TextAsync($"/profiles/{Guid.NewGuid()}");
        Assert.Equal(HttpStatusCode.NotFound, unknown.Status);
        Assert.Equal(unknown, await TextAsync(profile));
        Assert.Equal(unknown, await TextAsync(cover));

        Assert.Equal(HttpStatusCode.OK, (await PublishAsync(reader.Session, book)).Status);

        using var seen = await VisitAsync(profile);
        Assert.Equal(HttpStatusCode.OK, seen.StatusCode);
        Assert.Equal("noindex", Assert.Single(seen.Headers.GetValues("X-Robots-Tag")));
        Assert.True(seen.Headers.CacheControl!.NoStore);
        var text = await seen.Content.ReadAsStringAsync(Ct);
        Assert.DoesNotContain(reader.Email, text);
        var body = JsonDocument.Parse(text).RootElement;
        // The whole of what is public. A new field here is a decision (ADR-041), not a detail.
        Assert.Equal(["avatarUrl", "books", "name", "userId"], Names(body));
        var shown = Assert.Single(body.GetProperty("books").EnumerateArray());
        Assert.Equal(["author", "bookId", "coverVersion", "title"], Names(shown));
        Assert.Equal(book, shown.GetProperty("bookId").GetGuid());

        using var image = await VisitAsync(cover);
        Assert.Equal((HttpStatusCode.OK, "image/png"), (image.StatusCode, image.Content.Headers.ContentType!.MediaType));
        Assert.Equal(Png, await image.Content.ReadAsByteArrayAsync(Ct));
        Assert.Equal("noindex", Assert.Single(image.Headers.GetValues("X-Robots-Tag")));
        Assert.Equal((true, TimeSpan.FromMinutes(5)), (image.Headers.CacheControl!.Private, image.Headers.CacheControl.MaxAge));

        // A published book opens no file and no private route, and shows no other book.
        Assert.Equal(HttpStatusCode.NotFound, (await TextAsync($"/profiles/{reader.Id}/books/{hidden}/cover")).Status);
        Assert.Equal(HttpStatusCode.Unauthorized, (await TextAsync($"/me/v2/books/{book}/files/{file}/content")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(v2.Bob, HttpMethod.Get, $"/me/v2/books/{book}/files/{file}/content")).Status);

        Assert.Equal(HttpStatusCode.NoContent, (await PublishAsync(reader.Session, book, on: false)).Status);
        Assert.Equal(HttpStatusCode.NoContent, (await PublishAsync(reader.Session, book, on: false)).Status);
        Assert.Equal(unknown, await TextAsync(profile));
        Assert.Equal(unknown, await TextAsync(cover));
    }

    [Fact]
    public async Task Publish_AnotherReader_404AndTheOwnersPublicationStays()
    {
        v2.Require();
        var (owner, stranger) = (await NewReaderAsync(), await NewReaderAsync());
        var (book, _, _) = await v2.ImportAsync(owner.Session);

        Assert.Equal(HttpStatusCode.NotFound, (await PublishAsync(stranger.Session, book)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await TextAsync($"/profiles/{owner.Id}")).Status);

        await PublishAsync(owner.Session, book);
        await PublishAsync(stranger.Session, book, on: false);

        Assert.Equal(HttpStatusCode.OK, (await TextAsync($"/profiles/{owner.Id}")).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await TextAsync($"/profiles/{stranger.Id}/books/{book}/cover")).Status);
    }

    private Task<SyncResponse> AskAsync(SyncSession from, Guid to, string? bookTitle = null, bool ask = false) =>
        v2.SendAsync(from, HttpMethod.Put, $"/me/v2/friend-requests/{Guid.NewGuid()}", new { toUserId = to, bookTitle, ask });

    // "Connect": a public profile takes friend requests with "Show me on book cards" off, and tells and shares no book.
    [Fact]
    public async Task Connect_AHiddenReaderWithAPublicProfile_FriendsAndNoBookIsToldOrShared()
    {
        v2.Require();
        var (owner, visitor) = (await NewReaderAsync(), await NewReaderAsync());
        var (book, _, _) = await v2.ImportAsync(owner.Session);
        var title = $"Private {Guid.NewGuid():N}";
        Assert.Equal(HttpStatusCode.Created, (await v2.SendAsync(owner.Session, HttpMethod.Put, $"/me/v2/books/{Guid.NewGuid()}",
            new { title, file = SyncApiFixture.File(Guid.NewGuid()) })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync(visitor.Session, owner.Id)).Status);

        await PublishAsync(owner.Session, book);
        // A request that names a title is no way to find out if the reader has that book.
        var asked = await AskAsync(visitor.Session, owner.Id, title);

        Assert.Equal((HttpStatusCode.Created, JsonValueKind.Null), (asked.Status, asked.Body.GetProperty("bookTitle").ValueKind));
        var decided = await v2.SendAsync(owner.Session, HttpMethod.Post, $"/me/v2/friend-requests/{asked.Body.GetProperty("id").GetGuid()}/decide", new { decision = "friends" });
        Assert.Equal("accepted", decided.Body.GetProperty("status").GetString());
        Assert.Empty((await v2.SendAsync(visitor.Session, HttpMethod.Get, "/me/v2/library/changes")).Body.GetProperty("items").EnumerateArray());
        // Friends now, and still hidden on book cards: no "Ask to read".
        Assert.Equal(HttpStatusCode.Conflict, (await AskAsync(visitor.Session, owner.Id, title, ask: true)).Status);
    }

    [Fact]
    public async Task Connect_ToAReaderWhoAskedForMyBook_FriendsAndTheBookIsNotShared()
    {
        v2.Require();
        var (owner, visitor) = (await NewReaderAsync(), await NewReaderAsync());
        var (published, _, _) = await v2.ImportAsync(owner.Session);
        await PublishAsync(owner.Session, published);
        // The visitor's own book, with its bytes, so nothing but the rule stops the share.
        var (book, file, bytes, title) = (Guid.NewGuid(), Guid.NewGuid(), SyncApiFixture.Epub("One"), $"Dune {Guid.NewGuid():N}");
        await v2.SendAsync(visitor.Session, HttpMethod.Put, $"/me/v2/books/{book}", new
        {
            title,
            file = new { id = file, sha256 = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(bytes)), byteSize = bytes.Length, originalName = "b.epub", format = "epub" },
        });
        Assert.Equal(HttpStatusCode.OK, (await v2.UploadAsync(visitor.Session, book, file, bytes)).Status);
        await v2.SendAsync(visitor.Session, HttpMethod.Put, "/me/v2/friends/discoverable", new { discoverable = true });
        Assert.Equal(title, (await AskAsync(owner.Session, visitor.Id, title)).Body.GetProperty("bookTitle").GetString());

        var connected = await AskAsync(visitor.Session, owner.Id);

        Assert.Equal("accepted", connected.Body.GetProperty("status").GetString());
        var ownersBooks = (await v2.SendAsync(owner.Session, HttpMethod.Get, "/me/v2/library/changes")).Body.GetProperty("items").EnumerateArray();
        Assert.Equal(published, Assert.Single(ownersBooks).GetProperty("id").GetGuid());
    }
}
