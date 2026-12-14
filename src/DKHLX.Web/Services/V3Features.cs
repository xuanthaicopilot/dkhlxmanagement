namespace DKHLX.Web.Services;

internal sealed class V3Features(IConfiguration configuration)
{
    internal bool StudentFinance { get; set; }
    internal bool Available { get; set; }

    internal bool Enabled(string module) => Available
        && configuration.GetValue<bool>("V3:Enabled")
        && configuration.GetValue<bool>($"V3:Modules:{module}");

    internal static readonly string[] Modules =
        ["Recruitment", "Documents", "Operations", "Finance", "Exams", "Reporting"];
}
