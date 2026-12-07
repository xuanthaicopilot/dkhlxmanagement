using System.Globalization;

namespace DKHLX.Web.Services;

internal sealed class ScheduledBackups : BackgroundService
{
    private readonly string _database;
    private readonly string? _directory;
    private readonly int _hour;
    private readonly ILogger<ScheduledBackups> _logger;
    private string? _lastFailure;

    internal ScheduledBackups(string database, IConfiguration cfg, IWebHostEnvironment env, ILogger<ScheduledBackups> logger)
    {
        _database=database;
        _logger=logger;
        _hour=cfg.GetValue("Backup:HourVietnam",2);
        if (_hour is <0 or >23) throw new InvalidOperationException("Backup:HourVietnam must be 0–23.");
        var directory=cfg["Backup:Directory"];
        if (string.IsNullOrWhiteSpace(directory)) return;
        if (!Path.IsPathFullyQualified(directory))
            throw new InvalidOperationException("Backup:Directory must be an absolute path.");
        _directory=Path.TrimEndingDirectorySeparator(Path.GetFullPath(directory));
        if (IsInside(_directory,Path.GetDirectoryName(database)!) ||
            (env.WebRootPath!=null && IsInside(_directory,env.WebRootPath)))
            throw new InvalidOperationException("Use a private backup directory outside the database and web root.");
    }

    private static bool IsInside(string path,string root)
    {
        var relative=Path.GetRelativePath(root,path);
        return relative=="." || (!Path.IsPathRooted(relative) && relative!=".." &&
            !relative.StartsWith(".."+Path.DirectorySeparatorChar,StringComparison.Ordinal));
    }

    private static DateTime LocalNow => DateTime.UtcNow.AddHours(7);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (_directory==null) return;
        using var timer=new PeriodicTimer(TimeSpan.FromMinutes(1));
        do
        {
            var local=LocalNow;
            if (local.Hour<_hour) continue;
            var filename="dkhlx-auto-"+local.ToString("yyyyMMdd",CultureInfo.InvariantCulture)+".db";
            var path=Path.Combine(_directory,filename);
            if (File.Exists(path)) continue;
            try
            {
                BackupTool.Run(["backup",path],_database);
                Volatile.Write(ref _lastFailure,null);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                Volatile.Write(ref _lastFailure,ex.GetType().Name);
                _logger.LogWarning("Scheduled SQLite backup failed ({ErrorType})",ex.GetType().Name);
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    internal object Status()
    {
        FileInfo? latest=null;
        var failure=Volatile.Read(ref _lastFailure);
        try
        {
            if (_directory!=null && Directory.Exists(_directory))
                latest=new DirectoryInfo(_directory).EnumerateFiles("dkhlx-auto-????????.db")
                    .OrderByDescending(f=>f.Name,StringComparer.Ordinal).FirstOrDefault();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            failure=ex.GetType().Name;
        }
        return new {enabled=_directory!=null, hourVietnam=_hour, lastVerifiedAt=latest?.LastWriteTimeUtc, lastFailure=failure};
    }
}
