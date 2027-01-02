using System.Xml;
using Application.Library;
using Application.Sync;
using Application.Transitional;
using Contracts.Sync;
using Microsoft.Extensions.Logging;

namespace Application.Reading;

/// <summary>
/// One chapter's text for the reader's assistant (ADR-043): read from the EPUB on each request and kept nowhere. Without
/// <c>ahead</c> it gives what the reader has read, the chapter they are in and the next one.
/// </summary>
public sealed class ChapterTextService(
    IBookAccess library, IChapterLookup chapters, IReadingStateRepository states, ILibraryFileStore files, ILogger<ChapterTextService> logger)
{
    /// <summary>A longer chapter is a book with no chapters of its own, or a broken one.</summary>
    internal const int MaxChars = 3_000_000;

    /// <summary>A chapter that is more of the book than this is given up to the reader's place, not whole.</summary>
    internal const decimal LargeChapter = 0.25m;

    /// <summary>How far past the reader's place the text of a large chapter goes, as a part of the book.</summary>
    internal const decimal Lookahead = 0.05m;

    /// <summary>A position at a chapter's first page can be a rounding before the chapter's start.</summary>
    private const decimal Rounding = 0.0005m;

    // ponytail: one book at a time, so that hostile books cannot add up in memory. A real chapter takes some 30 ms; allow more when readers wait.
    private readonly SemaphoreSlim _oneBook = new(1);

    public async Task<SyncResult> GetAsync(Guid userId, Guid bookId, string chapterKey, bool ahead, CancellationToken ct)
    {
        if (await library.GetAsync(userId, bookId, ct) is not { } book) return SyncResult.BookNotFound;
        if (book.RemovedAt is not null) return SyncResult.BookRemoved(book);
        if (book.CurrentFile is not { } file) return SyncResult.Fail(SyncCodes.NoContent);
        if (await chapters.ListTocAsync(userId, bookId, file.Id, ct) is not { } toc) return SyncResult.TocNotSynced;
        if (toc.FirstOrDefault(c => c.ChapterKey == chapterKey) is not { } chapter) return SyncResult.ChapterNotFound;
        if (file.Format != "epub") return SyncResult.Fail(SyncCodes.ChapterUnreadable);

        var state = await states.GetAsync(userId, bookId, ct);
        var reached = state is null ? 0 : state.CompletedAt is not null ? 1 : Math.Max(state.BookFraction, state.FrontierFraction ?? 0);
        // Entries that start in one file have one fraction: a chapter and its subsections are one step.
        var starts = toc.Select(c => c.Fraction).Distinct().Order().ToList();
        var here = Math.Max(0, starts.FindLastIndex(s => s <= reached + Rounding));
        var step = starts.IndexOf(chapter.Fraction);
        var all = ahead || state?.CompletedAt is not null;
        if (!all && step > here + 1) return SyncResult.Fail(SyncCodes.ChapterAhead);

        if (file.ServerStorageKey is not { } key || files.Locate(key) is not { } path) return SyncResult.Fail(SyncCodes.NoContent);
        EpubChapter? read;
        await _oneBook.WaitAsync(ct);
        try
        {
            await using var bytes = File.OpenRead(path);
            using var epub = new EpubText(bytes, ct);
            read = epub.Read(chapter.ChapterKey, chapter.Title, chapter.Section, MaxChars);
        }
        catch (Exception e) when (e is InvalidDataException or XmlException or NotSupportedException)
        {
            // No text of the book in the log: the type and the ids only.
            logger.LogInformation("The EPUB {FileId} gave no text for {ChapterKey}: {Error}", file.Id, chapterKey, e.GetType().Name);
            read = null;
        }
        finally
        {
            _oneBook.Release();
        }
        if (read is null) return SyncResult.Fail(SyncCodes.ChapterUnreadable);

        var text = read.Text;
        var size = (step + 1 < starts.Count ? starts[step + 1] : 1) - chapter.Fraction;
        if (!all && size > LargeChapter)
        {
            var end = (reached + Lookahead - chapter.Fraction) / size * read.SpanLength - read.Offset;
            if (end <= 0) return SyncResult.Fail(SyncCodes.ChapterAhead);
            if (end < text.Length) text = text[..WholeParagraphs(text, (int)end)];
        }
        // Chapters of one file have one fraction: where this one starts comes from the text.
        var start = chapter.Fraction + (read.SpanLength > 0 ? size * read.Offset / read.SpanLength : 0);
        return SyncResult.Ok(new ChapterTextDto(bookId, file.Id, chapterKey, chapter.Title, text,
            Ahead: start > reached + Rounding, StopsAtPlace: text.Length < read.Text.Length));
    }

    /// <summary>The end of the last whole paragraph before <paramref name="end"/>; in a first paragraph that long, <paramref name="end"/> itself.</summary>
    private static int WholeParagraphs(string text, int end)
    {
        var at = end > 0 ? text.LastIndexOf("\n\n", end - 1, StringComparison.Ordinal) : 0;
        if (at > 0) return at;
        return end > 0 && char.IsLowSurrogate(text[end]) ? end - 1 : end;
    }
}
