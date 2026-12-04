namespace Domain.Identity;

/// <summary>
/// A signed-in session of a reader or an admin (a <c>sessions</c> row of kind reader or admin): the hash of its
/// refresh token, never the token. Rotation expires the row and creates its successor, which keeps
/// the spent hash in <see cref="PreviousTokenHash"/>, so a spent token presented again is recognised
/// and its whole family revoked.
/// </summary>
public class SessionToken
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string TokenHash { get; set; } = "";
    public string? PreviousTokenHash { get; set; }

    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
