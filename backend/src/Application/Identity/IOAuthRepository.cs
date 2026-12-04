using Domain.Identity;

namespace Application.Identity;

/// <summary>
/// The V2 MCP OAuth server's state (ADR-017): the grants, <c>sessions</c> rows of kind <c>mcp_oauth</c> (ADR-038).
/// Clients, requests and codes are signed tokens that nothing stores (<see cref="OAuthSigned"/>, ADR-038 decision C).
/// Lookups by a token hash are not scoped to a user (the hash is the credential); the sweep is a cross-user system operation.
/// </summary>
public interface IOAuthRepository
{
    /// <summary>
    /// Stores the user's new grant from the code hashed <paramref name="codeHash"/> and, atomically with it, revokes the
    /// user's live grants for the same app (same client name and redirect host: dynamic registration mints a new client
    /// id on every connect), so reconnecting replaces rather than adds. False (nothing stored, nothing revoked) when the
    /// code was used already (<c>ix_sessions_origin_code_hash</c>), the user is gone, or the user's password was reset
    /// after <paramref name="approvedAt"/> (a reset committing meanwhile included): a pre-reset consent mints no grant.
    /// </summary>
    Task<bool> ConnectAsync(Guid userId, DateTimeOffset approvedAt, string codeHash, OAuthTokenGrant grant, CancellationToken ct);

    /// <summary>The unrevoked grant holding this refresh token (expired or not); null when none.</summary>
    Task<OAuthTokenGrant?> GetByRefreshTokenAsync(string refreshTokenHash, CancellationToken ct);

    /// <summary>
    /// Reuse detection (RFC 9700 §4.14.2): <paramref name="refreshTokenHash"/> was already rotated
    /// away, so the live grant rotated from it is revoked, both its tokens. Returns how many.
    /// </summary>
    Task<int> RevokeOnRefreshReuseAsync(string refreshTokenHash, CancellationToken ct);

    /// <summary>
    /// Rotates both tokens of a live grant, provided it still holds <paramref name="oldRefreshTokenHash"/>:
    /// of two refreshes with one token exactly one wins. False when it lost or the grant was revoked.
    /// </summary>
    Task<bool> RotateAsync(
        Guid grantId, string oldRefreshTokenHash,
        string accessTokenHash, DateTimeOffset accessTokenExpiresAt,
        string refreshTokenHash, DateTimeOffset refreshTokenExpiresAt,
        CancellationToken ct);

    /// <summary>Revokes the live grant holding this access or refresh token (RFC 7009). Returns how many.</summary>
    Task<int> RevokeByTokenAsync(string tokenHash, CancellationToken ct);

    /// <summary>
    /// The grant an access token authenticates: unrevoked, unexpired at <paramref name="now"/>, and
    /// issued for <paramref name="resource"/> (the audience, RFC 8707). Null when none.
    /// </summary>
    Task<OAuthTokenGrant?> GetByAccessTokenAsync(string accessTokenHash, string resource, DateTimeOffset now, CancellationToken ct);

    /// <summary>Records that a grant was used now; the caller throttles.</summary>
    Task TouchAsync(Guid grantId, CancellationToken ct);

    /// <summary>The user's connected apps: unrevoked grants whose refresh token is alive at <paramref name="now"/>, newest first.</summary>
    Task<IReadOnlyList<OAuthTokenGrant>> ListLiveAsync(Guid userId, DateTimeOffset now, CancellationToken ct);

    /// <summary>
    /// Revokes one of the user's grants; an already revoked one keeps its original time. False when
    /// not the user's.
    /// </summary>
    Task<bool> RevokeAsync(Guid userId, Guid grantId, CancellationToken ct);

    /// <summary>Deletes grants revoked, or whose refresh token expired, before <paramref name="before"/>; returns how many.</summary>
    Task<int> DeleteDeadGrantsAsync(DateTimeOffset before, CancellationToken ct);
}
