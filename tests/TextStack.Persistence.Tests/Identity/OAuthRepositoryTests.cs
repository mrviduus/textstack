using Infrastructure.Persistence.Repositories;
using static TextStack.Persistence.Tests.PostgresFixture;

namespace TextStack.Persistence.Tests.Identity;

/// <summary>The contract on V2, and what only V2 has: the password-reset stamp (#1092).</summary>
public class OAuthRepositoryTests(PostgresFixture db) : OAuthRepositoryContract(db, new OAuthRepository(db.DataSource))
{
    private readonly OAuthRepository _repo = new(db.DataSource);

    [Fact]
    public async Task ResetPasswordAsync_OAuthCodeApprovedBefore_MintsNoGrant()
    {
        // The device-login twin: a code approved before the reset dies with it. Nothing stores the code: the
        // reset's stamp is past its approval time.
        var user = await db.NewReaderAsync();
        var approvedAt = DateTimeOffset.UtcNow.AddMinutes(-1);

        Assert.True(await new SessionTokenRepository(db.DataSource).ResetPasswordAsync(user, approvedAt.AddSeconds(-1), "new-hash", Ct));

        Assert.False(await _repo.ConnectAsync(user, approvedAt, NewHash(), NewGrant(), Ct));
        Assert.Equal(0L, await db.ScalarAsync<long>("SELECT count(*) FROM sessions WHERE user_id = @u AND kind = 'mcp_oauth'", new { u = user }));
    }

    [Theory]
    // The api's clock 3 minutes behind the database's: the reset came after the consent.
    [InlineData(-3, -2, false)]
    // 3 minutes ahead: the consent came after the reset.
    [InlineData(3, 2, true)]
    public async Task ConnectAsync_ApiClockSkewedFromTheDatabase_ComparesConsentAndResetOnTheApisClock(
        int approvedAtMinutes, int resetAtMinutes, bool expected)
    {
        // #1364: both stamps come from the api's clock, so the database's clock never decides.
        var user = await db.NewReaderAsync();
        await db.ResetCredentialsAtAsync(user, DateTimeOffset.UtcNow.AddMinutes(resetAtMinutes));

        Assert.Equal(expected, await _repo.ConnectAsync(user, DateTimeOffset.UtcNow.AddMinutes(approvedAtMinutes), NewHash(), NewGrant(), Ct));
        Assert.Equal(expected ? 1L : 0L, await db.ScalarAsync<long>("SELECT count(*) FROM sessions WHERE user_id = @u AND kind = 'mcp_oauth'", new { u = user }));
    }

    [Fact]
    public async Task ConnectAsync_ResetCommitsWhileItWaits_StoresNoGrant()
    {
        // A reset holding the user has stamped it, not yet committed: the exchange of a code approved
        // before it waits, then refuses.
        var user = await db.NewReaderAsync();
        var approvedAt = DateTimeOffset.UtcNow.AddSeconds(-5); // well before the database's clock_timestamp() below

        var (waited, connected) = await db.WhileUserHeldAsync(user, "UPDATE users SET credentials_reset_at = clock_timestamp() WHERE id = @user;",
            () => _repo.ConnectAsync(user, approvedAt, NewHash(), NewGrant(), Ct));

        Assert.True(waited);
        Assert.False(connected);
        Assert.Equal(0L, await db.ScalarAsync<long>("SELECT count(*) FROM sessions WHERE user_id = @u AND kind = 'mcp_oauth'", new { u = user }));
    }
}
