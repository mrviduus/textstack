using Application.Friends;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="IInviteRepository"/> over <c>identity.users.invite_code</c> (0046).</summary>
public sealed class InviteRepository(AppDataSource dataSource) : IInviteRepository
{
    // gen_random_uuid: 122 bits of Postgres's strong random source, so nobody guesses a code.
    private const string GetOrCreate =
        "UPDATE identity.users SET invite_code = COALESCE(invite_code, gen_random_uuid()) WHERE id = @userId AND NOT is_guest RETURNING invite_code";

    public async Task<Guid?> GetOrCreateAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(GetOrCreate, new { userId }, cancellationToken: ct));
    }

    public async Task TurnOffAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition("UPDATE identity.users SET invite_code = NULL WHERE id = @userId", new { userId }, cancellationToken: ct));
    }

    public async Task<FriendAccount?> FindAsync(Guid code, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<FriendAccount>(new CommandDefinition(
            "SELECT id AS user_id, name, picture AS avatar_url FROM identity.users WHERE invite_code = @code AND NOT is_guest", new { code }, cancellationToken: ct));
    }
}
