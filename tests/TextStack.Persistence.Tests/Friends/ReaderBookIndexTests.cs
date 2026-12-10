using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Friends;

/// <summary>
/// Anya types in the search field and sees the books of other readers (#1876): her friends' books and the books of
/// readers who show themselves on cards. Never her own, never a guest's, never a hidden stranger's.
/// </summary>
public class ReaderBookIndexTests(PostgresFixture db)
{
    private readonly ReaderBookIndex _index = new(db.DataSource);
    private readonly FriendRepository _friends = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<Guid> ReaderAsync(bool discoverable = true, bool isGuest = false)
    {
        var id = await db.NewReaderAsync(isGuest);
        await db.ExecAsync("UPDATE users SET discoverable = @discoverable WHERE id = @id", new { id, discoverable });
        return id;
    }

    private async Task MakeFriendsAsync(Guid a, Guid b)
    {
        var (_, request) = await _friends.RequestAsync(new() { Id = Guid.NewGuid(), FromUserId = a, ToUserId = b, WorkKey = null, BookTitle = null }, Ct);
        await _friends.DecideAsync(b, request!.Id, friends: true, Ct);
    }

    [Fact]
    public async Task FindAsync_FriendHiddenStrangerShownAndOthers_OnlyFriendAndShownStrangerOnePerTitle()
    {
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, friend, shown) = (await ReaderAsync(), await ReaderAsync(discoverable: false), await ReaderAsync());
        var (hidden, guest) = (await ReaderAsync(discoverable: false), await ReaderAsync(isGuest: true));
        // The hidden friend asks: a request goes only to a discoverable account.
        await MakeFriendsAsync(friend, anya);
        await db.NewBookAsync(friend, $"Saga {id} – The Guide: Volume 2");
        await db.NewBookAsync(shown, $"saga {id} - the guide");
        await db.NewBookAsync(hidden, $"Saga {id} - The Guide");
        await db.NewBookAsync(guest, $"Saga {id} - The Guide");
        await db.NewBookAsync(anya, $"Saga {id} - The Guide");

        var book = Assert.Single(await _index.FindAsync(anya, $"saga {id} - the", 5, Ct));

        Assert.Equal((2, 1), (book.Readers, book.Friends));
    }

    [Fact]
    public async Task FindAsync_WordOfTheSubtitleAndAStart_TheStartFirst()
    {
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        await db.NewBookAsync(vasyl, $"Another book: {id} inside");
        await db.NewBookAsync(vasyl, $"{id} at the start");

        var books = await _index.FindAsync(anya, id, 5, Ct);

        Assert.Equal([$"{id} at the start", $"Another book: {id} inside"], books.Select(b => b.Title));
    }
}
