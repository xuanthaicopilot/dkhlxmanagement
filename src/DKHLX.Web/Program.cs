using Microsoft.AspNetCore.Authentication;
using System.Threading.RateLimiting;
using DKHLX.Web.Api;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args.Length > 0 && (args[0] is "backup" or "restore" or "schema-version" or "migrate-operations" or "migrate-live" or "migrate-live-channels" or "migrate-office" or "migrate-training" or "upgrade-staging" or "migrate-v3" or "inspect-schema" or "migrate-live-replay" or "migrate-student-finance" or "migrate-bug-reports" or "reclassify-import-services") ? Array.Empty<string>() : args);
// Staff search terms can contain phone numbers. Keep routine request URLs out of application logs.
builder.Logging.AddFilter("Microsoft.AspNetCore.Hosting.Diagnostics", LogLevel.Warning);
var dataDir = Path.GetFullPath(builder.Configuration["DataDir"] ?? "data");
Directory.CreateDirectory(dataDir);
var dbPath = Path.Combine(dataDir, "dkhlx.db");
if (args.Length > 0 && args[0] == "reclassify-import-services")
    return await LegacyServiceReclassification.Run(args, dbPath);
if (args.Length > 0 && args[0] == "schema-version")
{
    if (args.Length != 1) throw new ArgumentException("schema-version");
    Console.WriteLine(BackupTool.ReadSchemaVersion(dbPath));
    return 0;
}
if (args.Length > 0 && (args[0] is "backup" or "restore")) { BackupTool.Run(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-operations") { OperationsMigration.Run(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-bug-reports") { BugReportSchema.Migrate(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-student-finance") { StudentFinanceSchema.Migrate(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-live-replay") { LiveReplay.Migrate(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-live") { LiveMigration.Run(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-live-channels") { LiveMigration.RunChannels(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-office") { LiveMigration.RunOffice(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-training") { LiveMigration.RunTraining(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "migrate-v3") { V3Migration.Run(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "inspect-schema") { V3Migration.Inspect(args, dbPath); return 0; }
if (args.Length > 0 && args[0] == "upgrade-staging")
{
    if (!args.SequenceEqual(["upgrade-staging", "--confirm-offline"]))
        throw new ArgumentException("upgrade-staging --confirm-offline");
    StagingUpgrade.RunIfApproved(dbPath);
    return 0;
}
var cs = new SqliteConnectionStringBuilder { DataSource = dbPath, ForeignKeys = true, DefaultTimeout = 15 }.ToString();
builder.Services.AddSingleton<DirectLiveService>();
builder.Services.AddSingleton<EulerLiveLifecycle>();
builder.Services.AddSingleton(sp=>new EulerManagedAlerts(dataDir,sp.GetRequiredService<IConfiguration>(),
    sp.GetRequiredService<IHttpClientFactory>(),sp.GetRequiredService<ILogger<EulerManagedAlerts>>()));
builder.Services.AddHttpClient("euler-alert-manager", c=>{
    var testBase=builder.Environment.IsDevelopment()?builder.Configuration["EulerAlerts:TestBaseUrl"]:null;
    c.BaseAddress=Uri.TryCreate(testBase,UriKind.Absolute,out var local) && local.Scheme=="http" &&
        local.Host=="127.0.0.1" && local.UserInfo.Length==0 ? local : new Uri("https://api.eulerstream.com/");
    c.Timeout=TimeSpan.FromSeconds(10);
}).ConfigurePrimaryHttpMessageHandler(()=>new HttpClientHandler {AllowAutoRedirect=false,UseCookies=false})
  .RedactLoggedHeaders(["X-Api-Key"]);
builder.Services.AddSingleton(sp => new EulerChannelPolicy(dataDir, sp.GetRequiredService<ILogger<EulerChannelPolicy>>()));
builder.Services.AddHostedService(sp => sp.GetRequiredService<DirectLiveService>());
builder.Services.AddHostedService<LiveWorker>();
if (builder.Configuration.GetValue<bool>("TRANSCRIPTION_ENABLED"))
{
    builder.Services.AddSingleton<TranscriptionAvailability>();
    builder.Services.AddHostedService(sp => new TranscriptionWorker(
        sp.GetRequiredService<IServiceScopeFactory>(), sp.GetRequiredService<IConfiguration>(),
        sp.GetRequiredService<IHostEnvironment>(), sp.GetRequiredService<ILogger<TranscriptionWorker>>(),
        sp.GetRequiredService<TranscriptionAvailability>(), dataDir));
}
builder.Services.AddHostedService<OfficeAutomation>();
if (builder.Configuration.GetValue<bool>("PostLiveAI:Enabled") && builder.Configuration.GetValue<bool>("LEAD_SCORING_ENABLED"))
    builder.Services.AddHostedService<PostLiveAssessmentWorker>();
if (builder.Configuration.GetValue<bool>("LEAD_SCORING_ENABLED"))
    builder.Services.AddHostedService<LeadScoreRefresh>();
builder.Services.AddHttpClient("customer-notices", client => client.Timeout=TimeSpan.FromSeconds(15))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect=false, UseCookies=false });
builder.Services.AddSingleton(sp=>new ScheduledBackups(dbPath,sp.GetRequiredService<IConfiguration>(),
    sp.GetRequiredService<IWebHostEnvironment>(),sp.GetRequiredService<ILogger<ScheduledBackups>>()));
builder.Services.AddHostedService(sp=>sp.GetRequiredService<ScheduledBackups>());
builder.Services.AddDbContext<AppDb>(o => o.UseSqlite(cs).AddInterceptors(SqliteSearch.Instance));
builder.Services.AddSingleton<V3Features>();
builder.Services.AddSingleton<BugReportFeatures>();
builder.Services.AddIdentity<AppUser, IdentityRole>(o => {
    o.Password.RequiredLength = 12; o.Password.RequireDigit = true; o.Password.RequireUppercase = true; o.Password.RequireLowercase = true; o.Password.RequireNonAlphanumeric = true;
    o.Lockout.MaxFailedAccessAttempts = 5; o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
    o.User.RequireUniqueEmail = false;
}).AddEntityFrameworkStores<AppDb>().AddDefaultTokenProviders();
builder.Services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.Zero);
builder.Services.ConfigureApplicationCookie(o => {
    o.LoginPath = "/Login"; o.AccessDeniedPath = "/Login"; o.Cookie.Name = "DKHLX.Auth"; o.Cookie.HttpOnly = true; o.Cookie.SameSite = SameSiteMode.Lax;
    o.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    o.ExpireTimeSpan = TimeSpan.FromHours(8); o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = ctx => { if (ctx.Request.Path.StartsWithSegments("/api")) ctx.Response.StatusCode = 401; else ctx.Response.Redirect(ctx.RedirectUri); return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = ctx => { if (ctx.Request.Path.StartsWithSegments("/api")) ctx.Response.StatusCode = 403; else ctx.Response.Redirect(ctx.RedirectUri); return Task.CompletedTask; };
    o.Events.OnValidatePrincipal = async ctx => {
        await SecurityStampValidator.ValidatePrincipalAsync(ctx);
        if (ctx.Principal?.Identity?.IsAuthenticated == true) {
            var um = ctx.HttpContext.RequestServices.GetRequiredService<UserManager<AppUser>>();
            var u = await um.GetUserAsync(ctx.Principal);
            if (u == null || u.Disabled) { ctx.RejectPrincipal(); await ctx.HttpContext.SignOutAsync(IdentityConstants.ApplicationScheme); }
        }
    };
});
builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDir, "keys"))).SetApplicationName("DKHLX-Student-Manager");
builder.Services.AddAntiforgery(o => { o.HeaderName = "X-CSRF-TOKEN"; o.Cookie.SameSite = SameSiteMode.Strict; o.Cookie.SecurePolicy = builder.Environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always; });
builder.Services.AddRazorPages(o => { o.Conventions.AuthorizePage("/Index"); o.Conventions.AuthorizePage("/Logout"); o.Conventions.AllowAnonymousToPage("/Login"); });
builder.Services.AddRateLimiter(o => {
    o.RejectionStatusCode = 429;
    o.AddPolicy("license-lookup-ocr",ctx=>RateLimitPartition.GetFixedWindowLimiter(ctx.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value??"unknown",_=>new FixedWindowRateLimiterOptions { PermitLimit=4, Window=TimeSpan.FromMinutes(1), QueueLimit=0 }));
    o.AddPolicy("live-intake", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = 180, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("live-replay-upload", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("intake", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("euler-receipt", _ => RateLimitPartition.GetFixedWindowLimiter("euler-receipt", _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("bug-report-submit", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
            ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 8, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
builder.Services.AddHttpClient<CalendarPublisher>(client => client.Timeout = TimeSpan.FromSeconds(20));
builder.Services.Configure<ForwardedHeadersOptions>(o => { o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto; o.ForwardLimit = 1; var ip = builder.Configuration["Proxy:TrustedIp"]; if (System.Net.IPAddress.TryParse(ip, out var address)) o.KnownProxies.Add(address); });
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 1024 * 1024);
var app = builder.Build();
try
{
    if (app.Environment.IsProduction()) StagingUpgrade.RunIfApproved(dbPath);
    await Seed.Initialize(app.Services, app.Configuration);
    if (app.Environment.IsProduction())
    {
        await using var indexCheck = new SqliteConnection(cs);
        await indexCheck.OpenAsync();
        await using var command = indexCheck.CreateCommand();
        command.CommandText = """
            SELECT group_concat(name, ',') FROM
                (SELECT name FROM pragma_index_info('IX_AuditLogs_Entity_RecordId_Id') ORDER BY seqno);
            """;
        if (await command.ExecuteScalarAsync() is not string columns || columns != "Entity,RecordId,Id")
            throw new InvalidOperationException("Required record archive index missing. Do not start without reviewed offline deploy/record-archive-index.sql.");
    }
    await LiveEnvironment.Initialize(app.Services,app.Configuration,app.Environment);
}
catch (BootstrapPasswordRequiredException error) when (app.Environment.IsDevelopment())
{
    Console.Error.WriteLine(error.Message);
    return BootstrapPasswordRequiredException.StartupExitCode;
}
app.UseForwardedHeaders();
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.Use(async (ctx, next) => {
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    ctx.Response.Headers["X-Robots-Tag"] = "noindex, nofollow, noarchive";
    ctx.Response.Headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    if (!ctx.Request.Path.StartsWithSegments("/css") && !ctx.Request.Path.StartsWithSegments("/js")) ctx.Response.Headers.CacheControl = "no-store";
    try { await next(); }
    catch (RuleException e) when (!ctx.Response.HasStarted) { ctx.Response.StatusCode = 400; await ctx.Response.WriteAsJsonAsync(new { error = e.Message }); }
    catch (ConflictException e) when (!ctx.Response.HasStarted) { ctx.Response.StatusCode = 409; await ctx.Response.WriteAsJsonAsync(new { error = e.Message }); }
    catch (DbUpdateConcurrencyException) when (!ctx.Response.HasStarted) { ctx.Response.StatusCode = 409; await ctx.Response.WriteAsJsonAsync(new { error = "Dữ liệu đã thay đổi. Tải lại." }); }
    catch (DbUpdateException) when (!ctx.Response.HasStarted) { ctx.Response.StatusCode = 409; await ctx.Response.WriteAsJsonAsync(new { error = "Không thể lưu dữ liệu do xung đột hoặc ràng buộc. Tải lại và thử lại." }); }
    catch (SqliteException) when (!ctx.Response.HasStarted) { ctx.Response.StatusCode = 409; await ctx.Response.WriteAsJsonAsync(new { error = "Cơ sở dữ liệu đang bận hoặc không thể ghi. Thử lại sau." }); }
    catch (Exception e) when (!ctx.Response.HasStarted) { app.Logger.LogError("Request failed: {Type}; trace {TraceId}", e.GetType().Name, ctx.TraceIdentifier); ctx.Response.StatusCode = 500; await ctx.Response.WriteAsJsonAsync(new { error = "Có lỗi hệ thống. Mã: " + ctx.TraceIdentifier }); }
});
app.UseStaticFiles(); app.UseRouting(); app.UseAuthentication(); app.UseRateLimiter(); app.UseAuthorization();
app.Use(async (ctx, next) => {
    if (ctx.Request.Path.StartsWithSegments("/api") && !ctx.Request.Path.StartsWithSegments("/api/intake") && !HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method)) {
        try { await ctx.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(ctx); }
        catch (AntiforgeryValidationException) { ctx.Response.StatusCode = 400; await ctx.Response.WriteAsJsonAsync(new { error = "Phiên bảo mật đã hết hạn. Tải lại trang." }); return; }
    }
    await next();
});
app.MapRazorPages();
// Never parse or persist a Share Target POST that reaches the backend (worker unavailable).
app.MapPost("/pwa/receive", () => Results.Text("Chia sẻ chưa được nhận cục bộ. Mở DKHLX Manager đã đăng nhập rồi thử lại bằng dữ liệu giả.", "text/plain", statusCode:409)).AllowAnonymous();
app.MapGet("/health", async (AppDb db) => await db.Database.CanConnectAsync() ? Results.Ok(new { status = "ok" }) : Results.StatusCode(503)).AllowAnonymous();
app.MapGet("/robots.txt", () => Results.Text("User-agent: *\nDisallow: /\n", "text/plain")).AllowAnonymous();
app.MapManagement(); app.MapPortals(); app.MapIntegrations();
app.MapLiveIntake(); app.MapLiveCenter(); app.MapEulerLiveReceipt(); app.MapCare(); app.MapCareCopilot(); app.MapLegalKnowledgeApi(); app.MapLeadViews();
app.MapLiveReplay(dataDir);
app.MapLiveTranscription();
app.MapLiveConversationMatching();
app.MapLiveMuseReview();
app.MapLeadIntelligenceScores();
app.MapLeadScoreConfiguration();
app.MapLiveIntelligenceReport();
app.MapLiveSessionAnalysis();
app.MapV3();
app.MapBugReports();
app.MapLicenseLookup();
app.Run();
return 0;
