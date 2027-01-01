using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;

namespace TextStack.IntegrationTests.Sync;

/// <summary>A book link (ADR-042), over HTTP. Who may make one (no guest, no assistant) is in <see cref="FriendsEndpointTests"/>.</summary>
public class BookLinkEndpointTests(SyncApiFixture v2) : IClassFixture<SyncApiFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly byte[] Png = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    /// <summary>A visitor: no cookie.</summary>
    private Task<HttpResponseMessage> VisitAsync(string path) =>
        v2.SendRawAsync(v2.Alice, HttpMethod.Get, path, configure: r => r.Headers.Remove("Cookie"));

    private async Task<HttpStatusCode> StatusAsync(string path)
    {
        using var response = await VisitAsync(path);
        return response.StatusCode;
    }

    [Fact]
    public async Task Link_AVisitorSeesTheBookAndDownloadsIt_UntilTheOwnerDeletesIt()
    {
        v2.Require();
        var (owner, _) = await v2.SignInAsync("/auth/test-login", new { email = $"link-{Guid.NewGuid():N}@textstack.test" });
        var (stranger, _) = await v2.SignInAsync("/auth/test-login", new { email = $"link-{Guid.NewGuid():N}@textstack.test" });
        var bytes = RandomNumberGenerator.GetBytes(1024);
        var (book, file, _) = await v2.ImportAsync(owner, Convert.ToHexStringLower(SHA256.HashData(bytes)));
        var path = $"/me/v2/books/{book}/link";
        var png = new ByteArrayContent(Png);
        png.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using (var put = await v2.SendRawAsync(owner, HttpMethod.Put, $"/me/v2/books/{book}/cover", png)) Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        // No file on the server yet: nothing to send.
        Assert.Equal("no_content", (await v2.SendAsync(owner, HttpMethod.Get, path)).Body.GetProperty("code").GetString());
        Assert.Equal(HttpStatusCode.OK, (await v2.UploadAsync(owner, book, file, bytes)).Status);

        Assert.Equal(HttpStatusCode.NotFound, (await v2.SendAsync(stranger, HttpMethod.Get, path)).Status);
        var link = await v2.SendAsync(owner, HttpMethod.Get, path);
        Assert.Equal(HttpStatusCode.OK, link.Status);
        var key = link.Body.GetProperty("key").GetString()!;
        var version = link.Body.GetProperty("version").GetString();

        using var seen = await VisitAsync($"/shared-book?k={key}");
        Assert.Equal(HttpStatusCode.OK, seen.StatusCode);
        Assert.Equal("noindex", Assert.Single(seen.Headers.GetValues("X-Robots-Tag")));
        Assert.True(seen.Headers.CacheControl!.NoStore);
        var body = JsonDocument.Parse(await seen.Content.ReadAsStringAsync(Ct)).RootElement;
        // The whole of what a link shows. A new field here is a decision (ADR-042), not a detail.
        Assert.Equal(["author", "byteSize", "description", "fileName", "hasCover", "senderAvatarUrl", "senderName", "title"], body.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));

        using var cover = await VisitAsync($"/shared-book/cover?k={key}");
        Assert.Equal(Png, await cover.Content.ReadAsByteArrayAsync(Ct));

        using var download = await VisitAsync($"/shared-book/file?k={key}");
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Equal("attachment", download.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal(bytes, await download.Content.ReadAsByteArrayAsync(Ct));

        using var page = await VisitAsync($"/shared-book/page?k={key}&v={version}");
        Assert.Equal("text/html", page.Content.Headers.ContentType!.MediaType);
        Assert.Contains($"/api/shared-book/cover?k={key}&amp;v={version}", await page.Content.ReadAsStringAsync(Ct));

        // The link opens this book only, and only as it was signed.
        var forged = (key[0] == 'A' ? 'B' : 'A') + key[1..];
        foreach (var wrong in (string[])["", "x", forged, key[..^4]])
            Assert.Equal(HttpStatusCode.NotFound, await StatusAsync($"/shared-book/file?k={wrong}"));
        Assert.Equal(HttpStatusCode.Unauthorized, await StatusAsync($"/me/v2/books/{book}/files/{file}/content"));

        Assert.True((int)(await v2.SendAsync(owner, HttpMethod.Delete, $"/me/v2/books/{book}")).Status < 300);
        foreach (var route in (string[])["", "/cover", "/file"])
            Assert.Equal(HttpStatusCode.NotFound, await StatusAsync($"/shared-book{route}?k={key}"));
    }
}
