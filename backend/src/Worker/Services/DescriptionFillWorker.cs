using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using TextStack.Search.Application;

namespace Worker.Services;

/// <summary>
/// A book whose file has no description gets one from Open Library (#1877), a few books a minute. The newest books
/// first; each book is asked once (<see cref="DescriptionService"/>). Open Library down: the books wait for the next run.
/// </summary>
public sealed class DescriptionFillWorker(IServiceScopeFactory scopes, ILogger<DescriptionFillWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);
    /// <summary>Books per run: two Open Library calls each. Gentle with a free service.</summary>
    private const int PerRun = 5;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var filled = await scope.ServiceProvider.GetRequiredService<DescriptionService>().FillNextAsync(PerRun, stoppingToken);
                if (filled > 0) logger.LogInformation("Book descriptions from Open Library: {Count}", filled);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Book descriptions: the run failed");
            }

            await Task.Delay(Interval, stoppingToken);
        }
    }
}
