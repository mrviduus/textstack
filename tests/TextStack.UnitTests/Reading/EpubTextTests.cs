using System.IO.Compression;
using System.Xml;
using Application.Reading;

namespace TextStack.UnitTests.Reading;

/// <summary>A chapter's text from an EPUB (ADR-043), by the reader's rule (packages/reader/src/chapters.mjs).</summary>
public class EpubTextTests
{
    private const int NoLimit = 1_000_000;

    internal static string Page(string body) =>
        $"""<?xml version="1.0"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Head</title></head><body>{body}</body></html>""";

    /// <summary>An EPUB with these pages in its spine (<c>p0.xhtml</c>, …) and these contents.</summary>
    internal static byte[] Epub(string navList, params string[] pages)
    {
        using var bytes = new MemoryStream();
        using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create))
        {
            void Add(string name, string text) { using var w = new StreamWriter(zip.CreateEntry(name).Open()); w.Write(text); }
            Add("META-INF/container.xml", """<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>""");
            var items = string.Concat(pages.Select((_, i) => $"""<item id="p{i}" href="p{i}.xhtml" media-type="application/xhtml+xml"/>"""));
            var spine = string.Concat(pages.Select((_, i) => $"""<itemref idref="p{i}"/>"""));
            Add("OEBPS/b.opf", $"""<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>{items}</manifest><spine>{spine}</spine></package>""");
            Add("OEBPS/nav.xhtml", Page($"""<nav epub:type="toc"><ol>{navList}</ol></nav>"""));
            for (var i = 0; i < pages.Length; i++) Add($"OEBPS/p{i}.xhtml", pages[i]);
        }
        return bytes.ToArray();
    }

    private static EpubChapter? Read(byte[] book, string key, string title, int? section = null, int maxChars = NoLimit)
    {
        using var epub = new EpubText(new MemoryStream(book));
        return epub.Read(key, title, section, maxChars);
    }

    private static string Link(string href, string title, string children = "") => $"""<li><a href="{href}">{title}</a>{children}</li>""";

    [Fact]
    public void Read_ChaptersSplitByAnchorsAndFiles_EachEndsWhereTheNextStarts()
    {
        var book = Epub(
            Link("p0.xhtml", "One", $"<ol>{Link("p0.xhtml#b", "One B")}</ol>") + Link("p2.xhtml#two", "Two"),
            Page("""<h1>One</h1><p>First.</p><h2 id="b">B</h2><p>Second.</p>"""),
            Page("<p>A page with no entry.</p>"),
            Page("""<p>The end of B.</p><section id="two"><h1>Two</h1><p>Third.</p></section>"""));

        Assert.Equal("One\n\nFirst.", Read(book, "toc-0", "One", 0)!.Text);
        Assert.Equal("B\n\nSecond.\n\nA page with no entry.\n\nThe end of B.", Read(book, "toc-1", "One B", 0)!.Text);
        Assert.Equal("Two\n\nThird.", Read(book, "toc-2", "Two", 2)!.Text);
    }

    [Fact]
    public void Read_MarkupThatIsNotText_IsLeftOut()
    {
        var page = Page("""
            <p>A&nbsp;so&#173;ft<br/>line <i>and</i>
            more</p><script>x()</script><p hidden="">no</p><p style="display: none">no</p><span epub:type="pagebreak">12</span><div>Out<p>In</p>Out again</div>
            """);

        Assert.Equal("A soft\n\nline and more\n\nOut\n\nIn\n\nOut again", Read(Epub(Link("p0.xhtml", "One"), page), "toc-0", "One")!.Text);
    }

    [Fact]
    public void Read_AnEntryThatIsNotTheSyncedOne_IsNull()
    {
        var book = Epub(Link("p0.xhtml", "One") + Link("p1.xhtml", "Two"), Page("<p>1</p>"), Page("<p>2</p>"));

        Assert.Null(Read(book, "toc-1", "Another title"));
        Assert.Null(Read(book, "toc-1", "Two", section: 0));
        Assert.Null(Read(book, "toc-2", "Two"));
        Assert.Null(Read(book, "section-0", "Section 1"));
        Assert.Null(Read(book, "toc-1", "Two", maxChars: 0));
    }

    [Fact]
    public void Read_ABookWithNoContents_IsReadByItsFiles() =>
        Assert.Equal("2", Read(Epub("", Page("<p>1</p>"), Page("<p>2</p>")), "section-1", "Section 2", 1)!.Text);

    [Fact]
    public void Read_BrokenOrHostileFiles_Throw()
    {
        Assert.Throws<XmlException>(() => Read(Epub(Link("p0.xhtml", "One"), Page("<p>open")), "toc-0", "One"));
        var deep = Page(string.Concat(Enumerable.Repeat("<div>", 5000)) + string.Concat(Enumerable.Repeat("</div>", 5000)));
        Assert.Throws<InvalidDataException>(() => Read(Epub(Link("p0.xhtml", "One"), deep), "toc-0", "One"));
        var bomb = Page($"<p>{new string('a', 17 * 1024 * 1024)}</p>");
        Assert.Throws<InvalidDataException>(() => Read(Epub(Link("p0.xhtml", "One"), bomb), "toc-0", "One"));
        Assert.Throws<InvalidDataException>(() => Read([1, 2, 3], "toc-0", "One"));
    }

    // Small archives that became gigabytes of objects: each list has a cap of its own.
    [Fact]
    public void Read_ListsThatAreTooLong_Throw()
    {
        Assert.Throws<InvalidDataException>(() => Read(Epub(Link("p0.xhtml", "One"), [.. Enumerable.Repeat("", 10_001)]), "toc-0", "One"));
        Assert.Null(Read(Epub(Link("p0.xhtml", "One") + string.Concat(Enumerable.Repeat("<li/>", 500_000)), Page("<p>1</p>")), "toc-0", "One"));

        using var bytes = new MemoryStream();
        using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create))
            for (var i = 0; i < 40; i++) zip.CreateEntry(new string('a', 60_000) + i);
        Assert.Equal("too many files", Assert.Throws<InvalidDataException>(() => Read(bytes.ToArray(), "toc-0", "One")).Message);
    }
}
