using Contracts.Admin;
using Dapper;
using Infrastructure.Persistence;
using Infrastructure.Persistence.Repositories;
using Npgsql;

namespace TextStack.Persistence.Tests.Admin;

/// <summary>
/// The owner reads the marketing numbers (<c>GET /admin/stats</c>). The totals are over the whole database, so the
/// story runs on a database of its own.
/// </summary>
public class AdminStatsRepositoryTests(PostgresFixture db)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task GetAsync_AMonthOfReaders_CountsAccountsReadingRetentionAndWantedBooks()
    {
        var name = "scratch_admin_stats_" + Guid.NewGuid().ToString("N")[..8];
        await db.Databases.NewV2Async(name);
        try
        {
            await using var conn = new NpgsqlConnection(db.Databases.ConnectionString(name));
            async Task<Guid> User(string ago, string? google = null, string? password = null, bool guest = false, string? promotedAgo = null, string role = "reader", string wishlist = "[]")
            {
                var id = Guid.NewGuid();
                await conn.ExecuteAsync($"""
                    INSERT INTO identity.users (id, email, created_at, google_subject, password_hash, is_guest, promoted_at, role, wishlist)
                    VALUES (@id, @email, now() - interval '{ago}', @google, @password, @guest,
                            {(promotedAgo is null ? "NULL" : $"now() - interval '{promotedAgo}'")}, @role, CAST(@wishlist AS jsonb))
                    """, new { id, email = $"{id:N}@example.test", google, password, guest, role, wishlist });
                return id;
            }
            Task Read(Guid user, string ago, int minutes) => conn.ExecuteAsync($"""
                INSERT INTO reading.reading_sessions (id, user_id, client_session_id, started_at, ended_at, duration_seconds, words_read, start_percent, end_percent, created_at)
                VALUES (gen_random_uuid(), @user, gen_random_uuid(), now() - interval '{ago}', now() - interval '{ago}', @seconds, 100, 0, 0.1, now())
                """, new { user, seconds = minutes * 60 });
            const string dune = """[{"id": "6f1c1a52-1b7e-4e43-9a52-6f1c1a521b7e", "workKey": "OL893415W", "title": "Dune", "author": "Frank Herbert"}]""";

            // Ann joined with Google 2 days ago and read 12 minutes at once: new and activated.
            var ann = await User("2 days", google: "g-ann", wishlist: dune);
            await Read(ann, "1 day", 12);
            // Bob was a guest for a month and registered 10 days ago (too new for a retention week); he never read.
            await User("40 days", password: "hash", promotedAgo: "10 days", wishlist: dune);
            // Cid joined 5 weeks ago, read in week 1 and again in week 2.
            var cid = await User("35 days", google: "g-cid");
            await Read(cid, "34 days", 15);
            await Read(cid, "25 days", 5);
            // A guest, and an admin who reads: neither is an account here.
            var guest = await User("1 day", guest: true);
            await Read(guest, "1 hour", 3);
            await Read(await User("1 day", password: "hash", role: "admin"), "1 hour", 60);
            await conn.ExecuteAsync("""
                INSERT INTO social.friend_requests (id, from_user_id, to_user_id, status, created_at, decided_at)
                VALUES (gen_random_uuid(), @ann, @cid, 'accepted', now(), now())
                """, new { ann, cid });

            using var data = new AppDataSource(db.Databases.ConnectionString(name));
            var stats = await new AdminStatsRepository(data).GetAsync(Ct);

            Assert.Equal(new AdminAccountCounts(Accounts: 3, Guests: 1, New7Days: 1, New30Days: 2, Activated30Days: 1), stats.Accounts);
            Assert.Equal(new AdminReading(Readers7Days: 2, Readers30Days: 3, Minutes7Days: 15), stats.Reading);
            Assert.Equal(new AdminFeatureReach(SavedWords: 0, Highlights: 0, SharedChapters: 0, NewFriends: 2), stats.Reach);
            // The friends of the founder's welcome do not count.
            var founder = new Application.Friends.FounderSettings($"{ann:N}@EXAMPLE.test");
            Assert.Equal(0, (await new AdminStatsRepository(data, founder).GetAsync(Ct)).Reach.NewFriends);
            var week = Assert.Single(stats.Retention);
            Assert.Equal((1, 1), (week.Accounts, week.ReadInWeek2));
            Assert.Equal(new AdminWantedBook("OL893415W", "Dune", "Frank Herbert", 2), Assert.Single(stats.TopWanted));
            Assert.Equal([("google", true), ("email", false), ("google", true)], stats.RecentSignups.Select(s => (s.Method, s.Activated)));
        }
        finally
        {
            await db.Databases.DropAsync(name);
        }
    }
}
