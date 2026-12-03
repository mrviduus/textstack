using Infrastructure.Persistence.Repositories;

namespace TextStack.Persistence.Tests.Telegram;

/// <summary>A reader connects Telegram (#1754): the Profile tab keeps a code, Start in the bot turns it into the chat.</summary>
public class TelegramLinkRepositoryTests(PostgresFixture db)
{
    private readonly TelegramLinkRepository _repo = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    // Each test its own chat: a chat that starts for one account leaves every other account (the seed's too).
    private static long NewChat() => Random.Shared.NextInt64(1_000_000, long.MaxValue);
    private static DateTimeOffset InTenMinutes => DateTimeOffset.UtcNow.AddMinutes(10);

    [Fact]
    public async Task CompleteLinkAsync_ReaderPressesStartWithTheNewestCode_ChatLinkedAndCodeUsedUp()
    {
        var (reader, chat) = (await db.NewReaderAsync(), NewChat());
        await _repo.StartLinkAsync(reader, "old-code", InTenMinutes, Ct);
        await _repo.StartLinkAsync(reader, "new-code", InTenMinutes, Ct);

        Assert.Null(await _repo.CompleteLinkAsync("old-code", chat, Ct));
        Assert.Equal(reader, await _repo.CompleteLinkAsync("new-code", chat, Ct));
        Assert.Null(await _repo.CompleteLinkAsync("new-code", NewChat(), Ct));
        Assert.Equal(chat, await _repo.GetChatAsync(reader, Ct));
    }

    [Fact]
    public async Task CompleteLinkAsync_CodeOlderThanTenMinutes_NoChat()
    {
        var reader = await db.NewReaderAsync();
        await _repo.StartLinkAsync(reader, "late-code", DateTimeOffset.UtcNow.AddSeconds(-1), Ct);

        Assert.Null(await _repo.CompleteLinkAsync("late-code", NewChat(), Ct));
        Assert.Null(await _repo.GetChatAsync(reader, Ct));
    }

    [Fact]
    public async Task StartLinkAsync_Guest_Refused()
    {
        var guest = await db.NewReaderAsync(isGuest: true);

        Assert.False(await _repo.StartLinkAsync(guest, "guest-code", InTenMinutes, Ct));
        Assert.Null(await _repo.CompleteLinkAsync("guest-code", NewChat(), Ct));
    }

    [Fact]
    public async Task UnlinkAsync_LinkedReader_NoChatAndTheOldCodeIsGone()
    {
        var reader = await db.NewReaderAsync();
        await _repo.StartLinkAsync(reader, "code", InTenMinutes, Ct);
        await _repo.CompleteLinkAsync("code", NewChat(), Ct);

        await _repo.UnlinkAsync(reader, Ct);

        Assert.Null(await _repo.GetChatAsync(reader, Ct));
    }

    [Fact]
    public async Task CompleteLinkAsync_OneChatStartsForASecondAccount_TheChatLeavesTheFirst()
    {
        var (first, second, chat) = (await db.NewReaderAsync(), await db.NewReaderAsync(), NewChat());
        await _repo.StartLinkAsync(first, "first-code", InTenMinutes, Ct);
        await _repo.CompleteLinkAsync("first-code", chat, Ct);
        await _repo.StartLinkAsync(second, "second-code", InTenMinutes, Ct);

        await _repo.CompleteLinkAsync("second-code", chat, Ct);

        Assert.Equal(((long?)null, (long?)chat), (await _repo.GetChatAsync(first, Ct), await _repo.GetChatAsync(second, Ct)));
    }

    [Fact]
    public async Task StartLinkAsync_AnotherReadersCodeRanOut_ItsRowIsGone()
    {
        var (late, next) = (await db.NewReaderAsync(), await db.NewReaderAsync());
        await _repo.StartLinkAsync(late, "late-row", DateTimeOffset.UtcNow.AddSeconds(-1), Ct);

        Assert.True(await _repo.StartLinkAsync(next, "next-row", InTenMinutes, Ct));

        Assert.Equal(0L, await db.CountAsync("telegram_links", late));
    }
}
