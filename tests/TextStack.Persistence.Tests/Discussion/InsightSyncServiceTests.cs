using Application.Discussion;
using Application.Library;
using Application.Sync;
using Application.Transitional;
using Contracts.Sync;
using Infrastructure.Persistence.Repositories;
using static TextStack.Persistence.Tests.PostgresFixture;

namespace TextStack.Persistence.Tests.Discussion;

/// <summary>ADR-033: an assistant's insight names a chapter of the TOC the reader synced; older ones under server keys stay.</summary>
public class InsightSyncServiceTests(PostgresFixture db)
{
    private readonly LibraryRepository _library = new(db.DataSource);
    private readonly BookInsightRepository _insights = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private InsightSyncService Service => new(new BookAccess(_library), _insights,
        new ChapterReadService(new BookAccess(_library)));

    [Fact]
    public async Task SaveAsync_AssistantOnABooksChapters_OnlyTocKeysLandAndOldKeysStayListedUnplaced()
    {
        var book = await db.NewReaderWithBookAsync();
        // Saved before ADR-033 under the server's key: no TOC entry has it.
        await _insights.SaveAsync(NewInsight(book, "ch-7", "old"), Ct);

        var beforeToc = await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("toc-2", "early", null), Assistant, Ct);
        await _library.SetTocAsync(book.UserId, book.Id, book.CurrentFile!.Id,
            """[{"key":"toc-1","title":"One","depth":0,"fraction":0},{"key":"toc-2","title":"Two","depth":0,"fraction":0.5}]""", Ct);
        var guessed = await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("ch-2", "guess", null), Assistant, Ct);
        var saved = await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("toc-2", "two", null), Assistant, Ct);
        await Service.SaveAsync(book.UserId, book.Id, new InsightRequest(null, "whole", null), Assistant, Ct);

        Assert.Equal((409, SyncCodes.ChapterNotFound, "This book's chapters are not known yet: open the book once in the reader."),
            (beforeToc.Status, Error(beforeToc).Code, Error(beforeToc).Message));
        Assert.Equal((409, "The file has no such chapter."), (guessed.Status, Error(guessed).Message));
        Assert.Equal((201, 1, "Two"), (saved.Status, ((InsightDto)saved.Body!).ChapterNumber, ((InsightDto)saved.Body!).ChapterTitle));
        // The whole book, then TOC order, then the old key with no chapter: listed, never dropped.
        var list = Assert.IsAssignableFrom<IReadOnlyList<InsightDto>>((await Service.ListAsync(book.UserId, book.Id, Ct)).Body);
        Assert.Equal([(null, null, "whole"), ("toc-2", "Two", "two"), ("ch-7", null, "old")],
            list.Select(i => (i.ChapterKey, i.ChapterTitle, i.Text)));
    }

    [Fact]
    public async Task SaveAsync_ReaderNotes_EditOnlyTheReadersOwnAndDeleteEither()
    {
        // #1959: a note of the reader on a chapter the assistant wrote about, edited, then both deleted.
        var book = await db.NewReaderWithBookAsync();
        await _library.SetTocAsync(book.UserId, book.Id, book.CurrentFile!.Id,
            """[{"key":"toc-1","title":"One","depth":0,"fraction":0}]""", Ct);
        var assistant = (InsightDto)(await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("toc-1", "theirs", null), Assistant, Ct)).Body!;
        var first = await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("toc-1", "mine", null), Reader, Ct);
        var edited = await Service.SaveAsync(book.UserId, book.Id, new InsightRequest("toc-1", "mine, edited", null), Reader, Ct);

        Assert.Equal((201, 200), (first.Status, edited.Status));
        Assert.Equal(((InsightDto)first.Body!).Id, ((InsightDto)edited.Body!).Id);
        var list = (IReadOnlyList<InsightDto>)(await Service.ListAsync(book.UserId, book.Id, Ct)).Body!;
        Assert.Equal([("mcp", "theirs"), ("reader", "mine, edited")], list.OrderBy(i => i.Source).Select(i => (i.Source, i.Text)));

        Assert.Equal(204, (await Service.DeleteAsync(book.UserId, assistant.Id, Ct)).Status);
        Assert.Equal(204, (await Service.DeleteAsync(book.UserId, ((InsightDto)first.Body!).Id, Ct)).Status);
        Assert.Equal(404, (await Service.DeleteAsync(book.UserId, assistant.Id, Ct)).Status);
        Assert.Empty((IReadOnlyList<InsightDto>)(await Service.ListAsync(book.UserId, book.Id, Ct)).Body!);
    }

    private const string Assistant = Domain.Discussion.BookInsight.FromAssistant;
    private const string Reader = Domain.Discussion.BookInsight.FromReader;

    private static SyncError Error(SyncResult result) => Assert.IsType<SyncError>(result.Body);
}
