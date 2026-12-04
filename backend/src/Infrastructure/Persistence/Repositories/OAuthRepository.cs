using Application.Identity;
using Dapper;
using Domain.Identity;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IOAuthRepository"/> on <c>textstack_v2</c>. Every one-time step
/// (approve, deny, burn a code, rotate) is a single guarded UPDATE, so of two racing callers exactly
/// one matches the row. Hashes are unique (<c>ix_oauth_*_hash</c>; a grant's in <c>ix_sessions_token_hash</c> and <c>ix_sessions_access_hash</c>), and an approved request dies with
/// its account (<c>fk_oauth_authorization_requests_users_user_id</c>).
/// </summary>
public sealed class OAuthRepository(AppDataSource dataSource) : IOAuthRepository
{
    private const string ClientColumns = "id, client_id, client_name, redirect_uris, is_metadata_document, fetched_at, created_at";

    private const string RequestColumns =
        "id, client_id, client_name, redirect_uri, state, code_challenge, resource, scope, expires_at, user_id, code_hash, denied_at, consumed_at, created_at";

    // A grant is a sessions row of kind mcp_oauth (ADR-038): the refresh token is the session's token.
    private const string GrantColumns =
        "id, user_id, client_id, client_name, redirect_uri, resource, scopes AS scope, access_hash AS access_token_hash, access_expires_at AS access_token_expires_at, " +
        "token_hash AS refresh_token_hash, expires_at AS refresh_token_expires_at, previous_token_hash AS previous_refresh_token_hash, last_used_at, revoked_at, created_at";

    private const string SelectClient = $"SELECT {ClientColumns} FROM oauth_clients WHERE client_id = @clientId";

    public async Task<OAuthClientRegistration?> GetClientAsync(string clientId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthClientRegistration>(new CommandDefinition(SelectClient, new { clientId }, cancellationToken: ct));
    }

    // A concurrent first fetch of the same metadata document lands on the conflict: last write wins.
    private const string UpsertClient = $"""
        INSERT INTO oauth_clients (id, client_id, client_name, redirect_uris, is_metadata_document, fetched_at, created_at)
        VALUES (@Id, @ClientId, @ClientName, @RedirectUris, @IsMetadataDocument, @FetchedAt, now())
        ON CONFLICT (client_id) DO UPDATE SET
            client_name = EXCLUDED.client_name, redirect_uris = EXCLUDED.redirect_uris, fetched_at = EXCLUDED.fetched_at
        RETURNING {ClientColumns}
        """;

    public async Task<OAuthClientRegistration> SaveClientAsync(OAuthClientRegistration client, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleAsync<OAuthClientRegistration>(new CommandDefinition(UpsertClient, client, cancellationToken: ct));
    }

    // created_at is the request's CreatedAt, from the api's clock: ConnectAsync compares it with
    // credentials_reset_at, which the api's clock stamps too (#1364).
    private const string InsertRequest = """
        INSERT INTO oauth_authorization_requests (id, client_id, client_name, redirect_uri, state, code_challenge, resource, scope, expires_at, created_at)
        VALUES (@Id, @ClientId, @ClientName, @RedirectUri, @State, @CodeChallenge, @Resource, @Scope, @ExpiresAt, @CreatedAt)
        """;

    public async Task CreateRequestAsync(OAuthAuthorization request, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(InsertRequest, request, cancellationToken: ct));
    }

    private const string SelectRequest = $"SELECT {RequestColumns} FROM oauth_authorization_requests WHERE id = @requestId";

    public async Task<OAuthAuthorization?> GetRequestAsync(Guid requestId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthAuthorization>(new CommandDefinition(SelectRequest, new { requestId }, cancellationToken: ct));
    }

    // The consent page's "pending": neither decided nor past its deadline.
    private const string Pending = "id = @requestId AND denied_at IS NULL AND user_id IS NULL AND expires_at > @now";

    // The approver's row FOR SHARE, as a device approval: a reset committing meanwhile refuses an
    // access token from before it, and one that comes after expires the approved request.
    private const string ApproveRequest = $"""
        UPDATE oauth_authorization_requests SET user_id = @userId, code_hash = @codeHash, expires_at = @codeExpiresAt
        WHERE {Pending}
          AND {UserRepository.FreshUserExists}
        RETURNING {RequestColumns}
        """;

    public async Task<OAuthAuthorization?> ApproveRequestAsync(
        Guid requestId, Guid userId, string codeHash, DateTimeOffset codeExpiresAt, DateTimeOffset tokenIssuedAt, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthAuthorization>(new CommandDefinition(
            ApproveRequest, new { requestId, userId, codeHash, codeExpiresAt, tokenIssuedAt, now }, cancellationToken: ct));
    }

    private const string DenyRequest = $"UPDATE oauth_authorization_requests SET denied_at = now() WHERE {Pending}";

    public async Task<bool> DenyRequestAsync(Guid requestId, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DenyRequest, new { requestId, now }, cancellationToken: ct)) > 0;
    }

    private const string SelectRequestByCode = $"SELECT {RequestColumns} FROM oauth_authorization_requests WHERE code_hash = @codeHash";

    public async Task<OAuthAuthorization?> GetRequestByCodeAsync(string codeHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthAuthorization>(new CommandDefinition(SelectRequestByCode, new { codeHash }, cancellationToken: ct));
    }

    private const string BurnCode = "UPDATE oauth_authorization_requests SET consumed_at = now() WHERE id = @requestId AND consumed_at IS NULL";

    public async Task<bool> BurnCodeAsync(Guid requestId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(BurnCode, new { requestId }, cancellationToken: ct)) > 0;
    }

    private const string DeleteOldRequests = "DELETE FROM oauth_authorization_requests WHERE created_at < @createdBefore";

    public async Task<int> DeleteRequestsCreatedBeforeAsync(DateTimeOffset createdBefore, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteOldRequests, new { createdBefore }, cancellationToken: ct));
    }

    // The owner filter is here; the statement below revokes only the ids this select returned.
    // ponytail: two first connects of one app at the same instant can both stay live (as on legacy); the user row's FOR SHARE below does not order them, FOR NO KEY UPDATE would, if that ever shows up.
    private const string SelectLiveGrantsOfClient = """
        SELECT id, redirect_uri FROM sessions
        WHERE user_id = @userId AND kind = 'mcp_oauth' AND client_name = @clientName AND revoked_at IS NULL
        """;

    // One statement: the replaced grants are revoked exactly when the new one is stored, and only for
    // a consent the user gave after the last password reset. The approval time is not stored; the
    // request's creation precedes it, so a consent requested before the reset is refused (the client
    // asks again). The user's row FOR SHARE: a reset committing meanwhile is seen, one after it
    // revokes the grant.
    private const string ReplaceGrants = """
        WITH consenting AS (
            SELECT u.id FROM users u JOIN oauth_authorization_requests r ON r.user_id = u.id
            WHERE u.id = @UserId AND r.id = @requestId
              AND (u.credentials_reset_at IS NULL OR u.credentials_reset_at <= r.created_at)
            FOR SHARE OF u),
        revoked AS (
            UPDATE sessions SET revoked_at = now() WHERE id = ANY(@ids) AND kind = 'mcp_oauth' AND user_id IN (SELECT id FROM consenting))
        INSERT INTO sessions (id, user_id, kind, family_id, client_id, client_name, redirect_uri, resource, scopes, access_hash, access_expires_at, token_hash, expires_at, created_at)
        SELECT @Id, c.id, 'mcp_oauth', @Id, @ClientId, @ClientName, @RedirectUri, @Resource, @Scope, @AccessTokenHash, @AccessTokenExpiresAt, @RefreshTokenHash, @RefreshTokenExpiresAt, now()
        FROM consenting c
        """;

    public async Task<bool> ConnectAsync(Guid userId, Guid requestId, OAuthTokenGrant grant, CancellationToken ct)
    {
        // The host is compared as the consent screen shows it (OAuth.DisplayHost), which SQL cannot reproduce.
        var host = OAuth.DisplayHost(grant.RedirectUri);
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var live = await conn.QueryAsync<(Guid Id, string RedirectUri)>(
            new CommandDefinition(SelectLiveGrantsOfClient, new { userId, grant.ClientName }, cancellationToken: ct));
        var args = new DynamicParameters(grant);
        args.Add("UserId", userId);
        args.Add("requestId", requestId);
        args.Add("ids", live.Where(g => OAuth.DisplayHost(g.RedirectUri) == host).Select(g => g.Id).ToArray());
        return await conn.ExecuteAsync(new CommandDefinition(ReplaceGrants, args, cancellationToken: ct)) > 0;
    }

    private const string SelectByRefreshToken = $"SELECT {GrantColumns} FROM sessions WHERE token_hash = @refreshTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL";

    public async Task<OAuthTokenGrant?> GetByRefreshTokenAsync(string refreshTokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthTokenGrant>(new CommandDefinition(SelectByRefreshToken, new { refreshTokenHash }, cancellationToken: ct));
    }

    // ponytail: remembers one generation back (previous_refresh_token_hash); an older spent token is refused but not treated as reuse.
    private const string RevokeOnReuse = """
        UPDATE sessions SET revoked_at = now()
        WHERE previous_token_hash = @refreshTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL
        """;

    public async Task<int> RevokeOnRefreshReuseAsync(string refreshTokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeOnReuse, new { refreshTokenHash }, cancellationToken: ct));
    }

    private const string RotateGrant = """
        UPDATE sessions SET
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
        UPDATE sessions SET revoked_at = now()
        WHERE (access_hash = @tokenHash OR token_hash = @tokenHash) AND kind = 'mcp_oauth' AND revoked_at IS NULL
        """;

    public async Task<int> RevokeByTokenAsync(string tokenHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeByToken, new { tokenHash }, cancellationToken: ct));
    }

    private const string SelectByAccessToken = $"""
        SELECT {GrantColumns} FROM sessions
        WHERE access_hash = @accessTokenHash AND kind = 'mcp_oauth' AND revoked_at IS NULL AND access_expires_at > @now AND resource = @resource
        """;

    public async Task<OAuthTokenGrant?> GetByAccessTokenAsync(string accessTokenHash, string resource, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<OAuthTokenGrant>(new CommandDefinition(
            SelectByAccessToken, new { accessTokenHash, resource, now }, cancellationToken: ct));
    }

    private const string TouchGrant = "UPDATE sessions SET last_used_at = now() WHERE id = @grantId AND kind = 'mcp_oauth'";

    public async Task TouchAsync(Guid grantId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(TouchGrant, new { grantId }, cancellationToken: ct));
    }

    private const string SelectLiveGrantsOfUser = $"""
        SELECT {GrantColumns} FROM sessions
        WHERE user_id = @userId AND kind = 'mcp_oauth' AND revoked_at IS NULL AND expires_at > @now
        ORDER BY created_at DESC, id DESC
        """;

    public async Task<IReadOnlyList<OAuthTokenGrant>> ListLiveAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<OAuthTokenGrant>(new CommandDefinition(SelectLiveGrantsOfUser, new { userId, now }, cancellationToken: ct))).AsList();
    }

    // COALESCE keeps the first revocation time: the audit answer is "when was it turned off".
    private const string RevokeGrantOfUser = "UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = @userId AND id = @grantId AND kind = 'mcp_oauth'";

    public async Task<bool> RevokeAsync(Guid userId, Guid grantId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(RevokeGrantOfUser, new { userId, grantId }, cancellationToken: ct)) > 0;
    }

    private const string DeleteDeadGrants = "DELETE FROM sessions WHERE kind = 'mcp_oauth' AND (revoked_at < @before OR expires_at < @before)";

    public async Task<int> DeleteDeadGrantsAsync(DateTimeOffset before, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteDeadGrants, new { before }, cancellationToken: ct));
    }
}
