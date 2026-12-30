using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Friends;

/// <summary>
/// Anya types in the search field and sees the books of other readers (#1876): the books of readers who show
/// themselves on cards, friends or not. Never her own, never a guest's, never a hidden reader's.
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
    public async Task FindAsync_ShownAndHiddenReadersAndGuest_OnlyTheShownOnePerTitle()
    {
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, friend, shown) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        var (hiddenFriend, hidden, guest) = (await ReaderAsync(discoverable: false), await ReaderAsync(discoverable: false), await ReaderAsync(isGuest: true));
        await MakeFriendsAsync(friend, anya);
        // The hidden friend asks: a request goes only to a discoverable account.
        await MakeFriendsAsync(hiddenFriend, anya);
        await db.NewBookAsync(hiddenFriend, $"Saga {id} - The Guide");
        await db.NewBookAsync(hiddenFriend, $"Saga {id} - only the hidden friend has it");
        await db.NewBookAsync(friend, $"Saga {id} – The Guide: Volume 2");
        await db.NewBookAsync(shown, $"saga {id} - the guide");
        await db.NewBookAsync(hidden, $"Saga {id} - The Guide");
        await db.NewBookAsync(guest, $"Saga {id} - The Guide");

        var book = Assert.Single(await _index.FindAsync(anya, $"saga {id} - the", 5, Ct));

        Assert.Equal((2, 1), (book.Readers, book.Friends));
    }

    [Fact]
    public async Task FindAsync_WordOfTheSubtitleAndAStart_TheStartFirst()
    {
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        await MakeFriendsAsync(vasyl, anya);
        await db.NewBookAsync(vasyl, $"Another book: {id} inside");
        await db.NewBookAsync(vasyl, $"{id} at the start");

        var books = await _index.FindAsync(anya, id, 5, Ct);

        Assert.Equal([$"{id} at the start", $"Another book: {id} inside"], books.Select(b => b.Title));
    }

    [Fact]
    public async Task FindAsync_QueryOneLetterShortOfATitleWord_FoundWordByWordInAnyOrder()
    {
        // #1925: "Sport" is the start of "Sports"; the words need not be next to each other, nor in order.
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, friend, stranger) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        await MakeFriendsAsync(friend, anya);
        await db.NewBookAsync(friend, $"The Logic Of Sports Betting {id}");
        await db.NewBookAsync(stranger, $"The Logic Of Sports Betting {id}");

        var found = Assert.Single(await _index.FindAsync(anya, $"The Logic of Sport Betting {id}", 5, Ct));
        Assert.Equal((2, 1), (found.Readers, found.Friends));
        // The friend's by any words in any order. A word inside a title word is no match.
        Assert.Single(await _index.FindAsync(anya, $"betting {id} logic", 5, Ct));
        Assert.Empty(await _index.FindAsync(anya, $"ogic {id}", 5, Ct));
        // Not only Latin letters: a word of a Cyrillic title, any case.
        await db.NewBookAsync(friend, $"Альбер Камю — Падение {id}");
        Assert.Equal($"Альбер Камю — Падение {id}", Assert.Single(await _index.FindAsync(anya, $"ПАДЕН {id}", 5, Ct)).Title);
        // A stranger's only from the start of the title: the first word starts it.
        await db.NewBookAsync(stranger, $"The Quiet Pond {id}");
        Assert.Empty(await _index.FindAsync(anya, $"pond {id} quiet", 5, Ct));
        Assert.Equal($"The Quiet Pond {id}", Assert.Single(await _index.FindAsync(anya, $"the pon {id}", 5, Ct)).Title);
        // Single letters never list a stranger's titles, even several of them.
        Assert.Empty(await _index.FindAsync(anya, $"t q {id}", 5, Ct));
        // A symbol in a title word: the query is split by the title's rule ("$100" stays one word on both sides).
        await db.NewBookAsync(friend, $"The $100 Startup {id}");
        Assert.Equal($"The $100 Startup {id}", Assert.Single(await _index.FindAsync(anya, $"$100 startup {id}", 5, Ct)).Title);
        // A stranger's title that starts with a quote: its first word is still the start.
        await db.NewBookAsync(stranger, $"'Salem's Lot {id}");
        Assert.Equal($"'Salem's Lot {id}", Assert.Single(await _index.FindAsync(anya, $"salem {id}", 5, Ct)).Title);
        // A backtick in a title is a mark, as TitleKey folds it.
        await db.NewBookAsync(friend, $"Ender`s Game {id}");
        Assert.Equal($"Ender`s Game {id}", Assert.Single(await _index.FindAsync(anya, $"ender's game {id}", 5, Ct)).Title);
        // Only marks: no word, no match.
        Assert.Empty(await _index.FindAsync(anya, "— …", 5, Ct));
    }

    [Fact]
    public async Task FindAsync_StrangersBook_OnlyByTheStartFromThreeLetters()
    {
        // Privacy (#1876): short or inner words never list the library of a stranger who shows on cards.
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, stranger) = (await ReaderAsync(), await ReaderAsync());
        await db.NewBookAsync(stranger, $"Zq{id} diary: {id} private");

        Assert.Empty(await _index.FindAsync(anya, $"{id} private", 5, Ct));
        Assert.Empty(await _index.FindAsync(anya, "zq", 5, Ct));
        Assert.Equal($"Zq{id} diary: {id} private", Assert.Single(await _index.FindAsync(anya, $"zq{id}", 5, Ct)).Title);
    }

    [Fact]
    public async Task FindAsync_TitleTheReaderHasOrHerBookGrantedToAFriend_LeftOut()
    {
        var id = Guid.NewGuid().ToString("N")[..8];
        var (anya, friend) = (await ReaderAsync(), await ReaderAsync());
        await MakeFriendsAsync(friend, anya);
        await db.NewBookAsync(anya, $"Mine {id}");
        await db.NewBookAsync(friend, $"Mine {id}: another edition");
        var granted = await db.NewBookAsync(friend, $"Lent {id}");
        await db.ExecAsync("UPDATE books SET origin = jsonb_build_object('kind', 'grant', 'ownerUserId', @anya::text) WHERE id = @id", new { anya, id = granted.Id });

        Assert.Empty(await _index.FindAsync(anya, $"mine {id}", 5, Ct));
        Assert.Empty(await _index.FindAsync(anya, $"lent {id}", 5, Ct));
    }
}
