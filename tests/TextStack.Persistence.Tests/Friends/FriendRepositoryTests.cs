using Application.Friends;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Friends;

/// <summary>
/// Readers on the book card and friend requests (#1758): Anya finds Vasyl under a book they both have, asks him to
/// read together, and Vasyl says Friends.
/// </summary>
public class FriendRepositoryTests(PostgresFixture db)
{
    private readonly FriendRepository _repo = new(db.DataSource);
    private readonly TelegramLinkRepository _links = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // The fixture's database is shared: each test reads its own book title.
    private static string NewTitle() => $"E2E V2 sync {Guid.NewGuid():N}";

    private async Task<Guid> ReaderAsync(bool discoverable = true, bool isGuest = false)
    {
        var id = await db.NewReaderAsync(isGuest);
        await db.ExecAsync("UPDATE users SET name = 'Reader ' || left(id::text, 8), discoverable = @discoverable WHERE id = @id", new { id, discoverable });
        return id;
    }

    private Task<(RequestOutcome Outcome, FriendRequest? Request)> AskAsync(Guid from, Guid to, Guid? id = null, string? bookTitle = "Dune") =>
        _repo.RequestAsync(new() { Id = id ?? Guid.NewGuid(), FromUserId = from, ToUserId = to, WorkKey = "OL893415W", BookTitle = bookTitle }, Ct);

    // ===== Readers =====

    [Fact]
    public async Task ReadersAsync_BookWithNoAuthorAndQueryWithNoAuthor_DiscoverableReaderListed()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await db.NewBookAsync(vasyl, title);

        var reader = Assert.Single(await _repo.ReadersAsync(anya, title, Ct));

        Assert.Equal((vasyl, false, false), (reader.UserId, reader.IsFriend, reader.Requested));
        Assert.StartsWith("Reader ", reader.Name);
    }

    [Fact]
    public async Task ReadersAsync_TitleInOtherCaseAndSpacesAndAnotherAuthor_Matches()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        var book = await db.NewBookAsync(vasyl, "  " + title.ToUpperInvariant() + " ");
        await db.ExecAsync("UPDATE books SET author = 'Herbert, Frank' WHERE id = @id", new { id = book.Id });

        Assert.Equal(vasyl, Assert.Single(await _repo.ReadersAsync(anya, title, Ct)).UserId);
    }

    [Fact]
    public async Task ReadersAsync_FriendsBookIsAVolumeWithAnotherDash_MatchesWithTheFriendsOwnTitle()
    {
        // #1875: the friend uploaded "…: Volume 2"; Open Library has only the title with no volume and another dash.
        var (anya, vasyl, id) = (await ReaderAsync(), await ReaderAsync(), Guid.NewGuid().ToString("N"));
        var own = $"System Design Interview \u2013 An Insider\u2019s Guide {id}: Volume 2";
        await db.NewBookAsync(vasyl, own);

        var reader = Assert.Single(await _repo.ReadersAsync(anya, $"System Design Interview - an Insider's Guide {id}", Ct));

        Assert.Equal((vasyl, own), (reader.UserId, reader.BookTitle));
    }

    [Fact]
    public async Task RequestAsync_AskForOneOfTwoVolumes_StoresThatVolumeNotTheOther()
    {
        // #1875: both volumes have one key. The ask names the volume the card showed, and the accept shares that one.
        var (anya, vasyl, id) = (await ReaderAsync(), await ReaderAsync(), Guid.NewGuid().ToString("N"));
        await db.NewBookAsync(vasyl, $"Saga {id}: Volume 1");
        await db.NewBookAsync(vasyl, $"Saga {id}: Volume 2");
        await db.ExecAsync("UPDATE books SET updated_at = now() + interval '1 hour' WHERE user_id = @vasyl AND title LIKE '%Volume 1'", new { vasyl });
        var (_, first) = await AskAsync(anya, vasyl, bookTitle: null);
        await _repo.DecideAsync(vasyl, first!.Id, friends: true, Ct);

        var (outcome, request) = await _repo.RequestAsync(new() { Id = Guid.NewGuid(), FromUserId = anya, ToUserId = vasyl, WorkKey = "OL893415W", BookTitle = $"Saga {id}: Volume 2", Ask = true }, Ct);

        Assert.Equal((RequestOutcome.Created, $"Saga {id}: Volume 2"), (outcome, request!.BookTitle));
    }

    [Fact]
    public async Task TitleKey_TheColumnAndTheCode_GiveTheSameKey()
    {
        // The generated column (0037) and TextStack.Search.Domain.TitleKey must agree, or the readers never match.
        var vasyl = await ReaderAsync();
        string[] titles =
        [
            "System Design Interview \u2013 An Insider\u2019s Guide: Volume 2", "  Dune\u00a0 Messiah  ", ": Only a subtitle",
            "\u201cQuoted\u201d \u2014 Title", "Дюна: Їжак у тумані", "Tabs\tand\nlines", "A:B:C", "Thin\u2009space\u001fand unit sep",
        ];
        foreach (var title in titles)
        {
            var book = await db.NewBookAsync(vasyl, title);
            var column = await db.ScalarAsync<string>("SELECT title_key FROM books WHERE id = @id", new { id = book.Id });
            Assert.Equal(TextStack.Search.Domain.TitleKey.Of(title), column);
        }
    }

    [Fact]
    public async Task ReadersAsync_NotDiscoverableGuestSelfOrRemovedBook_NotListed()
    {
        var (anya, title) = (await ReaderAsync(), NewTitle());
        var hidden = await ReaderAsync(discoverable: false);
        var guest = await ReaderAsync(isGuest: true);
        var removed = await ReaderAsync();
        foreach (var user in new[] { anya, hidden, guest, removed })
            await db.NewBookAsync(user, title);
        await db.ExecAsync("UPDATE books SET removed_at = now() WHERE user_id = @removed", new { removed });

        Assert.Empty(await _repo.ReadersAsync(anya, title, Ct));
    }

    [Fact]
    public async Task ReadersAsync_AfterRequestThenFriends_RequestedThenIsFriend()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await db.NewBookAsync(vasyl, title);
        var (_, request) = await AskAsync(anya, vasyl);

        Assert.True(Assert.Single(await _repo.ReadersAsync(anya, title, Ct)).Requested);
        await _repo.DecideAsync(vasyl, request!.Id, friends: true, Ct);
        var friend = Assert.Single(await _repo.ReadersAsync(anya, title, Ct));
        Assert.Equal((true, false), (friend.IsFriend, friend.Requested));
    }

    // Straight in as an accepted request: a request goes only to a discoverable account, and a friend may turn that
    // off later.
    private Task BefriendAsync(Guid a, Guid b) => db.ExecAsync("""
        INSERT INTO friend_requests (id, from_user_id, to_user_id, status, decided_at)
        VALUES (gen_random_uuid(), @a, @b, 'accepted', now())
        """, new { a, b });

    private Task ReadToAsync(Domain.Library.Book book, decimal fraction) => db.ExecAsync("""
        INSERT INTO reading_state (user_id, book_id, file_id, current_locator, book_fraction, client_recorded_at)
        VALUES (@user, @book, @file, CAST(@loc AS jsonb), @fraction, now())
        """, new { user = book.UserId, book = book.Id, file = book.CurrentFile!.Id, loc = TestJson.Cfi(3), fraction });

    [Fact]
    public async Task ReadersAsync_FriendAndStrangerWhoRead_FriendFirstAndNoFractionOfABookNotShared()
    {
        var (anya, title) = (await ReaderAsync(), NewTitle());
        var (friend, stranger) = (await ReaderAsync(), await ReaderAsync());
        await BefriendAsync(anya, friend);
        await ReadToAsync(await db.NewBookAsync(friend, title), 0.42m);
        await ReadToAsync(await db.NewBookAsync(stranger, title), 0.7m);

        var readers = await _repo.ReadersAsync(anya, title, Ct);

        Assert.Equal([(friend, true, (decimal?)null), (stranger, false, null)],
            readers.Select(r => (r.UserId, r.IsFriend, r.Fraction)));
    }

    // Owner decision 2026-12-30: a friend's place shows only in a book the two share, to both of them, while they share it.
    [Fact]
    public async Task ReadersAsync_VasylLetsAnyaReadTheBook_EachSeesTheOthersPlaceUntilHeTakesItBack()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await BefriendAsync(anya, vasyl);
        var book = await db.NewBookAsync(vasyl, title);
        await db.ExecAsync("UPDATE book_files SET server_storage_key = 'library/x.epub' WHERE id = @id", new { id = book.CurrentFile!.Id });
        await ReadToAsync(book, 0.42m);
        var grants = new BookGrantRepository(db.DataSource);
        async Task<decimal?> PlaceAsync(Guid caller) => Assert.Single(await _repo.ReadersAsync(caller, title, Ct)).Fraction;

        Assert.Null(await PlaceAsync(anya));

        await grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        await ReadToAsync(Assert.Single(await new LibraryRepository(db.DataSource).ListAsync(anya, Ct)), 0.1m);
        Assert.Equal((0.42m, 0.1m), (await PlaceAsync(anya), await PlaceAsync(vasyl)));

        // Another friend of Vasyl with their own copy of the title shares nothing with him.
        var olga = await ReaderAsync();
        await BefriendAsync(olga, vasyl);
        await ReadToAsync(await db.NewBookAsync(olga, title), 0.9m);
        Assert.Null((await _repo.ReadersAsync(olga, title, Ct)).Single(r => r.UserId == vasyl).Fraction);
        Assert.Null((await _repo.ReadersAsync(vasyl, title, Ct)).Single(r => r.UserId == olga).Fraction);

        await grants.RevokeAsync(vasyl, book.Id, anya, Ct);
        Assert.Null((await _repo.ReadersAsync(anya, title, Ct)).Single(r => r.UserId == vasyl).Fraction);
    }

    [Fact]
    public async Task ReadersAsync_FriendNotOpenedYet_NullFraction()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await BefriendAsync(anya, vasyl);
        await db.NewBookAsync(vasyl, title);

        var friend = Assert.Single(await _repo.ReadersAsync(anya, title, Ct));
        Assert.Equal((true, (decimal?)null), (friend.IsFriend, friend.Fraction));
    }

    // ===== Reader counts =====

    [Fact]
    public async Task ReaderCountsAsync_ListOfTitles_CountsInTheRequestOrder()
    {
        var (anya, dune, emma, none) = (await ReaderAsync(), NewTitle(), NewTitle(), NewTitle());
        var (vasyl, olena, petro) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        await BefriendAsync(anya, olena);
        await db.NewBookAsync(vasyl, dune);
        await db.NewBookAsync(olena, " " + dune.ToUpperInvariant());
        await db.NewBookAsync(olena, dune); // a second copy counts once
        await db.NewBookAsync(petro, emma);

        var counts = await _repo.ReaderCountsAsync(anya, [emma, none, dune, emma], Ct);

        Assert.Equal([(1, 0), (0, 0), (2, 1), (1, 0)], counts.Select(c => (c.Readers, c.Friends)));
    }

    [Fact]
    public async Task ReaderCountsAsync_CallerHasTheBook_CallerNeverCounted()
    {
        var (anya, title) = (await ReaderAsync(), NewTitle());
        await db.NewBookAsync(anya, title);

        var count = Assert.Single(await _repo.ReaderCountsAsync(anya, [title], Ct));
        Assert.Equal((0, 0), (count.Readers, count.Friends));
    }

    [Fact]
    public async Task ReaderCountsAsync_FriendHiddenFriendHiddenStrangerGuestRemovedBook_OnlyTheShownFriendCounted()
    {
        var (anya, title) = (await ReaderAsync(), NewTitle());
        var hiddenFriend = await ReaderAsync(discoverable: false);
        var hidden = await ReaderAsync(discoverable: false);
        var guest = await ReaderAsync(isGuest: true);
        var removed = await ReaderAsync();
        var friend = await ReaderAsync();
        await BefriendAsync(anya, hiddenFriend);
        await BefriendAsync(anya, friend);
        foreach (var user in new[] { friend, hiddenFriend, hidden, guest, removed })
            await db.NewBookAsync(user, title);
        await db.ExecAsync("UPDATE books SET removed_at = now() WHERE user_id = @removed", new { removed });

        var count = Assert.Single(await _repo.ReaderCountsAsync(anya, [title], Ct));

        Assert.Equal((1, 1), (count.Readers, count.Friends));
        Assert.Equal(friend, Assert.Single(await _repo.ReadersAsync(anya, title, Ct)).UserId);
    }

    // ===== Requests =====

    [Fact]
    public async Task RequestAsync_NewThenReplay_CreatedThenTheSameRow()
    {
        var (anya, vasyl, id) = (await ReaderAsync(), await ReaderAsync(), Guid.NewGuid());

        var first = await AskAsync(anya, vasyl, id);
        var replay = await AskAsync(anya, vasyl, id);

        Assert.Equal(RequestOutcome.Created, first.Outcome);
        Assert.Equal((RequestOutcome.Existing, id, FriendRequest.Pending), (replay.Outcome, replay.Request!.Id, replay.Request.Status));
    }

    [Fact]
    public async Task RequestAsync_SenderAsksAgainWhilePending_TheSameRequestAndNoSecondRow()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, first) = await AskAsync(anya, vasyl);

        var again = await AskAsync(anya, vasyl);

        Assert.Equal((RequestOutcome.Existing, first!.Id, FriendRequest.Pending), (again.Outcome, again.Request!.Id, again.Request.Status));
        Assert.Equal(1L, await db.ScalarAsync<long>("SELECT count(*) FROM friend_requests WHERE from_user_id IN (@anya, @vasyl)", new { anya, vasyl }));
    }

    [Fact]
    public async Task RequestAsync_ReceiverAsksBackWhilePending_TheirRequestAcceptedAndFriends()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, anyas) = await AskAsync(anya, vasyl);

        var back = await AskAsync(vasyl, anya);

        Assert.Equal((RequestOutcome.Existing, anyas!.Id, FriendRequest.Accepted), (back.Outcome, back.Request!.Id, back.Request.Status));
        Assert.Equal(anya, Assert.Single((await _repo.ListAsync(vasyl, Ct)).Friends).UserId);
        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Incoming);
        Assert.Equal(1L, await db.ScalarAsync<long>("SELECT count(*) FROM friend_requests WHERE from_user_id IN (@anya, @vasyl)", new { anya, vasyl }));
    }

    [Fact]
    public async Task RequestAsync_BookTitle_KeptOnlyAsTheReceiversOwnLiveBookCutTo200()
    {
        var (anya, vasyl, olena, petro) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        var (title, longTitle) = (NewTitle(), NewTitle() + new string('x', 250));
        await db.NewBookAsync(vasyl, title);
        await db.NewBookAsync(olena, longTitle);
        var removed = await db.NewBookAsync(petro, NewTitle());
        await db.ExecAsync("UPDATE books SET removed_at = now() WHERE id = @id", new { id = removed.Id });

        Assert.Equal(title, (await AskAsync(anya, vasyl, bookTitle: " " + title.ToUpperInvariant())).Request!.BookTitle);
        Assert.Equal(longTitle[..200], (await AskAsync(anya, olena, bookTitle: longTitle)).Request!.BookTitle);
        Assert.Null((await AskAsync(anya, petro, bookTitle: removed.Title)).Request!.BookTitle);
        Assert.Null((await AskAsync(anya, await ReaderAsync(), bookTitle: "Click here: spam.example")).Request!.BookTitle);
        Assert.Null((await AskAsync(anya, await ReaderAsync(), bookTitle: null)).Request!.BookTitle);
    }

    [Fact]
    public async Task RequestAsync_IdOfAnotherPair_IdConflict()
    {
        var (anya, vasyl, olena, id) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync(), Guid.NewGuid());
        await AskAsync(anya, vasyl, id);

        Assert.Equal(RequestOutcome.IdConflict, (await AskAsync(anya, olena, id)).Outcome);
    }

    [Fact]
    public async Task RequestAsync_ToHiddenGuestOrSelf_NotFound()
    {
        var anya = await ReaderAsync();

        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(anya, await ReaderAsync(discoverable: false))).Outcome);
        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(anya, await ReaderAsync(isGuest: true))).Outcome);
        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(anya, anya)).Outcome);
        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(await ReaderAsync(isGuest: true), anya)).Outcome);
    }

    [Fact]
    public async Task RequestAsync_AlreadyFriends_AlreadyFriends()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, request!.Id, friends: true, Ct);

        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync(vasyl, anya)).Outcome);
    }

    // ===== Decide and list =====

    [Fact]
    public async Task DecideAsync_ReceiverSaysFriends_BothListEachOtherAndNoPendingLeft()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await db.NewBookAsync(vasyl, title);
        var (_, request) = await AskAsync(anya, vasyl, bookTitle: title);
        var before = await _repo.ListAsync(vasyl, Ct);
        Assert.Equal((title, anya), (Assert.Single(before.Incoming).BookTitle, before.Incoming[0].FromUserId));
        Assert.Equal(vasyl, Assert.Single((await _repo.ListAsync(anya, Ct)).Outgoing).ToUserId);

        var decided = await _repo.DecideAsync(vasyl, request!.Id, friends: true, Ct);
        var again = await _repo.DecideAsync(vasyl, request.Id, friends: false, Ct);

        Assert.Equal((FriendRequest.Accepted, anya), (decided!.Status, decided.FromUserId));
        Assert.StartsWith("Reader ", decided.FromName);
        Assert.Equal(FriendRequest.Accepted, again!.Status);
        var vasylsView = await _repo.ListAsync(vasyl, Ct);
        var anyasView = await _repo.ListAsync(anya, Ct);
        Assert.Equal((anya, 0), (Assert.Single(vasylsView.Friends).UserId, vasylsView.Incoming.Count));
        Assert.Equal((vasyl, 0), (Assert.Single(anyasView.Friends).UserId, anyasView.Outgoing.Count));
    }

    [Fact]
    public async Task DecideAsync_ReceiverSaysCancel_NoFriendsAndAskingAgainAnswersTheDeclinedRequest()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);

        Assert.Equal(FriendRequest.Cancelled, (await _repo.DecideAsync(vasyl, request!.Id, friends: false, Ct))!.Status);
        var again = await AskAsync(anya, vasyl);

        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Friends);
        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Incoming);
        Assert.Equal((RequestOutcome.Existing, request.Id, FriendRequest.Cancelled), (again.Outcome, again.Request!.Id, again.Request.Status));
    }

    [Fact]
    public async Task RequestAsync_DeclinedOver30DaysAgo_NewRequest()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, request!.Id, friends: false, Ct);
        await db.ExecAsync("UPDATE friend_requests SET decided_at = now() - interval '31 days' WHERE id = @id", new { id = request.Id });

        Assert.Equal(RequestOutcome.Created, (await AskAsync(anya, vasyl)).Outcome);
    }

    [Fact]
    public async Task RequestAsync_ReceiverDeclinedTheOtherWay_TheyMayStillAsk()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, request!.Id, friends: false, Ct);

        Assert.Equal(RequestOutcome.Created, (await AskAsync(vasyl, anya)).Outcome);
    }

    [Fact]
    public async Task DecideAsync_SenderOrStranger_NullAndStillPending()
    {
        var (anya, vasyl, olena) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);

        Assert.Null(await _repo.DecideAsync(anya, request!.Id, friends: true, Ct));
        Assert.Null(await _repo.DecideAsync(olena, request.Id, friends: true, Ct));
        Assert.Null(await _repo.DecideAsync(vasyl, Guid.NewGuid(), friends: true, Ct));
        Assert.Single((await _repo.ListAsync(vasyl, Ct)).Incoming);
    }

    [Fact]
    public async Task DecideAsync_SecondRequestOfFriendsAccepted_AnswersAcceptedStoresCancelledOneFriendship()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, first) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, first!.Id, friends: true, Ct);
        // A request made in a race with the accept: the insert's "already friends" check did not see it yet.
        var second = Guid.NewGuid();
        await db.ExecAsync("INSERT INTO friend_requests (id, from_user_id, to_user_id) VALUES (@second, @vasyl, @anya)", new { second, vasyl, anya });

        var decided = await _repo.DecideAsync(anya, second, friends: true, Ct);

        // The answer says friends; the row is stored as cancelled, so the pair keeps one accepted request.
        Assert.Equal(FriendRequest.Accepted, decided!.Status);
        Assert.Equal("cancelled", await db.ScalarAsync<string>("SELECT status FROM friend_requests WHERE id = @second", new { second }));
        Assert.Equal(vasyl, Assert.Single((await _repo.ListAsync(anya, Ct)).Friends).UserId);
        Assert.Equal(anya, Assert.Single((await _repo.ListAsync(vasyl, Ct)).Friends).UserId);
        // The database holds one accepted request per pair, whichever way it goes.
        var clash = await Assert.ThrowsAsync<Npgsql.PostgresException>(() =>
            db.ExecAsync("UPDATE friend_requests SET status = 'accepted' WHERE id = @second", new { second }));
        Assert.Equal(("23505", "ix_friend_requests_pair_accepted"), (clash.SqlState, clash.ConstraintName));
    }

    [Fact]
    public async Task RemoveAsync_FriendsWithAnAskThatWaits_NoRequestStaysAndEachMayAskAgain()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        await db.NewBookAsync(vasyl, title);
        await BefriendAsync(anya, vasyl);
        await _repo.RequestAsync(new() { Id = Guid.NewGuid(), FromUserId = anya, ToUserId = vasyl, BookTitle = title, Ask = true }, Ct);
        Assert.Single((await _repo.ListAsync(vasyl, Ct)).Incoming);

        await _repo.RemoveAsync(vasyl, anya, Ct);

        var view = await _repo.ListAsync(vasyl, Ct);
        Assert.Equal((0, 0), (view.Friends.Count, view.Incoming.Count));
        Assert.Empty((await _repo.ListAsync(anya, Ct)).Friends);
        Assert.Equal(RequestOutcome.Created, (await AskAsync(anya, vasyl)).Outcome);
    }

    [Fact]
    public async Task RemoveAsync_NotFriends_TheDeclinedRequestStays()
    {
        var (anya, vasyl) = (await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, request!.Id, friends: false, Ct);

        await _repo.RemoveAsync(anya, vasyl, Ct); // no way around the 30-day pause

        Assert.Equal((RequestOutcome.Existing, request.Id), await AskAsync(anya, vasyl) is var (o, r) ? (o, r!.Id) : default);
    }

    [Fact]
    public async Task BlockAsync_Friends_NeitherFindsNorAsksTheOther_UntilTheBlockerEndsIt()
    {
        var (anya, vasyl, title) = (await ReaderAsync(), await ReaderAsync(), NewTitle());
        var other = NewTitle();
        await db.NewBookAsync(vasyl, title);
        await db.NewBookAsync(anya, other);
        var (_, request) = await AskAsync(anya, vasyl, bookTitle: null);
        await _repo.DecideAsync(vasyl, request!.Id, friends: true, Ct);
        var index = new ReaderBookIndex(db.DataSource);
        Assert.Single(await index.FindAsync(anya, title, 5, Ct));

        await _repo.BlockAsync(vasyl, anya, Ct);
        await _repo.BlockAsync(vasyl, anya, Ct); // a replay changes nothing

        Assert.Empty(await _repo.ReadersAsync(anya, title, Ct));
        Assert.Empty(await _repo.ReadersAsync(vasyl, other, Ct));
        Assert.Equal(0, Assert.Single(await _repo.ReaderCountsAsync(anya, [title], Ct)).Readers);
        Assert.Empty(await index.FindAsync(anya, title, 5, Ct));
        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(anya, vasyl)).Outcome);
        Assert.Equal(RequestOutcome.NotFound, (await AskAsync(vasyl, anya)).Outcome);
        var (his, hers) = (await _repo.ListAsync(vasyl, Ct), await _repo.ListAsync(anya, Ct));
        Assert.Empty(his.Friends);
        Assert.Equal(anya, Assert.Single(his.Blocked!).UserId);
        Assert.Empty(hers.Friends);
        Assert.Empty(hers.Blocked!); // nothing tells her

        await _repo.UnblockAsync(anya, vasyl, Ct); // not her block
        Assert.Empty(await _repo.ReadersAsync(anya, title, Ct));
        await _repo.UnblockAsync(vasyl, anya, Ct);
        Assert.False(Assert.Single(await _repo.ReadersAsync(anya, title, Ct)).IsFriend);
        Assert.Equal(RequestOutcome.Created, (await AskAsync(anya, vasyl)).Outcome);
    }

    [Fact]
    public async Task BlockAsync_RequestThatWaits_Goes_AndADeclineStays()
    {
        var (anya, vasyl, boris) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        var (_, waits) = await AskAsync(anya, vasyl);
        var (_, declined) = await AskAsync(boris, vasyl);
        await _repo.DecideAsync(vasyl, declined!.Id, friends: false, Ct);

        await _repo.BlockAsync(vasyl, anya, Ct);
        await _repo.BlockAsync(vasyl, boris, Ct);

        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Incoming);
        Assert.Null(await _repo.DecideAsync(vasyl, waits!.Id, friends: true, Ct));
        await _repo.UnblockAsync(vasyl, boris, Ct);
        Assert.Equal((RequestOutcome.Existing, declined.Id), ((await AskAsync(boris, vasyl)) is var (o, r) ? (o, r!.Id) : default));
    }

    [Fact]
    public async Task BlockedPair_RequestWrittenInARace_NotListedAndNotAccepted()
    {
        var (anya, vasyl, id) = (await ReaderAsync(), await ReaderAsync(), Guid.NewGuid());
        await _repo.BlockAsync(vasyl, anya, Ct);
        await db.ExecAsync("INSERT INTO friend_requests (id, from_user_id, to_user_id) VALUES (@id, @anya, @vasyl)", new { id, anya, vasyl });

        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Incoming);
        Assert.Null(await _repo.DecideAsync(vasyl, id, friends: true, Ct));
    }

    [Fact]
    public async Task BlockAsync_GuestSelfOrUnknown_NoRow()
    {
        var (vasyl, guest) = (await ReaderAsync(), await ReaderAsync(isGuest: true));
        foreach (var other in new[] { vasyl, guest, Guid.NewGuid() }) await _repo.BlockAsync(vasyl, other, Ct);

        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Blocked!);
    }

    [Fact]
    public async Task SetDiscoverableAsync_AccountOnAndOff_GuestNever()
    {
        var (anya, guest) = (await ReaderAsync(discoverable: false), await ReaderAsync(discoverable: false, isGuest: true));

        await _repo.SetDiscoverableAsync(anya, true, Ct);
        Assert.True((await _repo.ListAsync(anya, Ct)).Discoverable);
        await _repo.SetDiscoverableAsync(anya, false, Ct);
        Assert.False((await _repo.ListAsync(anya, Ct)).Discoverable);
        await _repo.SetDiscoverableAsync(guest, true, Ct);
        Assert.False((await _repo.ListAsync(guest, Ct)).Discoverable);
    }

    [Fact]
    public async Task DeleteAccount_WithFriendAndRequests_RowsOfBothSidesGo()
    {
        var (anya, vasyl, olena) = (await ReaderAsync(), await ReaderAsync(), await ReaderAsync());
        var (_, request) = await AskAsync(anya, vasyl);
        await _repo.DecideAsync(vasyl, request!.Id, friends: true, Ct);
        await AskAsync(olena, anya);

        Assert.True(await new UserRepository(db.DataSource).DeleteAsync(anya, Ct));

        Assert.Empty((await _repo.ListAsync(vasyl, Ct)).Friends);
        Assert.Empty((await _repo.ListAsync(olena, Ct)).Outgoing);
        Assert.Equal(0L, await db.ScalarAsync<long>("SELECT count(*) FROM friend_requests WHERE @anya IN (from_user_id, to_user_id)", new { anya }));
    }

    [Fact]
    public async Task GetUserByChatAsync_LinkedChat_TheAccount()
    {
        var vasyl = await ReaderAsync();
        var chat = Random.Shared.NextInt64(1_000_000, long.MaxValue);
        await _links.StartLinkAsync(vasyl, $"code-{chat}", DateTimeOffset.UtcNow.AddMinutes(10), Ct);
        await _links.CompleteLinkAsync($"code-{chat}", chat, Ct);

        Assert.Equal(vasyl, await _links.GetUserByChatAsync(chat, Ct));
        Assert.Null(await _links.GetUserByChatAsync(chat - 1, Ct));
    }

    // ===== The invite link (ADR-036) =====

    [Fact]
    public async Task RequestAsync_WithTheReceiversInviteCode_ReachesAHiddenReader_UntilTheLinkIsOff()
    {
        var invites = new InviteRepository(db.DataSource);
        var (anya, oleh, vasyl) = (await ReaderAsync(false), await ReaderAsync(false), await ReaderAsync(false));
        var code = await invites.GetOrCreateAsync(vasyl, Ct);
        Assert.NotNull(code);
        Assert.Equal(code, await invites.GetOrCreateAsync(vasyl, Ct));
        Assert.Equal(vasyl, (await invites.FindAsync(code.Value, Ct))!.UserId);

        Task<(RequestOutcome Outcome, FriendRequest? Request)> Ask(Guid from, Guid? with) =>
            _repo.RequestAsync(new() { Id = Guid.NewGuid(), FromUserId = from, ToUserId = vasyl, BookTitle = "Dune", InviteCode = with }, Ct);

        // No code, a wrong code, and the sender's own code: Vasyl stays hidden.
        foreach (var wrong in (Guid?[])[null, Guid.NewGuid(), await invites.GetOrCreateAsync(anya, Ct)])
            Assert.Equal(RequestOutcome.NotFound, (await Ask(anya, wrong)).Outcome);
        Assert.Equal(RequestOutcome.NotFound, (await Ask(vasyl, code)).Outcome);

        // A request, not a friendship: Vasyl decides. It names no book of a hidden reader.
        var (outcome, request) = await Ask(anya, code);
        Assert.Equal((RequestOutcome.Created, FriendRequest.Pending, null), (outcome, request!.Status, request.BookTitle));

        await invites.TurnOffAsync(vasyl, Ct);
        Assert.Null(await invites.FindAsync(code.Value, Ct));
        Assert.Equal(RequestOutcome.NotFound, (await Ask(oleh, code)).Outcome);
        Assert.NotEqual(code, await invites.GetOrCreateAsync(vasyl, Ct));
        // The request that came by the old link still waits.
        Assert.Equal(FriendRequest.Accepted, (await _repo.DecideAsync(vasyl, request.Id, friends: true, Ct))!.Status);
    }

    [Fact]
    public async Task GetOrCreateAsync_Guest_GetsNoCode() =>
        Assert.Null(await new InviteRepository(db.DataSource).GetOrCreateAsync(await ReaderAsync(isGuest: true), Ct));

    // ===== The founder's welcome (story 19) =====

    [Fact]
    public async Task MarkMessagesReadAsync_NeverGoesDown_AndAnAccountFromBeforeStaysWithNoMessages()
    {
        var (anya, old) = (await ReaderAsync(), await ReaderAsync());
        await db.ExecAsync("UPDATE users SET messages_read_through = NULL WHERE id = @old", new { old });
        async Task<int?> Read(Guid id) => (await _repo.ListAsync(id, Ct)).MessagesReadThrough;
        Assert.Equal(0, await Read(anya));

        foreach (var through in new[] { 2, 1 }) await _repo.MarkMessagesReadAsync(anya, through, Ct);
        await _repo.MarkMessagesReadAsync(old, 1, Ct);

        Assert.Equal(2, await Read(anya));
        Assert.Null(await Read(old));
    }

    [Fact]
    public async Task FounderAsync_AnyCaseOfTheEmail_FoundWithThePublicProfile_AndTakesARequestWhileHidden()
    {
        var (anya, founder) = (await ReaderAsync(), await ReaderAsync(discoverable: false));
        var email = $"Founder-{founder:N}@example.test";
        await db.ExecAsync("UPDATE users SET email = @email WHERE id = @founder", new { email, founder });
        Assert.Null(await _repo.FounderAsync("nobody@example.test", Ct));
        Assert.Equal((founder, false), await _repo.FounderAsync(email.ToLowerInvariant(), Ct) is { } f ? (f.UserId, f.HasProfile) : default);

        var book = await db.NewBookAsync(founder, NewTitle());
        await db.ExecAsync("UPDATE books SET published_at = now() WHERE id = @id", new { id = book.Id });
        Assert.True((await _repo.FounderAsync(email, Ct))!.HasProfile);
        await db.ExecAsync("UPDATE books SET published_at = NULL WHERE id = @id", new { id = book.Id });

        FriendRequest Ask(bool toFounder) => new() { Id = Guid.NewGuid(), FromUserId = anya, ToUserId = founder, ToFounder = toFounder };
        Assert.Null((await _repo.RequestAsync(Ask(false), Ct)).Request);
        Assert.Equal(RequestOutcome.Created, (await _repo.RequestAsync(Ask(true), Ct)).Outcome);
    }
}
