namespace Contracts.Admin;

/// <summary>
/// The owner's numbers for marketing (<c>GET /admin/stats</c>): totals over all readers, never one person's data.
/// An account is a registered reader (a promoted guest counts from its promotion); admins are not counted.
/// </summary>
public sealed record AdminStats(
    AdminAccountCounts Accounts,
    AdminReading Reading,
    AdminFeatureReach Reach,
    IReadOnlyList<AdminCohort> Retention,
    IReadOnlyList<AdminWantedBook> TopWanted,
    IReadOnlyList<AdminSignup> RecentSignups);

public sealed record AdminAccountCounts(int Accounts, int Guests, int New7Days, int New30Days, int Activated30Days);

/// <summary>Readers (guests too) with a reading session in the last 7 and 30 days, and the minutes of the last 7 days.</summary>
public sealed record AdminReading(int Readers7Days, int Readers30Days, int Minutes7Days);

/// <summary>Readers who used each feature in the last 30 days.</summary>
public sealed record AdminFeatureReach(int SavedWords, int Highlights, int SharedChapters, int NewFriends);

/// <summary>Accounts made in one week, and how many of them read again 8–14 days after.</summary>
public sealed record AdminCohort(DateTimeOffset Week, int Accounts, int ReadInWeek2);

public sealed record AdminWantedBook(string WorkKey, string? Title, string? Author, int Readers);

/// <summary>A recent account: when, how (google, apple, email), and if it read 10 minutes in its first 7 days.</summary>
public sealed record AdminSignup(DateTimeOffset At, string Method, bool Activated);
