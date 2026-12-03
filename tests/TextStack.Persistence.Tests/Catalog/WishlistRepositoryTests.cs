using Application.Catalog;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Catalog;

/// <summary>The "Want to read" list (#1752): a reader keeps a book found in Open Library, then removes it.</summary>
public class WishlistRepositoryTests(PostgresFixture db)
{
    private readonly WishlistRepository _repo = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static WishlistItem Dune(Guid userId, Guid? id = null) =>
        new() { Id = id ?? Guid.NewGuid(), UserId = userId, WorkKey = "OL893415W", Title = "Dune", Author = "Frank Herbert", CoverId = 11481354 };

    [Fact]
    public async Task AddAsync_ReaderWantsABookTwiceFromTwoDevices_OneRowTheSecondAnswersTheFirst()
    {
        var reader = await db.NewReaderAsync();
        var phone = Dune(reader);

        var first = await _repo.AddAsync(phone, Ct);
        var replay = await _repo.AddAsync(phone, Ct);
        var laptop = await _repo.AddAsync(Dune(reader), Ct);

        Assert.Equal((phone.Id, true), (first!.Value.Item.Id, first.Value.Created));
        Assert.Equal((phone.Id, false), (replay!.Value.Item.Id, replay.Value.Created));
        Assert.Equal((phone.Id, false), (laptop!.Value.Item.Id, laptop.Value.Created));
        var row = Assert.Single(await _repo.ListAsync(reader, Ct));
        Assert.Equal(("OL893415W", "Dune", "Frank Herbert", (int?)11481354), (row.WorkKey, row.Title, row.Author, row.CoverId));
    }

    [Fact]
    public async Task AddAsync_IdTakenByAnotherReadersBook_RefusedAndNothingStored()
    {
        var (anna, vasyl) = (await db.NewReaderAsync(), await db.NewReaderAsync());
        var annas = Dune(anna);
        await _repo.AddAsync(annas, Ct);

        var taken = await _repo.AddAsync(Dune(vasyl, annas.Id), Ct);

        Assert.Null(taken);
        Assert.Empty(await _repo.ListAsync(vasyl, Ct));
    }

    [Fact]
    public async Task RemoveAsync_ReaderRemovesTheBook_ListEmptyAndOnlyTheOwnerCanRemove()
    {
        var (reader, stranger) = (await db.NewReaderAsync(), await db.NewReaderAsync());
        var item = Dune(reader);
        await _repo.AddAsync(item, Ct);

        Assert.False(await _repo.RemoveAsync(stranger, item.Id, Ct));
        Assert.True(await _repo.RemoveAsync(reader, item.Id, Ct));

        Assert.Empty(await _repo.ListAsync(reader, Ct));
    }
}
