using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Api.Services;
using Application.Identity;
using Google.Apis.Auth.OAuth2;
using NSubstitute;
using TextStack.UnitTests.Fakes;

namespace TextStack.UnitTests;

/// <summary>A friend request reaches the receiver's phones as a push (#1796), and a dead token is cleared.</summary>
public class PushSenderTests
{
    private sealed class Fcm(Func<string, HttpStatusCode> answer) : HttpMessageHandler
    {
        public List<(Uri? Uri, string? Bearer, JsonElement Message)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var message = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement.GetProperty("message");
            lock (Requests) Requests.Add((request.RequestUri, request.Headers.Authorization?.Parameter, message)); // sends run in parallel
            var status = answer(message.GetProperty("token").GetString()!);
            return new HttpResponseMessage(status)
            {
                Content = new StringContent(status == HttpStatusCode.NotFound
                    ? """{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}""" : "{}"),
            };
        }
    }

    private static (PushSender Push, ISessionTokenRepository Sessions) Sender(Fcm fcm, Guid receiver, params string[] tokens)
    {
        var sessions = Substitute.For<ISessionTokenRepository>();
        sessions.GetPushTokensAsync(receiver, Arg.Any<CancellationToken>()).Returns(tokens);
        var credential = Substitute.For<ITokenAccess>();
        credential.GetAccessTokenForRequestAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns("access");
        var http = new HttpClient(fcm) { BaseAddress = PushSender.BaseAddress };
        return (new PushSender(http, new PushSettings("textstack", credential), sessions, new CapturingLogger<PushSender>()), sessions);
    }

    [Fact]
    public async Task SendFriendRequestAsync_TwoPhonesOneGone_EachGetsThePushTheGoneOneIsCleared()
    {
        using var fcm = new Fcm(token => token == "gone" ? HttpStatusCode.NotFound : HttpStatusCode.OK);
        var receiver = Guid.NewGuid();
        var (push, sessions) = Sender(fcm, receiver, "phone", "gone");
        var request = Guid.NewGuid();

        await push.SendFriendRequestAsync(receiver, "Alice", "Dune", request);

        Assert.Equal(2, fcm.Requests.Count);
        var (uri, bearer, message) = fcm.Requests.Single(r => r.Message.GetProperty("token").GetString() == "phone");
        Assert.Equal((new Uri("https://fcm.googleapis.com/v1/projects/textstack/messages:send"), "access"), (uri, bearer));
        Assert.Equal("Alice wants to read \"Dune\" together.", message.GetProperty("notification").GetProperty("body").GetString());
        Assert.Equal(request.ToString(), message.GetProperty("data").GetProperty("requestId").GetString());
        Assert.Equal(PushSender.FriendRequestsChannel, message.GetProperty("android").GetProperty("notification").GetProperty("channel_id").GetString());
        Assert.Equal("high", message.GetProperty("android").GetProperty("priority").GetString());
        await sessions.Received(1).ClearPushTokenAsync("gone", Arg.Any<CancellationToken>());
        await sessions.DidNotReceive().ClearPushTokenAsync("phone", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SendFriendRequestAsync_NoServiceAccount_NoPushAndNoRead()
    {
        using var fcm = new Fcm(_ => HttpStatusCode.OK);
        var sessions = Substitute.For<ISessionTokenRepository>();
        var push = new PushSender(new HttpClient(fcm) { BaseAddress = PushSender.BaseAddress }, PushSettings.Off, sessions, new CapturingLogger<PushSender>());

        await push.SendFriendRequestAsync(Guid.NewGuid(), "Alice", null, Guid.NewGuid());

        Assert.Empty(fcm.Requests);
        Assert.Empty(sessions.ReceivedCalls());
    }

    [Fact]
    public void FromBase64_TheKeyFileFirebaseGives_TheProjectAndACredential()
    {
        using var rsa = RSA.Create(2048);
        var json = JsonSerializer.Serialize(new Dictionary<string, string>
        {
            ["type"] = "service_account",
            ["project_id"] = "textstack",
            ["private_key_id"] = "1",
            ["private_key"] = rsa.ExportPkcs8PrivateKeyPem(),
            ["client_email"] = "push@textstack.iam.gserviceaccount.com",
            ["client_id"] = "1",
            ["token_uri"] = "https://oauth2.googleapis.com/token",
        });

        var settings = PushSettings.FromBase64(Convert.ToBase64String(Encoding.UTF8.GetBytes(json)));

        Assert.Equal("textstack", settings.ProjectId);
        Assert.NotNull(settings.Credential);
        Assert.Same(PushSettings.Off, PushSettings.FromBase64(""));
    }
}
