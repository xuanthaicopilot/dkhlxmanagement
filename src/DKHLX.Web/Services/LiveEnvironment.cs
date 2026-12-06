using DKHLX.Web.Api;
using DKHLX.Web.Data;
using Microsoft.EntityFrameworkCore;

namespace DKHLX.Web.Services;

internal static class LiveEnvironment
{
    internal static async Task Initialize(IServiceProvider services,IConfiguration cfg,IHostEnvironment env)
    {
        if (!LiveIntake.Open(cfg,env)) return;
        using var scope=services.CreateScope();
        var db=scope.ServiceProvider.GetRequiredService<AppDb>();
        await using var tx=await db.Database.BeginTransactionAsync();
        var mode=LiveIntake.Sandbox(cfg,env)?"Sandbox":"ApprovedImport";
        var stamp=await db.LiveSettings.FindAsync(1);
        if(stamp==null) {
            if(mode=="Sandbox" && (await db.Contacts.AnyAsync() || await db.LiveInteractions.AnyAsync()))
                throw new InvalidOperationException("Sandbox requires a separate empty customer database.");
            db.LiveSettings.Add(new Domain.LiveSetting{Id=1,DataMode=mode});
        } else if(stamp.DataMode!=mode) throw new InvalidOperationException("LIVE data mode differs from this database. Select the correct data directory.");
        if(!await db.FollowUpRules.AnyAsync()){
            db.FollowUpRules.AddRange(
                new(){Name="Kiểm tra nhu cầu khách chưa có số",Trigger="LeadCreated",Condition="MissingPhone",Action="CreateTask",Mode="ApprovalRequired",Enabled=true},
                new(){Name="Kiểm tra quyền tư vấn sau khi nhận số",Trigger="PhoneNumberCaptured",Condition="HasPhone",Action="CreateTask",Mode="ApprovalRequired",Enabled=true});
        }
        await db.SaveChangesAsync();await tx.CommitAsync();
    }
}
