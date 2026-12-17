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

        // At the cap each, MaxTotalBytes in all: five come (counted as they come), one stays a link.
        Assert.Equal(5, embedded.Split("data:image/jpeg").Length - 1);
        Assert.Single(System.Text.RegularExpressions.Regex.Matches(embedded, "src=\"https://"));
    }

    [Fact]
    public async Task EmbedAsync_AGenericTypeALazySrcAndAFailedBody_TheBytesDecideTheLazyOneStaysOneImageLost()
    {
        var site = new Site(uri => uri.AbsolutePath switch
        {
            "/s3.png" => Image(Png, "application/octet-stream"),
            "/s3.txt" => Image("not an image"u8.ToArray(), "binary/octet-stream"),
            "/reset.png" => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new Broken()) },
            _ => Image(Png, "image/png"),
        });
        const string html = """<img src="https://e.tst/s3.png"><img src="https://e.tst/s3.txt"><img src="https://e.tst/reset.png">"""
            + """<img data-src="https://e.tst/lazy.png" alt="x"></p>""";

        var embedded = await With(site).EmbedAsync(html, TestContext.Current.CancellationToken);

        // An S3 octet-stream PNG comes as a PNG; text never does; a body cut mid-way loses that image, not the article;
        // a data-src is not the src (Readability sets the real one).
        Assert.Equal($"""<img src="data:image/png;base64,{Convert.ToBase64String(Png)}"><img src="https://e.tst/s3.txt">"""
            + """<img src="https://e.tst/reset.png"><img data-src="https://e.tst/lazy.png" alt="x"></p>""", embedded);
    }

    /// <summary>A body that breaks off: a reset connection mid-download.</summary>
    private sealed class Broken : Stream
    {
        public override int Read(byte[] buffer, int offset, int count) => throw new IOException("connection reset");
        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct) => throw new IOException("connection reset");
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) => throw new IOException("connection reset");
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => 0; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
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
