using Application.Identity;
using Dapper;
using Domain.Identity;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="ISessionTokenRepository"/> on <c>textstack_v2</c>. A hash is
/// unique per table (<c>ix_sessions_token_hash</c>, across the four kinds of ADR-038, <c>ix_password_reset_tokens_token_hash</c>);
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

    private const string ResetColumns = "id, user_id, token_hash, expires_at, used, created_at";

    /// <summary>The <c>kind</c> column's value (<c>ck_sessions_kind</c>); keys and grants have their own repositories.</summary>
    internal static string Kind(SessionKind kind) => kind == SessionKind.Admin ? "admin" : "reader";

    /// <summary>
    /// A new session of <c>users u</c> that starts its own family (<c>@id</c> is both its id and its
    /// family's; <c>@tokenHash</c>, <c>@kind</c>, <c>@expiresAt</c>): the caller adds the WHERE.
    /// Selected from users, so a user gone is no row rather than an FK error.
    /// </summary>
    internal const string InsertSessionFromUser = """
        INSERT INTO sessions (id, user_id, token_hash, kind, family_id, expires_at, created_at)
        SELECT @id, u.id, @tokenHash, @kind, @id, @expiresAt, now() FROM users u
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
        SELECT {UserRepository.Columns} FROM users
        WHERE id = (SELECT user_id FROM sessions WHERE token_hash = @oldTokenHash AND kind = @kind AND expires_at > @now)
        FOR NO KEY UPDATE
        """;

    // Of two rotations of one token, the second waits for the first and then finds a successor:
    // nothing to spend. Nor is an expired token, or one whose sign-in (its family's first row, by
    // primary key) began before @familyNotBefore.
    private const string RotateSession = $"""
        WITH spent AS (
            UPDATE sessions SET expires_at = @now
            WHERE user_id = @userId AND token_hash = @oldTokenHash AND kind IN ('reader', 'admin') AND expires_at > @now
              AND NOT EXISTS (SELECT FROM sessions WHERE previous_token_hash = @oldTokenHash AND kind IN ('reader', 'admin'))
              AND (SELECT r.created_at FROM sessions r WHERE r.id = sessions.family_id) >= @familyNotBefore
            RETURNING token_hash, kind, family_id)
        INSERT INTO sessions (id, user_id, token_hash, kind, family_id, expires_at, created_at, previous_token_hash)
        SELECT gen_random_uuid(), @userId, @newTokenHash, kind, family_id, @expiresAt, now(), token_hash FROM spent
        RETURNING {SessionColumns}
        """;

    // A rotated-away token presented again: the whole family of its successor, unless that successor
    // is younger than the grace (two tabs refreshing at once). The sweep keeps a live family's spent
    // rows, so the successor is there. created_at is stamped by now(), so the grace is on the same clock.
    private const string RevokeFamily = """
        DELETE FROM sessions
        WHERE family_id = (
            SELECT family_id FROM sessions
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
    private const string DeleteSession = "DELETE FROM sessions WHERE token_hash = @tokenHash AND kind = @kind AND expires_at > now()";

    public async Task<bool> RevokeAsync(string tokenHash, SessionKind kind, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteSession, new { tokenHash, kind = Kind(kind) }, cancellationToken: ct)) > 0;
    }

    private const string InsertPasswordReset = $"""
        INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at, used)
        VALUES (gen_random_uuid(), @userId, @tokenHash, @expiresAt, now(), false)
        RETURNING {ResetColumns}
        """;

    public async Task<PasswordReset> CreatePasswordResetAsync(Guid userId, string tokenHash, DateTimeOffset expiresAt, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleAsync<PasswordReset>(new CommandDefinition(InsertPasswordReset, new { userId, tokenHash, expiresAt }, cancellationToken: ct));
    }

    // Taken only for a code that can still be redeemed.
    private const string LockResetOwner = """
        SELECT id FROM users
        WHERE id = (SELECT user_id FROM password_reset_tokens WHERE token_hash = @tokenHash AND NOT used AND expires_at > @now)
        FOR NO KEY UPDATE
        """;

    // One statement, so a new password never coexists with the credentials it was meant to cut off;
    // its snapshot is taken after the lock wait, so it sees what was committed meanwhile. Of two
    // redemptions of one code, the second finds it used. Reader and admin sessions are deleted; keys
    // and grants (the same table, ADR-038) are revoked, not deleted, as the reader's own revoke does. The stamp refuses what access tokens minted before it would
    // still create (UserRepository.NotResetSinceToken). @stamp is the api's clock (the one iat comes
    // from, so no skew with the database's), read once the lock is held: a rotation this waited for
    // may have minted a token after the transaction began, and the stamp must follow it.
    private const string RedeemPasswordReset = """
        WITH spent AS (
            UPDATE password_reset_tokens SET used = true
            WHERE token_hash = @tokenHash AND NOT used AND expires_at > @now
            RETURNING user_id),
        new_password AS (
            UPDATE users SET password_hash = @passwordHash, credentials_reset_at = @stamp WHERE id IN (SELECT user_id FROM spent)),
        signed_out AS (
            DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM spent) AND kind IN ('reader', 'admin')),
        revoked AS (
            UPDATE sessions SET revoked_at = now()
            WHERE user_id IN (SELECT user_id FROM spent) AND kind IN ('mcp_key', 'mcp_oauth') AND revoked_at IS NULL),
        expired_logins AS (
            UPDATE device_authorizations SET status = 'expired' WHERE user_id IN (SELECT user_id FROM spent) AND status = 'approved'),
        expired_consents AS (
            UPDATE oauth_authorization_requests SET expires_at = now()
            WHERE user_id IN (SELECT user_id FROM spent) AND consumed_at IS NULL AND expires_at > now())
        SELECT user_id FROM spent
        """;

    public async Task<Guid?> ResetPasswordAsync(string tokenHash, string passwordHash, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        if (await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(LockResetOwner, new { tokenHash, now }, tx, cancellationToken: ct)) is null)
            return null;
        var stamp = (clock ?? TimeProvider.System).GetUtcNow();
        var reset = await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(
            RedeemPasswordReset, new { tokenHash, passwordHash, now, stamp }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return reset;
    }

    // A spent row lives as long as its family: a replay of any token of a live family finds it. Keys
    // never expire, and the grant sweep is OAuthRepository's.
    private const string DeleteExpiredSessions = """
        DELETE FROM sessions t
        WHERE t.kind IN ('reader', 'admin') AND t.expires_at < @expiredBefore
          AND NOT EXISTS (SELECT FROM sessions l WHERE l.family_id = t.family_id AND l.expires_at >= @expiredBefore)
        """;

    public async Task<int> DeleteExpiredSessionsAsync(DateTimeOffset expiredBefore, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteExpiredSessions, new { expiredBefore }, cancellationToken: ct));
    }

    private const string DeleteExpiredPasswordResets = "DELETE FROM password_reset_tokens WHERE expires_at < @expiredBefore";

    public async Task<int> DeleteExpiredPasswordResetsAsync(DateTimeOffset expiredBefore, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(DeleteExpiredPasswordResets, new { expiredBefore }, cancellationToken: ct));
    }
}
