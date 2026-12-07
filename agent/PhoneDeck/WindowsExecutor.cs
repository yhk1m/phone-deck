using System.ComponentModel;
using System.Diagnostics;
using PhoneDeck.Core;
using Button = PhoneDeck.Core.Button;

namespace PhoneDeck;

/// askAllow(버튼 이름, 경로) → 사용자가 허락하면 true
sealed class WindowsExecutor(Settings settings, Action saveSettings, Func<string, string, Task<bool>> askAllow) : IExecutor
{
    static readonly Dictionary<string, ushort> MediaKeys = new()
    {
        ["volUp"] = 0xAF, ["volDown"] = 0xAE, ["mute"] = 0xAD, ["playPause"] = 0xB3, ["next"] = 0xB0, ["prev"] = 0xB1,
    };

    public async Task<string?> ExecuteAsync(Button button, DeckAction action)
    {
        switch (action)
        {
            case HotkeyAction h:
            {
                var why = await PrepareKeysAsync(h.Focus);
                if (why != null) return why;
                await Input.SendComboAsync(KeyNames.Parse(h.Keys));
                return null;
            }
            case MacroAction m:
            {
                var why = await PrepareKeysAsync(m.Focus);
                if (why != null) return why;
                foreach (var s in m.Steps)
                {
                    switch (s.K)
                    {
                        case "keys": await Input.SendComboAsync(KeyNames.Parse(s.Keys ?? "")); break;
                        case "text": Input.SendText(s.Text ?? ""); break;
                        case "wait": await Task.Delay(Math.Clamp(s.Ms, 0, 10_000)); break;
                    }
                    await Task.Delay(15);
                }
                return null;
            }
            case MediaAction md:
                if (!MediaKeys.TryGetValue(md.Op, out var vk)) return "failed";
                await Input.SendComboAsync([vk]);
                return null;
            case AppVolumeAction av:
                return AppVolume.Change(av.App, Math.Clamp(av.Delta, -100, 100)) ? null : "app_not_found";
            case OpenAction o:
                return await OpenAsync(button, o);
            case ExcelAction ex:
                return await Task.Run(() => ExcelCalc.Run(ex.Op));
            case FolderAction or TimerAction:
                return null; // 폰에서 처리
            default:
                return "failed";
        }
    }

    public Task<System.Text.Json.Nodes.JsonObject> BrowseAsync(string kind, string arg) =>
        Task.Run(() => kind switch { "icon" => FileBrowse.Icon(arg), "search" => FileBrowse.Search(arg), "favicon" => SiteIcon.Get(arg), _ => FileBrowse.List(arg) });

    static async Task<string?> PrepareKeysAsync(string? focus)
    {
        if (!string.IsNullOrWhiteSpace(focus) && !await WindowFocus.BringToFrontAsync(focus)) return "app_not_found";
        if (WindowFocus.ForegroundBlocksInput()) return "elevated_target";
        return null;
    }

    async Task<string?> OpenAsync(Button button, OpenAction o)
    {
        var target = ConfigQuery.OpenTarget(o, settings.PcId);
        if (target == null) return "not_set_for_pc";
        try
        {
            switch (o.Kind)
            {
                case "url":
                    if (!Uri.TryCreate(target, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https")) return "failed";
                    Start(u.ToString());
                    return null;
                case "folder":
                    if (!Directory.Exists(target)) return "app_not_found";
                    Start(target);
                    return null;
                case "program":
                case "file":
                {
                    var key = target.Trim();
                    if (!settings.Allowed.Contains(key, StringComparer.OrdinalIgnoreCase))
                    {
                        // 대답이 없으면 60초 뒤 거절로 본다(그동안 다른 버튼이 멈추지 않게)
                        var ask = askAllow(button.Label, key);
                        if (await Task.WhenAny(ask, Task.Delay(60_000)) != ask || !ask.Result) return "not_allowed";
                        settings.Allowed.Add(key);
                        saveSettings();
                    }
                    var hasDir = key.Contains('\\') || key.Contains('/');
                    if (hasDir && !File.Exists(key)) return "app_not_found";
                    Start(key);
                    return null;
                }
                default:
                    return "failed";
            }
        }
        catch (Win32Exception) { return "app_not_found"; }
    }

    static void Start(string target) => Process.Start(new ProcessStartInfo(target) { UseShellExecute = true })?.Dispose();
}
