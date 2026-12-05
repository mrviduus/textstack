using Application.Identity;
using Dapper;
using Domain.Identity;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="ISessionTokenRepository"/> on <c>textstack_v2</c>. A hash is
/// unique across the four kinds of ADR-038 (<c>ix_sessions_token_hash</c>);
/// a session is found by its hash and its <c>kind</c>, so a hash looked up as the other kind finds nothing.
/// <list type="bullet">
/// <item>Lock order on the user row, so a password reset either runs before a credential write (which
/// then finds nothing to do) or after it (and sees what to sign out): the reset and a rotation take it
/// <c>FOR NO KEY UPDATE</c>; every sign-in and a device redemption take it <c>FOR SHARE</c>. Rows
/// that only reference the user (FK checks: <c>KEY SHARE</c>) are not held up.</item>
/// <item>A sign-in starts a family (<c>family_id</c> = its first session's id) and a rotation copies
/// it. The sweep deletes a family only once none of it lives, at any cutoff, and a sign-out spares a
/// spent row, so while any member lives the first row is there (the absolute lifetime reads its
/// <c>created_at</c>) and every replayed token finds its successor (the family revoke).</item>
/// </list>
/// </summary>
/// <param name="clock">Stamps <c>credentials_reset_at</c>: the api's clock, the one access-token <c>iat</c> is minted from.</param>
public sealed class SessionTokenRepository(AppDataSource dataSource, TimeProvider? clock = null) : ISessionTokenRepository
{
    private const string SessionColumns = "id, user_id, token_hash, previous_token_hash, expires_at, created_at";

    /// <summary>The <c>kind</c> column's value (<c>ck_sessions_kind</c>); keys and grants have their own repositories.</summary>
    internal static string Kind(SessionKind kind) => kind == SessionKind.Admin ? "admin" : "reader";

    /// <summary>
    /// A new session of <c>users u</c> that starts its own family (<c>@id</c> is both its id and its
    /// family's; <c>@tokenHash</c>, <c>@kind</c>, <c>@expiresAt</c>): the caller adds the WHERE.
    /// Selected from users, so a user gone is no row rather than an FK error.
    /// </summary>
    internal const string InsertSessionFromUser = """
        INSERT INTO identity.sessions (id, user_id, token_hash, kind, family_id, expires_at, created_at)
        SELECT @id, u.id, @tokenHash, @kind, @id, @expiresAt, now() FROM identity.users u
        """;

    // Every sign-in queues behind a reset: committed before it, the reset deletes it; after it, it is
    // a sign-in of its own. READ COMMITTED re-checks both proofs on the row a reset committed while
    // this waited.
    private const string InsertSession = $"""
        {InsertSessionFromUser}
        WHERE u.id = @userId
          AND (@verifiedPasswordHash::text IS NULL OR u.password_hash = @verifiedPasswordHash)
          AND (@tokenIssuedAt::timestamptz IS NULL OR {UserRepository.NotResetSinceToken})
        FOR SHARE OF u
        RETURNING {SessionColumns}
        """;

    public async Task<SessionToken?> IssueAsync(
        Guid userId, string tokenHash, DateTimeOffset expiresAt, string? verifiedPasswordHash, DateTimeOffset? tokenIssuedAt, SessionKind kind, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<SessionToken>(new CommandDefinition(InsertSession, new
        {
            id = Guid.NewGuid(),
            userId,
            tokenHash,
            kind = Kind(kind),
            expiresAt,
            verifiedPasswordHash,
            tokenIssuedAt,
        }, cancellationToken: ct));
    }

    private const string LockLiveSessionOwner = $"""
        SELECT {UserRepository.Columns} FROM identity.users
        WHERE id = (SELECT user_id FROM identity.sessions WHERE token_hash = @oldTokenHash AND kind = @kind AND expires_at > @now)
        FOR NO KEY UPDATE
        """;

    // The successor takes the device's push token (#1796): the device does not send it again.
    // Of two rotations of one token, the second waits for the first and then finds a successor:
    // nothing to spend. Nor is an expired token, or one whose sign-in (its family's first row, by
    // primary key) began before @familyNotBefore.
    private const string RotateSession = $"""
        WITH spent AS (
            UPDATE identity.sessions SET expires_at = @now
            WHERE user_id = @userId AND token_hash = @oldTokenHash AND kind IN ('reader', 'admin') AND expires_at > @now
              AND NOT EXISTS (SELECT FROM identity.sessions WHERE previous_token_hash = @oldTokenHash AND kind IN ('reader', 'admin'))
              AND (SELECT r.created_at FROM identity.sessions r WHERE r.id = sessions.family_id) >= @familyNotBefore
            RETURNING token_hash, kind, family_id, push_token)
        INSERT INTO identity.sessions (id, user_id, token_hash, kind, family_id, expires_at, created_at, previous_token_hash, push_token)
        SELECT gen_random_uuid(), @userId, @newTokenHash, kind, family_id, @expiresAt, now(), token_hash, push_token FROM spent
        RETURNING {SessionColumns}
        """;

    // A rotated-away token presented again: the whole family of its successor, unless that successor
    // is younger than the grace (two tabs refreshing at once). The sweep keeps a live family's spent
    // rows, so the successor is there. created_at is stamped by now(), so the grace is on the same clock.
    private const string RevokeFamily = """
        DELETE FROM identity.sessions
        WHERE family_id = (
            SELECT family_id FROM identity.sessions
            WHERE previous_token_hash = @oldTokenHash AND kind = @kind AND created_at < now() - @grace)
        RETURNING user_id
        """;

    public async Task<SessionRefresh> RefreshAsync(
        string oldTokenHash, string newTokenHash, SessionKind kind, Func<UserAccount, DateTimeOffset> expiresAt, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        var user = await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(
            LockLiveSessionOwner, new { oldTokenHash, kind = Kind(kind), now }, tx, cancellationToken: ct));
        if (user is null)
        {
            var revoked = (await conn.QueryAsync<Guid>(new CommandDefinition(
                RevokeFamily, new { oldTokenHash, kind = Kind(kind), grace = ISessionTokenRepository.RefreshReuseGrace }, tx, cancellationToken: ct))).ToList();
            await tx.CommitAsync(ct);
            return revoked.Count > 0 ? SessionRefresh.Reused(revoked[0]) : SessionRefresh.Invalid;
        }
        if (kind == SessionKind.Admin && user.Role != UserAccount.AdminRole)
            return SessionRefresh.Invalid;

        var session = await conn.QuerySingleOrDefaultAsync<SessionToken>(new CommandDefinition(RotateSession, new
        {
            userId = user.Id,
            oldTokenHash,
            newTokenHash,
            expiresAt = expiresAt(user),
            now,
            familyNotBefore = now.AddDays(-ISessionTokenRepository.RefreshAbsoluteDays),
        }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return session is null ? SessionRefresh.Invalid : new(SessionRefreshOutcome.Rotated, session, user);
    }

    // Live sessions only: a spent row is its family's record (the first row its start, every row a
    // replay's way to the family) until the sweep takes the family whole.
    private const string DeleteSession = "DELETE FROM identity.sessions WHERE token_hash = @tokenHash AND kind = @kind AND expires_at > now()";

    public async Task<bool> RevokeAsync(string tokenHash, SessionKind kind, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteSession, new { tokenHash, kind = Kind(kind) }, cancellationToken: ct)) > 0;
    }

    // A link spends itself: the reset stamps credentials_reset_at past its iat, and every link issued
    // before a reset is refused (ADR-038 decision B). The one iat guard of access tokens, so one operator.
    private const string LockResetOwner = $"SELECT u.id FROM identity.users u WHERE u.id = @userId AND {UserRepository.NotResetSinceToken} FOR NO KEY UPDATE";

    // One statement, so a new password never coexists with the credentials it was meant to cut off;
    // its snapshot is taken after the lock wait, so it sees what was committed meanwhile. Of two
    // redemptions of one link, the second finds the stamp past its iat. Reader and admin sessions are
    // deleted. An approved device login is a reader row, so it goes with them. Keys and grants (the
    // same table, ADR-038) are revoked, not deleted, as the reader's own revoke does. The stamp refuses what access tokens minted before it would still create
    // (UserRepository.NotResetSinceToken). @stamp is the api's clock (the one iat comes from, so no
    // skew with the database's), read once the lock is held: a rotation this waited for may have
    // minted a token after the transaction began, and the stamp must follow it.
    private const string RedeemPasswordReset = $"""
        WITH spent AS (
            UPDATE identity.users u SET password_hash = @passwordHash, credentials_reset_at = @stamp
            WHERE u.id = @userId AND {UserRepository.NotResetSinceToken}
            RETURNING u.id AS user_id),
        signed_out AS (
            DELETE FROM identity.sessions WHERE user_id IN (SELECT user_id FROM spent) AND kind IN ('reader', 'admin')),
        revoked AS (
            UPDATE identity.sessions SET revoked_at = now()
            WHERE user_id IN (SELECT user_id FROM spent) AND kind IN ('mcp_key', 'mcp_oauth') AND revoked_at IS NULL)
        -- An OAuth code issued before the stamp mints no grant (OAuthRepository.ConnectAsync): nothing stores it.
        SELECT count(*) FROM spent
        """;

    public async Task<bool> ResetPasswordAsync(Guid userId, DateTimeOffset issuedAt, string passwordHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        if (await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(LockResetOwner, new { userId, tokenIssuedAt = issuedAt }, tx, cancellationToken: ct)) is null)
            return false;
        // Past the link's iat even if the clock stepped back since it was minted: the link is spent whatever the clock does.
        var now = (clock ?? TimeProvider.System).GetUtcNow();
        var stamp = now > issuedAt.AddMilliseconds(1) ? now : issuedAt.AddMilliseconds(1);
        var reset = await conn.ExecuteScalarAsync<long>(new CommandDefinition(
            RedeemPasswordReset, new { userId, tokenIssuedAt = issuedAt, passwordHash, stamp }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return reset == 1;
    }

    // A spent row lives as long as its family: a replay of any token of a live family finds it. Keys
    // never expire, and the grant sweep is OAuthRepository's. A device login not yet redeemed is a
    // family of one that expires at its deadline.
    private const string DeleteExpiredSessions = """
        DELETE FROM identity.sessions t
        WHERE t.kind IN ('reader', 'admin') AND t.expires_at < @expiredBefore
          AND NOT EXISTS (SELECT FROM identity.sessions l WHERE l.family_id = t.family_id AND l.expires_at >= @expiredBefore)
        """;

    public async Task<int> DeleteExpiredSessionsAsync(DateTimeOffset expiredBefore, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteExpiredSessions, new { expiredBefore }, cancellationToken: ct));
    }

    // The device's token goes to its own live sign-in and leaves every other row: a phone that changed accounts
    // with no sign-out must not get the old account's pushes.
    // ponytail: no index on push_token, a scan of the sessions table per call; add one if the table grows large.
    public async Task<bool> SetPushTokenAsync(Guid userId, string tokenHash, string pushToken, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        // Two statements: the UPDATEs of one statement do not see each other's rows.
        var set = await conn.ExecuteAsync(new CommandDefinition("""
            UPDATE identity.sessions SET push_token = @pushToken
            WHERE token_hash = @tokenHash AND user_id = @userId AND kind = 'reader' AND status = 'active' AND expires_at > now()
            """, new { userId, tokenHash, pushToken }, tx, cancellationToken: ct)) > 0;
        if (set)
            await conn.ExecuteAsync(new CommandDefinition("""
                UPDATE identity.sessions SET push_token = NULL
                WHERE push_token = @pushToken AND NOT (token_hash = @tokenHash AND kind = 'reader')
                """, new { tokenHash, pushToken }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return set;
    }

    public async Task<IReadOnlyList<string>> GetPushTokensAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<string>(new CommandDefinition("""
            SELECT push_token FROM identity.sessions
            WHERE user_id = @userId AND kind = 'reader' AND status = 'active' AND expires_at > now() AND push_token IS NOT NULL
            """, new { userId }, cancellationToken: ct))).ToList();
    }

    public async Task ClearPushTokenAsync(string pushToken, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE identity.sessions SET push_token = NULL WHERE push_token = @pushToken", new { pushToken }, cancellationToken: ct));
    }
}
