namespace Domain.Identity;

/// <summary>
/// A device-flow login attempt (RFC 8628; a row of <c>sessions</c>, ADR-038): the device polls
/// with the code it holds (stored hashed) while the user types <see cref="UserCode"/> on a signed-in
/// page and approves or denies it.
/// </summary>
public class DeviceLogin
{
    public const string Pending = "pending";
    public const string Approved = "approved";
    public const string Denied = "denied";

    /// <summary>A login past its deadline, or a redeemed one, so it can never mint a session again. Never stored.</summary>
    public const string Expired = "expired";

    public Guid Id { get; set; }
    public string DeviceCodeHash { get; set; } = "";
    public string UserCode { get; set; } = "";

    /// <summary>Who approved it; null until then.</summary>
    public Guid? UserId { get; set; }

    /// <summary><see cref="Pending"/>, <see cref="Approved"/>, <see cref="Denied"/> or <see cref="Expired"/>.</summary>
    public string Status { get; set; } = Pending;

    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
