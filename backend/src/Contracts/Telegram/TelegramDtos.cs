namespace Contracts.Telegram;

/// <summary>The Telegram row of the Profile tab. Available: the server has a bot. Linked: the reader pressed Start.</summary>
public record TelegramStatusDto(bool Available, bool Linked);

/// <summary>The bot link with a one-time code: <c>https://t.me/&lt;bot&gt;?start=&lt;code&gt;</c>. It works for 10 minutes.</summary>
public record TelegramLinkDto(string Url);
