using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Contracts.Sync;

namespace TextStack.Ai.Mcp.Http;

/// <summary>
/// The my-library tools on the V2 sync API (#1346): uploads, their tables of contents, highlights, insights and
/// reading state under <c>/me/v2</c>, answered in the shapes the tool catalog maps. No chapter text (ADR-033 P4): the
/// assistant reads what the reader shares. A V2 chapter's key is its slug; its id is minted here from the file and
/// the key (<see cref="ChapterId"/>), so listing and saving agree.
/// </summary>
public sealed partial class TextStackApiClient
{
    // ponytail: the bridge reads whole feeds (500 rows a request) per call; one reader's library is small. A
    // server-side single-book or per-book read when a library outgrows a few thousand rows.

    /// <summary>Every row of a <c>/me/v2</c> change feed; the first refusal instead of a partial list.</summary>
    private async Task<ApiResult<List<T>>> PullAllAsync<T>(string feed, CancellationToken ct)
    {
        var rows = new List<T>();
        string? cursor = null;
        do
        {
            var url = $"{feed}?limit={FeedPage}" + (cursor is null ? "" : $"&cursor={Uri.EscapeDataString(cursor)}");
            var result = await SendAsync<object>(HttpMethod.Get, url, null, ct);
            if (result.Error is { } refused) return new(null, refused, result.Status, result.Code);
            var page = result.Value.Deserialize<ChangeFeedDto<T>>(JsonOptions)
                ?? throw new JsonException($"{feed} page was empty");
            rows.AddRange(page.Items);
            cursor = page.HasMore ? page.Cursor : null;
        } while (cursor is not null);
        return new(rows, null);
    }

    /// <summary>The caller's live books; a refusal throws, which the catalog reports as a tool error.</summary>
    private async Task<List<BookDto>> BooksAsync(CancellationToken ct)
    {
        var books = await PullAllAsync<BookDto>("/me/v2/library/changes", ct);
        if (books.Error is { } e) throw new HttpRequestException(e, null, books.Status);
        return books.Value!.Where(b => b.RemovedAt is null).ToList();
    }

    private async Task<BookDto?> BookAsync(Guid bookId, CancellationToken ct) =>
        (await BooksAsync(ct)).FirstOrDefault(b => b.Id == bookId);

    private async Task<IReadOnlyList<ChapterHeadingDto>> ChaptersAsync(Guid bookId, Guid fileId, CancellationToken ct)
    {
        var listed = await SendAsync<object>(HttpMethod.Get, $"/me/v2/books/{bookId}/files/{fileId}/chapters", null, ct);
        // Never "no chapters" for a list that did not come: the book was just read, so any refusal is an error.
        if (listed.Error is { } e) throw new HttpRequestException(e, null, listed.Status);
        return listed.Value.Deserialize<FileChaptersDto>(JsonOptions)?.Items ?? [];
    }

    /// <summary>A read's refusal: 404 is "not there" (the tool says so), anything else is the tool's error.</summary>
    private static void ThrowUnlessNotFound(ApiResult<JsonElement> read)
    {
        if (read.Status is not HttpStatusCode.NotFound) throw new HttpRequestException(read.Error, null, read.Status);
    }

    /// <summary>A write's refusal: a 4xx is the tool's "rejected" answer, a 5xx (or none) its error.</summary>
    private static void ThrowIfServerFault(ApiResult<JsonElement> write)
    {
        if (write.Status is null || (int)write.Status >= 500) throw new HttpRequestException(write.Error, null, write.Status);
    }

    /// <summary>A V2 chapter's id for the tools: stable per (file, key), so a listed id saves into the same chapter.</summary>
    internal static Guid ChapterId(Guid fileId, string chapterKey) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes($"{fileId:D}\n{chapterKey}")).AsSpan(0, 16));

    public async Task<UserBookDetailJson?> GetMyBookAsync(Guid bookId, CancellationToken ct)
    {
        if (await BookAsync(bookId, ct) is not { } book) return null;
        var file = book.CurrentFile;
        var chapters = file is null ? [] : await ChaptersAsync(bookId, file.Id, ct);
        return new UserBookDetailJson(book.Id, book.Title, book.Id.ToString(), book.Language ?? "", book.Author, book.Description,
            book.Genre, book.PublishedYear, file?.Format == "pdf",
            chapters.Select(c => new UserChapterSummaryJson(ChapterId(file!.Id, c.ChapterKey), c.ChapterNumber, c.ChapterKey, c.Title, c.Depth, c.Fraction)).ToList());
    }

    /// <summary>
    /// Adds and removes tags on the caller's books (<c>PATCH /me/v2/books/{id}</c>, on the revision just read). A tag
    /// the library already has keeps its spelling ("philosophy" becomes "Philosophy"); every other tag stays.
    /// </summary>
    public async Task<IReadOnlyList<TagChangeJson>> ChangeTagsAsync(
        IReadOnlyList<(Guid BookId, string[] Add, string[] Remove)> changes, CancellationToken ct)
    {
        var books = (await BooksAsync(ct)).ToDictionary(b => b.Id);
        var known = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in books.Values.SelectMany(b => b.Tags)) known.TryAdd(t, t);

        var results = new List<TagChangeJson>(changes.Count);
        foreach (var (bookId, add, remove) in changes)
        {
            if (!books.TryGetValue(bookId, out var book))
            {
                results.Add(new(bookId, "not_found", null, "no uploaded book with this id"));
                continue;
            }
            var tags = book.Tags.Where(t => !remove.Contains(t, StringComparer.OrdinalIgnoreCase)).ToList();
            foreach (var a in add)
            {
                var spelled = known.TryGetValue(a, out var k) ? k : a;
                known.TryAdd(spelled, spelled);
                if (!tags.Contains(spelled, StringComparer.OrdinalIgnoreCase)) tags.Add(spelled);
            }
            if (tags.SequenceEqual(book.Tags))
            {
                results.Add(new(bookId, "unchanged", tags, null));
                continue;
            }
            var patched = await SendAsync(HttpMethod.Patch, $"/me/v2/books/{bookId}", new { expectedRevision = book.Revision, tags }, ct);
            if (patched.Error is { } e)
            {
                ThrowIfServerFault(patched);
                results.Add(new(bookId, "rejected", book.Tags, e));
                continue;
            }
            // The same book twice in one call: the next change starts from this one's tags and revision.
            books[bookId] = patched.Value.Deserialize<BookDto>(JsonOptions) ?? book with { Tags = [.. tags], Revision = book.Revision + 1 };
            results.Add(new(bookId, "updated", tags, null));
        }
        return results;
    }

    /// <summary>
    /// The details of one of the caller's books (<c>PATCH /me/v2/books/{id}</c>, on the revision just read): a null
    /// argument stays as it is, an empty one clears the field. Null when the caller has no such book; a 4xx refusal is the message.
    /// </summary>
    public async Task<ApiResult<UpdatedBookJson>?> UpdateBookAsync(
        Guid bookId, string? title, string? author, string? description, string? genre, int? publishedYear, CancellationToken ct)
    {
        if (await BookAsync(bookId, ct) is not { } book) return null;
        var previous = new Dictionary<string, object?>();
        var patch = new Dictionary<string, object?> { ["expectedRevision"] = book.Revision };
        void Change(string field, object? old, object? given)
        {
            if (given is null) return;
            var value = given is string s ? (string.IsNullOrWhiteSpace(s) ? null : s.Trim()) : given;
            if (Equals(old, value)) return;
            (previous[field], patch[field]) = (old, value);
        }
        Change("title", book.Title, title);
        Change("author", book.Author, author);
        Change("description", book.Description, description);
        Change("genre", book.Genre, genre);
        Change("publishedYear", book.PublishedYear, publishedYear);

        if (previous.Count > 0)
        {
            var saved = await SendAsync(HttpMethod.Patch, $"/me/v2/books/{bookId}", patch, ct);
            if (saved.Error is { } refused)
            {
                ThrowIfServerFault(saved);
                return new(null, refused, saved.Status, saved.Code);
            }
            book = saved.Value.Deserialize<BookDto>(JsonOptions)!;
        }
        return new(new UpdatedBookJson(book.Id, book.Title, book.Author, book.Description, book.Genre, book.PublishedYear, previous.Count > 0, previous), null);
    }

    /// <summary>
    /// V2 has no full-text search: the query matches the title or the author; <paramref name="tags"/> (comma-separated)
    /// must all be on the book, case-insensitive.
    /// </summary>
    public async Task<IReadOnlyList<UserBookSearchHitJson>> SearchMyLibraryAsync(string query, string? tags, CancellationToken ct)
    {
        var q = query.Trim();
        var wanted = (tags ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return (await BooksAsync(ct))
            .Where(b => b.Title.Contains(q, StringComparison.OrdinalIgnoreCase) || b.Author?.Contains(q, StringComparison.OrdinalIgnoreCase) == true)
            .Where(b => wanted.All(t => b.Tags.Contains(t, StringComparer.OrdinalIgnoreCase)))
            .Select(b => new UserBookSearchHitJson(b.Id, b.Title, b.Author, null, b.Language ?? "", 1, null, null, b.Tags))
            .ToList();
    }

    public async Task<IReadOnlyList<HighlightJson>?> GetUserBookHighlightsAsync(Guid bookId, CancellationToken ct)
    {
        if (await BookAsync(bookId, ct) is not { } book) return null;
        var feed = await PullAllAsync<AnnotationDto>("/me/v2/annotations/changes", ct);
        if (feed.Error is { } e) throw new HttpRequestException(e, null, feed.Status);
        var tocs = new Dictionary<Guid, IReadOnlyList<ChapterHeadingDto>>();
        var highlights = new List<HighlightJson>();
        foreach (var a in feed.Value!.Where(a => a.BookId == bookId && a.DeletedAt is null).OrderBy(a => a.CreatedAt))
            highlights.Add(new(a.Id, null, await ChapterOfAsync(bookId, book.CurrentFile?.Id, a, tocs, ct), a.Color, a.SelectedText, a.NoteText, a.CreatedAt));
        return highlights;
    }

    /// <summary>
    /// An annotation's chapter id for the tools: its anchor's chapter key (an assistant's highlight); else (#1928, a
    /// highlight made in the reading screen, a CFI) the TOC entry of its spine file, for the book's current file only
    /// (an older version's chapters are not the ones get_my_book lists). <paramref name="tocs"/>: the TOC read once.
    /// </summary>
    private async Task<Guid?> ChapterOfAsync(Guid bookId, Guid? currentFileId, AnnotationDto a, Dictionary<Guid, IReadOnlyList<ChapterHeadingDto>> tocs, CancellationToken ct)
    {
        if (a.FileId is not { } fileId) return null;
        var (key, section) = PlaceOf(a.Locator);
        if (key is not null) return ChapterId(fileId, key);
        if (section is not { } sec || fileId != currentFileId) return null;
        if (!tocs.TryGetValue(fileId, out var toc))
        {
            // Replaced meanwhile (404): no chapter; any other refusal is the tool's error, never "no chapters".
            try { toc = await ChaptersAsync(bookId, fileId, ct); }
            catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound) { toc = []; }
            tocs[fileId] = toc;
        }
        return EntryOfSection(toc, sec) is { } entry ? ChapterId(fileId, entry.ChapterKey) : null;
    }

    /// <summary>
    /// What an annotation's locator places it by: a <c>textstack-anchor-v1</c>'s chapter key, or an <c>epub-cfi</c>'s
    /// spine file (0-based). Both null for any other scheme, and for a locator that does not parse (one bad row never
    /// fails a list).
    /// </summary>
    internal static (string? Key, int? Section) PlaceOf(string? locator)
    {
        if (locator is null) return (null, null);
        try
        {
            using var json = JsonDocument.Parse(locator);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("scheme", out var s) || s.ValueKind != JsonValueKind.String
                || !root.TryGetProperty("value", out var v)) return (null, null);
            if (s.GetString() == "textstack-anchor-v1")
                return (v.ValueKind == JsonValueKind.Object && v.TryGetProperty("chapterKey", out var k) && k.ValueKind == JsonValueKind.String ? k.GetString() : null, null);
            return s.GetString() == "epub-cfi" && v.ValueKind == JsonValueKind.String ? (null, SpineIndexOf(v.GetString()!)) : (null, null);
        }
        catch (JsonException) { return (null, null); }
    }

    /// <summary>The spine file (0-based) a CFI names (<c>epubcfi(/6/N…</c>, N even); null for another form.</summary>
    internal static int? SpineIndexOf(string cfi)
    {
        const string Prefix = "epubcfi(/6/";
        if (!cfi.StartsWith(Prefix, StringComparison.Ordinal)) return null;
        var rest = cfi.AsSpan(Prefix.Length);
        var digits = 0;
        while (digits < rest.Length && digits < 6 && char.IsAsciiDigit(rest[digits])) digits++;
        return int.TryParse(rest[..digits], out var n) && n >= 2 && n % 2 == 0 ? n / 2 - 1 : null;
    }

    /// <summary>
    /// The TOC entry a spine file's highlight is under (the book page's rule, chapterMap.ts): the first that starts in
    /// that file, else the last that starts in an earlier one. ponytail: the spine file is the precision. A TOC synced
    /// before #1913 has no spine files: none (the reading screen sends it again on its next open).
    /// </summary>
    internal static ChapterHeadingDto? EntryOfSection(IReadOnlyList<ChapterHeadingDto> toc, int section) =>
        toc.FirstOrDefault(e => e.Section == section)
        ?? toc.Where(e => e.Section is { } s && s < section).OrderBy(e => e.Section).LastOrDefault();

    /// <summary>
    /// <c>PUT /me/v2/annotations/{id}</c>: a synthesized text quote (no DOM here), as a
    /// <c>textstack-anchor-v1</c> on the chapter <paramref name="chapterId"/> names in the book's current file.
    /// </summary>
    public async Task<HighlightJson?> SaveUserBookHighlightAsync(
        Guid bookId, Guid chapterId, string color, string selectedText, string? noteText, CancellationToken ct)
    {
        // ponytail: no per-book ceiling on assistant highlights (an assistant's write is rate limited per user,
        // assistant-write); add one to the annotations write if an assistant ever floods a book.
        if ((await BookAsync(bookId, ct))?.CurrentFile is not { } file) return null;
        var chapter = (await ChaptersAsync(bookId, file.Id, ct)).FirstOrDefault(c => ChapterId(file.Id, c.ChapterKey) == chapterId);
        if (chapter is null) return null;

        const int max = SyncLimits.MaxSelectedText;
        // Cut as the server's text rule does: never between the halves of a surrogate pair.
        var text = selectedText.Length <= max ? selectedText : selectedText[..(char.IsHighSurrogate(selectedText[max - 1]) ? max - 1 : max)];
        var locator = JsonSerializer.SerializeToElement(new
        {
            version = 1,
            scheme = "textstack-anchor-v1",
            value = new { chapterKey = chapter.ChapterKey, prefix = "", exact = text, suffix = "", startOffset = 0, endOffset = text.Length, source = "mcp" },
        });
        var saved = await SendAsync(HttpMethod.Put, $"/me/v2/annotations/{Guid.NewGuid()}",
            new AnnotationRequest(null, bookId, file.Id, text, noteText, locator, color), ct);
        if (saved.Error is not null) { ThrowIfServerFault(saved); return null; }
        var a = saved.Value.Deserialize<AnnotationDto>(JsonOptions)!;
        return new HighlightJson(a.Id, null, chapterId, a.Color, a.SelectedText, a.NoteText, a.CreatedAt);
    }

    /// <summary>
    /// <c>PUT /me/v2/annotations/{id}</c> on the revision just read: a new note (empty clears it) or color; the quote and
    /// its place stay. Null when the book has no live highlight with this id; a 4xx refusal is the message.
    /// </summary>
    public async Task<ApiResult<HighlightJson>?> UpdateHighlightAsync(
        Guid bookId, Guid id, string? noteText, string? color, CancellationToken ct)
    {
        if (await BookAsync(bookId, ct) is null) return null;
        var feed = await PullAllAsync<AnnotationDto>("/me/v2/annotations/changes", ct);
        if (feed.Error is { } e) throw new HttpRequestException(e, null, feed.Status);
        if (feed.Value!.FirstOrDefault(a => a.Id == id && a.BookId == bookId && a.DeletedAt is null) is not { } a) return null;
        using var locator = a.Locator is null ? null : JsonDocument.Parse(a.Locator);
        var note = noteText is null ? a.NoteText : noteText.Length == 0 ? null : noteText;
        var saved = await SendAsync(HttpMethod.Put, $"/me/v2/annotations/{id}",
            new AnnotationRequest(a.Revision, a.BookId, a.FileId, a.SelectedText, note, locator?.RootElement, color ?? a.Color), ct);
        if (saved.Error is { } refused)
        {
            ThrowIfServerFault(saved);
            return new(null, refused, saved.Status, saved.Code);
        }
        var s = saved.Value.Deserialize<AnnotationDto>(JsonOptions)!;
        // #1928: the chapter by the list's rule, so the two tools give one highlight one chapter.
        var book = await BookAsync(bookId, ct);
        return new(new HighlightJson(s.Id, null, await ChapterOfAsync(bookId, book?.CurrentFile?.Id, s, [], ct),
            s.Color, s.SelectedText, s.NoteText, s.CreatedAt), null);
    }

    public async Task<IReadOnlyList<BookInsightJson>?> GetInsightsAsync(Guid bookId, CancellationToken ct)
    {
        var listed = await SendAsync<object>(HttpMethod.Get, $"/me/v2/books/{bookId}/insights", null, ct);
        if (listed.Error is not null) { ThrowUnlessNotFound(listed); return null; }
        return listed.Value.Deserialize<List<InsightDto>>(JsonOptions)!.Select(ToInsightJson).ToList();
    }

    public async Task<BookInsightJson?> SaveInsightAsync(Guid bookId, string? chapterSlug, string text, string? question, CancellationToken ct)
    {
        var saved = await SendAsync(HttpMethod.Post, $"/me/v2/books/{bookId}/insights", new InsightRequest(chapterSlug, text, question), ct);
        if (saved.Error is not null) { ThrowIfServerFault(saved); return null; }
        return ToInsightJson(saved.Value.Deserialize<InsightDto>(JsonOptions)!);
    }

    private static BookInsightJson ToInsightJson(InsightDto i) =>
        new(i.Id, null, i.BookId, i.ChapterKey, i.ChapterNumber, i.ChapterTitle, i.Text, i.Question, i.Source, i.CreatedAt, i.UpdatedAt);

    /// <summary>The chapter a <c>textstack-position-v1</c> reading position names; null for any other scheme.</summary>
    private static string? PositionChapterOf(string locator)
    {
        using var json = JsonDocument.Parse(locator);
        var root = json.RootElement;
        return root.TryGetProperty("scheme", out var s) && s.GetString() == "textstack-position-v1"
            && root.GetProperty("value").TryGetProperty("chapterSlug", out var key) ? key.GetString() : null;
    }

    private async Task<ReadingStateDto?> ReadingStateAsync(Guid bookId, CancellationToken ct)
    {
        var read = await SendAsync<object>(HttpMethod.Get, $"/me/v2/books/{bookId}/reading-state", null, ct);
        if (read.Error is not null) { ThrowUnlessNotFound(read); return null; }
        return read.Value.Deserialize<ReadingStateDto>(JsonOptions);
    }

    public async Task<UserBookProgressJson?> GetUserBookProgressAsync(Guid bookId, CancellationToken ct) =>
        await ReadingStateAsync(bookId, ct) is { } s
            ? new(await ChapterOfAsync(s, ct), null, (double)s.BookFraction, s.UpdatedAt)
            : null;

    /// <summary>
    /// The chapter a reading state is in: a <c>textstack-position-v1</c>'s key, else the last entry of its file's
    /// TOC that starts at or before the state's fraction; null when the TOC has no fractions (not synced yet).
    /// </summary>
    private async Task<string?> ChapterOfAsync(ReadingStateDto s, CancellationToken ct) =>
        PositionChapterOf(s.CurrentLocator)
        ?? (await ChaptersAsync(s.BookId, s.FileId, ct)).LastOrDefault(c => c.Fraction <= s.BookFraction)?.ChapterKey;

    /// <summary>
    /// <c>PUT /me/v2/books/{id}/reading-state</c> at the start of <paramref name="chapterSlug"/> (a <c>textstack-position-v1</c>,
    /// which the reader opens by <paramref name="percent"/>), on the revision just read; a finished book is completed now.
    /// </summary>
    public async Task<bool> SetUserBookProgressAsync(Guid bookId, string? chapterSlug, double? percent, CancellationToken ct)
    {
        if (chapterSlug is null || (await BookAsync(bookId, ct))?.CurrentFile is not { } file) return false;
        var current = await ReadingStateAsync(bookId, ct);
        var fraction = Math.Round((decimal)Math.Clamp(percent ?? 0, 0, 1), 6);
        var locator = JsonSerializer.SerializeToElement(new
        {
            version = 1,
            scheme = "textstack-position-v1",
            value = new { chapterSlug, chapterFraction = 0 },
        });
        var now = DateTimeOffset.UtcNow;
        var written = await SendAsync(HttpMethod.Put, $"/me/v2/books/{bookId}/reading-state",
            new ReadingStateRequest(current?.Revision, file.Id, locator, fraction, null, null, fraction >= 1 ? now : null, now), ct);
        return written.Error is null;
    }

    /// <summary>What the reader is reading now and finished this month.</summary>
    public async Task<ShelvesJson> GetShelvesAsync(CancellationToken ct) => (await ReadingAsync(ct)).Shelves;

    /// <summary>Every upload, opened or not.</summary>
    // ponytail: get_my_reading reads the feeds twice (shelves, then this); one read if it ever matters.
    public async Task<IReadOnlyList<MyBookJson>> GetMyBooksAsync(CancellationToken ct) => (await ReadingAsync(ct)).All;

    /// <summary>
    /// <c>get_my_reading</c>'s two reads: the uploads with their reading states. In progress = opened and not
    /// completed, last read first; finished this month = completed since the first of this (UTC) month.
    /// </summary>
    private async Task<(ShelvesJson Shelves, IReadOnlyList<MyBookJson> All)> ReadingAsync(CancellationToken ct)
    {
        var books = await BooksAsync(ct);
        var feed = await PullAllAsync<ReadingStateDto>("/me/v2/reading/changes", ct);
        if (feed.Error is { } e) throw new HttpRequestException(e, null, feed.Status);
        var states = feed.Value!.ToDictionary(s => s.BookId);
        // ponytail: one TOC read per opened book without a position-v1 key, in turn; batch it if a shelf grows large.
        var chapterOf = new Dictionary<Guid, string?>();
        foreach (var b in books)
            if (states.TryGetValue(b.Id, out var state)) chapterOf[b.Id] = await ChapterOfAsync(state, ct);

        var now = DateTimeOffset.UtcNow;
        var monthStart = new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero);
        ShelfItemJson Shelf(BookDto b, ReadingStateDto s) =>
            new(b.Id, "userbook", b.Title, b.Author, null, (double)s.BookFraction, s.UpdatedAt, chapterOf[b.Id]);
        var read = books.Where(b => states.ContainsKey(b.Id)).Select(b => (Book: b, State: states[b.Id])).ToList();
        var shelves = new ShelvesJson(
            read.Where(r => r.State.CompletedAt is null).OrderByDescending(r => r.State.UpdatedAt).Select(r => Shelf(r.Book, r.State)).ToList(),
            null,
            read.Where(r => r.State.CompletedAt >= monthStart).OrderByDescending(r => r.State.CompletedAt).Select(r => Shelf(r.Book, r.State)).ToList());
        var all = books.Select(b =>
        {
            var s = states.GetValueOrDefault(b.Id);
            return new MyBookJson(b.Id, b.Title, b.Id.ToString(), b.Author, "Ready", b.CurrentFile?.ChapterCount ?? 0,
                s is null ? null : (double)s.BookFraction, s is null ? null : chapterOf[b.Id], s?.CompletedAt, b.Tags);
        }).ToList();
        return (shelves, all);
    }
}
