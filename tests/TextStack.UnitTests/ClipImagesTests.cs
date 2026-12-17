using System.Net;
using System.Net.Http.Headers;
using Api.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace TextStack.UnitTests;

/// <summary>A saved article's images go into its file; what does not come stays a link (the owner, 2026-12-17).</summary>
public class ClipImagesTests
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 1, 2, 3];

    private sealed class Site(Func<Uri, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<Uri> Asked { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            lock (Asked) Asked.Add(request.RequestUri!);
            return Task.FromResult(answer(request.RequestUri!));
        }
    }

    private static HttpResponseMessage Image(byte[] bytes, string type)
    {
        var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(bytes) };
        r.Content.Headers.ContentType = new MediaTypeHeaderValue(type);
        return r;
    }

    private static ClipImages With(Site site) => new(new HttpClient(site), NullLogger<ClipImages>.Instance);

    [Fact]
    public async Task EmbedAsync_AnArticleWithImages_RasterImagesInTheFileTheRestStayLinks()
    {
        var site = new Site(uri => uri.AbsolutePath switch
        {
            "/chart.png" => Image(Png, "image/png"),
            "/drawing.svg" => Image("<svg onload='x()'/>"u8.ToArray(), "image/svg+xml"),
            "/moved.png" => new HttpResponseMessage(HttpStatusCode.Found),
            "/huge.jpg" => Image(new byte[ClipImages.MaxImageBytes + 1], "image/jpeg"),
            _ => new HttpResponseMessage(HttpStatusCode.NotFound),
        });
        var html = """<p><img alt="Chart" src="https://e.tst/chart.png"> <img src='https://e.tst/drawing.svg'>"""
            + """<img src="https://e.tst/moved.png"><img src="https://e.tst/huge.jpg"><img src="https://e.tst/gone.png">"""
            + """<img src="http://e.tst/plain.png"><img src="https://127.0.0.1/admin.png"><img src="https://e.tst/chart.png"></p>""";

        var embedded = await With(site).EmbedAsync(html, TestContext.Current.CancellationToken);

        var data = $"data:image/png;base64,{Convert.ToBase64String(Png)}";
        Assert.Equal($"""<p><img alt="Chart" src="{data}"> <img src='https://e.tst/drawing.svg'>"""
            + """<img src="https://e.tst/moved.png"><img src="https://e.tst/huge.jpg"><img src="https://e.tst/gone.png">"""
            + $"""<img src="http://e.tst/plain.png"><img src="https://127.0.0.1/admin.png"><img src="{data}"></p>""", embedded);
        // Asked once per image; never over http, never a non-public address.
        Assert.Equal(5, site.Asked.Count);
        Assert.DoesNotContain(site.Asked, u => u.Scheme == "http" || u.Host == "127.0.0.1");
    }

    [Fact]
    public async Task EmbedAsync_OverTheArticlesTotal_TheFirstImagesComeTheRestStayLinks()
    {
        var big = new byte[ClipImages.MaxImageBytes];
        var site = new Site(_ => Image(big, "image/jpeg"));
        var html = string.Concat(Enumerable.Range(0, 6).Select(i => $"""<img src="https://e.tst/{i}.jpg">"""));

        var embedded = await With(site).EmbedAsync(html, TestContext.Current.CancellationToken);

        // At the cap each, MaxTotalBytes in all: five come, the sixth stays a link.
        Assert.Equal(5, embedded.Split("data:image/jpeg").Length - 1);
        Assert.Contains("""src="https://e.tst/5.jpg" """.TrimEnd(), embedded);
    }

    [Fact]
    public async Task EmbedAsync_NoImages_TheSamePageAndNoRequest()
    {
        var site = new Site(_ => throw new InvalidOperationException("no request expected"));
        const string html = "<p>Text only.</p>";

        Assert.Same(html, await With(site).EmbedAsync(html, TestContext.Current.CancellationToken));
        Assert.Empty(site.Asked);
    }
}
