using System.IO.Compression;

namespace DKHLX.Web.Api;

internal static class ConnectorKit
{
    private static readonly string[] Files = [
        "Start-Live.cmd",
        "connector/Start-Live.ps1",
        "connector/community-live.mjs",
        "connector/TikFinity.cmd",
        "connector/TikFinity.ps1",
        "connector/tikfinity.mjs",
        "sample-live-qa.json",
        "HUONG-DAN.txt"
    ];

    internal static IResult Download()
    {
        var assembly = typeof(ConnectorKit).Assembly;
        using var output = new MemoryStream();
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var name in Files)
            {
                using var source = assembly.GetManifestResourceStream("DKHLX.ConnectorKit/" + name)
                    ?? throw new InvalidOperationException("Connector kit is missing a bundled file.");
                using var entry = archive.CreateEntry(name, CompressionLevel.Fastest).Open();
                source.CopyTo(entry);
            }
        }
        return Results.File(output.ToArray(), "application/zip", "DKHLX-Connector-Windows.zip");
    }
}
