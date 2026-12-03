using Application.Telegram;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="ITelegramLinkRepository"/>: <c>telegram_links</c>.</summary>
public sealed class TelegramLinkRepository(AppDataSource dataSource) : ITelegramLinkRepository
{
    private const string SelectChat = "SELECT chat_id FROM telegram_links WHERE user_id = @userId";

    public async Task<long?> GetChatAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(SelectChat, new { userId }, cancellationToken: ct));
    }

    // CompleteLinkAsync keeps one account per chat.
    private const string SelectUser = "SELECT user_id FROM telegram_links WHERE chat_id = @chatId LIMIT 1";

    public async Task<Guid?> GetUserByChatAsync(long chatId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(SelectUser, new { chatId }, cancellationToken: ct));
    }

    // A guest gets no row: friends and messages are for an account. A new code replaces the old one; the chat stays
    // until Start with the new code. Codes nobody used go first (any reader's): no worker sweeps the table.
    private const string Start = """
        WITH swept AS (DELETE FROM telegram_links WHERE chat_id IS NULL AND code_expires_at < now() AND user_id <> @userId)
        INSERT INTO telegram_links (user_id, code_hash, code_expires_at)
        SELECT u.id, @codeHash, @expiresAt FROM users u WHERE u.id = @userId AND NOT u.is_guest
        ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, code_expires_at = EXCLUDED.code_expires_at
        """;

    public async Task<bool> StartLinkAsync(Guid userId, string codeHash, DateTimeOffset expiresAt, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(Start, new { userId, codeHash, expiresAt }, cancellationToken: ct)) > 0;
    }

    // One chat, one account: the chat leaves the account it had before, so its messages never mix two accounts.
    private const string Complete = """
        WITH linked AS (
            UPDATE telegram_links SET chat_id = @chatId, linked_at = now(), code_hash = NULL, code_expires_at = NULL
            WHERE code_hash = @codeHash AND code_expires_at > now()
            RETURNING user_id),
        moved AS (
            DELETE FROM telegram_links WHERE chat_id = @chatId AND EXISTS (SELECT FROM linked)
              AND user_id NOT IN (SELECT user_id FROM linked))
        SELECT user_id FROM linked
        """;

    public async Task<Guid?> CompleteLinkAsync(string codeHash, long chatId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(Complete, new { codeHash, chatId }, cancellationToken: ct));
    }

    private const string Delete = "DELETE FROM telegram_links WHERE user_id = @userId";

    public async Task UnlinkAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Delete, new { userId }, cancellationToken: ct));
    }
}
