using System.Diagnostics;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text.Json;

namespace PhoneDeck;

/// GitHub Releases 에서 새 버전을 찾아 묻고, 받으면 exe 를 바꿔 끼우고 다시 켠다.
static class Updater
{
    const string Latest = "https://api.github.com/repos/yhk1m/phone-deck/releases/latest";
    public const string AfterUpdateArg = "--after-update";

    public static Version Current =>
        Assembly.GetExecutingAssembly().GetName().Version is { } v ? new Version(v.Major, v.Minor, v.Build) : new Version(0, 0, 0);

    static HttpClient Http()
    {
        var h = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
        h.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("PhoneDeck", Current.ToString()));
        return h;
    }

    public record Release(Version Version, string Tag, string Notes, string ExeUrl);

    /// 새 버전이 없거나 확인하지 못하면 null
    public static async Task<Release?> CheckAsync()
    {
        try
        {
            using var http = Http();
            using var doc = JsonDocument.Parse(await http.GetStringAsync(Latest));
            var r = doc.RootElement;
            var tag = r.GetProperty("tag_name").GetString() ?? "";
            if (!Version.TryParse(tag.TrimStart('v', 'V'), out var v) || v <= Current) return null;
            foreach (var a in r.GetProperty("assets").EnumerateArray())
                if (string.Equals(a.GetProperty("name").GetString(), "PhoneDeck.exe", StringComparison.OrdinalIgnoreCase))
                    return new Release(v, tag, r.TryGetProperty("body", out var b) ? b.GetString() ?? "" : "", a.GetProperty("browser_download_url").GetString()!);
        }
        catch (Exception) { }
        return null;
    }

    /// 받아서 바꿔 끼우고 새 exe 를 켠다. 성공하면 true (부른 쪽이 곧 끝내야 한다)
    public static async Task<bool> InstallAsync(Release rel)
    {
        var exe = Environment.ProcessPath!;
        var fresh = exe + ".new";
        var old = exe + ".old";
        using (var http = Http())
        await using (var src = await http.GetStreamAsync(rel.ExeUrl))
        await using (var dst = File.Create(fresh))
            await src.CopyToAsync(dst);
        if (new FileInfo(fresh).Length < 1_000_000) { File.Delete(fresh); throw new InvalidOperationException("받은 파일이 너무 작아요."); }
        // 켜져 있는 exe 는 지울 수 없지만 이름은 바꿀 수 있다
        if (File.Exists(old)) File.Delete(old);
        File.Move(exe, old);
        try { File.Move(fresh, exe); }
        catch { File.Move(old, exe); throw; }
        Process.Start(new ProcessStartInfo(exe, AfterUpdateArg) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe) })?.Dispose();
        return true;
    }

    /// 지난 업데이트에서 남은 옛 exe 지우기
    public static void CleanUp()
    {
        try { var old = Environment.ProcessPath + ".old"; if (File.Exists(old)) File.Delete(old); } catch { }
    }
}
