using System.Text.Json;
using Application.Friends;
using Application.Sync;
using Contracts.Sync;
using Domain.Library;
using NSubstitute;

namespace TextStack.UnitTests.Sync;

/// <summary>"Who can read" (#1763) on the wire: the answers of a grant, and "From Vasyl" on a granted book.</summary>
public class BookGrantServiceTests
{
    private static readonly Guid Vasyl = Guid.NewGuid(), Anya = Guid.NewGuid(), BookId = Guid.NewGuid();

    private static BookGrantService ServiceAnswering(GrantOutcome outcome)
    {
        var grants = Substitute.For<IBookGrantRepository>();
        grants.GrantAsync(Vasyl, BookId, Anya, BookGrantService.MaxReaders, Arg.Any<CancellationToken>())
            .Returns((outcome, outcome is GrantOutcome.Created or GrantOutcome.Existing ? new GrantFriend { UserId = Anya, Name = "Anya", CanRead = true } : null));
        return new BookGrantService(grants);
    }

    [Theory]
    [InlineData(GrantOutcome.Created, 201, null)]
    [InlineData(GrantOutcome.Existing, 200, null)]
    [InlineData(GrantOutcome.Limit, 409, "grant_limit")]
    [InlineData(GrantOutcome.NoContent, 404, "no_content")]
    [InlineData(GrantOutcome.NotFound, 404, "not_found")]
    public async Task GrantAsync_EachOutcome_AnswersItsStatusAndCode(GrantOutcome outcome, int status, string? code)
    {
        var result = await ServiceAnswering(outcome).GrantAsync(Vasyl, BookId, Anya, CancellationToken.None);

        Assert.Equal((status, code), (result.Status, (result.Body as SyncError)?.Code));
    }

    [Fact]
    public void ToDto_GrantedBook_CarriesSharedByAndOwnBookCarriesNull()
    {
        var granted = new Book { Id = BookId, Title = "Dune", SharedByUserId = Vasyl, SharedByName = "Vasyl" };

        var json = JsonSerializer.SerializeToElement(granted.ToDto(), JsonSerializerOptions.Web);
        var own = JsonSerializer.SerializeToElement(new Book { Id = BookId, Title = "Dune" }.ToDto(), JsonSerializerOptions.Web);

        Assert.Equal((Vasyl.ToString(), "Vasyl"), (json.GetProperty("sharedBy").GetProperty("userId").GetString(), json.GetProperty("sharedBy").GetProperty("name").GetString()));
        Assert.Equal(JsonValueKind.Null, own.GetProperty("sharedBy").ValueKind);
    }
}
