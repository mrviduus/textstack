using System.Net;
using System.Text.Json;

namespace TextStack.IntegrationTests;

/// <summary>
/// <c>POST /auth/google</c> and <c>/auth/apple</c> refused (#1789): a 401 whose body names the reason, so the reader
/// sees a message and the logs a cause. Requires: docker compose up (API at localhost:8080).
/// </summary>
public class ProviderSignInTests(LiveApiFixture fixture) : IClassFixture<LiveApiFixture>
{
    [Theory]
    [InlineData("/auth/google", """{"idToken":"not-a-google-token"}""")]
    [InlineData("/auth/google", """{"idToken":"a.b.c"}""")] // once a 500: the library's FormatException
    [InlineData("/auth/google", "{}")] // once a 500: no id token
    [InlineData("/auth/apple", """{"identityToken":"not-an-apple-token"}""")]
    public async Task SignIn_TokenThatDoesNotVerify_Is401WithInvalidToken(string route, string body)
    {
        var ct = TestContext.Current.CancellationToken;
        var req = fixture.CreateRequest(HttpMethod.Post, route);
        req.Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        var resp = await fixture.Client.SendAsync(req, ct);
        Assert.SkipWhen(IntegrationSkip.Unavailable(resp), $"{route} unavailable");
        Assert.SkipWhen(resp.StatusCode == HttpStatusCode.TooManyRequests, $"{route} rate-limited");

        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
        var json = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct)).RootElement;
        Assert.Equal("invalid_token", json.GetProperty("code").GetString());
        Assert.False(string.IsNullOrWhiteSpace(json.GetProperty("error").GetString()));
    }
}
