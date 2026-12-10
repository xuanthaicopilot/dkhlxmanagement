using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;

namespace DKHLX.Web.Services;

internal sealed record WhisperTranscriber(string Version, string Ffmpeg, string Whisper, string Model,
    string ModelSha256, string? Vad, bool Fixture)
{
    internal sealed record Segment(long Start, long End, string Text);

    internal static WhisperTranscriber? Configuration(IConfiguration cfg, IHostEnvironment env)
    {
        if (env.IsDevelopment() && cfg.GetValue<bool>("Transcription:Fixture"))
            return new("qa-fixture-v1", "", "", "", "", null, true);

        var version = cfg["Transcription:ModelVersion"];
        var ffmpeg = cfg["Transcription:FfmpegPath"];
        var whisper = cfg["Transcription:WhisperPath"];
        var model = cfg["Transcription:ModelPath"];
        var digest = cfg["Transcription:ModelSha256"];
        var vad = cfg["Transcription:VadPath"];
        if (string.IsNullOrWhiteSpace(version) || version.Length > 120 ||
            digest is not { Length: 64 } || !digest.All(Uri.IsHexDigit) ||
            !IsFile(ffmpeg) || !IsFile(whisper) || !IsFile(model) || (vad is not null && !IsFile(vad)))
            return null;
        return new(version + "@" + digest.ToLowerInvariant(), ffmpeg!, whisper!, model!, digest, vad, false);
    }

    internal async Task<bool> ValidateModel(CancellationToken ct)
    {
        if (Fixture) return true;
        await using var model = File.OpenRead(Model);
        var digest = Convert.ToHexString(await SHA256.HashDataAsync(model, ct));
        return string.Equals(digest, ModelSha256, StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsFile(string? path) =>
        path is not null && Path.IsPathFullyQualified(path) && File.Exists(path);

    internal async Task<List<Segment>> Transcribe(string audio, long start, long end, CancellationToken ct)
    {
        if (!File.Exists(audio)) throw new FileNotFoundException();
        if (Fixture)
        {
            await using var fixtureAudio = File.OpenRead(audio);
            return Parse("""{"result":{"language":"vi"},"transcription":[{"offsets":{"from":40,"to":800},"text":"Học bằng A1"}]}""",
                start, end);
        }

        var directory = Directory.CreateTempSubdirectory("dkhlx-transcript-");
        try
        {
            var wave = Path.Combine(directory.FullName, "audio.wav");
            var output = Path.Combine(directory.FullName, "result");
            await Run(Ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
                "-f", "wav", "-ss", Seconds(start), "-i", audio, "-t", Seconds(end - start),
                "-threads", "1", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wave], ct);
            var args = new List<string> { "-m", Model, "-l", "vi", "-t", "2", "-oj", "-of", output, "-f", wave };
            if (Vad is not null) args.AddRange(["--vad", "-vm", Vad]);
            await Run(Whisper, args, ct);
            var json = output + ".json";
            if (new FileInfo(json).Length > 2_000_000) throw new InvalidDataException();
            return Parse(await File.ReadAllTextAsync(json, ct), start, end);
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }

    private static List<Segment> Parse(string json, long start, long end)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        if (root.TryGetProperty("model", out var model) &&
            model.TryGetProperty("multilingual", out var multilingual) && multilingual.ValueKind == JsonValueKind.False)
            throw new InvalidDataException("A multilingual model is required.");
        if (root.GetProperty("result").GetProperty("language").GetString() != "vi")
            throw new InvalidDataException("Unexpected transcript language.");

        var rows = new List<Segment>();
        foreach (var entry in root.GetProperty("transcription").EnumerateArray())
        {
            var offsets = entry.GetProperty("offsets");
            var from = Math.Clamp(offsets.GetProperty("from").GetInt64(), 0, end - start) + start;
            var to = Math.Clamp(offsets.GetProperty("to").GetInt64(), 0, end - start) + start;
            var text = entry.GetProperty("text").GetString()?.Trim();
            if (to <= from || string.IsNullOrWhiteSpace(text)) continue;
            if (text.Length > 4_000 || rows.Count >= 1_000) throw new InvalidDataException();
            rows.Add(new(from, to, text));
        }
        return rows;
    }

    private static string Seconds(long milliseconds) => (milliseconds / 1000m).ToString(CultureInfo.InvariantCulture);

    internal static async Task Run(string executable, IEnumerable<string> arguments, CancellationToken ct)
    {
        var info = new ProcessStartInfo(executable)
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        foreach (var arg in arguments) info.ArgumentList.Add(arg);
        using var process = Process.Start(info) ?? throw new InvalidOperationException();
        var stdout = process.StandardOutput.BaseStream.CopyToAsync(Stream.Null, ct);
        var stderr = process.StandardError.BaseStream.CopyToAsync(Stream.Null, ct);
        try
        {
            await process.WaitForExitAsync(ct);
            await Task.WhenAll(stdout, stderr);
            if (process.ExitCode != 0) throw new InvalidDataException("Audio processor failed.");
        }
        finally
        {
            if (!process.HasExited)
            {
                try { process.Kill(entireProcessTree: true); }
                catch (InvalidOperationException) when (process.HasExited) { }
                await process.WaitForExitAsync(CancellationToken.None);
            }
        }
    }
}
