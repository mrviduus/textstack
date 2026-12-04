using Application.Common;
using Application.Telegram;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="ITelegramLinkRepository"/>: the <c>telegram_*</c> columns of <c>users</c>.</summary>
public sealed class TelegramLinkRepository(AppDataSource dataSource) : ITelegramLinkRepository
{
    private const string SelectChat = "SELECT telegram_chat_id FROM identity.users WHERE id = @userId";

    public async Task<long?> GetChatAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(SelectChat, new { userId }, cancellationToken: ct));
    }

    // ix_users_telegram_chat_id: one account per chat (CompleteLinkAsync keeps it).
    private const string SelectUser = "SELECT id FROM identity.users WHERE telegram_chat_id = @chatId";

    public async Task<Guid?> GetUserByChatAsync(long chatId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(SelectUser, new { chatId }, cancellationToken: ct));
    }

    // A guest gets no code: friends and messages are for an account. A new code replaces the old one; the chat stays
    // until Start with the new code. A code lives on its user row, so no old code piles up anywhere.
    private const string Start = """
        UPDATE identity.users SET telegram_code_hash = @codeHash, telegram_code_expires_at = @expiresAt
        WHERE id = @userId AND NOT is_guest
        """;

    public async Task<bool> StartLinkAsync(Guid userId, string codeHash, DateTimeOffset expiresAt, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(Start, new { userId, codeHash, expiresAt }, cancellationToken: ct)) > 0;
    }

    // One chat, one account: the chat leaves the account it had before, so its messages never mix two accounts.
    // One transaction: lock the holder of a live code (a second Start with the same code waits, then finds none),
    // then release the chat from any other account, then link. The unique index checks each row as it changes,
    // so the chat is released first.
    private const string LockHolder = """
        SELECT id FROM identity.users WHERE telegram_code_hash = @codeHash AND telegram_code_expires_at > now() FOR UPDATE
        """;

    private const string ReleaseChat = """
        UPDATE identity.users SET telegram_chat_id = NULL, telegram_linked_at = NULL
        WHERE telegram_chat_id = @chatId AND id <> @userId
        """;

    private const string Link = """
        UPDATE identity.users SET telegram_chat_id = @chatId, telegram_linked_at = now(), telegram_code_hash = NULL, telegram_code_expires_at = NULL
        WHERE id = @userId
        """;

    public async Task<Guid?> CompleteLinkAsync(string codeHash, long chatId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        var userId = await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(LockHolder, new { codeHash }, tx, cancellationToken: ct));
        if (userId is null) return null;
        try
        {
            await conn.ExecuteAsync(new CommandDefinition(ReleaseChat, new { chatId, userId }, tx, cancellationToken: ct));
            await conn.ExecuteAsync(new CommandDefinition(Link, new { chatId, userId }, tx, cancellationToken: ct));
            await tx.CommitAsync(ct);
            return userId;
        }
        // Two codes of two accounts started from one chat at once: the first one links, the second one did not see
        // that link when it released the chat. The second fails like an old code; the reader presses Start again.
        catch (Exception e) when (e.IsUniqueViolation())
        {
            return null;
        }
    }

    private const string Unlink = """
        UPDATE identity.users SET telegram_chat_id = NULL, telegram_linked_at = NULL, telegram_code_hash = NULL, telegram_code_expires_at = NULL
        WHERE id = @userId
        """;

    public async Task UnlinkAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Unlink, new { userId }, cancellationToken: ct));
    }
}
