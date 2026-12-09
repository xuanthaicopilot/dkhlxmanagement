using DKHLX.Web.Api;
using DKHLX.Web.Data;

namespace DKHLX.Web.Services;

internal sealed class LeadScoreRefresh(IServiceScopeFactory scopes, ILogger<LeadScoreRefresh> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                if (await IntelligenceSchema.Has(db, "LeadIntelligenceScoreV1", stoppingToken))
                    await LeadIntelligenceScores.RefreshRecency(db, DateTime.UtcNow, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception error)
            {
                logger.LogWarning("Lead score recency refresh failed ({ErrorType}).", error.GetType().Name);
            }
        }
    }
}
