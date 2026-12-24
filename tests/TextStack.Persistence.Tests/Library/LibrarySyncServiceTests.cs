using System.Text.Json;
using Application.Library;
using Application.Sync;
using Application.Transitional;
using Contracts.Sync;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Library;

/// <summary>The /me/v2 library use cases over the real repository.</summary>
public class LibrarySyncServiceTests(PostgresFixture db)
{
    private readonly LibrarySyncService _service = new(new LibraryRepository(db.DataSource));
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task ImportAsync_EmptyBookOrFileId_IsInvalidPayload()
    {
        var file = new BookFileRequest(Guid.Empty, PostgresFixture.PayloadSha256("x"), 1024, "book.epub", "epub", null, null);
        var request = new ImportBookRequest("A book", null, null, null, null, null, null, file);

        var emptyBook = await _service.ImportAsync(Guid.NewGuid(), Guid.Empty, request with { File = file with { Id = Guid.NewGuid() } }, Ct);
        var emptyFile = await _service.ImportAsync(Guid.NewGuid(), Guid.NewGuid(), request, Ct);

        Assert.Equal(("bookId", "file.id"), (((SyncError)emptyBook.Body!).Field, ((SyncError)emptyFile.Body!).Field));
    }

    // ADR-033 P3: the reader writes a superseded version's TOC too, and the chapters list reads it back in its order.
    [Fact]
    public async Task SetTocAsync_ReaderToc_ServesTheChaptersAndLeavesAnotherUsersFileAlone()
    {
        var book = await db.NewReaderWithBookAsync();
        var superseded = book.CurrentFile!.Id;
        await db.ReplaceFileAsync(book);
        var other = await db.NewReaderWithBookAsync();
        var toc = JsonSerializer.Deserialize<JsonElement>("""
            [{"key":"toc-1","title":"Chapter I","depth":0,"fraction":0},{"key":"toc-0","title":"Prologue","depth":1,"fraction":0.25}]
            """);
        var library = new LibraryRepository(db.DataSource);
        var chapters = new ChapterReadService(new BookAccess(library));

        var written = await _service.SetTocAsync(book.UserId, book.Id, superseded, toc, Ct);
        var foreign = await _service.SetTocAsync(book.UserId, other.Id, other.CurrentFile!.Id, toc, Ct);

        Assert.Equal((204, 404), (written.Status, foreign.Status));
        var list = Assert.IsType<FileChaptersDto>((await chapters.ListAsync(book.UserId, book.Id, superseded, Ct)).Body);
        Assert.Equal([("toc-1", 0, "Chapter I", 0, 0m), ("toc-0", 1, "Prologue", 1, 0.25m)],
            list.Items.Select(c => (c.ChapterKey, c.ChapterNumber, c.Title, c.Depth, c.Fraction)));
        Assert.Null((await library.GetFileAsync(other.UserId, other.Id, other.CurrentFile.Id, Ct))!.Toc);
        Assert.Equal((true, false), ((await library.GetFileAsync(book.UserId, book.Id, superseded, Ct))!.HasToc, (await library.GetAsync(other.UserId, other.Id, Ct))!.CurrentFile!.HasToc));
    }
}
