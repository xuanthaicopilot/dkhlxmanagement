using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.Data.Sqlite;

namespace DKHLX.Web.Api;
internal static class LegalKnowledgeApi
{
    internal static void MapLegalKnowledgeApi(this WebApplication app)
    {
        if(!app.Configuration.GetValue<bool>("LEGAL_KB_ENABLED"))return;
        var g=app.MapGroup("/api/admin/legal-kb").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        g.AddEndpointFilter(async(ctx,next)=>{
            try{return await next(ctx);}catch(KeyNotFoundException){return Results.NotFound();}
            catch(InvalidDataException e){return Results.BadRequest(new {error=e.Message});}
            catch(Exception e) when(e is FormatException or JsonException or InvalidOperationException){return Results.BadRequest(new {error="invalid_request"});}
            catch(SqliteException e) when(e.SqliteErrorCode==1){return Results.Problem(statusCode:503,title:"KB schema not initialized or unavailable");}
        });
        g.MapPost("/init",async(AppDb db,CancellationToken ct)=>{await new LegalKnowledgeStore(db).Init(ct);return Results.Ok(new {initialized=true});});
        g.MapGet("/items",(AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).List(ct));
        g.MapGet("/items/{slug}",(string slug,AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).Detail(slug,ct));
        g.MapGet("/registry-notes",(AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).RegistryNotes(ct));
        g.MapGet("/sources",(AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).Sources(ct));
        g.MapPost("/sources",(JsonObject body,ClaimsPrincipal u,AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).Source(body,Actor(u),ct));
        g.MapPost("/items/{slug}/{action}",(string slug,string action,JsonObject body,ClaimsPrincipal u,AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).Act(slug,action,body,Actor(u),ct));
        g.MapPost("/import",(bool? dryRun,JsonObject body,ClaimsPrincipal u,AppDb db,CancellationToken ct)=>new LegalKnowledgeStore(db).Import(body,dryRun??true,Actor(u),ct));
    }
    private static string Actor(ClaimsPrincipal u)=>u.FindFirstValue(ClaimTypes.NameIdentifier)??throw new InvalidOperationException();
}
