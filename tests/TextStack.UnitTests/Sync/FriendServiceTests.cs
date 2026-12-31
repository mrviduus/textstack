using Application.Friends;
using Application.Sync;
using Contracts.Friends;
using Contracts.Sync;
using NSubstitute;

namespace TextStack.UnitTests.Sync;

/// <summary>Reader counts on the search results (#1771): one call per page, at most 50 works, the answer in the request's order.</summary>
public class FriendServiceTests
{
    private static readonly Guid Anya = Guid.NewGuid();

    private static ReaderCountWorkRequest Work(int n, string? title = "Dune") => new($"OL{n}W", title, null);

    [Fact]
    public async Task ReaderCountsAsync_51Works_400AndNoQuery()
    {
        var repo = Substitute.For<IFriendRepository>();

        var result = await new FriendService(repo, Substitute.For<IBookGrantRepository>()).ReaderCountsAsync(Anya, new(Enumerable.Range(1, 51).Select(n => Work(n)).ToList()), CancellationToken.None);

        Assert.Equal((400, "works"), (result.Status, Assert.IsType<SyncError>(result.Body).Field));
        Assert.Empty(repo.ReceivedCalls());
    }

    [Theory]
    [InlineData(null, "works[1].workKey")]
    [InlineData("Dune", "works[1].workKey")]
    public async Task ReaderCountsAsync_BadWorkKey_400NamingIt(string? workKey, string field)
    {
        var works = new List<ReaderCountWorkRequest> { Work(1), new(workKey, "Dune", null) };

        var result = await new FriendService(Substitute.For<IFriendRepository>(), Substitute.For<IBookGrantRepository>()).ReaderCountsAsync(Anya, new(works), CancellationToken.None);

        Assert.Equal((400, field), (result.Status, Assert.IsType<SyncError>(result.Body).Field));
    }

    // Open Library may send a blank or a very long title: that work gets zeros, the rest of the page its counts.
    [Fact]
    public async Task ReaderCountsAsync_BlankOrLongTitleOrLongAuthor_ZerosAndOnlyTheGoodTitleQueried()
    {
        var repo = Substitute.For<IFriendRepository>();
        repo.ReaderCountsAsync(Anya, Arg.Is<IReadOnlyList<string>>(t => t.SequenceEqual(new[] { "Dune" })), Arg.Any<CancellationToken>())
            .Returns([new ReaderCount { Readers = 2, Friends = 1 }]);
        var works = new List<ReaderCountWorkRequest>
        {
            Work(1, " "), Work(2, null), Work(3, new string('x', 501)), new("OL4W", "Emma", new string('a', 501)), Work(5),
        };

        var result = await new FriendService(repo, Substitute.For<IBookGrantRepository>()).ReaderCountsAsync(Anya, new(works), CancellationToken.None);

        Assert.Equal([(0, 0), (0, 0), (0, 0), (0, 0), (2, 1)],
            Assert.IsType<ReaderCountsDto>(result.Body).Items.Select(c => (c.Readers, c.Friends)));
    }

    [Fact]
    public async Task ReaderCountsAsync_OnlyBadTitles_ZerosAndNoQuery()
    {
        var repo = Substitute.For<IFriendRepository>();

        var result = await new FriendService(repo, Substitute.For<IBookGrantRepository>()).ReaderCountsAsync(Anya, new([Work(1, "")]), CancellationToken.None);

        Assert.Equal(new ReaderCountDto("OL1W", 0, 0), Assert.Single(Assert.IsType<ReaderCountsDto>(result.Body).Items));
        Assert.Empty(repo.ReceivedCalls());
    }

    [Fact]
    public async Task ReaderCountsAsync_TwoWorks_TrimmedTitlesAndCountsKeyedInOrder()
    {
        var repo = Substitute.For<IFriendRepository>();
        repo.ReaderCountsAsync(Anya, Arg.Is<IReadOnlyList<string>>(t => t.SequenceEqual(new[] { "Dune", "Emma" })), Arg.Any<CancellationToken>())
            .Returns([new ReaderCount { Readers = 3, Friends = 1 }, new ReaderCount()]);

        var result = await new FriendService(repo, Substitute.For<IBookGrantRepository>()).ReaderCountsAsync(Anya, new([Work(1, " Dune "), Work(2, "Emma")]), CancellationToken.None);

        Assert.Equal([new ReaderCountDto("OL1W", 3, 1), new ReaderCountDto("OL2W", 0, 0)], Assert.IsType<ReaderCountsDto>(result.Body).Items);
    }

    // ===== The founder's welcome (story 19) =====

    private static readonly FounderAccount Founder = new() { UserId = Guid.NewGuid(), Name = "Vasyl" };

    private static (FriendService Service, IFriendRepository Repo) WithFounder(int? readThrough = 0, string? email = "founder@example.test")
    {
        var repo = Substitute.For<IFriendRepository>();
        repo.FounderAsync("founder@example.test", Arg.Any<CancellationToken>()).Returns(Founder);
        repo.ListAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(new FriendsOverview(false, [], [], [], readThrough));
        return (new FriendService(repo, Substitute.For<IBookGrantRepository>(), founder: new(email)), repo);
    }

    private static async Task<MessagesDto?> MessagesAsync(FriendService service, Guid user) =>
        Assert.IsType<FriendsDto>((await service.ListAsync(user, CancellationToken.None)).Body).Messages;

    [Fact]
    public async Task ListAsync_Messages_OnlyForANewAccountOnAServerWithAFounder()
    {
        Assert.Equal((0, Founder.UserId), await MessagesAsync(WithFounder().Service, Anya) is { } m ? (m.ReadThrough, m.Founder.UserId) : default);
        Assert.Null(await MessagesAsync(WithFounder(readThrough: null).Service, Anya));
        Assert.Null(await MessagesAsync(WithFounder(email: "").Service, Anya));
        Assert.Null(await MessagesAsync(WithFounder().Service, Founder.UserId));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("Dune", false)]
    public async Task RequestAsync_ToTheFounder_AcceptedAtOnceOnlyWithNoBook(string? title, bool accepted)
    {
        var (service, repo) = WithFounder();
        FriendRequest Row(string status) => new() { Id = Guid.NewGuid(), FromUserId = Anya, ToUserId = Founder.UserId, BookTitle = title, Status = status };
        repo.RequestAsync(Arg.Any<FriendRequest>(), Arg.Any<CancellationToken>()).Returns((RequestOutcome.Created, Row(FriendRequest.Pending)));
        repo.DecideAsync(Founder.UserId, Arg.Any<Guid>(), true, Arg.Any<CancellationToken>()).Returns(Row(FriendRequest.Accepted));

        var result = await service.RequestAsync(Anya, Guid.NewGuid(), new(Founder.UserId, null, title), CancellationToken.None);

        // 201 notifies the receiver; the founder gets no message for each new reader.
        Assert.Equal((accepted ? 200 : 201, accepted ? FriendRequest.Accepted : FriendRequest.Pending), (result.Status, Assert.IsType<FriendRequestDto>(result.Body).Status));
        await repo.Received(1).RequestAsync(Arg.Is<FriendRequest>(r => r.ToFounder == accepted), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    public async Task MarkMessagesReadAsync_NoMessageId_400(int? through) =>
        Assert.Equal(400, (await WithFounder().Service.MarkMessagesReadAsync(Anya, new(through), CancellationToken.None)).Status);
}
