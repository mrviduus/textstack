using Contracts.Sync;
using TextStack.Ai.Mcp.Http;

namespace TextStack.UnitTests;

/// <summary>
/// #1928: a highlight made in the reading screen keeps a CFI; list_my_book_highlights gives it the chapter of its spine
/// file, by the book page's rule.
/// </summary>
public class McpHighlightChapterTests
{
    [Theory]
    [InlineData("""{ "scheme": "epub-cfi", "value": "epubcfi(/6/4!/4/2,/1:0,/1:5)" }""", null, 1)]
    [InlineData("""{ "scheme": "epub-cfi", "value": "epubcfi(/6/14[ch7]!/4/2/1:0)" }""", null, 6)]
    [InlineData("""{ "scheme": "textstack-anchor-v1", "value": { "chapterKey": "toc-3", "exact": "x" } }""", "toc-3", null)]
    [InlineData("""{ "scheme": "epub-cfi", "value": "epubcfi(/6/3!/4)" }""", null, null)]
    [InlineData("""{ "scheme": "epub-cfi", "value": "epubcfi(/6/0!/4)" }""", null, null)]
    [InlineData("""{ "scheme": "pdf-page", "value": { "page": 4 } }""", null, null)]
    [InlineData("""{ "scheme": 1, "value": "x" }""", null, null)]
    [InlineData("""not json""", null, null)]
    public void PlaceOf_ALocator_ItsChapterKeyOrSpineFile_ABadOneNone(string locator, string? key, int? section) =>
        Assert.Equal((key, section), TextStackApiClient.PlaceOf(locator));

    [Fact]
    public void EntryOfSection_TheEntryInItsFile_ElseTheLastBefore_NoneForATocWithoutFiles()
    {
        ChapterHeadingDto E(string key, int? section) => new(key, 0, key, 0, 0m, section);
        var toc = new[] { E("toc-0", 0), E("toc-1", 2), E("toc-2", 2), E("toc-3", 5) };
        Assert.Equal("toc-1", TextStackApiClient.EntryOfSection(toc, 2)?.ChapterKey);
        // Spine file 4 starts no entry: the last one before it (of two in file 2, the later).
        Assert.Equal("toc-2", TextStackApiClient.EntryOfSection(toc, 4)?.ChapterKey);
        Assert.Null(TextStackApiClient.EntryOfSection([E("toc-0", null)], 3));
    }
}
