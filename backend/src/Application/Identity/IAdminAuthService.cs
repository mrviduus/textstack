using Domain.Identity;

namespace Application.Identity;

/// <summary>
/// The admin panel's sign-in, as <c>AdminAuthEndpoints</c> and <c>AdminAuthMiddleware</c> use it: legacy
/// <c>AdminAuthService</c> (table <c>admin_users</c>) and <see cref="Identity.AdminAuthService"/>
/// (an account with <c>role = 'admin'</c>) behind one contract, picked at M5.1. Admin and reader tokens
/// are not interchangeable: an admin access token is never a reader's, and refresh and logout here
/// accept only refresh tokens this service issued, which the reader service refuses.
/// </summary>
public interface IAdminAuthService
{
    /// <summary>Null for an unknown email, the wrong password, or an account that is not an (active) admin.</summary>
    Task<AdminAuthResult?> LoginAsync(string email, string password, CancellationToken ct);

    /// <summary>Rotates the admin's refresh token; null when it is unknown or expired, or the admin no longer is one.</summary>
    Task<AdminAuthResult?> RefreshTokenAsync(string refreshToken, CancellationToken ct);

    Task<bool> LogoutAsync(string refreshToken, CancellationToken ct);

    Task<AdminUserDto?> GetAdminByIdAsync(Guid adminId, CancellationToken ct);

    /// <summary>The <c>create-admin</c> CLI: a new admin with this password. Null when the email is taken.</summary>
    Task<AdminUserDto?> CreateAdminAsync(string email, string password, CancellationToken ct);

    (Guid? adminId, AdminRole? role) ValidateAccessToken(string accessToken);

    /// <summary>The admin access-token lifetime in minutes (<see cref="AdminSessionSettings"/>).</summary>
    int AccessTokenMinutes { get; }

    /// <summary>The admin refresh-token lifetime in days (<see cref="AdminSessionSettings"/>).</summary>
    int RefreshTokenDays { get; }
}

/// <summary>A signed-in admin and its token pair.</summary>
public sealed record AdminAuthResult(AdminUserDto Admin, string AccessToken, string RefreshToken);
