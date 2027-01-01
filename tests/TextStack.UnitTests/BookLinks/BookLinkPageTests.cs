using Api.Endpoints;
using Contracts.Library;

namespace TextStack.UnitTests.BookLinks;

/// <summary>The link preview of a book link (ADR-042): what a chat shows.</summary>
public class BookLinkPageTests
{
    private static string Page(LinkedBookDto? book, string? key = "KEY", string? version = null) => BookLinkEndpoints.Page("https://textstack.app", key, version, book);

    [Fact]
    public void Page_BookWithCoverAndDescription_PreviewIsTheBook()
    {
        var html = Page(new("Dune", "Frank Herbert", "A desert\n planet.", "Dune.epub", 1, true, "Ann Lee", null));

        Assert.Contains("og:site_name\" content=\"Ann Lee shared a book with you\"", html);
        Assert.Contains("og:title\" content=\"Dune — Frank Herbert\"", html);
        Assert.Contains("og:description\" content=\"A desert planet.\"", html);
        Assert.Contains("og:image\" content=\"https://textstack.app/api/shared-book/cover?k=KEY\"", html);
        // No refresh: the robot of Telegram follows it, away from this preview.
        Assert.DoesNotContain("http-equiv", html);
        Assert.Contains("src=\"/book-link.js\"", html);
        Assert.Contains("href=\"/en/shared/#KEY\"", html);
        Assert.DoesNotContain("og-image.png", html);
    }

    [Fact]
    public void Page_Version_IsInTheAddressOfTheCover()
    {
        var html = Page(new("Dune", null, null, "Dune.epub", 1, true, null, null), version: "V1\"<");

        Assert.Contains("/api/shared-book/cover?k=KEY&amp;v=V1%22%3C\"", html);
    }

    [Fact]
    public void Page_NoCoverNoDescriptionNoSender_HasNone()
    {
        var html = Page(new("Dune", null, null, "Dune.epub", 1, false, null, null));

        Assert.DoesNotContain("og:image", html);
        Assert.DoesNotContain("og:site_name", html);
        Assert.DoesNotContain("og:description", html);
    }

    [Fact]
    public void Page_LongDescription_CutAtAWord()
    {
        var html = Page(new("Dune", null, string.Join(' ', Enumerable.Repeat("word", 200)), "Dune.epub", 1, false, null, null));

        Assert.Contains("word word…\"", System.Net.WebUtility.HtmlDecode(html));
        Assert.True(html.Length < 1200);
    }

    [Fact]
    public void Page_MarkupInTheBookOrTheKey_IsText()
    {
        var html = Page(new("<script>\"", "<b>", "\"><script>", "x.epub", 1, true, "<script>", null), "\"><script>");

        Assert.DoesNotContain("<script>", html);
        Assert.DoesNotContain("<b>", html);
    }
}
