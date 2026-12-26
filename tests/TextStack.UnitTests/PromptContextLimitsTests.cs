using Api.Endpoints;
using Application.Library;
using Domain.Library;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;

namespace TextStack.UnitTests;

public class PromptContextLimitsTests
{
    [Theory]
    [InlineData(100, 35, true)]
    [InlineData(101, 2, false)]
    [InlineData(5, 36, false)]
    public void InvalidPromptContext_LongGenreOrLanguage_Refused(int genre, int language, bool valid) =>
        Assert.Equal(valid, CompatEndpoints.InvalidPromptContext(new string('g', genre), "en", new string('l', language)) is null);

    [Fact]
    public void InvalidPromptContext_NothingSent_Valid() =>
        Assert.Null(CompatEndpoints.InvalidPromptContext(null, null, null));

    [Theory]
    [InlineData(100, true)]
    [InlineData(101, false)]
    public async Task GenreAsync_GenreOfTheStoredBook_UsedOnlyWhenItIsShort(int length, bool used)
    {
        var (user, book) = (Guid.NewGuid(), Guid.NewGuid());
        var genre = new string('g', length);
        var library = Substitute.For<ILibraryRepository>();
        library.GetAsync(user, book, Arg.Any<CancellationToken>()).Returns(new Book { Genre = genre });

        var found = await CompatEndpoints.GenreAsync(null, book.ToString(), user, library, NullLogger.Instance, TestContext.Current.CancellationToken);

        Assert.Equal(used ? genre : null, found);
    }
}
