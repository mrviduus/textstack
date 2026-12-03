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

        await _repo.StartLinkAsync(reader, "pending-code", InTenMinutes, Ct);

        await _repo.UnlinkAsync(reader, Ct);

        Assert.Null(await _repo.GetChatAsync(reader, Ct));
        Assert.Null(await _repo.CompleteLinkAsync("pending-code", NewChat(), Ct));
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
        Assert.Equal(second, await _repo.GetUserByChatAsync(chat, Ct));
    }

    [Fact]
    public async Task CompleteLinkAsync_OldCodeWithAChatOfAnotherAccount_TheChatStaysWithThatAccount()
    {
        var (owner, late, chat) = (await db.NewReaderAsync(), await db.NewReaderAsync(), NewChat());
        await _repo.StartLinkAsync(owner, "owner-code", InTenMinutes, Ct);
        await _repo.CompleteLinkAsync("owner-code", chat, Ct);
        await _repo.StartLinkAsync(late, "stale-code", DateTimeOffset.UtcNow.AddSeconds(-1), Ct);

        Assert.Null(await _repo.CompleteLinkAsync("stale-code", chat, Ct));

        Assert.Equal(owner, await _repo.GetUserByChatAsync(chat, Ct));
    }

    [Fact]
    public async Task CompleteLinkAsync_TwoAccountsStartFromOneChatAtOnce_TheChatIsOnOneAccountAndNothingThrows()
    {
        var (first, second, chat) = (await db.NewReaderAsync(), await db.NewReaderAsync(), NewChat());
        await _repo.StartLinkAsync(first, "race-first", InTenMinutes, Ct);
        await _repo.StartLinkAsync(second, "race-second", InTenMinutes, Ct);

        await Task.WhenAll(_repo.CompleteLinkAsync("race-first", chat, Ct), _repo.CompleteLinkAsync("race-second", chat, Ct));

        var holder = await _repo.GetUserByChatAsync(chat, Ct);
        Assert.Contains(holder!.Value, new[] { first, second });
        Assert.Null(await _repo.GetChatAsync(holder == first ? second : first, Ct));
    }
}
