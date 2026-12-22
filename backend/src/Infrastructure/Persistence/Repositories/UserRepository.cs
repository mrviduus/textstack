using Application.Common;
using Application.Identity;
using Dapper;
using Domain.Identity;
using Npgsql;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IUserRepository"/> on <c>textstack_v2</c>. Uniqueness lives in
/// the schema (database/migrations/0000_baseline.up.sql, "Identity"): one account per
/// <c>lower(email)</c>, per Google subject and per Apple subject.
/// </summary>
public sealed class UserRepository(AppDataSource dataSource) : IUserRepository
{
    internal const string Columns =
        "id, email, google_subject, apple_subject, password_hash, name, picture, is_guest, last_active_at, native_language, storage_used_bytes, storage_limit_override_bytes, tier, role, promoted_at, credentials_reset_at, created_at";

    /// <summary>
    /// The guard of a credential minted from an access token issued at <c>@tokenIssuedAt</c> (its
    /// <c>iat</c>), over <c>users u</c>: false once the account's password was reset after it. Read
    /// under <c>FOR SHARE</c> by the writer, so a reset committing meanwhile is seen. The stamp and
    /// <c>iat</c> (full ticks; whole seconds only on older tokens) both come from the api's clock
    /// (<see cref="SessionTokenRepository.ResetPasswordAsync"/>), so database clock skew opens no window.
    /// </summary>
    internal const string NotResetSinceToken = "(u.credentials_reset_at IS NULL OR u.credentials_reset_at <= @tokenIssuedAt)";

    /// <summary>
    /// <c>@userId</c> exists and passes <see cref="NotResetSinceToken"/>, its row held <c>FOR SHARE</c>
    /// (rechecked after a reset's lock): an approval's guard, written into the approving statement.
    /// </summary>
    internal const string FreshUserExists = $"EXISTS (SELECT FROM identity.users u WHERE u.id = @userId AND {NotResetSinceToken} FOR SHARE)";

    private const string SelectById = $"SELECT {Columns} FROM identity.users WHERE id = @userId";

    public async Task<UserAccount?> GetAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(SelectById, new { userId }, cancellationToken: ct));
    }

    // lower(email) on both sides: the expression ix_users_email indexes.
    private const string SelectByEmail = $"SELECT {Columns} FROM identity.users WHERE lower(email) = lower(@email)";

    public async Task<UserAccount?> GetByEmailAsync(string email, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(SelectByEmail, new { email }, cancellationToken: ct));
    }

    private const string SelectByGoogleSubject = $"SELECT {Columns} FROM identity.users WHERE google_subject = @googleSubject";

    public async Task<UserAccount?> GetByGoogleSubjectAsync(string googleSubject, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(SelectByGoogleSubject, new { googleSubject }, cancellationToken: ct));
    }

    private const string SelectByAppleSubject = $"SELECT {Columns} FROM identity.users WHERE apple_subject = @appleSubject";

    public async Task<UserAccount?> GetByAppleSubjectAsync(string appleSubject, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(SelectByAppleSubject, new { appleSubject }, cancellationToken: ct));
    }

    // No arbiter: the id, the email and both subjects are unique, and any of them taken means "no row".
    private const string InsertAccount = $"""
        INSERT INTO identity.users (id, email, google_subject, apple_subject, password_hash, name, picture, is_guest, last_active_at, native_language, tier, role, created_at)
        VALUES (@Id, @Email, @GoogleSubject, @AppleSubject, @PasswordHash, @Name, @Picture, @IsGuest, @LastActiveAt, @NativeLanguage, @Tier, @Role, now())
        ON CONFLICT DO NOTHING
        RETURNING {Columns}
        """;

    public async Task<UserAccount?> CreateAsync(UserAccount account, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(InsertAccount, account, cancellationToken: ct));
    }

    private const string UpdateProfile = $"""
        UPDATE identity.users SET email = @email,
            name = COALESCE(name, @name),
            -- Only a provider's URL follows the provider; an upload or a removal (NULL) stays.
            picture = CASE WHEN picture LIKE 'http%' THEN COALESCE(@picture, picture) ELSE picture END
        WHERE id = @userId
        RETURNING {Columns}
        """;

    public Task<AccountUpdate> UpdateProfileAsync(Guid userId, string email, string? name, string? picture, CancellationToken ct) =>
        UpdateEmailHolderAsync(UpdateProfile, new { userId, email, name, picture }, ct);

    private const string PromoteGuest = $"""
        UPDATE identity.users SET email = @email, name = @name, password_hash = @passwordHash, is_guest = false, promoted_at = now()
        WHERE id = @userId AND is_guest AND role = 'reader'
        RETURNING {Columns}
        """;

    public Task<AccountUpdate> PromoteGuestAsync(Guid userId, string email, string? name, string passwordHash, CancellationToken ct) =>
        UpdateEmailHolderAsync(PromoteGuest, new { userId, email, name, passwordHash }, ct);

    /// <summary>Runs an UPDATE … RETURNING that sets <c>email</c>: no row is <see cref="AccountUpdateOutcome.NotFound"/>.</summary>
    private async Task<AccountUpdate> UpdateEmailHolderAsync(string sql, object args, CancellationToken ct)
    {
        try
        {
            await using var conn = await dataSource.OpenConnectionAsync(ct);
            var account = await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(sql, args, cancellationToken: ct));
            return new(account is null ? AccountUpdateOutcome.NotFound : AccountUpdateOutcome.Updated, account);
        }
        // Another account holds the email: reachable (a provider changed it, a guest registers with
        // it), so a result, not an exception. UPDATE has no ON CONFLICT to turn it into "no row".
        catch (PostgresException e) when (e.IsUniqueViolation() && e.ConstraintName == "ix_users_email")
        {
            return new(AccountUpdateOutcome.EmailTaken, null);
        }
    }

    private const string UpdateNameAndLanguage = $"""
        UPDATE identity.users SET name = @name, native_language = @nativeLanguage WHERE id = @userId
        RETURNING {Columns}
        """;

    public async Task<UserAccount?> UpdateNameAndLanguageAsync(Guid userId, string? name, string? nativeLanguage, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(UpdateNameAndLanguage, new { userId, name, nativeLanguage }, cancellationToken: ct));
    }

    private const string UpdatePicture = $"UPDATE identity.users SET picture = @picture WHERE id = @userId RETURNING {Columns}";

    public async Task<UserAccount?> SetPictureAsync(Guid userId, string? picture, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<UserAccount>(new CommandDefinition(UpdatePicture, new { userId, picture }, cancellationToken: ct));
    }

    private const string SelectKindle = "SELECT kindle_email FROM identity.users WHERE id = @userId";

    public async Task<string?> GetKindleAddressAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<string?>(new CommandDefinition(SelectKindle, new { userId }, cancellationToken: ct));
    }

    private const string UpdateKindle = "UPDATE identity.users SET kindle_email = @address WHERE id = @userId AND NOT is_guest";

    public async Task SetKindleAddressAsync(Guid userId, string? address, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(UpdateKindle, new { userId, address }, cancellationToken: ct));
    }

    private const string TouchActive = "UPDATE identity.users SET last_active_at = @now WHERE id = @userId";

    public async Task<bool> TouchActiveAsync(Guid userId, DateTimeOffset now, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(TouchActive, new { userId, now }, cancellationToken: ct)) > 0;
    }

    // Every user-owned table cascades from users; the deferred provenance FKs are checked when this
    // transaction commits.
    private const string DeleteAccount = "DELETE FROM identity.users WHERE id = @userId";

    // A friend's granted book is the friend's row, and no FK ties it to the account's book: it is removed first, in
    // the same transaction, and stops naming the account's bytes (#1763).
    // ponytail: no index on ownerUserId, so this scans books; an account delete is rare. Index it if books grows.
    private static readonly string RevokeOwnersGrants = BookGrantRepository.Revoke("b.origin->>'ownerUserId' = @userId::text");

    public async Task<bool> DeleteAsync(Guid userId, CancellationToken ct)
    {
        await using var tx = await dataSource.BeginAsync(ct);
        await tx.Connection.ExecuteAsync(new CommandDefinition(RevokeOwnersGrants, new { userId }, tx.Transaction, cancellationToken: ct));
        var deleted = await tx.Connection.ExecuteAsync(new CommandDefinition(DeleteAccount, new { userId }, tx.Transaction, cancellationToken: ct)) > 0;
        await tx.CommitAsync(ct);
        return deleted;
    }
}
