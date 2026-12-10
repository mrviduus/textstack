using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Library;

/// <summary>
/// The Worker takes the books with no description for one look in Open Library (#1877): each book once, the newest
/// first; a description lands only on a book that still has none, with a new revision for the devices.
/// </summary>
public class BookDescriptionStoreTests(PostgresFixture db)
{
    private readonly BookDescriptionStore _store = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task ClaimSaveRelease_BooksOfOneReader_OnceEachAndOnlyWithNoDescription()
    {
        // The database is shared, and the claim reads every book: only this reader's books are checked.
        var reader = await db.NewReaderAsync();
        var plain = await db.NewBookAsync(reader, "Plain");
        var described = await db.NewBookAsync(reader, "Described");
        await db.ExecAsync("UPDATE books SET description = 'From the file' WHERE id = @id", new { id = described.Id });

        var claimed = (await _store.ClaimAsync(1000, Ct)).Where(b => b.UserId == reader).ToList();
        Assert.Equal("Plain", Assert.Single(claimed).Title);
        Assert.DoesNotContain(await _store.ClaimAsync(1000, Ct), b => b.UserId == reader);

        var revision = await db.ScalarAsync<long>("SELECT revision FROM books WHERE id = @id", new { id = plain.Id });
        await _store.SaveAsync(claimed[0], "From Open Library", Ct);
        Assert.Equal(("From Open Library", revision + 1),
            (await db.ScalarAsync<string>("SELECT description FROM books WHERE id = @id", new { id = plain.Id }),
             await db.ScalarAsync<long>("SELECT revision FROM books WHERE id = @id", new { id = plain.Id })));

        // A second save never overwrites a description; a release makes a book claimable again.
        await _store.SaveAsync(claimed[0], "Another", Ct);
        Assert.Equal("From Open Library", await db.ScalarAsync<string>("SELECT description FROM books WHERE id = @id", new { id = plain.Id }));
        await db.ExecAsync("UPDATE books SET description = NULL WHERE id = @id", new { id = plain.Id });
        await _store.ReleaseAsync(claimed[0], Ct);
        Assert.Contains(await _store.ClaimAsync(1000, Ct), b => b.BookId == plain.Id);
    }
}
