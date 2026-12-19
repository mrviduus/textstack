using System.Net;
using System.Text.Json;
using Api.Endpoints;
using Api.Middleware;
using Application.Identity;
using Application.Library;
using Application.Sync;
using Contracts.Kindle;
using Contracts.Sync;
using Domain.Identity;
using Domain.Library;
using Infrastructure.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using TextStack.UnitTests.Sync;

namespace TextStack.UnitTests.Kindle;

/// <summary>A reader sends the current file of a book to the Kindle address saved in the account (#2018).</summary>
public class SendToKindleTests
{
    private static readonly Guid User = Guid.NewGuid();
    private static readonly Guid BookId = Guid.NewGuid();
    private const string Key = "library/key.epub";
    private const string Path = "/library/key.epub";
    private const string Address = "reader_1@kindle.com";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly BookFile _file = new() { Id = Guid.NewGuid(), BookId = BookId, Format = "epub", ByteSize = 1000, ServerStorageKey = Key, IsCurrent = true };
    private readonly IAccountLookup _users = Substitute.For<IAccountLookup>();
    private readonly ILibraryFileStore _files = Substitute.For<ILibraryFileStore>();
    private readonly IEmailService _email = Substitute.For<IEmailService>();
    private readonly ILibraryRepository _library;

    public SendToKindleTests()
    {
        _library = SyncFakes.Library(User, BookId, _file);
        _library.GetAsync(User, BookId, Arg.Any<CancellationToken>()).Returns(_ => new Book { Id = BookId, UserId = User, Title = "War: and Peace?", CurrentFile = _file });
        _users.GetKindleAddressAsync(User, Arg.Any<CancellationToken>()).Returns(Address);
        _files.Locate(Key).Returns(Path);
        _email.SendFileAsync(default!, default!, default!, default!, default!, default!, Ct).ReturnsForAnyArgs(EmailOutcome.Sent);
    }

    private Task<SyncResult> SendAsync(Guid? bookId = null) =>
        new SendToKindleService(_library, _users, _files, _email, NullLogger<SendToKindleService>.Instance).SendAsync(User, bookId ?? BookId, Ct);

    private static string? Code(SyncResult result) => Assert.IsType<KindleError>(result.Body).Error;

    [Theory]
    [InlineData("  Reader_1@Kindle.com ", "reader_1@kindle.com")]
    [InlineData("reader.2@free.kindle.com", "reader.2@free.kindle.com")]
    public void NormalizeAddress_KindleAddress_ReturnsItTrimmedAndLowerCase(string given, string expected) =>
        Assert.Equal(expected, SendToKindleService.NormalizeAddress(given));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("reader@gmail.com")]
    [InlineData("@kindle.com")]
    [InlineData("a@b@kindle.com")]
    [InlineData("reader@kindle.com.evil.com")]
    [InlineData("reader@notkindle.com")]
    [InlineData("two words@kindle.com")]
    [InlineData("a,b@kindle.com")]
    public void NormalizeAddress_NotAKindleAddress_ReturnsNull(string? given) =>
        Assert.Null(SendToKindleService.NormalizeAddress(given));

    [Fact]
    public void NormalizeAddress_Over254Characters_ReturnsNull() =>
        Assert.Null(SendToKindleService.NormalizeAddress(new string('a', 245) + "@kindle.com"));

    [Theory]
    [InlineData("War: and Peace?", "epub", "War and Peace.epub")]
    [InlineData("../../etc/passwd", "pdf", "etc passwd.pdf")]
    [InlineData("???", "pdf", "book.pdf")]
    [InlineData("Мастер и Маргарита", "epub", "Мастер и Маргарита.epub")]
    public void FileName_Title_KeepsOnlySafeCharacters(string title, string format, string expected) =>
        Assert.Equal(expected, SendToKindleService.FileName(title, format));

    [Fact]
    public async Task SendAsync_EpubAndAddress_MailsTheFileAndAnswers204()
    {
        var result = await SendAsync();

        Assert.Equal(204, result.Status);
        await _email.Received(1).SendFileAsync(Address, "War: and Peace?", Arg.Any<string>(), "War and Peace.epub", Path, Arg.Any<string>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task SendAsync_NoEmailKey_Answers204()
    {
        _email.SendFileAsync(default!, default!, default!, default!, default!, default!, Ct).ReturnsForAnyArgs(EmailOutcome.Skipped);

        Assert.Equal(204, (await SendAsync()).Status);
    }

    [Fact]
    public async Task SendAsync_NotTheReadersBook_Answers404()
    {
        var result = await SendAsync(Guid.NewGuid());

        Assert.Equal(404, result.Status);
        Assert.Equal(SyncCodes.BookNotFound, SyncFakes.Error(result).Code);
    }

    [Fact]
    public async Task SendAsync_NoAddressSaved_Answers409AddressMissing()
    {
        _users.GetKindleAddressAsync(User, Arg.Any<CancellationToken>()).Returns((string?)null);

        var result = await SendAsync();

        Assert.Equal((409, "kindle_address_missing"), (result.Status, Code(result)));
        await _email.DidNotReceiveWithAnyArgs().SendFileAsync(default!, default!, default!, default!, default!, default!, Ct);
    }

    [Theory]
    [InlineData("mobi")]
    [InlineData("fb2")]
    [InlineData("html")]
    public async Task SendAsync_FormatKindleDoesNotTake_Answers422(string format)
    {
        _file.Format = format;

        var result = await SendAsync();

        Assert.Equal((422, "format_not_accepted"), (result.Status, Code(result)));
    }

    [Fact]
    public async Task SendAsync_FileOver28Mb_Answers413()
    {
        _file.ByteSize = SendToKindleService.MaxFileBytes + 1;

        var result = await SendAsync();

        Assert.Equal((413, "file_too_large"), (result.Status, Code(result)));
    }

    [Fact]
    public async Task SendAsync_FileOf28Mb_IsSent()
    {
        _file.ByteSize = SendToKindleService.MaxFileBytes;

        Assert.Equal(204, (await SendAsync()).Status);
    }

    [Fact]
    public async Task SendAsync_NoBytesOnTheServer_Answers409NoContent()
    {
        _file.ServerStorageKey = null;

        var result = await SendAsync();

        Assert.Equal((409, "no_content"), (result.Status, Code(result)));
    }

    [Fact]
    public async Task SendAsync_BytesGoneFromDisk_Answers409NoContent()
    {
        _files.Locate(Key).Returns((string?)null);

        var result = await SendAsync();

        Assert.Equal((409, "no_content"), (result.Status, Code(result)));
    }

    [Fact]
    public async Task SendAsync_EmailServiceFails_Answers502()
    {
        _email.SendFileAsync(default!, default!, default!, default!, default!, default!, Ct).ReturnsForAnyArgs(EmailOutcome.Failed);

        var result = await SendAsync();

        Assert.Equal((502, "send_failed"), (result.Status, Code(result)));
    }

    [Fact]
    public async Task AccountOnly_Guest_Answers403AccountRequired()
    {
        var http = new DefaultHttpContext();
        http.Items[AccountGuard.AccountItemKey] = new UserAccount { Id = User, IsGuest = true };
        var ran = false;

        var answer = await KindleEndpoints.AccountOnly(new DefaultEndpointFilterInvocationContext(http), _ => { ran = true; return ValueTask.FromResult<object?>(null); });

        Assert.False(ran);
        var json = Assert.IsType<JsonHttpResult<object>>(answer);
        Assert.Equal(403, json.StatusCode);
        Assert.Equal("account_required", Assert.IsType<SyncError>(json.Value).Code);
    }

    [Fact]
    public async Task AccountOnly_Account_RunsTheEndpoint()
    {
        var http = new DefaultHttpContext();
        http.Items[AccountGuard.AccountItemKey] = new UserAccount { Id = User };

        var answer = await KindleEndpoints.AccountOnly(new DefaultEndpointFilterInvocationContext(http), _ => ValueTask.FromResult<object?>("ran"));

        Assert.Equal("ran", answer);
    }

    [Fact]
    public async Task SendFileAsync_NoApiKey_SkipsWithoutACall()
    {
        var handler = new RecordingHandler();
        var service = new ResendEmailService(new HttpClient(handler), Options.Create(new EmailSettings()), NullLogger<ResendEmailService>.Instance);

        Assert.Equal(EmailOutcome.Skipped, await service.SendFileAsync(Address, "T", "t", "T.epub", "/no/such/file", "key-1", Ct));
        Assert.Null(handler.Body);
    }

    [Fact]
    public async Task SendFileAsync_ApiKey_PostsTheFileAsABase64Attachment()
    {
        var path = System.IO.Path.GetTempFileName();
        await File.WriteAllBytesAsync(path, [1, 2, 3], Ct);
        var handler = new RecordingHandler();
        var service = new ResendEmailService(new HttpClient(handler), Options.Create(new EmailSettings { ResendApiKey = "key" }), NullLogger<ResendEmailService>.Instance);

        try
        {
            Assert.Equal(EmailOutcome.Sent, await service.SendFileAsync(Address, "Title", "text", "Title.epub", path, "key-1", Ct));
        }
        finally
        {
            File.Delete(path);
        }

        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal(Address, body.RootElement.GetProperty("to")[0].GetString());
        var attachment = body.RootElement.GetProperty("attachments")[0];
        Assert.Equal("Title.epub", attachment.GetProperty("filename").GetString());
        Assert.Equal("AQID", attachment.GetProperty("content").GetString());
        Assert.Equal("Bearer key", handler.Authorization);
        Assert.Equal("key-1", handler.IdempotencyKey);
    }

    [Fact]
    public async Task SendFileAsync_FileGoneBeforeTheRead_ReturnsFailed()
    {
        var service = new ResendEmailService(new HttpClient(new RecordingHandler()),
            Options.Create(new EmailSettings { ResendApiKey = "key" }), NullLogger<ResendEmailService>.Instance);

        Assert.Equal(EmailOutcome.Failed, await service.SendFileAsync(Address, "T", "t", "T.epub", "/no/such/file", "key-1", Ct));
    }

    [Fact]
    public async Task SendAsync_RemovedBook_IsRefusedAndNothingIsSent()
    {
        _library.GetAsync(User, BookId, Arg.Any<CancellationToken>()).Returns(_ => new Book { Id = BookId, UserId = User, Title = "T", CurrentFile = _file, RemovedAt = DateTimeOffset.UtcNow });

        var result = await SendAsync();

        Assert.Equal(SyncResult.BookRemoved(new Book { Id = BookId, Title = "T" }).Status, result.Status);
        await _email.DidNotReceiveWithAnyArgs().SendFileAsync(default!, default!, default!, default!, default!, default!, Ct);
    }

    [Fact]
    public async Task SendAsync_BookAFriendShared_Is403AndNothingIsSent()
    {
        _library.GetAsync(User, BookId, Arg.Any<CancellationToken>()).Returns(_ => new Book { Id = BookId, UserId = User, Title = "T", CurrentFile = _file, SharedByUserId = Guid.NewGuid() });

        var result = await SendAsync();

        Assert.Equal(403, result.Status);
        Assert.Equal(SendToKindleService.NotOwnBook, Code(result));
        await _email.DidNotReceiveWithAnyArgs().SendFileAsync(default!, default!, default!, default!, default!, default!, Ct);
    }

    [Fact]
    public async Task SendFileAsync_ResendRefuses_ReturnsFailed()
    {
        var path = System.IO.Path.GetTempFileName();
        var service = new ResendEmailService(new HttpClient(new RecordingHandler(HttpStatusCode.UnprocessableEntity)),
            Options.Create(new EmailSettings { ResendApiKey = "key" }), NullLogger<ResendEmailService>.Instance);

        try
        {
            Assert.Equal(EmailOutcome.Failed, await service.SendFileAsync(Address, "T", "t", "T.epub", path, "key-1", Ct));
        }
        finally
        {
            File.Delete(path);
        }
    }

    private sealed class RecordingHandler(HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
    {
        public string? Body;
        public string? Authorization;
        public string? IdempotencyKey;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Body = await request.Content!.ReadAsStringAsync(ct);
            Authorization = request.Headers.Authorization?.ToString();
            IdempotencyKey = request.Headers.TryGetValues("Idempotency-Key", out var keys) ? keys.Single() : null;
            return new HttpResponseMessage(status) { Content = new StringContent("{}") };
        }
    }
}
