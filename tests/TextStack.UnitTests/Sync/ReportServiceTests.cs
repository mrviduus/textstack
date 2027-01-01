using Application.Friends;
using Application.Identity;
using Contracts.Friends;
using Contracts.Sync;
using Domain.Identity;
using NSubstitute;

namespace TextStack.UnitTests.Sync;

/// <summary>A report about a reader (ADR-036 section 8) is an email: the reader learns when it does not go.</summary>
public class ReportServiceTests
{
    private static readonly Guid Anya = Guid.NewGuid();
    private static readonly Guid Vasyl = Guid.NewGuid();
    private readonly IAccountLookup _users = Substitute.For<IAccountLookup>();
    private readonly IEmailService _email = Substitute.For<IEmailService>();

    public ReportServiceTests()
    {
        _users.GetAsync(Anya, Arg.Any<CancellationToken>()).Returns(new UserAccount { Id = Anya, Email = "a@textstack.test", Name = "Anya" });
        _users.GetAsync(Vasyl, Arg.Any<CancellationToken>()).Returns(new UserAccount { Id = Vasyl, Email = "v@textstack.test", Name = "Vasyl" });
    }

    private Task<Application.Sync.SyncResult> SendAsync(ReportRequest r, string? founder = "founder@textstack.test") =>
        new ReportService(_users, _email, new FounderSettings(founder)).SendAsync(Anya, r, CancellationToken.None);

    [Fact]
    public async Task SendAsync_Report_EmailsBothReadersAndTheWords_AndNoAddress()
    {
        _email.SendTextAsync(default!, default!, default!, TestContext.Current.CancellationToken).ReturnsForAnyArgs(EmailOutcome.Sent);

        Assert.Equal(204, (await SendAsync(new(Vasyl, "harassment", " He insults me "))).Status);

        await _email.Received(1).SendTextAsync("founder@textstack.test", Arg.Is<string>(s => s.Contains("harassment") && !s.Contains("Vasyl")),
            Arg.Is<string>(b => b.Contains($"{Vasyl}") && b.Contains($"{Anya}") && b.Contains("He insults me") && !b.Contains("@")), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(EmailOutcome.Skipped)]
    [InlineData(EmailOutcome.Failed)]
    public async Task SendAsync_EmailDidNotGo_503(EmailOutcome outcome)
    {
        _email.SendTextAsync(default!, default!, default!, TestContext.Current.CancellationToken).ReturnsForAnyArgs(outcome);

        var result = await SendAsync(new(Vasyl, "other", null));

        Assert.Equal((503, "report_unavailable"), (result.Status, Assert.IsType<SyncError>(result.Body).Code));
    }

    [Fact]
    public async Task SendAsync_BadReportOrNoFounderOrUnknownReader_RefusedAndNoEmail()
    {
        Assert.Equal(400, (await SendAsync(new(null, "other", null))).Status);
        Assert.Equal(400, (await SendAsync(new(Anya, "other", null))).Status); // oneself
        Assert.Equal(400, (await SendAsync(new(Vasyl, "boring", null))).Status);
        Assert.Equal(400, (await SendAsync(new(Vasyl, "other", new string('x', ReportRequest.MaxText + 1)))).Status);
        Assert.Equal(404, (await SendAsync(new(Guid.NewGuid(), "other", null))).Status);
        Assert.Equal(503, (await SendAsync(new(Vasyl, "other", null), founder: "")).Status);
        Assert.Empty(_email.ReceivedCalls());
    }
}
