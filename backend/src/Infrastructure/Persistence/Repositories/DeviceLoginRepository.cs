using Application.Common;
using Application.Identity;
using Dapper;
using Domain.Identity;
using Npgsql;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IDeviceLoginRepository"/> on <c>textstack_v2</c>. A login is a
/// reader row of <c>sessions</c> with a <c>status</c> (ADR-038 decision C, migration 0031). It is
/// pending until a reader decides it, and active once the device redeems it.
/// <list type="bullet">
/// <item>Every transition is one UPDATE guarded by the status it leaves, so of two racing callers one matches.</item>
/// <item>A user code shows at most one pending login (<c>ix_sessions_user_code</c>, unique and partial).</item>
/// <item>Until it is active, the row has no <c>token_hash</c>, so no session query finds it.</item>
/// <item>The session sweep deletes it after its deadline. A password reset deletes an approved one with the other reader rows.</item>
/// </list>
/// </summary>
public sealed class DeviceLoginRepository(AppDataSource dataSource) : IDeviceLoginRepository
{
    private const string InsertLogin = """
        INSERT INTO identity.sessions (id, kind, family_id, status, device_code_hash, user_code, expires_at, created_at)
        VALUES (@Id, 'reader', @Id, 'pending', @DeviceCodeHash, @UserCode, @ExpiresAt, now())
        """;

    public async Task<bool> CreateAsync(DeviceLogin login, CancellationToken ct)
    {
        try
        {
            await using var conn = await dataSource.OpenConnectionAsync(ct);
            return await conn.ExecuteAsync(new CommandDefinition(InsertLogin, login, cancellationToken: ct)) > 0;
        }
        // A pending login shows the code: the caller mints another. Reachable (a random code), so a result.
        catch (PostgresException e) when (e.IsUniqueViolation() && e.ConstraintName == "ix_sessions_user_code")
        {
            return false;
        }
    }

    // A login past its deadline is expired whoever asks: nothing is written, every read compares the
    // deadline. An approval then needs the approver's access token to outlive the last password reset;
    // otherwise the login stays pending and that is the answer. The approver's row FOR SHARE, so a
    // reset committing meanwhile is seen (and one that comes after deletes the approved row). A denial
    // matches no user. One pending login shows a code (ix_sessions_user_code), so the two branches
    // never both match.
    private const string Decide = $"""
        WITH approver AS (SELECT {UserRepository.FreshUserExists} AS fresh),
        decided AS (
            UPDATE identity.sessions SET
                status = CASE
                    WHEN @userId IS NULL THEN 'denied'
                    WHEN (SELECT fresh FROM approver) THEN 'approved'
                    ELSE status END,
                user_id = CASE WHEN (SELECT fresh FROM approver) THEN @userId END
            WHERE user_code = @userCode AND status = 'pending' AND expires_at > @now
            RETURNING status)
        SELECT status FROM decided
        UNION ALL
        SELECT '{DeviceLogin.Expired}' FROM identity.sessions WHERE user_code = @userCode AND status = 'pending' AND expires_at <= @now
        """;

    public async Task<string?> DecideAsync(string userCode, Guid? approvedBy, DateTimeOffset? tokenIssuedAt, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<string>(new CommandDefinition(
            Decide, new { userCode, userId = approvedBy, tokenIssuedAt, now }, cancellationToken: ct));
    }

    // A redeemed login is the session it minted: to the device that polls again, it is spent.
    private const string SelectByDeviceCode = $"""
        SELECT id, device_code_hash, user_code, user_id, expires_at, created_at,
               CASE status WHEN 'active' THEN '{DeviceLogin.Expired}' ELSE status END AS status
        FROM identity.sessions WHERE device_code_hash = @deviceCodeHash
        """;

    public async Task<DeviceLogin?> GetByDeviceCodeAsync(string deviceCodeHash, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<DeviceLogin>(new CommandDefinition(SelectByDeviceCode, new { deviceCodeHash }, cancellationToken: ct));
    }

    // The approver's row FOR SHARE first: the lock order of SessionTokenRepository.
    private const string LockApprover = """
        SELECT FROM identity.users
        WHERE id = (SELECT user_id FROM identity.sessions WHERE id = @loginId AND status = 'approved')
        FOR SHARE
        """;

    // The row becomes the reader session: its family (its own id) starts now, so created_at is the
    // redemption's time (the absolute lifetime reads it).
    private const string RedeemApproved = """
        UPDATE identity.sessions SET status = 'active', token_hash = @tokenHash, expires_at = @sessionExpiresAt, created_at = now()
        WHERE id = @loginId AND status = 'approved' AND expires_at > @now
        """;

    public async Task<bool> RedeemAsync(Guid loginId, string tokenHash, DateTimeOffset sessionExpiresAt, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(LockApprover, new { loginId }, tx, cancellationToken: ct));
        var redeemed = await conn.ExecuteAsync(new CommandDefinition(
            RedeemApproved, new { loginId, tokenHash, sessionExpiresAt, now }, tx, cancellationToken: ct)) > 0;
        await tx.CommitAsync(ct);
        return redeemed;
    }
}
