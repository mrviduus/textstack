namespace Contracts.Kindle;

/// <summary>The reader's Kindle address (#2018): the body of <c>PUT /me/kindle</c> and the answer of <c>GET</c> and <c>PUT</c>. Null: none saved.</summary>
public sealed record KindleAddressDto(string? Address);

/// <summary>The error body of the Kindle routes: <c>{ "error": code }</c>.</summary>
public sealed record KindleError(string Error);
