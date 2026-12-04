using Application.Identity;
using Dapper;
using Domain.Identity;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IOAuthRepository"/> on <c>textstack_v2</c>. Every one-time step (spend a
/// code, rotate) is a single guarded statement, so of two racing callers exactly one wins. A grant's hashes are unique
/// (<c>ix_sessions_token_hash</c>, <c>ix_sessions_access_hash</c>, <c>ix_sessions_origin_code_hash</c>).
/// </summary>
public sealed class OAuthRepository(AppDataSource dataSource) : IOAuthRepository
{
    // A grant is a sessions row of kind mcp_oauth (ADR-038): the refresh token is the session's token.
    private const string GrantColumns =
        "id, user_id, client_id, client_name, redirect_uri, resource, scopes AS scope, access_hash AS access_token_hash, access_expires_at AS access_token_expires_at, " +
        "token_hash AS refresh_token_hash, expires_at AS refresh_token_expires_at, previous_token_hash AS previous_refresh_token_hash, last_used_at, revoked_at, created_at";

    // The owner filter is here; the statement below revokes only the ids this select returned.
    // ponytail: two first connects of one app at the same instant can both stay live (as on legacy); the user row's FOR SHARE below does not order them, FOR NO KEY UPDATE would, if that ever shows up.
    private const string SelectLiveGrantsOfClient = """
        SELECT id, redirect_uri FROM identity.sessions
        WHERE user_id = @userId AND kind = 'mcp_oauth' AND client_name = @clientName AND revoked_at IS NULL
        """;

    // One statement: the replaced grants are revoked exactly when the new one is stored, only for a consent the user
    // gave after the last password reset (the code's iat against the stamp: the one guard), and only by the first use
    // of the code (the unique origin_code_hash). The user's row FOR SHARE: a reset committing meanwhile is seen, one
    // after it revokes the grant.
    private const string ReplaceGrants = $"""
        WITH consenting AS (
            SELECT u.id FROM identity.users u WHERE u.id = @UserId AND {UserRepository.NotResetSinceToken} FOR SHARE OF u),
        connected AS (
            INSERT INTO identity.sessions (id, user_id, kind, family_id, client_id, client_name, redirect_uri, resource, scopes, access_hash, access_expires_at, token_hash, expires_at, origin_code_hash, created_at)
            SELECT @Id, c.id, 'mcp_oauth', @Id, @ClientId, @ClientName, @RedirectUri, @Resource, @Scope, @AccessTokenHash, @AccessTokenExpiresAt, @RefreshTokenHash, @RefreshTokenExpiresAt, @codeHash, now()
            FROM consenting c
            ON CONFLICT (origin_code_hash) WHERE origin_code_hash IS NOT NULL DO NOTHING
            RETURNING user_id),
        revoked AS (
            UPDATE identity.sessions SET revoked_at = now() WHERE id = ANY(@ids) AND kind = 'mcp_oauth' AND user_id IN (SELECT user_id FROM connected))
        SELECT count(*) FROM connected
        """;

    public async Task<bool> ConnectAsync(Guid userId, DateTimeOffset approvedAt, string codeHash, OAuthTokenGrant grant, CancellationToken ct)
    {
        // The host is compared as the consent screen shows it (OAuth.DisplayHost), which SQL cannot reproduce.
        var host = OAuth.DisplayHost(grant.RedirectUri);
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var live = await conn.QueryAsync<(Guid Id, string RedirectUri)>(
            new CommandDefinition(SelectLiveGrantsOfClient, new { userId, grant.ClientName }, cancellationToken: ct));
        var args = new DynamicParameters(grant);
        args.Add("UserId", userId);
        args.Add("tokenIssuedAt", approvedAt);
        args.Add("codeHash", codeHash);
        args.Add("ids", live.Where(g => OAuth.DisplayHost(g.RedirectUri) == host).Select(g => g.Id).ToArray());
        return await conn.ExecuteScalarAsync<long>(new CommandDefinition(ReplaceGrants, args, cancellationToken: ct)) == 1;
    }

    private const string SelectByRefreshToken = $"SELECT {GrantColumns} FROM identity.sessions WHERE token_hash = @refreshTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL";

    public async Task<OAuthTokenGrant?> GetByRefreshTokenAsync(string refreshTokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthTokenGrant>(new CommandDefinition(SelectByRefreshToken, new { refreshTokenHash }, cancellationToken: ct));
    }

    // ponytail: remembers one generation back (previous_refresh_token_hash); an older spent token is refused but not treated as reuse.
    private const string RevokeOnReuse = """
        UPDATE identity.sessions SET revoked_at = now()
        WHERE previous_token_hash = @refreshTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL
        """;

    public async Task<int> RevokeOnRefreshReuseAsync(string refreshTokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeOnReuse, new { refreshTokenHash }, cancellationToken: ct));
    }

    private const string RotateGrant = """
        UPDATE identity.sessions SET
            access_hash = @accessTokenHash,
            access_expires_at = @accessTokenExpiresAt,
            previous_token_hash = token_hash,
            token_hash = @refreshTokenHash,
            expires_at = @refreshTokenExpiresAt,
            last_used_at = now()
        WHERE id = @grantId AND kind = 'mcp_oauth' AND token_hash = @oldRefreshTokenHash AND revoked_at IS NULL
        """;

    public async Task<bool> RotateAsync(
        Guid grantId, string oldRefreshTokenHash,
        string accessTokenHash, DateTimeOffset accessTokenExpiresAt,
        string refreshTokenHash, DateTimeOffset refreshTokenExpiresAt,
        CancellationToken ct)
    {
        var args = new { grantId, oldRefreshTokenHash, accessTokenHash, accessTokenExpiresAt, refreshTokenHash, refreshTokenExpiresAt };
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RotateGrant, args, cancellationToken: ct)) > 0;
    }

    private const string RevokeByToken = """
        UPDATE identity.sessions SET revoked_at = now()
        WHERE (access_hash = @tokenHash OR token_hash = @tokenHash) AND kind = 'mcp_oauth' AND revoked_at IS NULL
        """;

    public async Task<int> RevokeByTokenAsync(string tokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeByToken, new { tokenHash }, cancellationToken: ct));
    }

    private const string SelectByAccessToken = $"""
        SELECT {GrantColumns} FROM identity.sessions
        WHERE access_hash = @accessTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL AND access_expires_at > @now AND resource = @resource
        """;

    public async Task<OAuthTokenGrant?> GetByAccessTokenAsync(string accessTokenHash, string resource, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthTokenGrant>(new CommandDefinition(
            SelectByAccessToken, new { accessTokenHash, resource, now }, cancellationToken: ct));
    }

    private const string TouchGrant = "UPDATE identity.sessions SET last_used_at = now() WHERE id = @grantId AND kind = 'mcp_oauth'";

    public async Task TouchAsync(Guid grantId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(TouchGrant, new { grantId }, cancellationToken: ct));
    }

    private const string SelectLiveGrantsOfUser = $"""
        SELECT {GrantColumns} FROM identity.sessions
        WHERE user_id = @userId AND kind = 'mcp_oauth' AND revoked_at IS NULL AND expires_at > @now
        ORDER BY created_at DESC, id DESC
        """;

    public async Task<IReadOnlyList<OAuthTokenGrant>> ListLiveAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<OAuthTokenGrant>(new CommandDefinition(SelectLiveGrantsOfUser, new { userId, now }, cancellationToken: ct))).AsList();
    }

    // COALESCE keeps the first revocation time: the audit answer is "when was it turned off".
    private const string RevokeGrantOfUser = "UPDATE identity.sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = @userId AND id = @grantId AND kind = 'mcp_oauth'";

    public async Task<bool> RevokeAsync(Guid userId, Guid grantId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeGrantOfUser, new { userId, grantId }, cancellationToken: ct)) > 0;
    }

    private const string DeleteDeadGrants = "DELETE FROM identity.sessions WHERE kind = 'mcp_oauth' AND (revoked_at < @before OR expires_at < @before)";

    public async Task<int> DeleteDeadGrantsAsync(DateTimeOffset before, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteDeadGrants, new { before }, cancellationToken: ct));
    }
}
