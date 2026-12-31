using Domain.Library;
using Infrastructure.Persistence.Repositories;
using Npgsql;

namespace TextStack.Persistence.Tests.Library;

/// <summary>The books of a public profile (ADR-041): only an own, live book that its reader published.</summary>
public class PublicationRepositoryTests(PostgresFixture db)
{
    private readonly PublicationRepository _publications = new(db.DataSource);
    private readonly LibraryRepository _library = new(db.DataSource);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<IEnumerable<Guid>> PublicAsync(Guid user) => (await _publications.ListAsync(user, Ct)).Select(b => b.Id);

    [Fact]
    public async Task PublishAsync_OneOfTwoBooks_OnlyThatOneIsPublicAndTheFeedCarriesIt()
    {
        var book = await db.NewReaderWithBookAsync();
        await db.NewBookAsync(book.UserId, "A private book");
        Assert.Empty(await PublicAsync(book.UserId));
        await db.ExecAsync("UPDATE books SET updated_at = now() - interval '1 hour' WHERE user_id = @user", new { user = book.UserId });
        var before = (await _library.GetAsync(book.UserId, book.Id, Ct))!;

        var first = await _publications.PublishAsync(book.UserId, book.Id, Ct);
        var again = await _publications.PublishAsync(book.UserId, book.Id, Ct);

        Assert.NotNull(first);
        Assert.Equal(first, again);
        Assert.Equal([book.Id], await PublicAsync(book.UserId));
        var after = (await _library.GetAsync(book.UserId, book.Id, Ct))!;
        Assert.Equal((first, before.Revision), (after.PublishedAt, after.Revision));
        Assert.True(after.UpdatedAt > before.UpdatedAt);

        await _publications.UnpublishAsync(book.UserId, book.Id, Ct);
        Assert.Empty(await PublicAsync(book.UserId));
        Assert.Null(await _publications.GetAsync(book.UserId, book.Id, Ct));
    }

    [Fact]
    public async Task PublishAsync_AnotherReadersOrAFriendsOrARemovedBook_IsRefused()
    {
        var book = await db.NewReaderWithBookAsync();
        var other = await db.NewReaderAsync();
        var granted = await GrantedAsync(book, other);
        var removed = await db.NewBookAsync(other);
        await _library.RemoveAsync(other, removed.Id, Ct);

        Assert.Null(await _publications.PublishAsync(other, book.Id, Ct));
        Assert.Null(await _publications.PublishAsync(other, granted.Id, Ct));
        Assert.Null(await _publications.PublishAsync(other, removed.Id, Ct));
        // The database refuses it too, whoever writes.
        var refused = await Assert.ThrowsAsync<PostgresException>(() =>
            db.ExecAsync("UPDATE books SET published_at = now() WHERE id = @id", new { id = granted.Id }));
        Assert.Equal("ck_books_published_at", refused.ConstraintName);
    }

    [Fact]
    public async Task PublishAsync_ABookThatAFriendReads_IsPublicOnTheOwnersProfileOnly()
    {
        var book = await db.NewReaderWithBookAsync();
        var friend = await db.NewReaderAsync();
        await GrantedAsync(book, friend);

        await _publications.PublishAsync(book.UserId, book.Id, Ct);

        Assert.Equal([book.Id], await PublicAsync(book.UserId));
        Assert.Empty(await PublicAsync(friend));
    }

    [Fact]
    public async Task RemoveAsync_APublishedBook_IsPrivateAlsoAfterItComesBack()
    {
        var book = await db.NewReaderWithBookAsync();
        await _publications.PublishAsync(book.UserId, book.Id, Ct);

        await _library.RemoveAsync(book.UserId, book.Id, Ct);
        Assert.Empty(await PublicAsync(book.UserId));

        await db.ExecAsync("UPDATE books SET removed_at = NULL WHERE id = @id", new { id = book.Id });
        Assert.Empty(await PublicAsync(book.UserId));
    }

    [Fact]
    public async Task ListAsync_AnOlderApiRemovedThePublishedBook_IsNotPublic()
    {
        var book = await db.NewReaderWithBookAsync();
        await _publications.PublishAsync(book.UserId, book.Id, Ct);

        await db.ExecAsync("UPDATE books SET removed_at = now() WHERE id = @id", new { id = book.Id });

        Assert.Empty(await PublicAsync(book.UserId));
        Assert.Null(await _publications.GetAsync(book.UserId, book.Id, Ct));
    }

    /// <summary>The friend's copy of <paramref name="book"/>, as a grant leaves it.</summary>
    private async Task<Book> GrantedAsync(Book book, Guid friend)
    {
        var granted = await db.NewBookAsync(friend);
        await db.ExecAsync("""
            UPDATE books SET origin = jsonb_build_object('kind', 'grant', 'ownerUserId', @owner::uuid, 'ownerBookId', @book::uuid) WHERE id = @id
            """, new { id = granted.Id, owner = book.UserId, book = book.Id });
        return granted;
    }
}
