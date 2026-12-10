using TextStack.Search.Application;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace TextStack.UnitTests.Search;

/// <summary>A reader types in the search field and gets suggestions in two groups (#1876). The ports are fakes.</summary>
public class SuggestServiceTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private sealed class FakeReaders : IReaderBookIndex
    {
        public List<(Guid, string, int)> Asked { get; } = [];
        public Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct)
        {
            Asked.Add((userId, words, limit));
            return Task.FromResult<IReadOnlyList<ReaderBook>>([new("Dune", "Frank Herbert", 2, 1)]);
        }
    }

    private sealed class FakeCatalog(Func<IReadOnlyList<CatalogBook>> answer) : ICatalogSource
    {
        public int Searches { get; private set; }
        public Task<IReadOnlyList<CatalogBook>> SearchAsync(SearchQuery query, CancellationToken ct) { Searches++; return Task.FromResult(answer()); }
        public Task<CatalogWork?> GetWorkAsync(string workKey, CancellationToken ct) => Task.FromResult<CatalogWork?>(null);
    }

    private static IReadOnlyList<CatalogBook> Books(int n) =>
        [.. Enumerable.Range(1, n).Select(i => new CatalogBook($"OL{i}W", $"Book {i}", null, null, null))];

    [Fact]
    public async Task ReaderBooksAsync_Account_TopFiveOfTheIndex()
    {
        var readers = new FakeReaders();
        var user = Guid.NewGuid();

        var books = await new SuggestService(readers, new FakeCatalog(() => [])).ReaderBooksAsync(user, isGuest: false, SearchQuery.From(" du ")!, Ct);

        Assert.Equal("Dune", Assert.Single(books).Title);
        Assert.Equal((user, "du", SuggestService.Top), Assert.Single(readers.Asked));
    }

    [Fact]
    public async Task ReaderBooksAsync_Guest_NothingAndNoQuery()
    {
        var readers = new FakeReaders();

        var books = await new SuggestService(readers, new FakeCatalog(() => [])).ReaderBooksAsync(Guid.NewGuid(), isGuest: true, SearchQuery.From("dune")!, Ct);

        Assert.Empty(books);
        Assert.Empty(readers.Asked);
    }

    [Fact]
    public async Task ReaderBooksAsync_OneLetter_NothingAndNoQuery()
    {
        var readers = new FakeReaders();

        Assert.Empty(await new SuggestService(readers, new FakeCatalog(() => [])).ReaderBooksAsync(Guid.NewGuid(), isGuest: false, SearchQuery.From("d")!, Ct));
        Assert.Empty(readers.Asked);
    }

    [Fact]
    public async Task CatalogAsync_TwoLetters_NoOpenLibraryCall()
    {
        var catalog = new FakeCatalog(() => Books(3));

        Assert.Empty(await new SuggestService(new FakeReaders(), catalog).CatalogAsync(SearchQuery.From("du")!, Ct));
        Assert.Equal(0, catalog.Searches);
    }

    [Fact]
    public async Task CatalogAsync_ThreeLettersAndTwentyBooks_TheFirstFive()
    {
        var books = await new SuggestService(new FakeReaders(), new FakeCatalog(() => Books(20))).CatalogAsync(SearchQuery.From("dun")!, Ct);

        Assert.Equal(["Book 1", "Book 2", "Book 3", "Book 4", "Book 5"], books.Select(b => b.Title));
    }
}
