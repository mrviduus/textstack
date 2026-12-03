using Application.Catalog;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Catalog;

/// <summary>The "Want to read" list (#1752, users.wishlist since 0023): a reader keeps a book found in Open Library, then removes it.</summary>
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
    public async Task AddAsync_IdOfAnotherReadersBook_StoredForEach()
    {
        var (anna, vasyl) = (await db.NewReaderAsync(), await db.NewReaderAsync());
        var annas = Dune(anna);
        await _repo.AddAsync(annas, Ct);

        var vasyls = await _repo.AddAsync(Dune(vasyl, annas.Id), Ct);

        Assert.Equal((annas.Id, true), (vasyls!.Value.Item.Id, vasyls.Value.Created));
        Assert.Single(await _repo.ListAsync(anna, Ct));
        Assert.Single(await _repo.ListAsync(vasyl, Ct));
    }

    [Fact]
    public async Task AddAsync_IdOfTheReadersOtherBook_RefusedAndNothingStored()
    {
        var reader = await db.NewReaderAsync();
        var dune = Dune(reader);
        await _repo.AddAsync(dune, Ct);

        var taken = await _repo.AddAsync(new() { Id = dune.Id, UserId = reader, WorkKey = "OL46125W", Title = "Foundation" }, Ct);

        Assert.Null(taken);
        Assert.Equal([dune.Id], (await _repo.ListAsync(reader, Ct)).Select(i => i.Id));
    }

    [Fact]
    public async Task ListAsync_ThreeBooksWanted_NewestFirstWithEveryField()
    {
        var reader = await db.NewReaderAsync();
        var dune = Dune(reader);
        var foundation = new WishlistItem { Id = Guid.NewGuid(), UserId = reader, WorkKey = "OL46125W", Title = "Foundation" };
        var solaris = new WishlistItem { Id = Guid.NewGuid(), UserId = reader, WorkKey = "OL1W", Title = "Solaris" };
        foreach (var item in new[] { dune, foundation, solaris }) await _repo.AddAsync(item, Ct);
        await _repo.RemoveAsync(reader, foundation.Id, Ct);

        var list = await _repo.ListAsync(reader, Ct);

        Assert.Equal([solaris.Id, dune.Id], list.Select(i => i.Id));
        Assert.Equal((reader, "Frank Herbert", (int?)11481354), (list[1].UserId, list[1].Author, list[1].CoverId));
        Assert.Equal(((string?)null, (int?)null), (list[0].Author, list[0].CoverId));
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
