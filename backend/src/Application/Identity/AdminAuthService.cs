using Microsoft.Extensions.Logging;
using Application.Identity;
using Domain.Identity;
using Microsoft.Extensions.Options;

namespace Application.Identity;

/// <inheritdoc cref="IAdminAuthService"/>
/// <remarks>
/// On <c>textstack_v2</c> (M2.5b): an admin is an account with <c>role = 'admin'</c>
/// (<see cref="AdminRole.Admin"/>; V2 has no editor or moderator, ADR-031 decided 7).
/// </remarks>
public sealed class AdminAuthService(
    IUserRepository users,
    ISessionTokenRepository sessions,
    IOptions<AdminSessionSettings> settings,
    JwtTokens tokens,
    TimeProvider clock,
    ILogger<AdminAuthService>? logger = null) : IAdminAuthService
{
    public async Task<AdminAuthResult?> LoginAsync(string email, string password, CancellationToken ct)
    {
        var admin = await users.GetByEmailAsync(email, ct);
        if (admin is not { Role: UserAccount.AdminRole, PasswordHash: { } verified } || !PasswordHashing.Matches(password, verified, logger, admin.Id))
            return null;
        var (raw, hash) = JwtTokens.NewOpaqueToken();
        var days = RefreshTokenDays;
        // Null: a reset changed the password since it was checked.
        var now = clock.GetUtcNow(); // before the write: also the token's iat
        return await sessions.IssueAsync(admin.Id, hash, now.AddDays(days), verified, null, SessionKind.Admin, ct) is null
            ? null
            : Result(admin, raw, now);
    }

    public async Task<AdminAuthResult?> RefreshTokenAsync(string refreshToken, CancellationToken ct)
    {
        var (raw, hash) = JwtTokens.NewOpaqueToken();
        var days = RefreshTokenDays;
        var now = clock.GetUtcNow();
        var refreshed = await sessions.RefreshAsync(DeviceCodes.HashToken(refreshToken), hash, SessionKind.Admin, _ => now.AddDays(days), now, ct);
        return refreshed is { Outcome: SessionRefreshOutcome.Rotated, User: { } admin } ? Result(admin, raw, now) : null;
    }

    public Task<bool> LogoutAsync(string refreshToken, CancellationToken ct) =>
        sessions.RevokeAsync(DeviceCodes.HashToken(refreshToken), SessionKind.Admin, ct);

    public async Task<AdminUserDto?> GetAdminByIdAsync(Guid adminId, CancellationToken ct) =>
        await users.GetAsync(adminId, ct) is { Role: UserAccount.AdminRole } admin ? ToDto(admin) : null;

    /// <summary>
    /// A new admin, or a new password for an admin who exists (an admin with no password cannot sign in, and a reset
    /// link needs a password). The new password signs the admin's sessions out, as a reset does. A reader's email: null.
    /// </summary>
    public async Task<AdminUserDto?> CreateAdminAsync(string email, string password, CancellationToken ct)
    {
        var passwordHash = PasswordHashing.Hash(password);
        if (await users.GetByEmailAsync(email, ct) is { } existing)
            return existing.Role == UserAccount.AdminRole && await sessions.ResetPasswordAsync(existing.Id, clock.GetUtcNow(), passwordHash, ct)
                ? ToDto(existing)
                : null;
        return await users.CreateAsync(new UserAccount
        {
            Id = Guid.NewGuid(),
            Email = email,
            PasswordHash = passwordHash,
            Role = UserAccount.AdminRole,
        }, ct) is { } admin ? ToDto(admin) : null;
    }

    public (Guid? adminId, AdminRole? role) ValidateAccessToken(string accessToken) => tokens.ValidateAdminAccessToken(accessToken);

    public int AccessTokenMinutes => settings.Value.AccessTokenMinutes;

    public int RefreshTokenDays => settings.Value.RefreshTokenDays;

    private AdminAuthResult Result(UserAccount admin, string refreshToken, DateTimeOffset issuedAt) => new(
        ToDto(admin),
        tokens.MintAdminAccessToken(admin.Id, admin.Email, AdminRole.Admin, AccessTokenMinutes, issuedAt),
        refreshToken);

    private static AdminUserDto ToDto(UserAccount admin) => new(admin.Id, admin.Email, AdminRole.Admin, admin.CreatedAt);
}
