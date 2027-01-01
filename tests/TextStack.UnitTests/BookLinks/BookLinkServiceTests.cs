using Application.Identity;
using Application.Library;
using Contracts.Library;
using Domain.Identity;
using Domain.Library;
using Microsoft.Extensions.Options;
using NSubstitute;

namespace TextStack.UnitTests.BookLinks;

/// <summary>Which books a book link opens (ADR-042).</summary>
public class BookLinkServiceTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly Book _book = new()
    {
        Id = Guid.NewGuid(),
        UserId = Guid.NewGuid(),
        Title = "Dune",
        CurrentFile = new BookFile { Id = Guid.NewGuid(), Format = "epub", ServerStorageKey = "library/key.epub" },
    };

    private readonly UserAccount _owner = new() { Email = "ann@example.com", Name = "Ann", Picture = "/a.webp" };

    private BookLinkService Service(string secret = "a secret of the tests, 32 bytes or more")
    {
        var library = Substitute.For<ILibraryRepository>();
        library.GetAsync(_book.UserId, _book.Id, Arg.Any<CancellationToken>()).Returns(_book);
        var users = Substitute.For<IAccountLookup>();
        users.GetAsync(_book.UserId, Arg.Any<CancellationToken>()).Returns(_owner);
        return new BookLinkService(library, null!, users, Options.Create(new JwtSettings { SecretKey = secret }));
    }

    [Fact]
    public async Task FindAsync_OwnBook_OpensIt() =>
        Assert.Equal("Dune.epub", (await Service().FindAsync(Service().Key(_book.UserId, _book.Id), Ct))?.FileName);

    [Theory]
    [InlineData("Ann", "Ann", "/a.webp")]
    [InlineData(" ", null, null)]
    public async Task FindAsync_Sender_IsTheNameAndPhotoOfTheOwner(string name, string? senderName, string? avatar)
    {
        _owner.Name = name;

        var book = await Service().FindAsync(Service().Key(_book.UserId, _book.Id), Ct);

        Assert.Equal((senderName, avatar), (book?.SenderName, book?.SenderAvatarUrl));
    }

    [Fact]
    public async Task CreateAsync_VersionChangesWithWhatTheLinkShows_TheKeyDoesNot()
    {
        async Task<BookLinkDto> Link() => Assert.IsType<BookLinkDto>((await Service().CreateAsync(_book.UserId, _book.Id, Ct)).Body);
        var first = await Link();
        var seen = new HashSet<string> { first.Version };
        Assert.Equal(first, await Link());

        foreach (var change in (Action[])[
            () => _book.Title = "Dune Messiah", () => _book.Author = "Frank Herbert", () => _book.Description = "A desert planet.",
            () => _book.CoverUpdatedAt = DateTimeOffset.UnixEpoch, () => _owner.Name = "Ann Lee"])
        {
            change();
            var link = await Link();
            Assert.Equal(first.Key, link.Key);
            Assert.True(seen.Add(link.Version));
        }
    }

    [Fact]
    public async Task FindAsync_KeyOfAnotherSecret_Null() =>
        Assert.Null(await Service().FindAsync(Service("another secret of the tests, 32 bytes").Key(_book.UserId, _book.Id), Ct));

    [Fact]
    public async Task AFriendsBook_HasNoLinkAndOpensNothing()
    {
        _book.SharedByUserId = Guid.NewGuid();

        Assert.Equal(404, (await Service().CreateAsync(_book.UserId, _book.Id, Ct)).Status);
        Assert.Null(await Service().FindAsync(Service().Key(_book.UserId, _book.Id), Ct));
    }

    [Fact]
    public async Task FindAsync_RemovedBook_Null()
    {
        _book.RemovedAt = DateTimeOffset.UtcNow;

        Assert.Null(await Service().FindAsync(Service().Key(_book.UserId, _book.Id), Ct));
    }
}
