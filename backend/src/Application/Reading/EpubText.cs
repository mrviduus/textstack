using System.Buffers.Binary;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace Application.Reading;

/// <summary>A chapter's text. <see cref="Offset"/> and <see cref="SpanLength"/>: where it starts in the text of its files, and how long that text is.</summary>
public sealed record EpubChapter(string Text, int Offset, int SpanLength);

/// <summary>
/// The text of one chapter, read from an EPUB for an assistant and kept nowhere (ADR-043). The chapters are the reader's
/// (<c>packages/reader/src/chapters.mjs</c>: <c>startsIn</c>, <c>textBetween</c>, <c>tocEntries</c>), by the same rule: this file
/// changes with that one. An entry that is not the one the reader synced gives no text, never another chapter's.
/// </summary>
/// <remarks>The book is untrusted: no DTD is read, and every size, count and depth it controls has a cap.</remarks>
public sealed class EpubText : IDisposable
{
    private const int MaxFileBytes = 8 * 1024 * 1024;
    private const int MaxReadBytes = 32 * 1024 * 1024;
    // The package document, the contents and the archive's own list: each becomes many objects in memory.
    private const int MaxListBytes = 2 * 1024 * 1024;
    private const int MaxItems = 10_000;
    private const int MaxPath = 1000;
    private const int MaxDepth = 256;
    private const int MaxTocEntries = 5000;
    private const int MaxTocTitle = 200;

    private static readonly XNamespace Opf = "http://www.idpf.org/2007/opf";
    private static readonly XNamespace Xhtml = "http://www.w3.org/1999/xhtml";
    private static readonly XNamespace Ncx = "http://www.daisy.org/z3986/2005/ncx/";
    private static readonly XNamespace Ops = "http://www.idpf.org/2007/ops";
    private static readonly Uri Root = new("https://book.invalid/");

    private static readonly Regex Space = new(@"[\s\uFEFF]+", RegexOptions.Compiled);
    private static readonly Regex NamedEntity = new("&([A-Za-z][A-Za-z0-9]*);", RegexOptions.Compiled);
    private static readonly Regex PageBreak = new(@"(^|\s)(doc-)?pagebreak(\s|$)", RegexOptions.Compiled);
    private static readonly Regex DisplayNone = new(@"display\s*:\s*none", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly HashSet<string> Blocks = new(StringComparer.OrdinalIgnoreCase)
    {
        "address", "article", "aside", "blockquote", "body", "caption", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption",
        "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre",
        "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
    };

    private static readonly HashSet<string> Skipped = new(StringComparer.OrdinalIgnoreCase)
    {
        "script", "style", "template", "head", "title", "noscript", "svg", "math", "rt", "rp",
    };

    private sealed record Entry(string Title, string? Href, int File, string? Anchor);

    private sealed record SpineFile(string Href, bool Linear);

    /// <summary>A run of text in block <see cref="Block"/>; a null <see cref="Text"/> is a line break.</summary>
    private readonly record struct Piece(int Block, string? Text);

    /// <summary>An element: its place among the elements, and the pieces before it.</summary>
    private readonly record struct Mark(int Element, int Piece);

    private sealed record Section(List<Piece> Pieces, Dictionary<string, Mark> Ids, Dictionary<string, Mark> Names);

    private readonly record struct Start(int Entry, Mark At);

    private static readonly Mark Top = new(-1, 0);

    private readonly ZipArchive _zip;
    private readonly Dictionary<string, ZipArchiveEntry> _files = [];
    private readonly List<SpineFile> _spine = [];
    private readonly Dictionary<string, int> _spineAt = [];
    private readonly List<Entry> _toc = [];
    private readonly CancellationToken _ct;
    private long _read;

    /// <exception cref="InvalidDataException">Not an EPUB this class can read.</exception>
    public EpubText(Stream book, CancellationToken ct = default)
    {
        _ct = ct;
        CheckArchiveList(book);
        _zip = new ZipArchive(book, ZipArchiveMode.Read);
        foreach (var e in _zip.Entries) _files[e.FullName] = e;

        var opfPath = Xml("META-INF/container.xml").Descendants().FirstOrDefault(e => e.Name.LocalName == "rootfile")?.Attribute("full-path")?.Value
            ?? throw new InvalidDataException("no package document");
        var opf = Xml(opfPath).Root!;
        var spine = opf.Element(Opf + "spine") ?? throw new InvalidDataException("no spine");
        var items = Capped(opf.Element(Opf + "manifest")?.Elements(Opf + "item") ?? [])
            .Select(e => (Id: (string?)e.Attribute("id"), Href: Resolve((string?)e.Attribute("href"), opfPath),
                Type: (string?)e.Attribute("media-type"), Nav: Words((string?)e.Attribute("properties")).Contains("nav")))
            .Where(i => i is { Id: not null, Href: not null })
            .ToList();
        var byId = new Dictionary<string, string>();
        foreach (var i in items) byId[i.Id!] = i.Href!;
        foreach (var r in Capped(spine.Elements(Opf + "itemref")))
            if ((string?)r.Attribute("idref") is { } id && byId.TryGetValue(id, out var href))
            {
                _spineAt.TryAdd(href, _spine.Count);
                _spine.Add(new SpineFile(href, (string?)r.Attribute("linear") != "no"));
            }

        var nav = items.FirstOrDefault(i => i.Nav).Href;
        var ncx = (string?)spine.Attribute("toc") is { } ncxId && byId.TryGetValue(ncxId, out var named)
            ? named : items.FirstOrDefault(i => i.Type == "application/x-dtbncx+xml").Href;
        if (!(nav is not null && TryReadNav(nav)) && ncx is not null) ReadNcx(ncx);
    }

    public void Dispose() => _zip.Dispose();

    /// <summary>
    /// The chapter under the reader's <paramref name="key"/> (<c>toc-N</c>, <c>section-N</c>), when the entry there has this
    /// <paramref name="title"/> and, if the reader sent one, this <paramref name="section"/>; else null. <paramref name="maxChars"/>:
    /// a longer chapter is null too.
    /// </summary>
    public EpubChapter? Read(string key, string title, int? section, int maxChars)
    {
        var contents = _toc.Any(e => e.File >= 0);
        if (Number(key, "section-") is { } file)
            return !contents && file < _spine.Count ? Whole(Joined(Load(file).Pieces)) : null;
        if (Number(key, "toc-") is not { } index || index >= _toc.Count) return null;
        var entry = _toc[index];
        if (entry.File < 0 || (section is { } s && s != entry.File) || !SameTitle(entry.Title, title)) return null;

        var first = Load(entry.File);
        var starts = StartsIn(entry.File, first);
        var at = starts.FirstOrDefault(x => x.Entry == index, new Start(-1, Top));
        if (at.Entry < 0) return null;
        var next = starts.Where(x => x.At.Element > at.At.Element).Select(x => (Mark?)x.At).FirstOrDefault();

        var paragraphs = Paragraphs(first.Pieces, at.At.Piece, next?.Piece ?? first.Pieces.Count);
        var before = Joined(first.Pieces, 0, at.At.Piece).Length;
        // The text of the files up to the next one a chapter starts in.
        var span = Joined(first.Pieces).Length;
        for (var i = entry.File + 1; i < _spine.Count; i++)
        {
            if (!_spine[i].Linear) continue;
            var starting = _toc.Any(e => e.File == i);
            if (starting && next is not null) break;
            var more = Load(i);
            var stop = starting ? StartsIn(i, more).Select(x => (int?)x.At.Piece).FirstOrDefault() : null;
            var text = Paragraphs(more.Pieces, 0, stop ?? more.Pieces.Count);
            span += text.Sum(p => p.Length + 2);
            if (next is null) paragraphs.AddRange(text);
            if (stop is not null) break;
            if (span > maxChars) return null;
        }
        var chapter = string.Join("\n\n", paragraphs);
        return chapter.Length > maxChars ? null : new EpubChapter(chapter, before, Math.Max(span, before + chapter.Length));

        static EpubChapter Whole(string text) => new(text, 0, text.Length);
    }

    private static int? Number(string key, string prefix) =>
        key.StartsWith(prefix, StringComparison.Ordinal) && int.TryParse(key.AsSpan(prefix.Length), NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : null;

    /// <summary>The reader keeps the first 200 characters of a title, and the two parsers differ on a no-break space.</summary>
    private static bool SameTitle(string here, string synced) =>
        Collapsed(here.Trim() is { Length: > MaxTocTitle } t ? t[..MaxTocTitle] : here) == Collapsed(synced);

    /// <summary>Where the chapters start in a file, in the document's order (<c>startsIn</c>): one per entry that starts here.</summary>
    private List<Start> StartsIn(int file, Section section)
    {
        var starts = new List<Start>();
        string? firstHref = null;
        for (var i = 0; i < _toc.Count; i++)
        {
            var e = _toc[i];
            if (e.File != file) continue;
            firstHref ??= e.Href;
            var at = Top;
            if (e.Anchor is not null && !(e.Anchor.Length > 0 && (section.Ids.TryGetValue(e.Anchor, out at) || section.Names.TryGetValue(e.Anchor, out at))))
            {
                // An anchor the file lacks: the file's top for its first entry, nowhere for a later one.
                if (e.Href != firstHref) continue;
                at = Top;
            }
            starts.Add(new Start(i, at));
        }
        return [.. starts.OrderBy(s => s.At.Element)];
    }

    private static string Joined(List<Piece> pieces) => Joined(pieces, 0, pieces.Count);

    private static string Joined(List<Piece> pieces, int from, int to) => string.Join("\n\n", Paragraphs(pieces, from, to));

    private static List<string> Paragraphs(List<Piece> pieces, int from, int to)
    {
        var paragraphs = new List<string>();
        var current = new StringBuilder();
        var block = -1;
        for (var i = from; i < to; i++)
        {
            if (pieces[i].Text is null || pieces[i].Block != block) Flush();
            block = pieces[i].Block;
            current.Append(pieces[i].Text);
        }
        Flush();
        return paragraphs;

        void Flush()
        {
            var text = Collapsed(current.Replace("\u00ad", "").ToString());
            if (text.Length > 0) paragraphs.Add(text);
            current.Clear();
        }
    }

    private static string Collapsed(string s) => Space.Replace(s, " ").Trim();

    private Section Load(int file)
    {
        var section = new Section([], [], []);
        using var xml = Open(_spine[file].Href);
        var blocks = new Stack<(int Depth, int Id)>();
        int element = 0, skipFrom = -1, bodyDepth = -1;
        while (xml.Read())
        {
            switch (xml.NodeType)
            {
                case XmlNodeType.Element:
                    if (xml.Depth > MaxDepth) throw new InvalidDataException("nested too deep");
                    var id = ++element;
                    var mark = new Mark(id, section.Pieces.Count);
                    if (xml.GetAttribute("id") is { } anchor) section.Ids.TryAdd(anchor, mark);
                    if (xml.GetAttribute("name") is { } name) section.Names.TryAdd(name, mark);
                    if (bodyDepth < 0)
                    {
                        // A document with no body (not html) is all text.
                        if (xml.LocalName.Equals("body", StringComparison.OrdinalIgnoreCase)
                            || (xml.Depth == 0 && !xml.LocalName.Equals("html", StringComparison.OrdinalIgnoreCase)))
                            bodyDepth = xml.Depth;
                        break;
                    }
                    if (skipFrom >= 0) break;
                    if (IsUnread(xml)) { if (!xml.IsEmptyElement) skipFrom = xml.Depth; break; }
                    if (xml.LocalName.Equals("br", StringComparison.OrdinalIgnoreCase)) section.Pieces.Add(new Piece(Block(), null));
                    else if (!xml.IsEmptyElement && Blocks.Contains(xml.LocalName)) blocks.Push((xml.Depth, id));
                    break;
                case XmlNodeType.EndElement:
                    if (xml.Depth == skipFrom) skipFrom = -1;
                    else if (blocks.TryPeek(out var top) && top.Depth == xml.Depth && skipFrom < 0) blocks.Pop();
                    // Text after the body is nobody's.
                    if (xml.Depth == bodyDepth) return section;
                    break;
                case XmlNodeType.Text or XmlNodeType.Whitespace or XmlNodeType.SignificantWhitespace when bodyDepth >= 0 && skipFrom < 0:
                    section.Pieces.Add(new Piece(Block(), xml.Value));
                    break;
            }
        }
        return section;

        int Block() => blocks.TryPeek(out var b) ? b.Id : 0;
    }

    /// <summary>Marked as not for reading, as <c>unread</c> in chapters.mjs.</summary>
    private static bool IsUnread(XmlReader e) =>
        Skipped.Contains(e.LocalName) || e.GetAttribute("hidden") is not null || e.GetAttribute("aria-hidden") == "true"
        || PageBreak.IsMatch($"{e.GetAttribute("epub:type")} {e.GetAttribute("role")}") || DisplayNone.IsMatch(e.GetAttribute("style") ?? "");

    /// <summary>False when the file has no contents list, is missing or is broken: the NCX is next, as in the engine.</summary>
    private bool TryReadNav(string path)
    {
        try
        {
            var list = Xml(path).Descendants(Xhtml + "nav").FirstOrDefault(n => Words((string?)n.Attribute(Ops + "type")).Contains("toc"))?.Element(Xhtml + "ol");
            if (list is null) return false;
            ReadList(list, path);
            return true;
        }
        catch (Exception e) when (e is XmlException or InvalidDataException)
        {
            _toc.Clear();
            return false;
        }
    }

    private void ReadList(XElement list, string path)
    {
        foreach (var li in list.Elements(Xhtml + "li"))
        {
            var label = li.Element(Xhtml + "a") ?? li.Element(Xhtml + "span");
            var title = Collapsed(label?.Value ?? "");
            AddEntry(title.Length > 0 ? title : (string?)label?.Attribute("title") ?? "", (string?)label?.Attribute("href"), path);
            if (li.Element(Xhtml + "ol") is { } children) ReadList(children, path);
        }
    }

    private void ReadNcx(string path)
    {
        if (Xml(path).Root!.Element(Ncx + "navMap") is { } map) ReadPoints(map, path);
    }

    private void ReadPoints(XElement parent, string path)
    {
        foreach (var point in parent.Elements(Ncx + "navPoint"))
        {
            AddEntry(Collapsed(point.Element(Ncx + "navLabel")?.Value ?? ""), (string?)point.Element(Ncx + "content")?.Attribute("src"), path);
            ReadPoints(point, path);
        }
    }

    private void AddEntry(string title, string? src, string path)
    {
        if (_toc.Count >= MaxTocEntries) throw new InvalidDataException("too many chapters");
        var href = Resolve(src, path);
        var parts = href?.Split('#', 2);
        _toc.Add(new Entry(title, href, parts is null ? -1 : _spineAt.GetValueOrDefault(parts[0], -1), parts is { Length: 2 } ? parts[1] : null));
    }

    private static List<XElement> Capped(IEnumerable<XElement> items)
    {
        var list = items.Take(MaxItems + 1).ToList();
        return list.Count <= MaxItems ? list : throw new InvalidDataException("too many files");
    }

    /// <summary>
    /// <see cref="ZipArchive"/> makes an object for every file in the archive's list, before anyone can count them: the list's
    /// size is read from the record at the archive's end. A ZIP64 archive is refused: no book of ours is that large.
    /// </summary>
    private static void CheckArchiveList(Stream book)
    {
        const int record = 22;
        var tail = new byte[(int)Math.Min(book.Length, record + ushort.MaxValue)];
        book.Seek(-tail.Length, SeekOrigin.End);
        book.ReadExactly(tail);
        book.Position = 0;
        var at = tail.Length < record ? -1 : tail.AsSpan(0, tail.Length - record + 4).LastIndexOf("PK\u0005\u0006"u8);
        if (at < 0) throw new InvalidDataException("not an archive");
        var end = tail.AsSpan(at);
        var listAt = BinaryPrimitives.ReadUInt32LittleEndian(end[16..]);
        if (BinaryPrimitives.ReadUInt16LittleEndian(end[4..]) == ushort.MaxValue || BinaryPrimitives.ReadUInt16LittleEndian(end[10..]) == ushort.MaxValue
            || listAt == uint.MaxValue || book.Length - tail.Length + at - listAt > MaxListBytes)
            throw new InvalidDataException("too many files");
    }

    private static string[] Words(string? s) => (s ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    /// <summary>A link in <paramref name="from"/> as a name in the archive, its fragment kept; null when it leads out of the book.</summary>
    private static string? Resolve(string? href, string from) =>
        !string.IsNullOrEmpty(href) && href.Length <= MaxPath && from.Length <= MaxPath && Uri.TryCreate(Root, Uri.EscapeDataString(from).Replace("%2F", "/"), out var at)
        && Uri.TryCreate(at, href, out var to) && to.Host == Root.Host
            ? Uri.UnescapeDataString(to.AbsolutePath.TrimStart('/')) + Uri.UnescapeDataString(to.Fragment) : null;

    private XDocument Xml(string path)
    {
        // XDocument is walked by recursion below: the nesting is checked first.
        using (var check = Open(path, MaxListBytes))
            while (check.Read())
                if (check.Depth > MaxDepth) throw new InvalidDataException("nested too deep");
        using var xml = Open(path, MaxListBytes);
        return XDocument.Load(xml, LoadOptions.PreserveWhitespace);
    }

    private XmlReader Open(string path, int maxBytes = MaxFileBytes)
    {
        if (!_files.TryGetValue(path, out var file)) throw new InvalidDataException("a file of the book is missing");
        // XML knows five named entities and no DTD is read: the rest (&nbsp;) become characters here.
        var text = NamedEntity.Replace(Text(file, maxBytes), m => m.Groups[1].Value is "amp" or "lt" or "gt" or "quot" or "apos" ? m.Value : WebUtility.HtmlDecode(m.Value));
        return XmlReader.Create(new StringReader(text), new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null });
    }

    /// <summary>The file, as it unpacks and not as its header says: a small archive can hold a huge file.</summary>
    private string Text(ZipArchiveEntry file, int maxBytes)
    {
        _ct.ThrowIfCancellationRequested();
        using var packed = file.Open();
        using var bytes = new MemoryStream();
        var buffer = new byte[81920];
        int n;
        while ((n = packed.Read(buffer)) > 0)
        {
            if (bytes.Length + n > maxBytes || (_read += n) > MaxReadBytes) throw new InvalidDataException("too large");
            bytes.Write(buffer, 0, n);
        }
        bytes.Position = 0;
        using var reader = new StreamReader(bytes, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        return reader.ReadToEnd();
    }
}
