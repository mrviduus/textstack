using Application.Library;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Library;

/// <summary>
/// The Worker takes the books with no description for a look in Open Library (#1877): uploads with an author only,
/// the newest first. A claim is a lease of one hour; a description or "no match" ends it for good. A description
/// lands only on a book that still has none, on the same revision, with a new updated_at for the library feed.
/// </summary>
public class BookDescriptionStoreTests(PostgresFixture db)
{
    private readonly BookDescriptionStore _store = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // The database is shared, and a claim reads every book: only this reader's books are checked.
    private async Task<List<Guid>> ClaimedAsync(Guid reader) =>
        [.. (await _store.ClaimAsync(1000, Ct)).Where(b => b.UserId == reader).Select(b => b.BookId)];

    private async Task<Guid> ReaderAsync() => await db.NewReaderAsync();

    private async Task<Guid> UploadAsync(Guid reader, string title, string? author = "Ann Writer")
    {
        var book = await db.NewBookAsync(reader, title);
        await db.ExecAsync("UPDATE books SET author = @author, origin = '{\"kind\":\"upload\"}' WHERE id = @id", new { author, id = book.Id });
        return book.Id;
    }

    [Fact]
    public async Task ClaimAsync_UploadsClipsAndBooksWithoutAuthorOrWithADescription_OnlyTheUploadWithAnAuthorOnce()
    {
        var reader = await ReaderAsync();
        var plain = await UploadAsync(reader, "Plain");
        var described = await UploadAsync(reader, "Described");
        await UploadAsync(reader, "No author", author: null);
        var clip = await UploadAsync(reader, "A clipped page");
        await db.ExecAsync("UPDATE books SET description = 'From the file' WHERE id = @id", new { id = described });
        // Never sent to Open Library: a clip of a web page (the privacy policy says uploads only).
        await db.ExecAsync("UPDATE books SET origin = '{\"kind\":\"clip\"}' WHERE id = @id", new { id = clip });

        Assert.Equal([plain], await ClaimedAsync(reader));
        // Leased: not claimed again within the hour.
        Assert.Empty(await ClaimedAsync(reader));
    }

    [Fact]
    public async Task ClaimAsync_LeaseOver_TheBookComesBack()
    {
        var reader = await ReaderAsync();
        var book = await UploadAsync(reader, "Waits");
        Assert.Equal([book], await ClaimedAsync(reader));

        // Open Library was down, or the Worker stopped: no answer, and the lease runs out.
        await db.ExecAsync("UPDATE books SET description_lookup_at = now() - interval '1 minute' WHERE id = @id", new { id = book });

        Assert.Equal([book], await ClaimedAsync(reader));
    }

    [Fact]
    public async Task SaveAndNoMatch_ClaimedBooks_DoneForGoodSameRevisionNewUpdatedAtNoOverwrite()
    {
        var reader = await ReaderAsync();
        var (found, missing) = (await UploadAsync(reader, "Found"), await UploadAsync(reader, "Missing"));
        var claimed = (await _store.ClaimAsync(1000, Ct)).Where(b => b.UserId == reader).ToList();
        var (revision, updated) = (await db.ScalarAsync<long>("SELECT revision FROM books WHERE id = @id", new { id = found }),
                                   await db.ScalarAsync<DateTimeOffset>("SELECT updated_at FROM books WHERE id = @id", new { id = found }));

        await _store.SaveAsync(claimed.Single(b => b.BookId == found), "From Open Library", Ct);
        await _store.SaveAsync(claimed.Single(b => b.BookId == found), "Another", Ct);
        await _store.NoMatchAsync(claimed.Single(b => b.BookId == missing), Ct);

        Assert.Equal(("From Open Library", revision),
            (await db.ScalarAsync<string>("SELECT description FROM books WHERE id = @id", new { id = found }),
             await db.ScalarAsync<long>("SELECT revision FROM books WHERE id = @id", new { id = found })));
        Assert.True(await db.ScalarAsync<DateTimeOffset>("SELECT updated_at FROM books WHERE id = @id", new { id = found }) > updated);
        // Done for good, even when the lease would be over.
        await db.ExecAsync("UPDATE books SET description = NULL WHERE id = @id", new { id = found });
        Assert.Empty(await ClaimedAsync(reader));
    }

    [Fact]
    public async Task ClaimAsync_TheReaderClearedTheFilesDescription_NeverLookedUp()
    {
        // #1917: the reader's change of the description ends the look in Open Library: a cleared one stays cleared.
        var reader = await ReaderAsync();
        var book = await UploadAsync(reader, "Cleared");
        await db.ExecAsync("UPDATE books SET description = 'From the file' WHERE id = @id", new { id = book });
        var revision = await db.ScalarAsync<long>("SELECT revision FROM books WHERE id = @id", new { id = book });

        var edit = await new LibraryRepository(db.DataSource).UpdateMetadataAsync(reader, book,
            new BookMetadata("Cleared", "Ann Writer", null, null, null, null, []), revision, Ct);

        Assert.True(edit.Accepted);
        Assert.Empty(await ClaimedAsync(reader));
    }

    [Fact]
    public async Task SaveAsync_TheReaderClearedTheDescriptionDuringTheLease_NotWritten()
    {
        // #1917: claimed, then the reader wrote a description and cleared it: the Worker's answer is not written.
        var reader = await ReaderAsync();
        var book = await UploadAsync(reader, "Leased");
        var claimed = (await _store.ClaimAsync(1000, Ct)).Single(b => b.BookId == book);
        await db.ExecAsync("UPDATE books SET description_lookup_at = 'infinity' WHERE id = @id", new { id = book });

        await _store.SaveAsync(claimed, "From Open Library", Ct);

        Assert.Null(await db.ScalarAsync<string?>("SELECT description FROM books WHERE id = @id", new { id = book }));
    }
}
