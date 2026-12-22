using Application.Identity;
using Domain.Identity;
using static TextStack.Persistence.Tests.PostgresFixture;

namespace TextStack.Persistence.Tests.Identity;

/// <summary>
/// <see cref="IOAuthRepository"/>'s contract (ADR-017: an assistant connects to a reader's library),
/// run against V2 by <see cref="OAuthRepositoryTests"/>.
/// </summary>
public abstract class OAuthRepositoryContract(IIdentityFixture db, IOAuthRepository repo)
{
    private readonly IOAuthRepository _repo = repo;
    protected static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<(Guid User, OAuthTokenGrant Grant)> ConnectedAsync()
    {
        var user = await db.NewReaderAsync();
        var grant = NewGrant();
        await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), grant, Ct);
        return (user, grant);
    }

    private Task<bool> RotateAsync(OAuthTokenGrant grant, string? access = null, string? refresh = null) =>
        _repo.RotateAsync(grant.Id, grant.RefreshTokenHash, access ?? NewHash(), DateTimeOffset.UtcNow.AddHours(1), refresh ?? NewHash(), DateTimeOffset.UtcNow.AddDays(90), Ct);

    private Task<IReadOnlyList<OAuthTokenGrant>> LiveAsync(Guid user) => _repo.ListLiveAsync(user, DateTimeOffset.UtcNow, Ct);

    private Task<long> StoredAsync(OAuthTokenGrant grant) =>
        db.ScalarAsync<long>("SELECT count(*) FROM sessions WHERE id = @Id", grant);

    private Task<DateTimeOffset> RevokedAtAsync(OAuthTokenGrant grant) =>
        db.ScalarAsync<DateTimeOffset>("SELECT revoked_at FROM sessions WHERE id = @Id", grant);

    [Fact]
    // Story (#2052): the reader chats with an assistant, then another part of the same assistant connects (a plugin
    // scanner, a second device). The chats still refresh their token. The reader disconnects one; the other stays.
    public async Task ConnectAsync_SameAppAgain_BothConnectionsWorkUntilTheReaderDisconnectsOne()
    {
        var (user, chats) = await ConnectedAsync();
        var scanner = NewGrant();

        Assert.True(await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), scanner, Ct));

        Assert.Equal(2, (await LiveAsync(user)).Count);
        Assert.True(await RotateAsync(chats));

        Assert.True(await _repo.RevokeAsync(user, scanner.Id, Ct));
        Assert.Equal(chats.Id, Assert.Single(await LiveAsync(user)).Id);
    }

    [Fact]
    // Story (ADR-038 decision C): nothing stores a code, so its first exchange spends it. The client retries the
    // exchange: the second attempt stores nothing and revokes nothing, the first grant stays.
    public async Task ConnectAsync_SameCodeTwice_TheSecondStoresAndRevokesNothing()
    {
        var user = await db.NewReaderAsync();
        var code = NewHash();
        var first = NewGrant();

        Assert.True(await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, code, first, Ct));
        Assert.False(await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, code, NewGrant(), Ct));

        Assert.Equal(first.Id, Assert.Single(await LiveAsync(user)).Id);
        Assert.Equal(1L, await db.ScalarAsync<long>("SELECT count(*) FROM sessions WHERE user_id = @u AND kind = 'mcp_oauth'", new { u = user }));
    }

    [Fact]
    public async Task ConnectAsync_SameCodeAtOnce_ExactlyOneGrant()
    {
        var user = await db.NewReaderAsync();
        var code = NewHash();

        var results = await Task.WhenAll(
            _repo.ConnectAsync(user, DateTimeOffset.UtcNow, code, NewGrant(), Ct), _repo.ConnectAsync(user, DateTimeOffset.UtcNow, code, NewGrant(), Ct));

        Assert.Single(results, true);
        Assert.Single(await LiveAsync(user));
    }

    [Fact]
    public async Task ConnectAsync_BobHoldingAlicesIds_TouchesNothingOfHers()
    {
        var (alice, alices) = await ConnectedAsync();
        var bob = await db.NewReaderAsync();

        Assert.Empty(await LiveAsync(bob));
        Assert.False(await _repo.RevokeAsync(bob, alices.Id, Ct));
        // Bob connecting the same app with his own consent leaves Alice's grant live.
        Assert.True(await _repo.ConnectAsync(bob, DateTimeOffset.UtcNow, NewHash(), NewGrant(), Ct));

        Assert.Equal(alices.Id, Assert.Single(await LiveAsync(alice)).Id);
    }

    [Fact]
    public async Task RotateAsync_AppRefreshes_ReplacesBothTokensAndAReplayedOldTokenRevokesTheGrant()
    {
        var (user, grant) = await ConnectedAsync();
        var (access, refresh) = (NewHash(), NewHash());

        Assert.True(await RotateAsync(grant, access, refresh));

        var rotated = (await _repo.GetByRefreshTokenAsync(refresh, Ct))!;
        Assert.Equal((access, grant.RefreshTokenHash), (rotated.AccessTokenHash, rotated.PreviousRefreshTokenHash));
        Assert.NotNull(rotated.LastUsedAt);
        Assert.Null(await _repo.GetByRefreshTokenAsync(grant.RefreshTokenHash, Ct));
        // The spent token again: refused, and treated as theft (RFC 6819 5.2.2.3) - the grant dies.
        Assert.False(await RotateAsync(grant));
        Assert.Equal(1, await _repo.RevokeOnRefreshReuseAsync(grant.RefreshTokenHash, Ct));
        Assert.Empty(await LiveAsync(user));
        var first = await RevokedAtAsync(grant);

        Assert.Equal(0, await _repo.RevokeOnRefreshReuseAsync(grant.RefreshTokenHash, Ct));
        Assert.Equal(first, await RevokedAtAsync(grant));

        // A grant the reader already revoked by hand: the replay finds nothing live, the hand revocation time stays.
        var (owner, handRevoked) = await ConnectedAsync();
        Assert.True(await RotateAsync(handRevoked));
        Assert.True(await _repo.RevokeAsync(owner, handRevoked.Id, Ct));
        var byHand = await RevokedAtAsync(handRevoked);

        Assert.Equal(0, await _repo.RevokeOnRefreshReuseAsync(handRevoked.RefreshTokenHash, Ct));
        Assert.Equal(byHand, await RevokedAtAsync(handRevoked));
    }

    [Fact]
    public async Task GetByAccessTokenAsync_McpCall_FindsTheGrantOnlyForALiveTokenOfThisResource()
    {
        var (user, grant) = await ConnectedAsync();
        Assert.Null(Assert.Single(await LiveAsync(user)).LastUsedAt);

        Assert.Equal(grant.Id, (await _repo.GetByAccessTokenAsync(grant.AccessTokenHash, OAuthResource, DateTimeOffset.UtcNow, Ct))?.Id);
        await _repo.TouchAsync(grant.Id, Ct);

        Assert.NotNull(Assert.Single(await LiveAsync(user)).LastUsedAt);
        // RFC 8707: a token minted for this MCP server is no good elsewhere; and it lives an hour.
        Assert.Null(await _repo.GetByAccessTokenAsync(grant.AccessTokenHash, "https://elsewhere.test/mcp", DateTimeOffset.UtcNow, Ct));
        Assert.Null(await _repo.GetByAccessTokenAsync(grant.AccessTokenHash, OAuthResource, DateTimeOffset.UtcNow.AddHours(2), Ct));
    }

    [Fact]
    public async Task RevokeAsync_ReaderDisconnectsTheApp_EveryTokenStopsAndTheFirstRevocationTimeStays()
    {
        var (user, grant) = await ConnectedAsync();
        var expiring = NewGrant("http://localhost:1/cb");
        expiring.RefreshTokenExpiresAt = DateTimeOffset.UtcNow.AddDays(1);
        await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), expiring, Ct);

        Assert.True(await _repo.RevokeAsync(user, grant.Id, Ct));

        Assert.Null(await _repo.GetByAccessTokenAsync(grant.AccessTokenHash, OAuthResource, DateTimeOffset.UtcNow, Ct));
        Assert.Null(await _repo.GetByRefreshTokenAsync(grant.RefreshTokenHash, Ct));
        Assert.False(await RotateAsync(grant));
        // Left: the other grant, until its refresh token expires.
        Assert.Equal(expiring.Id, Assert.Single(await LiveAsync(user)).Id);
        Assert.Empty(await _repo.ListLiveAsync(user, DateTimeOffset.UtcNow.AddDays(2), Ct));
        var first = await RevokedAtAsync(grant);

        Assert.True(await _repo.RevokeAsync(user, grant.Id, Ct));
        Assert.Equal(first, await RevokedAtAsync(grant));
    }

    [Fact]
    public async Task RevokeByTokenAsync_AppRevokesItsAccessOrRefreshToken_RevokesTheGrant()
    {
        var (byRefreshUser, byRefresh) = await ConnectedAsync();
        var (byAccessUser, byAccess) = await ConnectedAsync();

        Assert.Equal(1, await _repo.RevokeByTokenAsync(byRefresh.RefreshTokenHash, Ct));
        Assert.Equal(1, await _repo.RevokeByTokenAsync(byAccess.AccessTokenHash, Ct));

        Assert.Empty(await LiveAsync(byRefreshUser));
        Assert.Empty(await LiveAsync(byAccessUser));
    }

    [Fact]
    public async Task DeleteDeadGrantsAsync_Cutoff_DeletesTheRevokedAndTheExpiredAndKeepsTheLive()
    {
        var user = await db.NewReaderAsync();
        // Never revoked, its refresh token long dead. The sweep is global over a shared database, so
        // the test asserts only its own rows, by id.
        var expired = NewGrant("http://localhost:2/cb");
        expired.RefreshTokenExpiresAt = new DateTimeOffset(2004, 1, 1, 0, 0, 0, TimeSpan.Zero);
        await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), expired, Ct);
        var revoked = NewGrant("http://127.0.0.1:3/cb"); // another host, so connecting it leaves `expired` unrevoked
        await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), revoked, Ct);
        // Revocation is stamped by the database; the test backdates it past the cutoff.
        await db.ExecAsync("UPDATE sessions SET revoked_at = '2004-01-01Z' WHERE id = @Id", revoked);
        var live = NewGrant();
        await _repo.ConnectAsync(user, DateTimeOffset.UtcNow, NewHash(), live, Ct);
        Assert.Equal((1L, 1L, 1L), (await StoredAsync(expired), await StoredAsync(revoked), await StoredAsync(live)));

        await _repo.DeleteDeadGrantsAsync(new DateTimeOffset(2004, 1, 2, 0, 0, 0, TimeSpan.Zero), Ct);

        Assert.Equal(0L, await StoredAsync(expired));
        Assert.Equal(0L, await StoredAsync(revoked));
        Assert.Equal(1L, await StoredAsync(live));
    }
}
