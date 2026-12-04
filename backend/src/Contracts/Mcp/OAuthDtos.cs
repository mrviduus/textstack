using System.Text.Json.Serialization;

namespace Contracts.Mcp;

/// <summary>Where a consent request stands. A signed request is pending or expired; the other two are kept for the
/// wire contract. The JSON names are the wire contract.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<OAuthRequestStatus>))]
public enum OAuthRequestStatus
{
    [JsonStringEnumMemberName("pending")] Pending,
    [JsonStringEnumMemberName("approved")] Approved,
    [JsonStringEnumMemberName("denied")] Denied,
    [JsonStringEnumMemberName("expired")] Expired,
}

/// <summary>
/// What the consent page shows: <c>GET /oauth/requests/{req}</c>. <see cref="Id"/> is the signed request itself.
/// <see cref="Status"/> is <c>pending</c> or <c>expired</c>; only <c>pending</c> can be acted on.
/// </summary>
public record OAuthConsentRequestDto(
    string Id,
    string ClientName,
    string ClientId,
    string RedirectHost,
    string Scope,
    string ScopeDescription,
    OAuthRequestStatus Status,
    DateTimeOffset ExpiresAt);

/// <summary>Body of <c>POST /oauth/authorize/approve</c> and <c>/deny</c>.</summary>
public record OAuthDecisionRequest(string RequestId);

/// <summary>Where the browser goes next — the client's redirect URI with code (or error), state and iss.</summary>
public record OAuthDecisionResponse(string Redirect);

/// <summary>One "Connected apps" row: <c>GET /me/oauth/grants</c>.</summary>
public record OAuthGrantDto(
    Guid Id,
    string ClientName,
    string RedirectHost,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastUsedAt);
