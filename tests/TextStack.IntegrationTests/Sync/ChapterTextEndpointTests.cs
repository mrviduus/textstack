using System.Net;

namespace TextStack.IntegrationTests.Sync;

/// <summary>A chapter's text for the assistant (ADR-043), read from the stored EPUB of the running stack.</summary>
public class ChapterTextEndpointTests(SyncApiFixture v2) : IClassFixture<SyncApiFixture>
{
    private static string Path(Guid book, string key) => $"/me/v2/books/{book}/chapters/{key}/text";

    [Fact]
    public async Task Get_StoredEpub_GivesTheNextChapterAndRefusesTheOneAfterIt()
    {
        v2.Require();
        string[] titles = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"];
        var bytes = SyncApiFixture.Epub(titles);
        var (book, file) = await v2.ImportBytesAsync(v2.Alice, bytes);
        var keys = await v2.SyncTocAsync(v2.Alice, book, file, titles);

        var notStored = await v2.SendAsync(v2.Alice, HttpMethod.Get, Path(book, keys[1]));
        await v2.UploadAsync(v2.Alice, book, file, bytes);
        var next = await v2.SendAsync(v2.Alice, HttpMethod.Get, Path(book, keys[1]));
        var later = await v2.SendAsync(v2.Alice, HttpMethod.Get, Path(book, keys[2]));
        var allowed = await v2.SendAsync(v2.Alice, HttpMethod.Get, Path(book, keys[2]) + "?ahead=true");
        var another = await v2.SendAsync(v2.Bob, HttpMethod.Get, Path(book, keys[0]));

        Assert.Equal((HttpStatusCode.NotFound, "no_content"), (notStored.Status, notStored.Code));
        Assert.Equal(HttpStatusCode.OK, next.Status);
        Assert.StartsWith("Beta\n\nThe chapter called Beta", next.Body.GetProperty("text").GetString());
        Assert.True(next.Body.GetProperty("ahead").GetBoolean());
        Assert.Equal((HttpStatusCode.Conflict, "chapter_ahead"), (later.Status, later.Code));
        Assert.StartsWith("Gamma", allowed.Body.GetProperty("text").GetString());
        Assert.Equal((HttpStatusCode.NotFound, "book_not_found"), (another.Status, another.Code));
    }
}
