using System.Net;
using System.Text.Json;
using Infrastructure.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace TextStack.UnitTests;

/// <summary>
/// A reader asks for a password reset and gets an email with a button. The button has the app's accent (#2024): the
/// old terracotta gave white text a contrast of 3.64, below the 4.5 of WCAG AA.
/// </summary>
public class PasswordResetEmailTests
{
    [Fact]
    public async Task SendPasswordResetEmailAsync_Button_HasTheAppAccentWithWhiteText()
    {
        var handler = new RecordingHandler();
        var service = new ResendEmailService(new HttpClient(handler),
            Options.Create(new EmailSettings { ResendApiKey = "key", BaseUrl = "https://textstack.app" }),
            NullLogger<ResendEmailService>.Instance);

        await service.SendPasswordResetEmailAsync("reader@example.com", "token-1", CancellationToken.None);

        var html = JsonDocument.Parse(handler.Body!).RootElement.GetProperty("html").GetString()!;
        Assert.Contains("background: #236447; color: #fff;", html);
        Assert.DoesNotContain("#C4704B", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("https://textstack.app/en/reset-password?token=token-1", html);
    }

    private sealed class RecordingHandler : HttpMessageHandler
    {
        public string? Body;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Body = await request.Content!.ReadAsStringAsync(ct);
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{}") };
        }
    }
}
