using Application.Admin;
using Contracts.Admin;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IAdminStatsRepository"/>: one round trip of plain aggregates over users,
/// reading sessions, words, highlights, shares, friend requests and the "Want to read" lists. At our size (tens of
/// readers) a full scan is cheap: no cache, no extra index.
/// </summary>
public sealed class AdminStatsRepository(AppDataSource dataSource, Application.Friends.FounderSettings? founder = null) : IAdminStatsRepository
{
    // An account starts at its promotion when it was a guest. "Activated": 10 minutes read before the account's 8th day
    // (reading as a guest counts).
    private const string Sql = """
        CREATE TEMP TABLE admin_accounts ON COMMIT DROP AS
        SELECT u.id, coalesce(u.promoted_at, u.created_at) AS account_at,
               CASE WHEN u.google_subject IS NOT NULL THEN 'google'
                    WHEN u.password_hash IS NOT NULL THEN 'email'
                    ELSE 'other' END AS method,
               (SELECT coalesce(sum(s.duration_seconds), 0) FROM reading.reading_sessions s
                WHERE s.user_id = u.id AND s.started_at < coalesce(u.promoted_at, u.created_at) + interval '7 days') >= 600 AS activated
        FROM identity.users u
        WHERE NOT u.is_guest AND u.role <> 'admin';

        SELECT (SELECT count(*) FROM admin_accounts)::int AS accounts,
               (SELECT count(*) FROM identity.users WHERE is_guest)::int AS guests,
               (SELECT count(*) FROM admin_accounts WHERE account_at > now() - interval '7 days')::int AS new7,
               (SELECT count(*) FROM admin_accounts WHERE account_at > now() - interval '30 days')::int AS new30,
               (SELECT count(*) FROM admin_accounts WHERE account_at > now() - interval '30 days' AND activated)::int AS activated30;

        SELECT count(DISTINCT s.user_id) FILTER (WHERE s.started_at > now() - interval '7 days')::int AS readers7,
               count(DISTINCT s.user_id)::int AS readers30,
               (coalesce(sum(s.duration_seconds) FILTER (WHERE s.started_at > now() - interval '7 days'), 0) / 60)::int AS minutes7
        FROM reading.reading_sessions s JOIN identity.users u ON u.id = s.user_id AND u.role <> 'admin'
        WHERE s.started_at > now() - interval '30 days';

        SELECT (SELECT count(DISTINCT user_id) FROM words.vocabulary_words WHERE created_at > now() - interval '30 days')::int AS words,
               (SELECT count(DISTINCT user_id) FROM reading.annotations WHERE created_at > now() - interval '30 days')::int AS highlights,
               (SELECT count(DISTINCT user_id) FROM assistant.shared_chapters WHERE created_at > now() - interval '30 days')::int AS shares,
               (SELECT count(DISTINCT x) FROM social.friend_requests r, LATERAL (VALUES (r.from_user_id), (r.to_user_id)) v(x)
                WHERE r.status = 'accepted' AND r.decided_at > now() - interval '30 days'
                  -- The founder's welcome makes a friend with one tap (story 19): that is not two readers who found each other.
                  AND NOT EXISTS (SELECT FROM identity.users f WHERE lower(f.email) = lower(@founder) AND f.id IN (r.from_user_id, r.to_user_id)))::int AS friends;

        -- The last 4 weeks whose accounts are all 14 days old: week 2 is over for each of them.
        SELECT date_trunc('week', a.account_at) AS week, count(*)::int AS accounts,
               count(*) FILTER (WHERE EXISTS (SELECT FROM reading.reading_sessions s WHERE s.user_id = a.id
                   AND s.started_at >= a.account_at + interval '7 days' AND s.started_at < a.account_at + interval '14 days'))::int AS returned
        FROM admin_accounts a
        WHERE a.account_at < date_trunc('week', now() - interval '14 days')
          AND a.account_at >= date_trunc('week', now() - interval '14 days') - interval '4 weeks'
        GROUP BY 1 ORDER BY 1 DESC;

        SELECT w."workKey" AS work_key, min(w.title) AS title, min(w.author) AS author, count(*)::int AS readers
        FROM identity.users u, jsonb_to_recordset(u.wishlist) AS w("workKey" text, title text, author text)
        WHERE u.role <> 'admin' AND w."workKey" IS NOT NULL
        GROUP BY w."workKey" ORDER BY readers DESC, title LIMIT 20;

        SELECT account_at, method, activated FROM admin_accounts ORDER BY account_at DESC LIMIT 20;
        """;

    public async Task<AdminStats> GetAsync(CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        using var grid = await conn.QueryMultipleAsync(new CommandDefinition(Sql, new { founder = founder?.Email }, tx, cancellationToken: ct));
        var a = await grid.ReadSingleAsync<(int Accounts, int Guests, int New7, int New30, int Activated30)>();
        var r = await grid.ReadSingleAsync<(int Readers7, int Readers30, int Minutes7)>();
        var f = await grid.ReadSingleAsync<(int Words, int Highlights, int Shares, int Friends)>();
        var weeks = await grid.ReadAsync<(DateTime Week, int Accounts, int Returned)>();
        var wanted = await grid.ReadAsync<(string WorkKey, string? Title, string? Author, int Readers)>();
        var signups = await grid.ReadAsync<(DateTime At, string Method, bool Activated)>();
        await tx.CommitAsync(ct);

        return new AdminStats(
            new AdminAccountCounts(a.Accounts, a.Guests, a.New7, a.New30, a.Activated30),
            new AdminReading(r.Readers7, r.Readers30, r.Minutes7),
            new AdminFeatureReach(f.Words, f.Highlights, f.Shares, f.Friends),
            [.. weeks.Select(w => new AdminCohort(Utc(w.Week), w.Accounts, w.Returned))],
            [.. wanted.Select(w => new AdminWantedBook(w.WorkKey, w.Title, w.Author, w.Readers))],
            [.. signups.Select(s => new AdminSignup(Utc(s.At), s.Method, s.Activated))]);
    }

    private static DateTimeOffset Utc(DateTime at) => new(DateTime.SpecifyKind(at, DateTimeKind.Utc));
}
