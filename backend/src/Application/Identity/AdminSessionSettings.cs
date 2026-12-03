namespace Application.Identity;

/// <summary>The admin session lifetimes (configuration section <c>Admin</c>). Unset = the defaults.</summary>
public sealed class AdminSessionSettings
{
    public const string SectionName = "Admin";

    /// <summary>The lifetime of an admin access token, in minutes.</summary>
    public int AccessTokenMinutes { get; set; } = 15;

    /// <summary>The lifetime of an admin refresh token, in days. Shorter than a reader's (30 days): an admin cookie can do more.</summary>
    public int RefreshTokenDays { get; set; } = 7;
}
