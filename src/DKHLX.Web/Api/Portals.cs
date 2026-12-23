using DKHLX.Web.Data;
using DKHLX.Web.Domain;
using DKHLX.Web.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using static DKHLX.Web.Services.Rules;
namespace DKHLX.Web.Api;
public static class Portals
{
    public static void MapPortals(this WebApplication app)
    {
        var p=app.MapGroup("/api/portal").RequireAuthorization(policy=>policy.RequireRole(Roles.Student,Roles.Partner));
        p.MapGet("/enrollments",async(AppDb db,ClaimsPrincipal u,UserManager<AppUser> um,V3Features features)=>{
            var user=await um.GetUserAsync(u);if(user==null)return Results.Unauthorized();var student=u.IsInRole(Roles.Student);var xs=await PortalEnrollments(db,user,student).Include(e=>e.Contact).Include(e=>e.Partner).Include(e=>e.Course).Include(e=>e.Steps).OrderByDescending(e=>e.Id).ToListAsync();
            var labels=await Management.ServiceLabels(db,features,xs.Select(x=>x.Id));
            return Results.Ok(xs.Select(e=>new{e.Id,name=e.Contact.Name,service=labels.GetValueOrDefault(e.Id)?.Label(e.Service)??e.Service,e.Status,e.HandoverStatus,partner=e.Partner?.Name,course=e.Course?.Name,progress=Progress(e.Steps),e.Version}));
        });
        p.MapGet("/enrollments/{id:int}",async(int id,AppDb db,ClaimsPrincipal u,UserManager<AppUser> um,V3Features features)=>{
            var user=await um.GetUserAsync(u);if(user==null)return Results.Unauthorized();var student=u.IsInRole(Roles.Student);var e=await PortalEnrollments(db,user,student).Include(e=>e.Contact).Include(e=>e.Partner).Include(e=>e.Course).Include(e=>e.Steps).SingleOrDefaultAsync(e=>e.Id==id);if(e==null)return Results.NotFound();var sessions=await db.Sessions.Where(s=>e.CourseId.HasValue&&s.CourseId==e.CourseId).OrderBy(s=>s.StartAt).Select(s=>new{s.Id,s.Title,s.Location,s.StartAt,s.EndAt,s.Format,instructor=s.Instructor==null?null:s.Instructor.Name}).ToListAsync();var docs=await db.Documents.Where(d=>d.EnrollmentId==id).Select(d=>new{d.Id,d.Title,d.Complete}).ToListAsync();
            // Never serialize EF entities, internal notes, contact email, referral revenue or audit log to portals.
            var steps=e.Steps.OrderBy(s=>s.Position).Select(s=>new{s.Id,s.Title,s.Position,s.Status,s.DueAt,s.CompletedAt,s.Version});
            var deal = (await Management.ServiceLabels(db,features,[e.Id])).GetValueOrDefault(e.Id);
            if(student)
            {
                var payments=await db.Payments.Where(p=>p.EnrollmentId==id&&(p.Kind=="TuitionReceipt"||p.Kind=="TuitionRefund")).ToListAsync();
                var tuitionAgreed=checked(e.TuitionAgreed+await V3.ReceivableAdjustment(db,id));

                var installments=await Management.Installments(db,id,Net(payments,"Tuition"));
                var scheduleNeedsReview=e.Status!="Cancelled" && installments.Count>0 && installments.Sum(x=>x.Amount)!=tuitionAgreed;
                return Results.Ok(new{e.Id,name=e.Contact.Name,service=deal?.Label(e.Service)??e.Service,e.Status,partner=e.Partner?.Name,
                    course=e.Course?.Name,progress=Progress(e.Steps),steps,sessions,documents=docs,tuitionAgreed,tuitionPaid=Net(payments,"Tuition"),
                    scheduleNeedsReview,installments=scheduleNeedsReview||e.Status=="Cancelled"?[]:installments,payments=payments.Select(p=>new{p.Kind,p.Amount,p.Recipient,p.PaidAt})});
            }
            return Results.Ok(new{e.Id,name=e.Contact.Name,phone=e.Contact.Phone,service=deal?.Label(e.Service)??e.Service,e.Status,e.HandoverStatus,e.Version,course=e.Course?.Name,progress=Progress(e.Steps),steps,sessions,documents=docs});
        });
        var partner=p.MapGroup("").RequireAuthorization(policy=>policy.RequireRole(Roles.Partner));
        partner.MapPut("/enrollments/{id:int}/handover",async(int id,HandoverInput i,AppDb db,ClaimsPrincipal u,UserManager<AppUser> um,V3Features features)=>{var user=await um.GetUserAsync(u);if(user==null)return Results.Unauthorized();await using var tx=await db.Database.BeginTransactionAsync();var e=await PortalEnrollments(db,user,false).SingleOrDefaultAsync(e=>e.Id==id);if(e==null)return Results.NotFound();Version(e.Version,i.Version);Need(e.Status is "Pending" or "Active","Hồ sơ đã đóng.");Need(e.HandoverStatus=="Sent","Chỉ xác nhận hồ sơ đang chờ tiếp nhận.");var state=Choice(i.Status,["Accepted","Rejected"]);V3.RecordHandover(db,features,e,e.PartnerId,state,u);e.HandoverStatus=state;e.HandoverAt=DateTime.UtcNow;if(features.Enabled("Operations") && state=="Accepted")await V3.ApplyWorkflowAnchor(db,e,"Handover",e.HandoverAt.Value);e.Version=Guid.NewGuid();Audit(db,UserId(u),"PartnerHandover","Enrollment",id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();});
        partner.MapPut("/enrollments/{id:int}/steps/{stepId:int}",async(int id,int stepId,PartnerStepInput i,AppDb db,ClaimsPrincipal u,UserManager<AppUser> um,V3Features features)=>{var user=await um.GetUserAsync(u);if(user==null)return Results.Unauthorized();await using var tx=await db.Database.BeginTransactionAsync();var e=await PortalEnrollments(db,user,false).SingleOrDefaultAsync(e=>e.Id==id);if(e==null)return Results.NotFound();Need(e.HandoverStatus=="Accepted"&&(e.Status is "Pending" or "Active"),"Chỉ cập nhật hồ sơ đã tiếp nhận và chưa đóng.");var s=await db.StudentSteps.SingleOrDefaultAsync(s=>s.Id==stepId&&s.EnrollmentId==id);if(s==null)return Results.NotFound();if(await V3.ManagedWorkflow(db,e.JourneyTemplateId))return Results.Conflict(new{error="Cập nhật bước theo lộ trình V3."});Version(s.Version,i.Version);var next=Choice(i.Status,["Pending","InProgress","Done","Blocked"]);if(next!=s.Status && next is ("InProgress" or "Done") && Management.JourneyFulfillment(s.Title))await ServicePaymentPolicy.RequireFullPaymentForProcessing(db,e,features:features);s.Status=next;s.CompletedAt=s.Status=="Done"?s.CompletedAt??DateTime.UtcNow:null;s.Version=Guid.NewGuid();Audit(db,UserId(u),"PartnerUpdate","StudentStep",s.Id);await db.SaveChangesAsync();await tx.CommitAsync();return Results.Ok();});
    }
}
