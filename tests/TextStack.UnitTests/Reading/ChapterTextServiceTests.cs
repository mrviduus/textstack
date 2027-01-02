using Application.Library;
using Application.Reading;
using Application.Sync;
using Application.Transitional;
using Contracts.Sync;
using Domain.Library;
using Domain.Reading;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using TextStack.UnitTests.Sync;

namespace TextStack.UnitTests.Reading;

/// <summary>What an assistant can read of a book without a spoiler (ADR-043).</summary>
public sealed class ChapterTextServiceTests : IDisposable
{
    private static readonly Guid User = Guid.NewGuid();
    private static readonly Guid BookId = Guid.NewGuid();
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly string _path = Path.GetTempFileName();
    private readonly BookFile _file = new() { Id = Guid.NewGuid(), UserId = User, BookId = BookId, Format = "epub", IsCurrent = true, ServerStorageKey = "key" };
    private ReadingState? _state;

    public void Dispose() => File.Delete(_path);

    private static string Nav(params string[] links) => string.Concat(links.Select((href, i) => $"""<li><a href="{href}">C{i}</a></li>"""));

    /// <summary>The service over a book with these contents: each entry's start in the book, its title <c>C{index}</c>.</summary>
    private async Task<SyncResult> GetAsync(byte[] epub, decimal[] starts, string key, bool ahead = false)
    {
        await File.WriteAllBytesAsync(_path, epub, Ct);
        _file.Toc = $"[{string.Join(",", starts.Select((f, i) => FormattableString.Invariant($$"""{ "key": "toc-{{i}}", "title": "C{{i}}", "depth": 0, "fraction": {{f}} }""")))}]";
        var library = new BookAccess(SyncFakes.Library(User, BookId, _file));
        var files = Substitute.For<ILibraryFileStore>();
        files.Locate("key").Returns(_path);
        var states = Substitute.For<IReadingStateRepository>();
        states.GetAsync(User, BookId, Arg.Any<CancellationToken>()).Returns(_ => _state);
        return await new ChapterTextService(library, new ChapterReadService(library), states, files, NullLogger<ChapterTextService>.Instance)
            .GetAsync(User, BookId, key, ahead, Ct);
    }

    private static readonly decimal[] Tenths = [0m, 0.2m, 0.4m, 0.6m, 0.8m];

    private static byte[] FivePages => EpubTextTests.Epub(Nav("p0.xhtml", "p1.xhtml", "p2.xhtml", "p3.xhtml", "p4.xhtml"),
        [.. Enumerable.Range(0, 5).Select(i => EpubTextTests.Page($"<p>Text {i}</p>"))]);

    private Task<SyncResult> OfFiveAsync(int chapter, bool ahead = false) => GetAsync(FivePages, Tenths, $"toc-{chapter}", ahead);

    private static ChapterTextDto Chapter(SyncResult r) => Assert.IsType<ChapterTextDto>(r.Body);

    [Fact]
    public async Task Get_InTheSecondChapter_TheThirdIsReadAndTheFourthIsAhead()
    {
        _state = new ReadingState { BookFraction = 0.3m };

        Assert.False(Chapter(await OfFiveAsync(0)).Ahead);
        Assert.False(Chapter(await OfFiveAsync(1)).Ahead);
        var next = Chapter(await OfFiveAsync(2));
        Assert.Equal(("Text 2", true, false), (next.Text, next.Ahead, next.StopsAtPlace));
        Assert.Equal(SyncCodes.ChapterAhead, SyncFakes.Error(await OfFiveAsync(3)).Code);
        Assert.Equal("Text 3", Chapter(await OfFiveAsync(3, ahead: true)).Text);
    }

    [Fact]
    public async Task Get_TheFurthestPlaceCounts_NotOneBehindIt()
    {
        _state = new ReadingState { BookFraction = 0.05m, FrontierFraction = 0.65m };
        Assert.Equal("Text 4", Chapter(await OfFiveAsync(4)).Text);
    }

    [Fact]
    public async Task Get_NotOpenedOrFinished_TheFirstTwoOrAll()
    {
        Assert.Equal("Text 1", Chapter(await OfFiveAsync(1)).Text);
        Assert.Equal(SyncCodes.ChapterAhead, SyncFakes.Error(await OfFiveAsync(2)).Code);

        _state = new ReadingState { BookFraction = 0.1m, CompletedAt = DateTimeOffset.UtcNow };
        Assert.False(Chapter(await OfFiveAsync(4)).Ahead);
    }

    [Fact]
    public async Task Get_TheWholeBookIsOneChapter_StopsALittleAfterTheReadersPlace()
    {
        var epub = EpubTextTests.Epub(Nav("p0.xhtml"), EpubTextTests.Page(string.Concat(Enumerable.Range(0, 100).Select(i => $"<p>Line {i:D2}.</p>"))));
        _state = new ReadingState { BookFraction = 0.5m };

        var read = Chapter(await GetAsync(epub, [0m], "toc-0"));

        Assert.True(read.StopsAtPlace);
        Assert.Contains("Line 52.", read.Text);
        Assert.DoesNotContain("Line 56.", read.Text);
        Assert.EndsWith("Line 99.", Chapter(await GetAsync(epub, [0m], "toc-0", ahead: true)).Text);
    }

    // Entries of one file have one fraction: their place comes from the text.
    [Fact]
    public async Task Get_AllChaptersInOneFile_ALaterOneIsAhead()
    {
        var epub = EpubTextTests.Epub(Nav("p0.xhtml#a", "p0.xhtml#b"),
            EpubTextTests.Page($"""<h1 id="a">A</h1><p>{new string('x', 1000)}</p><h1 id="b">B</h1><p>{new string('y', 1000)}</p>"""));
        _state = new ReadingState { BookFraction = 0.1m };

        Assert.StartsWith("A", Chapter(await GetAsync(epub, [0m, 0m], "toc-0")).Text);
        Assert.Equal(SyncCodes.ChapterAhead, SyncFakes.Error(await GetAsync(epub, [0m, 0m], "toc-1")).Code);
        Assert.True(Chapter(await GetAsync(epub, [0m, 0m], "toc-1", ahead: true)).Ahead);
    }

    [Fact]
    public async Task Get_ALaterChapterOfTheFileInReading_IsGivenAndSaidToBeAhead()
    {
        var text = new string('x', 1000);
        var epub = EpubTextTests.Epub(Nav("p0.xhtml#a", "p0.xhtml#b", "p1.xhtml"),
            EpubTextTests.Page($"""<h1 id="a">A</h1><p>{text}</p><h1 id="b">B</h1><p>{text}</p>"""), EpubTextTests.Page("<p>End</p>"));
        _state = new ReadingState { BookFraction = 0.01m };

        Assert.False(Chapter(await GetAsync(epub, [0m, 0m, 0.2m], "toc-0")).Ahead);
        Assert.True(Chapter(await GetAsync(epub, [0m, 0m, 0.2m], "toc-1")).Ahead);
        _state.BookFraction = 0.15m;
        Assert.False(Chapter(await GetAsync(epub, [0m, 0m, 0.2m], "toc-1")).Ahead);
    }

    [Fact]
    public async Task Get_NoTextToGive_SaysWhy()
    {
        Assert.Equal(SyncCodes.ChapterNotFound, SyncFakes.Error(await OfFiveAsync(9)).Code);
        Assert.Equal(SyncCodes.ChapterUnreadable, SyncFakes.Error(await GetAsync([1, 2, 3], Tenths, "toc-0")).Code);
        _file.Format = "pdf";
        Assert.Equal(SyncCodes.ChapterUnreadable, SyncFakes.Error(await OfFiveAsync(0)).Code);
        _file.Format = "epub";
        _file.ServerStorageKey = null;
        Assert.Equal(SyncCodes.NoContent, SyncFakes.Error(await OfFiveAsync(0)).Code);
    }
}
