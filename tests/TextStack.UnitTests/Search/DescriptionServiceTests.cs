using TextStack.Search.Application;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace TextStack.UnitTests.Search;

/// <summary>A book with no description gets one from Open Library, on a strict match only (#1877). The ports are fakes.</summary>
public class DescriptionServiceTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private sealed class FakeStore(params BookToDescribe[] books) : IBookDescriptionStore
    {
        public Dictionary<Guid, string> Saved { get; } = [];
        public List<Guid> NoMatch { get; } = [];
        public Task<IReadOnlyList<BookToDescribe>> ClaimAsync(int limit, CancellationToken ct) => Task.FromResult<IReadOnlyList<BookToDescribe>>([.. books.Take(limit)]);
        public Task SaveAsync(BookToDescribe book, string description, CancellationToken ct) { Saved[book.BookId] = description; return Task.CompletedTask; }
        public Task NoMatchAsync(BookToDescribe book, CancellationToken ct) { NoMatch.Add(book.BookId); return Task.CompletedTask; }
    }

    private sealed class FakeCatalog(IReadOnlyList<CatalogBook> found, string? description, bool down = false) : ICatalogSource
    {
        public Task<IReadOnlyList<CatalogBook>> SearchAsync(SearchQuery query, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return down ? throw new CatalogUnavailableException("down") : Task.FromResult(found);
        }
        public Task<CatalogWork?> GetWorkAsync(string workKey, CancellationToken ct) =>
            Task.FromResult<CatalogWork?>(new(new(workKey, "", null, null, null), description));
    }

    private static BookToDescribe Book(string title, string? author) => new(Guid.NewGuid(), Guid.NewGuid(), title, author);

    [Fact]
    public async Task FillNextAsync_SameTitleWithOtherDashAndOneOfTheAuthors_DescriptionSaved()
    {
        var book = Book("System Design Interview – An Insider's Guide", "Alex Xu, Sahn Lam");
        var store = new FakeStore(book);
        var catalog = new FakeCatalog([new("OL1W", "System Design Interview - an Insider's Guide", "Alex Xu", null, 2020)], "  How to design systems.  ");

        Assert.Equal(1, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
        Assert.Equal("How to design systems.", store.Saved[book.BookId]);
    }

    [Fact]
    public async Task FillNextAsync_Volume2AndTheCatalogHasTheTitleWithNoVolume_NoDescription()
    {
        // The owner's case: Open Library has no Volume 2, and Volume 1's text would be wrong.
        var book = Book("System Design Interview – An Insider's Guide: Volume 2", "Alex Xu, Sahn Lam");
        var store = new FakeStore(book);
        var catalog = new FakeCatalog([new("OL1W", "System Design Interview – An Insider's Guide", "Alex Xu", null, 2020)], "Volume 1.");

        Assert.Equal(0, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
        Assert.Empty(store.Saved);
        Assert.Single(store.NoMatch);
    }

    [Fact]
    public async Task FillNextAsync_ATranslationsSubtitleAndTheCatalogHasTheMainTitle_DescriptionSaved()
    {
        // #1917: the second, looser look: the title without its subtitle, the same author.
        var book = Book("Sapiens: Eine kurze Geschichte der Menschheit", "Yuval Noah Harari");
        var store = new FakeStore(book);
        var catalog = new FakeCatalog([new("OL1W", "Sapiens", "Yuval Noah Harari", null, 2014, "A Brief History of Humankind")], "Humankind.");

        Assert.Equal(1, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
        Assert.Equal("Humankind.", store.Saved[book.BookId]);
    }

    [Theory]
    [InlineData("Sapiens: A Brief History", "Sapiens")]
    [InlineData("Dune", null)]
    [InlineData("Dune: Book 2", null)]
    [InlineData(": Notes", null)]
    [InlineData("Dune: Book Two", null)]
    [InlineData("Foundation: Part II", null)]
    [InlineData("Rocky: Round III", null)]
    [InlineData("Educated: I Was Raised by Survivalists", "Educated")]
    public void MainTitle_ASubtitleWithNoNumber_TheTitleBeforeIt(string title, string? main) =>
        Assert.Equal(main, DescriptionService.MainTitle(title));

    [Fact]
    public async Task FillNextAsync_ANamedPartAndTheCatalogHasTheSeriesWithNoSubtitle_NoDescription()
    {
        // The second look takes a catalog book with a subtitle only: the trilogy's text is not The Two Towers'.
        var store = new FakeStore(Book("The Lord of the Rings: The Two Towers", "J. R. R. Tolkien"));
        var catalog = new FakeCatalog([new("OL1W", "The Lord of the Rings", "J.R.R. Tolkien", null, 1954)], "The trilogy.");

        Assert.Equal(0, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
    }

    [Fact]
    public async Task FillNextAsync_TwoVolumesWithTheMainTitle_NoDescription()
    {
        // Either volume's text could be the wrong one for "The Return of the King".
        var store = new FakeStore(Book("The Lord of the Rings: The Return of the King", "J. R. R. Tolkien"));
        var catalog = new FakeCatalog([
            new("OL1W", "The Lord of the Rings", "J.R.R. Tolkien", null, 1954, "The Fellowship of the Ring"),
            new("OL2W", "The Lord of the Rings", "J.R.R. Tolkien", null, 1954, "The Two Towers")], "A volume.");

        Assert.Equal(0, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
    }

    [Fact]
    public async Task FillNextAsync_SameTitleAnotherAuthor_NoDescription()
    {
        var store = new FakeStore(Book("Dune", "Frank Herbert"));
        var catalog = new FakeCatalog([new("OL1W", "Dune", "Someone Else", null, null)], "Not this one.");

        Assert.Equal(0, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
    }

    [Fact]
    public async Task FillNextAsync_OpenLibraryDown_NoBookIsDoneTheyComeBackAfterTheirLease()
    {
        // No "no match" for a book that got no answer: the store's lease gives it back later, and the run stops.
        var store = new FakeStore(Book("Dune", "Frank Herbert"), Book("Emma", "Jane Austen"));

        Assert.Equal(0, await new DescriptionService(new FakeCatalog([], null, down: true), store).FillNextAsync(5, Ct));
        Assert.Empty(store.NoMatch);
        Assert.Empty(store.Saved);
    }

    [Fact]
    public async Task FillNextAsync_NoMatch_TheBookIsDone()
    {
        var book = Book("Dune", "Frank Herbert");
        var store = new FakeStore(book);

        await new DescriptionService(new FakeCatalog([], null), store).FillNextAsync(5, Ct);

        Assert.Equal([book.BookId], store.NoMatch);
    }

    [Fact]
    public void Clean_OpenLibraryMarkdown_PlainTextWithNoLinksNotesNulOrLoneSurrogate() =>
        Assert.Equal(
            "A desert planet. See Dune Messiah.\uFFFD",
            DescriptionService.Clean("A desert\0 planet. See [Dune Messiah][2].\uD800\uFFFD ([source][1])\n\n[1]: https://example.com\n[2]: https://ol.org/x\n----------\n**Contains:** notes"));

    [Fact]
    public async Task FillNextAsync_OpenLibraryKeepsTheSubtitleApart_DescriptionSaved()
    {
        var book = Book("Sapiens: A Brief History of Humankind", "Yuval Noah Harari");
        var store = new FakeStore(book);
        var catalog = new FakeCatalog([new("OL1W", "Sapiens", "Yuval Noah Harari", null, 2011, "A Brief History of Humankind")], "History.");

        Assert.Equal(1, await new DescriptionService(catalog, store).FillNextAsync(5, Ct));
    }

    [Fact]
    public async Task FillNextAsync_BookWithNoAuthor_NoDescription()
    {
        var store = new FakeStore(Book("Emma", null));

        Assert.Equal(0, await new DescriptionService(new FakeCatalog([new("OL1W", "Emma", "Jane Austen", null, null)], "A novel."), store).FillNextAsync(5, Ct));
    }

    [Fact]
    public async Task FillNextAsync_VeryLongDescription_CutTo4000()
    {
        var book = Book("Dune", "Frank Herbert");
        var store = new FakeStore(book);

        await new DescriptionService(new FakeCatalog([new("OL1W", "Dune", "Frank Herbert", null, null)], new string('x', 5000)), store).FillNextAsync(5, Ct);

        Assert.Equal(DescriptionService.MaxDescription, store.Saved[book.BookId].Length);
    }

    [Theory]
    [InlineData("Alex Xu, Sahn Lam", "alex  xu", true)]
    [InlineData("Ann and Bob Smith", "Bob Smith", true)]
    [InlineData("Herbert, Frank", "Frank Herbert", true)]
    [InlineData("J. R. R. Tolkien", "J.R.R. Tolkien", true)]
    [InlineData("Ann Smith,", ".", false)]
    [InlineData("Ann A. Smith", "Anna Smith", false)]
    [InlineData(null, "Anyone", false)]
    [InlineData("Frank Herbert", null, false)]
    [InlineData("Frank Herbert", "Brian Herbert", false)]
    public void SameAuthor_BookAuthorsAndTheCatalogsFirstAuthor_MatchOnlyOnOneOfThemNeverWithNoAuthor(string? book, string? catalog, bool same) =>
        Assert.Equal(same, DescriptionService.SameAuthor(book, catalog));
}
