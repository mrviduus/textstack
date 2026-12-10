using System.Net;
using System.Text;
using Microsoft.Extensions.Caching.Memory;
using TextStack.Search.Adapters.OpenLibrary;
using TextStack.Search.Domain;

namespace TextStack.UnitTests.Search;

/// <summary>A reader searches Open Library and opens a book card (#1752). Open Library is a fake that answers fixed JSON.</summary>
public class OpenLibraryCatalogTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private sealed class FakeOpenLibrary(Func<string, (HttpStatusCode, string)> answer) : HttpMessageHandler
    {
        public List<string> Asked { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Asked.Add(request.RequestUri!.PathAndQuery);
            var (status, json) = answer(request.RequestUri.AbsolutePath);
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") });
        }
    }

    private static (OpenLibraryCatalog, FakeOpenLibrary) Catalog(Func<string, (HttpStatusCode, string)> answer)
    {
        var fake = new FakeOpenLibrary(answer);
        return (new OpenLibraryCatalog(new HttpClient(fake) { BaseAddress = OpenLibraryCatalog.BaseAddress }, new MemoryCache(new MemoryCacheOptions())), fake);
    }

    [Fact]
    public async Task SearchAsync_TwoSearchesForTheSameWords_BooksWithFirstAuthorAndOpenLibraryAskedOnce()
    {
        var (catalog, openLibrary) = Catalog(_ => (HttpStatusCode.OK, """
            {"docs":[
              {"key":"/works/OL893415W","title":"Dune","author_name":["Frank Herbert","Someone"],"cover_i":11481354,"first_publish_year":1965},
              {"key":"/books/OL1M","title":"An edition, not a work"},
              {"key":"/works/OL2W","title":"No author"}]}
            """));

        var found = await catalog.SearchAsync(SearchQuery.From("Dune")!, Ct);
        await catalog.SearchAsync(SearchQuery.From("dune")!, Ct);

        Assert.Equal(
            [new("OL893415W", "Dune", "Frank Herbert", 11481354, 1965), new("OL2W", "No author", null, null, null)],
            found);
        Assert.Single(openLibrary.Asked);
        Assert.StartsWith("/search.json?q=Dune&fields=", openLibrary.Asked[0]);
    }

    [Fact]
    public async Task GetWorkAsync_WorkWithDescriptionObjectAndAuthor_CardHasAllFields()
    {
        var (catalog, _) = Catalog(path => path switch
        {
            "/works/OL893415W.json" => (HttpStatusCode.OK, """
                {"title":"Dune","description":{"type":"/type/text","value":"A desert planet."},"covers":[-1,11481354],
                 "first_publish_date":"August 1, 1965","authors":[{"author":{"key":"/authors/OL79034A"}}]}
                """),
            "/authors/OL79034A.json" => (HttpStatusCode.OK, """{"name":"Frank Herbert"}"""),
            _ => (HttpStatusCode.NotFound, "{}"),
        });

        var work = await catalog.GetWorkAsync("OL893415W", Ct);

        Assert.Equal(new CatalogWork(new("OL893415W", "Dune", "Frank Herbert", 11481354, 1965), "A desert planet."), work);
        Assert.Null(await catalog.GetWorkAsync("OL1W", Ct));
    }

    [Fact]
    public async Task GetWorkAsync_AuthorLookupFails_CardWithoutTheAuthor()
    {
        var (catalog, _) = Catalog(path => path == "/works/OL893415W.json"
            ? (HttpStatusCode.OK, """{"title":"Dune","authors":[{"author":{"key":"/authors/OL79034A"}}]}""")
            : (HttpStatusCode.InternalServerError, "down"));

        var work = await catalog.GetWorkAsync("OL893415W", Ct);

        Assert.Equal(("Dune", (string?)null), (work!.Book.Title, work.Book.Author));
    }

    [Fact]
    public async Task SearchAsync_OpenLibraryFails_ThrowsCatalogUnavailable()
    {
        var (catalog, _) = Catalog(_ => (HttpStatusCode.ServiceUnavailable, "down"));

        await Assert.ThrowsAsync<CatalogUnavailableException>(() => catalog.SearchAsync(SearchQuery.From("Dune")!, Ct));
    }

    [Fact]
    public async Task SearchAsync_AnAuthorThatIsNotText_ThrowsCatalogUnavailable()
    {
        var (catalog, _) = Catalog(_ => (HttpStatusCode.OK, """{"docs":[{"key":"/works/OL1W","title":"Dune","author_name":[123]}]}"""));

        await Assert.ThrowsAsync<CatalogUnavailableException>(() => catalog.SearchAsync(SearchQuery.From("Dune")!, Ct));
    }
}
