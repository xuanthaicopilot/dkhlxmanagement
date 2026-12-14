using DKHLX.Web.Data;
using DKHLX.Web.Services;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using System.Security.Claims;
using static DKHLX.Web.Services.Rules;
using DKHLX.Web.Domain;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private record ExportRequest(string? Reason, DateOnly? From, DateOnly? To, int? PartnerId);

    private static void MapOfficeExports(RouteGroupBuilder a)
    {
        var admin=a.MapGroup("/reports").RequireAuthorization(p=>p.RequireRole(Roles.Admin));
        admin.MapPost("/leads.csv",async(ExportRequest input,HttpRequest request,AppDb db,ClaimsPrincipal u)=>{
            var reason=Required(input.Reason,500);
            var rows=await LeadViews.Filter(db.Leads,db,request.Query).Include(l=>l.Contact).OrderBy(l=>l.Id).ToListAsync();
            var file=Csv("leads.csv",["id","name","phone","email","area","service","source","status","createdAt"],
                rows.Select(l=>new[]{l.Id.ToString(),l.Contact.Name,l.Contact.Phone,l.Contact.Email,l.Contact.Area,
                    l.Service,l.Source,l.Status,l.CreatedAt.ToString("O")}));
            await RecordExport(db,u,"Lead",rows.Count,reason);
            return file;
        });
        admin.MapPost("/enrollments.csv",async(ExportRequest input,AppDb db,ClaimsPrincipal u,V3Features features)=>{
            var reason=Required(input.Reason,500);
            var rows=await db.Enrollments.Include(e=>e.Contact).Include(e=>e.Partner).Include(e=>e.Course).OrderBy(e=>e.Id).ToListAsync();
            var labels=await ServiceLabels(db,features,rows.Select(e=>e.Id));
            var file=Csv("enrollments.csv",["id","name","phone","service","status","partner","course"],
                rows.Select(e=>new[]{e.Id.ToString(),e.Contact.Name,e.Contact.Phone,labels.GetValueOrDefault(e.Id)?.Label(e.Service)??e.Service,e.Status,e.Partner?.Name??"",e.Course?.Name??""}));
            await RecordExport(db,u,"Enrollment",rows.Count,reason);
            return file;
        });
        a.MapPost("/finance/payments.csv",async(ExportRequest input,AppDb db,ClaimsPrincipal u)=>{
            var reason=Required(input.Reason,500);
            var rows=await FinanceLedger(db,input.From,input.To,input.PartnerId).OrderBy(p=>p.Id).ToListAsync();
            var file=Csv("payments.csv",["id","enrollmentId","kind","recipient","method","amountVND","paidAt","reference"],
                rows.Select(p=>new[]{p.Id.ToString(),p.EnrollmentId.ToString(),p.Kind,p.Recipient,p.Method,
                    p.Amount.ToString(CultureInfo.InvariantCulture),p.PaidAt.ToString("O"),p.Reference}));
            await RecordExport(db,u,"Payment",rows.Count,reason);
            return file;
        }).RequireAuthorization(p=>p.RequireRole(Roles.Admin,Roles.Finance));
    }

    internal static async Task RecordExport(AppDb db,ClaimsPrincipal user,string type,int count,string reason)
    {
        db.AuditLogs.Add(new AuditLog
        {
            ActorId=Actor(user),Action="ExportCsv",Entity=type,RecordId=count.ToString(CultureInfo.InvariantCulture),Detail=reason
        });
        await db.SaveChangesAsync();
    }
}
