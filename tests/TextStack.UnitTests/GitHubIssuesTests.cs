using System.Net;
using System.Text.Json;
using Api.Services;

namespace TextStack.UnitTests;

/// <summary>A reader's feedback becomes a GitHub issue in a private repository (#1790): the text and the app, and nobody's identity.</summary>
public class GitHubIssuesTests
{
    private sealed class GitHub(HttpStatusCode status) : HttpMessageHandler
    {
        public (Uri? Uri, string? Bearer, JsonElement Issue) Request { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Request = (request.RequestUri, request.Headers.Authorization?.Parameter,
                JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement.Clone());
            return new HttpResponseMessage(status)
            {
                Content = new StringContent("""{"number":42,"html_url":"https://github.com/mrviduus/textstack/issues/42"}"""),
            };
        }
    }

    private static (GitHubIssues Issues, GitHub GitHub) Make(HttpStatusCode status)
    {
        var github = new GitHub(status);
        var http = new HttpClient(github) { BaseAddress = GitHubIssues.BaseAddress };
        return (new GitHubIssues(http, new FeedbackSettings("tok", "mrviduus/textstack")), github);
    }

    [Fact]
    public async Task CreateAsync_ReaderReportsABug_IssueHasTheTextTheAppAndTheLabel()
    {
        var (issues, github) = Make(HttpStatusCode.Created);

        var (number, url) = await issues.CreateAsync("The list jumps\nwhen I scroll fast", "android 1.2.0 (121)", CancellationToken.None);

        Assert.Equal(42, number);
        Assert.Equal("https://github.com/mrviduus/textstack/issues/42", url);
        Assert.Equal("https://api.github.com/repos/mrviduus/textstack/issues", github.Request.Uri!.ToString());
        Assert.Equal("tok", github.Request.Bearer);
        Assert.Equal("Feedback: The list jumps", github.Request.Issue.GetProperty("title").GetString());
        Assert.Equal("The list jumps\nwhen I scroll fast\n\n---\nFrom an account, in android 1.2.0 (121).",
            github.Request.Issue.GetProperty("body").GetString());
        Assert.Equal("feedback", github.Request.Issue.GetProperty("labels")[0].GetString());
    }

    [Fact]
    public void Issue_ReaderMentionsSomeoneAndWritesALongLine_NoMentionAndTheTitleIsCut()
    {
        var (title, body) = GitHubIssues.Issue("@torvalds " + new string('x', 200), null);

        Assert.DoesNotContain("@torvalds", title + body, StringComparison.Ordinal);
        Assert.Equal(90, title.Length); // "Feedback: " + 80
        Assert.EndsWith("From an account.", body);
    }

    [Fact]
    public void Issue_ReaderNamesAnotherIssueAndCutsAtAnEmoji_NoReferenceAndNoHalfEmoji()
    {
        var (title, body) = GitHubIssues.Issue(new string('x', 78) + "😀 see torvalds/linux#1", null);

        Assert.DoesNotContain("linux#1", body, StringComparison.Ordinal);
        Assert.EndsWith("x…", title);
    }

    [Fact]
    public async Task CreateAsync_GitHubRefuses_Throws()
    {
        var (issues, _) = Make(HttpStatusCode.Unauthorized);

        await Assert.ThrowsAsync<HttpRequestException>(() => issues.CreateAsync("text", "web", CancellationToken.None));
    }
}
