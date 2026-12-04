using Domain.Identity;

namespace Application.Identity;

/// <summary>
/// The V2 device-flow logins (RFC 8628; rows of <c>sessions</c>, ADR-038): the CLI's sign-in. A login
/// is found by its device code (hashed) or its user code; it belongs to a user only once approved. The
/// session sweep (<see cref="ISessionTokenRepository.DeleteExpiredSessionsAsync"/>) deletes it after its deadline.
/// </summary>
public interface IDeviceLoginRepository
{
    /// <summary>
    /// Stores a pending login. False when a pending login already shows its user code (one past its
    /// deadline too, until it is swept): nothing stored, the caller mints another code.
    /// </summary>
    Task<bool> CreateAsync(DeviceLogin login, CancellationToken ct);

    /// <summary>
    /// Decides the pending login showing <paramref name="userCode"/>: approves it for
    /// <paramref name="approvedBy"/>, or denies it when that is null. A login past its deadline at
    /// <paramref name="now"/> is not changed: the answer is <see cref="DeviceLogin.Expired"/>. Returns the status it now has; null when no
    /// pending login shows that code. <see cref="DeviceLogin.Pending"/> when the approver's password
    /// was reset after <paramref name="tokenIssuedAt"/> (the <c>iat</c> of the access token approving;
    /// null for a denial) or the approver is gone: nothing decided.
    /// </summary>
    Task<string?> DecideAsync(string userCode, Guid? approvedBy, DateTimeOffset? tokenIssuedAt, DateTimeOffset now, CancellationToken ct);

    /// <summary>The login polled with this device code; null when none. A redeemed one is <see cref="DeviceLogin.Expired"/>.</summary>
    Task<DeviceLogin?> GetByDeviceCodeAsync(string deviceCodeHash, CancellationToken ct);

    /// <summary>
    /// Redeems an approved login, once, and stores the reader session it mints for its approver
    /// (<paramref name="tokenHash"/>, live until <paramref name="sessionExpiresAt"/>) together: the login
    /// becomes that session, so a second redemption cannot mint another. False (nothing stored)
    /// when it was not approved, or its deadline passed by <paramref name="now"/>. A password reset of
    /// the approver never leaves the session behind.
    /// </summary>
    Task<bool> RedeemAsync(Guid loginId, string tokenHash, DateTimeOffset sessionExpiresAt, DateTimeOffset now, CancellationToken ct);

}
