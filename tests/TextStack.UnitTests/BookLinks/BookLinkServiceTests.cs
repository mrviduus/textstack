using Application.Identity;
using Application.Library;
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

    private BookLinkService Service(string secret = "a secret of the tests, 32 bytes or more")
    {
        var library = Substitute.For<ILibraryRepository>();
        library.GetAsync(_book.UserId, _book.Id, Arg.Any<CancellationToken>()).Returns(_book);
        return new BookLinkService(library, null!, Options.Create(new JwtSettings { SecretKey = secret }));
    }

    [Fact]
    public async Task FindAsync_OwnBook_OpensIt() =>
        Assert.Equal("Dune.epub", (await Service().FindAsync(Service().Key(_book.UserId, _book.Id), Ct))?.FileName);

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
