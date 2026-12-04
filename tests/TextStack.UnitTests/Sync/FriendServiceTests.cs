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
}
