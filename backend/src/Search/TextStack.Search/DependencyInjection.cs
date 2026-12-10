using Microsoft.Extensions.DependencyInjection;
using TextStack.Search.Adapters.OpenLibrary;
using TextStack.Search.Application;
using TextStack.Search.Ports;

namespace TextStack.Search;

public static class DependencyInjection
{
    /// <summary>
    /// The search module (#1874): the catalog is Open Library, with no key, a product User-Agent and 5 s. The app
    /// registers the other ports, <see cref="IReaderBookIndex"/> and <see cref="IBookDescriptionStore"/> (the database).
    /// </summary>
    public static IServiceCollection AddTextStackSearch(this IServiceCollection services)
    {
        services.AddMemoryCache();
        services.AddHttpClient<ICatalogSource, OpenLibraryCatalog>(http =>
        {
            http.BaseAddress = OpenLibraryCatalog.BaseAddress;
            http.Timeout = TimeSpan.FromSeconds(5);
            http.DefaultRequestHeaders.UserAgent.ParseAdd(OpenLibraryCatalog.UserAgent);
        });
        services.AddScoped<SuggestService>();
        services.AddScoped<DescriptionService>();
        return services;
    }
}
