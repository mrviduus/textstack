using Application.Friends;
using Domain.Library;
using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Friends;

/// <summary>
/// "Who can read" (#1763): Vasyl lets his friend Anya read his book. Anya's library shows it "From Vasyl", she reads
/// Vasyl's bytes (no copy), and the book goes from her library when Vasyl takes it back or removes it.
/// </summary>
public class BookGrantRepositoryTests(PostgresFixture db)
{
    private readonly BookGrantRepository _grants = new(db.DataSource);
    private readonly LibraryRepository _library = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<Guid> ReaderAsync(string name)
    {
        var id = await db.NewReaderAsync();
        await db.ExecAsync("UPDATE users SET name = @name WHERE id = @id", new { id, name });
        return id;
    }

    // Friends = an accepted request of the pair.
    private Task FriendsAsync(Guid a, Guid b) => db.ExecAsync("""
        INSERT INTO friend_requests (id, from_user_id, to_user_id, status, decided_at)
        VALUES (gen_random_uuid(), @a, @b, 'accepted', now())
        """, new { a, b });

    private Task<long> LiveGrantsAsync(string where, object args) =>
        db.ScalarAsync<long>($"SELECT count(*) FROM books b WHERE b.origin->>'kind' = 'grant' AND b.removed_at IS NULL AND {where}", args);

    private static string KeyOf(Book book) => $"library/{book.UserId}/{book.Id}/{book.CurrentFile!.Id}.epub";

    /// <summary>Vasyl's book with its bytes and cover on the server, and his friend Anya.</summary>
    private async Task<(Guid Vasyl, Guid Anya, Book Book)> VasylAndAnyaAsync()
    {
        var (vasyl, anya) = (await ReaderAsync("Vasyl"), await ReaderAsync("Anya"));
        await FriendsAsync(vasyl, anya);
        var book = await StoredBookAsync(vasyl);
        return (vasyl, anya, book);
    }

    private async Task<Book> StoredBookAsync(Guid userId)
    {
        var book = await db.NewBookAsync(userId, "Dune");
        await db.ExecAsync("UPDATE book_files SET server_storage_key = @key WHERE id = @id", new { key = KeyOf(book), id = book.CurrentFile!.Id });
        await db.ExecAsync("UPDATE books SET cover_key = @key, cover_updated_at = now() WHERE id = @id", new { key = $"library/{userId}/{book.Id}/cover.jpg", id = book.Id });
        return (await _library.GetAsync(userId, book.Id, Ct))!;
    }

    private async Task<Book> GrantedCopyAsync(Guid anya, Guid ownerBookId) =>
        (await _library.ListAsync(anya, Ct)).Single(b => b.Origin.Contains(ownerBookId.ToString()));

    // #1798 (owner decision 2026-12-04): accepting a request for a book also lets the sender read it.
    [Fact]
    public async Task DecideAndShareAsync_MaryAsksForDuneAndVasylAccepts_MaryReadsVasylsDune()
    {
        var (vasyl, mary) = (await ReaderAsync("Vasyl"), await ReaderAsync("Mary"));
        var book = await StoredBookAsync(vasyl);
        await db.ExecAsync("UPDATE users SET discoverable = true WHERE id = @vasyl", new { vasyl });
        var requests = new FriendRepository(db.DataSource);
        var service = new FriendService(requests, _grants);
        async Task<Guid> AskAsync(Guid from, string? title) => (await requests.RequestAsync(
            new FriendRequest { Id = Guid.NewGuid(), FromUserId = from, ToUserId = vasyl, BookTitle = title }, Ct)).Request!.Id;

        var request = await AskAsync(mary, " dune ");
        var (decided, share) = await service.DecideAndShareAsync(vasyl, request, accept: true, Ct);

        Assert.Equal((FriendRequest.Accepted, GrantOutcome.Created), (decided!.Status, share));
        Assert.Equal("Dune", (await GrantedCopyAsync(mary, book.Id)).Title);

        // Vasyl takes it back; a second tap on the old request shares nothing again.
        await _grants.RevokeAsync(vasyl, book.Id, mary, Ct);
        Assert.Equal((FriendRequest.Accepted, (GrantOutcome?)null),
            await service.DecideAndShareAsync(vasyl, request, accept: true, Ct) is var (again, againShare) ? (again!.Status, againShare) : default);
        Assert.Equal(0L, await LiveGrantsAsync("b.user_id = @mary", new { mary }));

        // Both want it: Vasyl's own request to Ivan accepts Ivan's pending request for Dune, and shares it.
        // His request comes from a book card, so it names a book. One that names none ("Connect", ADR-041) shares none.
        var ivan = await ReaderAsync("Ivan");
        await AskAsync(ivan, "Dune");
        await db.ExecAsync("UPDATE users SET discoverable = true WHERE id = @ivan", new { ivan });
        var mutual = await service.RequestAsync(vasyl, Guid.NewGuid(), new(ivan, null, "Dune"), Ct);
        Assert.Equal((200, "shared"), (mutual.Status, ((Contracts.Friends.FriendRequestDto)mutual.Body!).Share));
        Assert.Equal(1L, await LiveGrantsAsync("b.user_id = @ivan", new { ivan }));

        // The app's answer says it: shared, or nothing on a decline.
        var lev = await ReaderAsync("Lev");
        var accepted = await service.DecideAsync(vasyl, await AskAsync(lev, "Dune"), new("friends"), Ct);
        Assert.Equal("shared", ((Contracts.Friends.FriendRequestDto)accepted.Body!).Share);
        var nina = await ReaderAsync("Nina");
        var declined = await service.DecideAsync(vasyl, await AskAsync(nina, "Dune"), new("cancel"), Ct);
        Assert.Null(((Contracts.Friends.FriendRequestDto)declined.Body!).Share);

        // No book in the request: friends only. A declined request shares nothing.
        var (olga, petr) = (await ReaderAsync("Olga"), await ReaderAsync("Petr"));
        Assert.Equal((FriendRequest.Accepted, (GrantOutcome?)null),
            await service.DecideAndShareAsync(vasyl, await AskAsync(olga, null), accept: true, Ct) is var (o, os) ? (o!.Status, os) : default);
        Assert.Equal((FriendRequest.Cancelled, (GrantOutcome?)null),
            await service.DecideAndShareAsync(vasyl, await AskAsync(petr, "Dune"), accept: false, Ct) is var (p, ps) ? (p!.Status, ps) : default);
        Assert.Equal(2L, await LiveGrantsAsync("b.origin->>'ownerBookId' = @id", new { id = book.Id.ToString() })); // Ivan and Lev; Mary took back, Olga and Petr none
    }

    // The removal deletes the friendship and has not committed yet: a grant at that moment waits, and then finds no friend.
    [Fact]
    public async Task GrantAsync_WhileTheFriendIsBeingRemoved_WaitsAndGrantsNothing()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await using var removal = await db.DataSource.OpenConnectionAsync(Ct);
        await using var tx = await removal.BeginTransactionAsync(Ct);
        await using (var delete = new Npgsql.NpgsqlCommand("DELETE FROM social.friend_requests WHERE @a IN (from_user_id, to_user_id)", removal, tx))
        {
            delete.Parameters.AddWithValue("a", anya);
            Assert.Equal(1, await delete.ExecuteNonQueryAsync(Ct));
        }

        var grant = _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        await Task.WhenAny(grant, Task.Delay(300, Ct));
        Assert.False(grant.IsCompleted);
        await tx.CommitAsync(Ct);

        Assert.Equal(GrantOutcome.NotFound, (await grant).Outcome);
        Assert.Equal(0L, await LiveGrantsAsync("b.user_id = @anya", new { anya }));
    }

    // #1801: friends cannot send a friend request, but a friend can ask for a book ("Ask to read" on the card).
    [Fact]
    public async Task RequestAsync_MaryAsksHerFriendVasylToReadABook_HeAcceptsAndSheReadsIt()
    {
        var (vasyl, mary, dune) = await VasylAndAnyaAsync();
        var emma = await db.NewBookAsync(vasyl, "Emma");
        await db.ExecAsync("UPDATE book_files SET server_storage_key = 'k-' || id WHERE id = @id", new { id = emma.CurrentFile!.Id });
        var requests = new FriendRepository(db.DataSource);
        var service = new FriendService(requests, _grants);
        Task<(RequestOutcome Outcome, FriendRequest? Request)> AskAsync(string? title, bool ask = true) => requests.RequestAsync(
            new FriendRequest { Id = Guid.NewGuid(), FromUserId = mary, ToUserId = vasyl, BookTitle = title, Ask = ask }, Ct);
        async Task<FriendAccount> VasylOnTheCardAsync(string title) => (await requests.ReadersAsync(mary, title, Ct)).Single(r => r.UserId == vasyl);

        // Vasyl does not show on book cards: Mary does not see him, and an ask does not tell that he has the book.
        Assert.DoesNotContain(await requests.ReadersAsync(mary, "Dune", Ct), r => r.UserId == vasyl);
        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync("Dune")).Outcome);

        await requests.SetDiscoverableAsync(vasyl, true, Ct);
        Assert.True((await VasylOnTheCardAsync("Dune")).CanAsk);
        // No ask: a friend request, a stale "Add friend" with a title, or a book Vasyl does not have.
        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync(null)).Outcome);
        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync("Dune", ask: false)).Outcome);
        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync("A book Vasyl does not have")).Outcome);

        var (asked, ask) = await AskAsync("Dune");
        Assert.Equal((RequestOutcome.Created, "Dune"), (asked, ask!.BookTitle));
        Assert.Equal((RequestOutcome.Existing, ask.Id), await AskAsync("Dune") is var (o, r) ? (o, r!.Id) : default);
        Assert.Equal((true, false), ((await VasylOnTheCardAsync("Dune")).Requested, (await VasylOnTheCardAsync("Dune")).CanAsk));
        // One ask at a time: none for another book while this one waits.
        Assert.False((await VasylOnTheCardAsync("Emma")).CanAsk);
        Assert.Equal(RequestOutcome.AlreadyFriends, (await AskAsync("Emma")).Outcome);

        // Vasyl declines; Mary may ask again (no 30-day pause between friends: an accepted ask is stored as cancelled too).
        await service.DecideAndShareAsync(vasyl, ask.Id, accept: false, Ct);
        var (again, againAsk) = await AskAsync("Dune");
        Assert.Equal((RequestOutcome.Created, FriendRequest.Pending), (again, againAsk!.Status));
        await service.DecideAndShareAsync(vasyl, againAsk.Id, accept: false, Ct);

        // Another book: Vasyl accepts, Mary reads it, and the card offers no ask for it any more.
        var (_, emmaAsk) = await AskAsync("Emma");
        var (decided, share) = await service.DecideAndShareAsync(vasyl, emmaAsk!.Id, accept: true, Ct);
        Assert.Equal((FriendRequest.Accepted, true, GrantOutcome.Created), (decided!.Status, decided.WereFriends, share));
        Assert.Equal("Emma", (await GrantedCopyAsync(mary, emma.Id)).Title);
        Assert.False((await VasylOnTheCardAsync("Emma")).CanAsk);
        Assert.True((await VasylOnTheCardAsync("Dune")).CanAsk);
        // Still one friendship: the accept between friends is stored as cancelled.
        Assert.Equal(1L, await db.ScalarAsync<long>(
            "SELECT count(*) FROM friend_requests WHERE status = 'accepted' AND least(from_user_id, to_user_id) = least(@vasyl, @mary) AND greatest(from_user_id, to_user_id) = greatest(@vasyl, @mary)",
            new { vasyl, mary }));
        _ = dune;
    }

    [Fact]
    public async Task GrantAsync_VasylChecksAnya_AnyaGetsTheBookFromVasylOnHisBytes()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();

        var (outcome, friend) = await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.Equal((GrantOutcome.Created, anya, "Anya", true), (outcome, friend!.UserId, friend.Name, friend.CanRead));
        var copy = Assert.Single(await _library.ListAsync(anya, Ct));
        Assert.Equal((vasyl, "Vasyl", "Dune"), (copy.SharedByUserId, copy.SharedByName, copy.Title));
        Assert.Equal((book.CurrentFile!.Sha256, KeyOf(book), book.CoverKey), (copy.CurrentFile!.Sha256, copy.CurrentFile.ServerStorageKey, copy.CoverKey));
        Assert.Null((await _library.GetAsync(vasyl, book.Id, Ct))!.SharedByUserId);
        // A second check answers with the grant that is there.
        Assert.Equal(GrantOutcome.Existing, (await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct)).Outcome);
        Assert.Single(await _library.ListAsync(anya, Ct));
        Assert.True(Assert.Single(await _grants.ListAsync(vasyl, book.Id, Ct) ?? []).CanRead);
    }

    [Fact]
    public async Task GrantAsync_SixthFriend_RefusedAtTheLimitAndGetsNoBook()
    {
        var vasyl = await ReaderAsync("Vasyl");
        var book = await StoredBookAsync(vasyl);
        var friends = new List<Guid>();
        for (var i = 0; i < 6; i++)
        {
            friends.Add(await ReaderAsync($"Friend {i}"));
            await FriendsAsync(vasyl, friends[^1]);
        }

        for (var i = 0; i < 5; i++)
            Assert.Equal(GrantOutcome.Created, (await _grants.GrantAsync(vasyl, book.Id, friends[i], null, 5, Ct)).Outcome);
        var sixth = await _grants.GrantAsync(vasyl, book.Id, friends[5], null, 5, Ct);

        Assert.Equal(GrantOutcome.Limit, sixth.Outcome);
        Assert.Empty(await _library.ListAsync(friends[5], Ct));
        // Taking one back frees a place.
        await _grants.RevokeAsync(vasyl, book.Id, friends[0], Ct);
        Assert.Equal(GrantOutcome.Created, (await _grants.GrantAsync(vasyl, book.Id, friends[5], null, 5, Ct)).Outcome);
    }

    [Fact]
    public async Task GrantAsync_NotAFriendAnotherReadersBookOrNoBytes_NotFoundOrNoContent()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        var stranger = await ReaderAsync("Stranger");
        var bare = await db.NewBookAsync(vasyl, "No bytes");

        Assert.Equal(GrantOutcome.NotFound, (await _grants.GrantAsync(vasyl, book.Id, stranger, null, 5, Ct)).Outcome);
        Assert.Equal(GrantOutcome.NotFound, (await _grants.GrantAsync(anya, book.Id, vasyl, null, 5, Ct)).Outcome);
        Assert.Equal(GrantOutcome.NoContent, (await _grants.GrantAsync(vasyl, bare.Id, anya, null, 5, Ct)).Outcome);
        Assert.Null(await _grants.ListAsync(anya, book.Id, Ct));
        Assert.Empty(await _library.ListAsync(anya, Ct));
    }

    [Fact]
    public async Task GrantAsync_AnyaSharesHerGrantedCopy_RefusedNoReshare()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        var olga = await ReaderAsync("Olga");
        await FriendsAsync(anya, olga);
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);

        Assert.Equal(GrantOutcome.NotFound, (await _grants.GrantAsync(anya, copy.Id, olga, null, 5, Ct)).Outcome);
        Assert.Null(await _grants.ListAsync(anya, copy.Id, Ct));
        Assert.Empty(await _library.ListAsync(olga, Ct));
    }

    [Fact]
    public async Task RevokeAsync_VasylUnchecksAnya_HerBookIsRemovedAndNamesNoBytesHisStay()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);

        await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);
        await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);

        var gone = (await _library.GetAsync(anya, copy.Id, Ct))!;
        Assert.NotNull(gone.RemovedAt);
        Assert.Equal((null, null), (gone.CurrentFile!.ServerStorageKey, gone.CoverKey));
        Assert.Equal(KeyOf(book), (await _library.GetAsync(vasyl, book.Id, Ct))!.CurrentFile!.ServerStorageKey);
        Assert.False(Assert.Single(await _grants.ListAsync(vasyl, book.Id, Ct) ?? []).CanRead);
        // The changes feed carries the removal, so Android drops the book.
        Assert.Contains(await _library.ListChangedAsync(anya, DateTimeOffset.MinValue, Guid.Empty, 10, Ct), b => b.Id == copy.Id && b.RemovedAt is not null);
    }

    // Vasyl takes the book back, or Anya removes it herself (her phone then drops all of it); then he shares it again.
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GrantAsync_AgainAfterTheGrantEnded_AnyasBookComesBackWithHerPlaceAndHighlights(bool anyaRemovedIt)
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        var states = new ReadingStateRepository(db.DataSource);
        var annotations = new AnnotationRepository(db.DataSource);
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);
        await states.AdvanceAsync(anya, copy.Id,
            new() { FileId = copy.CurrentFile!.Id, CurrentLocator = TestJson.Cfi(1), BookFraction = 0.4m, ClientRecordedAt = DateTimeOffset.UtcNow }, null, default, Ct);
        async Task<Guid> HighlightAsync(string text)
        {
            var id = Guid.NewGuid();
            await annotations.SaveAsync(anya, new() { Id = id, UserId = anya, BookId = copy.Id, FileId = copy.CurrentFile!.Id, SelectedText = text, NoteText = "mine", Locator = TestJson.Cfi(1), Color = "yellow" }, null, Ct);
            return id;
        }
        var (kept, deleted) = (await HighlightAsync("kept"), await HighlightAsync("deleted"));
        await db.ExecAsync("UPDATE annotations SET deleted_at = now() WHERE id = @deleted", new { deleted });
        if (anyaRemovedIt) await _library.RemoveAsync(anya, copy.Id, Ct);
        else await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);
        // Her device has read every feed to its end.
        var (synced, last) = (await db.ScalarAsync<DateTime>("SELECT clock_timestamp()", new { }), new Guid("ffffffff-ffff-ffff-ffff-ffffffffffff"));

        Assert.Equal(GrantOutcome.Created, (await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct)).Outcome);

        var back = Assert.Single(await _library.ListAsync(anya, Ct));
        Assert.Equal((copy.Id, copy.CurrentFile!.Id, KeyOf(book), book.CoverKey), (back.Id, back.CurrentFile!.Id, back.CurrentFile.ServerStorageKey, back.CoverKey));
        Assert.Equal(copy.Id, Assert.Single(await _library.ListChangedAsync(anya, synced, last, 10, Ct)).Id);
        var state = Assert.Single(await states.ListChangedAsync(anya, synced, last, 10, Ct));
        Assert.Equal((copy.Id, 0.4m, 1L), (state.BookId, state.BookFraction, state.Revision));
        var highlight = Assert.Single(await annotations.ListChangedAsync(anya, synced, last, 10, Ct));
        Assert.Equal((kept, "mine", 1L), (highlight.Id, highlight.NoteText, highlight.Revision));
        Assert.Equal(1L, await db.ScalarAsync<long>("SELECT count(*) FROM books WHERE user_id = @anya", new { anya }));
    }

    [Fact]
    public async Task GrantAsync_AgainWithAnotherFileOrAtTheLimit_ANewBookOrNothingComesBack()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);
        await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);

        Assert.Equal(GrantOutcome.Limit, (await _grants.GrantAsync(vasyl, book.Id, anya, null, 0, Ct)).Outcome);
        Assert.Empty(await _library.ListAsync(anya, Ct));

        await db.ExecAsync("UPDATE book_files SET sha256 = repeat('a', 64) WHERE id = @id", new { id = book.CurrentFile!.Id });
        Assert.Equal(GrantOutcome.Created, (await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct)).Outcome);
        Assert.NotEqual(copy.Id, Assert.Single(await _library.ListAsync(anya, Ct)).Id);
    }

    [Fact]
    public async Task RemoveAsync_VasylRemovesTheBook_AnyasBookGoesInTheSameTransaction()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.True(await _library.RemoveAsync(vasyl, book.Id, Ct));

        Assert.Empty(await _library.ListAsync(anya, Ct));
        Assert.Null(await _grants.ListAsync(vasyl, book.Id, Ct));
        Assert.Equal(0L, await LiveGrantsAsync("b.origin->>'ownerBookId' = @id::text", new { id = book.Id }));
    }

    [Fact]
    public async Task RemoveAsync_AnyaRemovesHerCopy_GrantEndsAndVasylsBytesStay()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);

        Assert.True(await _library.RemoveAsync(anya, copy.Id, Ct));

        Assert.False(Assert.Single(await _grants.ListAsync(vasyl, book.Id, Ct) ?? []).CanRead);
        Assert.Null((await _library.GetAsync(anya, copy.Id, Ct))!.CurrentFile!.ServerStorageKey);
        Assert.Equal(KeyOf(book), (await _library.GetAsync(vasyl, book.Id, Ct))!.CurrentFile!.ServerStorageKey);
    }

    [Fact]
    public async Task DeleteAsync_VasylDeletesHisAccount_AnyasBookIsRemovedAndNamesNoBytes()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);

        Assert.True(await new UserRepository(db.DataSource).DeleteAsync(vasyl, Ct));

        var gone = (await _library.GetAsync(anya, copy.Id, Ct))!;
        Assert.NotNull(gone.RemovedAt);
        Assert.Null(gone.CurrentFile!.ServerStorageKey);
        Assert.Equal(0L, await LiveGrantsAsync("b.origin->>'ownerUserId' = @vasyl::text", new { vasyl }));
    }

    [Fact]
    public async Task ListStorageKeysAsync_AnyaWithAGrantedBook_HoldsNoneOfVasylsKeysSoHerAccountDeleteKeepsThem()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.Empty(await _library.ListStorageKeysAsync(anya, Ct));
        Assert.True(await new UserRepository(db.DataSource).DeleteAsync(anya, Ct));
        Assert.Equal(KeyOf(book), (await _library.GetAsync(vasyl, book.Id, Ct))!.CurrentFile!.ServerStorageKey);
    }

    [Fact]
    public async Task StoredBytesAsync_AGrantedBook_CountsForTheOwnerOnly()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();

        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.Equal((book.CurrentFile!.ByteSize, 0L), (await _library.StoredBytesAsync(vasyl, Ct), await _library.StoredBytesAsync(anya, Ct)));
    }

    [Fact]
    public async Task CompanionsAsync_SharedBook_EachReaderSeesTheOthersWithTheirPlace()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        var olga = await ReaderAsync("Olga");
        await FriendsAsync(vasyl, olga);
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        await _grants.GrantAsync(vasyl, book.Id, olga, null, 5, Ct);
        var anyas = await GrantedCopyAsync(anya, book.Id);
        await new ReadingStateRepository(db.DataSource).AdvanceAsync(anya, anyas.Id,
            new() { FileId = anyas.CurrentFile!.Id, CurrentLocator = TestJson.Cfi(1), BookFraction = 0.4m, ClientRecordedAt = DateTimeOffset.UtcNow }, null, default, Ct);

        var forVasyl = await _grants.CompanionsAsync(vasyl, book.Id, Ct);
        var forAnya = await _grants.CompanionsAsync(anya, anyas.Id, Ct);

        Assert.Equal([("Anya", 0.4m), ("Olga", (decimal?)null)], forVasyl!.Select(c => (c.Name!, c.Fraction)));
        // A grantee sees only the owner, never the owner's other friends.
        Assert.Equal(["Vasyl"], forAnya!.Select(c => c.Name!));
        Assert.Equal(["Vasyl"], (await _grants.CompanionsAsync(olga, (await GrantedCopyAsync(olga, book.Id)).Id, Ct))!.Select(c => c.Name!));
        Assert.Empty((await _grants.CompanionsAsync(vasyl, (await db.NewBookAsync(vasyl)).Id, Ct))!);
        Assert.Null(await _grants.CompanionsAsync(olga, book.Id, Ct));
        // Once Vasyl takes it back, Anya reads alone.
        await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);
        Assert.Empty((await _grants.CompanionsAsync(anya, anyas.Id, Ct))!);
    }

    [Fact]
    public async Task ImportAsync_AnyaUploadsTheSameFileAsHerGrantedCopy_SheGetsABookOfHerOwn()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.Null(await _library.FindBySha256Async(anya, book.CurrentFile!.Sha256, Ct));
        var own = await db.NewBookAsync(anya, "Dune", sha256: book.CurrentFile.Sha256);

        Assert.Null(own.SharedByUserId);
        Assert.Equal(own.Id, (await _library.FindBySha256Async(anya, book.CurrentFile.Sha256, Ct))!.Id);
        Assert.Equal(2, (await _library.ListAsync(anya, Ct)).Count);
    }

    /// <summary>One of each material on the owner's book, and what must stay private: a bookmark, a deleted highlight, a checkpoint, a word.</summary>
    private Task MaterialsOnAsync(Book book) => db.ExecAsync("""
        INSERT INTO annotations (id, user_id, book_id, selected_text, note_text, color, deleted_at, file_id, locator, created_at) VALUES
            (gen_random_uuid(), @UserId, @Id, 'Fear is the mind-killer', 'Read it again', 'yellow', NULL, @FileId,
                '{"version": 1, "scheme": "epub-cfi", "value": "epubcfi(/6/4!/4/2,/1:0,/1:4)", "prefix": "private context"}', now()),
            (gen_random_uuid(), @UserId, @Id, 'He who controls the spice', NULL, 'green', NULL, @FileId,
                '{"version": 1, "scheme": "textstack-anchor-v1", "value": {"exact": "He who controls the spice"}}', now() + interval '1 second'),
            (gen_random_uuid(), @UserId, @Id, 'private bookmark', NULL, 'bookmark', NULL, NULL, NULL, now()),
            (gen_random_uuid(), @UserId, @Id, 'private deleted', NULL, 'yellow', now(), NULL, NULL, now());
        INSERT INTO book_insight (id, user_id, book_id, chapter_slug, text, question, source, created_at, updated_at) VALUES
            (gen_random_uuid(), @UserId, @Id, NULL, 'My note', NULL, 'reader', now(), now()),
            (gen_random_uuid(), @UserId, @Id, 'ch1', 'An insight', 'private question', 'mcp', now() + interval '1 second', now());
        INSERT INTO question_cards (id, user_id, book_id, question, answer, stage) VALUES (gen_random_uuid(), @UserId, @Id, 'Who rules Arrakis?', 'The Atreides', 3);
        """, new { book.UserId, book.Id, FileId = book.CurrentFile!.Id });

    // "Read together" (ADR-036): only the mode opens the owner's materials, and a change of the mode keeps the friend's book.
    [Fact]
    public async Task MaterialsAsync_BookThenTogetherThenBook_OpensAndClosesOnTheSameBook()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await MaterialsOnAsync(book);
        await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);
        Assert.Null(await _grants.MaterialsAsync(anya, copy.Id, Ct));

        // A grant from before the column has no mode: the book only.
        await db.ExecAsync("UPDATE books SET grant_mode = NULL WHERE id = @Id", new { copy.Id });
        Assert.Null(await _grants.MaterialsAsync(anya, copy.Id, Ct));
        Assert.Equal("book", Assert.Single((await _grants.ListAsync(vasyl, book.Id, Ct))!).Mode);

        var (outcome, friend) = await _grants.GrantAsync(vasyl, book.Id, anya, "together", 5, Ct);
        Assert.Equal((GrantOutcome.Existing, "together"), (outcome, friend!.Mode));
        var opened = (await _grants.MaterialsAsync(anya, copy.Id, Ct))!;
        Assert.Equal([("Fear is the mind-killer", "Read it again", "epubcfi(/6/4!/4/2,/1:0,/1:4)"), ("He who controls the spice", null, null)],
            opened.Highlights.Select(h => (h.SelectedText, h.NoteText, h.Cfi)));
        Assert.Equal([("reader", null, "My note"), ("mcp", "ch1", "An insight")], opened.Notes.Select(n => (n.Source, n.ChapterKey, n.Text)));
        Assert.Equal([("Who rules Arrakis?", "The Atreides")], opened.Flashcards.Select(c => (c.Question, c.Answer)));

        // An old client names no mode: the grant stays as it is.
        Assert.Equal("together", (await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct)).Friend!.Mode);
        Assert.NotNull(await _grants.MaterialsAsync(anya, copy.Id, Ct));

        Assert.Equal("book", (await _grants.GrantAsync(vasyl, book.Id, anya, "book", 5, Ct)).Friend!.Mode);
        Assert.Null(await _grants.MaterialsAsync(anya, copy.Id, Ct));
        Assert.Equal(copy.Id, (await GrantedCopyAsync(anya, book.Id)).Id);
    }

    [Fact]
    public async Task MaterialsAsync_AnyoneButThatFriendOnTheirOwnCopy_GetsNothing()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        var olga = await ReaderAsync("Olga");
        await FriendsAsync(vasyl, olga);
        await _grants.GrantAsync(vasyl, book.Id, anya, "together", 5, Ct);
        await _grants.GrantAsync(vasyl, book.Id, olga, "book", 5, Ct);
        var (anyas, olgas) = (await GrantedCopyAsync(anya, book.Id), await GrantedCopyAsync(olga, book.Id));
        await MaterialsOnAsync(anyas);

        Assert.Empty((await _grants.MaterialsAsync(anya, anyas.Id, Ct))!.Highlights); // the owner has none; her own are not the owner's
        Assert.Null(await _grants.MaterialsAsync(anya, book.Id, Ct));   // the owner's book id
        Assert.Null(await _grants.MaterialsAsync(vasyl, book.Id, Ct));  // one-way: the owner reads no materials of the friend
        Assert.Null(await _grants.MaterialsAsync(vasyl, anyas.Id, Ct));
        Assert.Null(await _grants.MaterialsAsync(olga, olgas.Id, Ct));  // each friend has their own mode
        Assert.Null(await _grants.MaterialsAsync(olga, anyas.Id, Ct));
    }

    [Theory]
    [InlineData("revoke")]
    [InlineData("remove the book")]
    [InlineData("remove the friend")]
    [InlineData("close the account")]
    [InlineData("only the friendship is gone")]
    [InlineData("only the owner's book is gone")]
    public async Task MaterialsAsync_TheAccessEnds_NothingOnTheNextRead(string how)
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, "together", 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);
        Assert.NotNull(await _grants.MaterialsAsync(anya, copy.Id, Ct));

        await (how switch
        {
            "revoke" => _grants.RevokeAsync(vasyl, book.Id, anya, Ct),
            "remove the book" => _library.RemoveAsync(vasyl, book.Id, Ct),
            "remove the friend" => new FriendRepository(db.DataSource).RemoveAsync(vasyl, anya, Ct),
            "close the account" => new UserRepository(db.DataSource).DeleteAsync(vasyl, Ct),
            // The check stands alone: these two leave the grant live, as no code path does.
            "only the friendship is gone" => db.ExecAsync("DELETE FROM friend_requests WHERE to_user_id = @anya", new { anya }),
            _ => db.ExecAsync("UPDATE books SET removed_at = now() WHERE id = @Id", new { book.Id }),
        });

        Assert.Null(await _grants.MaterialsAsync(anya, copy.Id, Ct));
    }

    // Consent does not come back by itself: the book returns, the materials wait for a new choice.
    [Fact]
    public async Task GrantAsync_AgainAfterARevokeOfTogether_TheBookReturnsAsBookOnly()
    {
        var (vasyl, anya, book) = await VasylAndAnyaAsync();
        await _grants.GrantAsync(vasyl, book.Id, anya, "together", 5, Ct);
        var copy = await GrantedCopyAsync(anya, book.Id);
        await _grants.RevokeAsync(vasyl, book.Id, anya, Ct);
        Assert.Null(await db.ScalarAsync<string?>("SELECT grant_mode FROM books WHERE id = @Id", new { copy.Id }));
        // A revoke by an older Api (a rollback) leaves the mode on the row.
        await db.ExecAsync("UPDATE books SET grant_mode = 'together' WHERE id = @Id", new { copy.Id });

        var again = await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct);

        Assert.Equal((GrantOutcome.Created, "book"), (again.Outcome, again.Friend!.Mode));
        Assert.Equal(copy.Id, (await GrantedCopyAsync(anya, book.Id)).Id);
        Assert.Null(await _grants.MaterialsAsync(anya, copy.Id, Ct));
    }

    [Fact]
    public async Task GrantMode_OnTheReadersOwnBook_TheDatabaseRefuses()
    {
        var book = await db.NewBookAsync(await ReaderAsync("Vasyl"));

        var refused = await Assert.ThrowsAsync<Npgsql.PostgresException>(() =>
            db.ExecAsync("UPDATE books SET grant_mode = 'together' WHERE id = @Id", new { book.Id }));

        Assert.Equal("ck_books_grant_mode", refused.ConstraintName);
    }

    [Fact]
    public async Task GrantAsync_ServerHasNoBytesOfTheFile_NoContentAndAnyaGetsNoBook()
    {
        var (vasyl, anya, _) = await VasylAndAnyaAsync();
        var book = await db.NewBookAsync(vasyl); // imported, never uploaded

        Assert.Equal(GrantOutcome.NoContent, (await _grants.GrantAsync(vasyl, book.Id, anya, null, 5, Ct)).Outcome);
        Assert.Empty(await _library.ListAsync(anya, Ct));
    }
}
