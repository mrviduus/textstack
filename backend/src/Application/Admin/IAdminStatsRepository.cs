using Contracts.Admin;

namespace Application.Admin;

/// <summary>The totals of <see cref="AdminStats"/>, read from the tables the app keeps anyway.</summary>
public interface IAdminStatsRepository
{
    Task<AdminStats> GetAsync(CancellationToken ct);
}
