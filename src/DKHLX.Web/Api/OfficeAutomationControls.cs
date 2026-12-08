using System.Security.Claims;
using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using static DKHLX.Web.Services.Rules;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record AutomationRequest(string? Trigger,bool Preview);

    private static void MapOfficeAutomation(RouteGroupBuilder a)
    {
        var admin=a.MapGroup("/office-automation").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapGet("",async(AppDb db,IConfiguration cfg,V3Features v3,string? trigger,string? result,int? page,int? size)=>
        {
            var (number,limit)=Paging(page,size);
            var list=db.OfficeAutomationRuns.AsNoTracking();
            if(!string.IsNullOrWhiteSpace(trigger))list=list.Where(x=>x.Trigger==trigger);
            if(!string.IsNullOrWhiteSpace(result))list=list.Where(x=>x.Result.StartsWith(result));
            var total=await list.CountAsync();
            var rows=await list.OrderByDescending(x=>x.Id).Skip((number-1)*limit).Take(limit).ToListAsync();
            return Results.Ok(new{enabled=cfg.GetValue<bool>("OfficeAutomation:Enabled"),
                triggers=v3.Enabled("Operations") ? OfficeAutomation.Triggers.Concat(OfficeAutomation.V3Triggers) : OfficeAutomation.Triggers,
                history=Page(rows,total,number,limit)});
        });
        admin.MapPost("/run",async(AutomationRequest input,AppDb db,ClaimsPrincipal u,V3Features v3,CancellationToken ct)=>
        {
            var trigger=Choice(input.Trigger,v3.Enabled("Operations") ? [..OfficeAutomation.Triggers, ..OfficeAutomation.V3Triggers] : OfficeAutomation.Triggers);
            return Results.Ok(await OfficeAutomation.Run(db,trigger,input.Preview,Actor(u),ct));
        });
    }
}
