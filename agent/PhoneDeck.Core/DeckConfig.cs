using System.Text.Json;
using System.Text.Json.Serialization;

namespace PhoneDeck.Core;

public sealed class DeckConfig
{
    public int Schema { get; set; } = 1;
    public bool AutoSwitch { get; set; } = true;
    public string? DefaultProfileId { get; set; }
    public List<Profile> Profiles { get; set; } = [];
}

public sealed class Profile
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Apps { get; set; } = [];
    public List<Page> Pages { get; set; } = [];
}

public sealed class Page
{
    public string Id { get; set; } = "";
    public List<Button?> Buttons { get; set; } = [];
}

public sealed class Button
{
    public string Id { get; set; } = "";
    public string Label { get; set; } = "";
    public string? Icon { get; set; }
    public string? Color { get; set; }
    public DeckAction? Action { get; set; }
    /// 길게 눌렀을 때 할 일 (없으면 길게 눌러도 아무 일 없음)
    public DeckAction? Hold { get; set; }
}

/// "type" 값으로 종류를 고른다. 모르는 종류(예: 나중에 넣을 obs)는 UnknownAction
public abstract class DeckAction
{
    /// 키를 보내기 전에 앞으로 가져올 프로그램 exe 이름 (hotkey, macro)
    public string? Focus { get; set; }
}

public sealed class HotkeyAction : DeckAction
{
    public string Keys { get; set; } = "";
}

public sealed class MacroStep
{
    public string K { get; set; } = "";
    public string? Keys { get; set; }
    public string? Text { get; set; }
    public int Ms { get; set; }
}

public sealed class MacroAction : DeckAction
{
    public List<MacroStep> Steps { get; set; } = [];
}

public sealed class OpenAction : DeckAction
{
    public string Kind { get; set; } = "";
    public Dictionary<string, string> Target { get; set; } = [];
}

public sealed class MediaAction : DeckAction
{
    public string Op { get; set; } = "";
}

public sealed class AppVolumeAction : DeckAction
{
    public string App { get; set; } = "";
    public int Delta { get; set; }
}

public sealed class FolderAction : DeckAction
{
    public string PageId { get; set; } = "";
}

public sealed class TimerAction : DeckAction
{
    public int Seconds { get; set; }
}

public sealed class ExcelAction : DeckAction
{
    public string Op { get; set; } = "";
}

public sealed class UnknownAction : DeckAction
{
    public string? Type { get; set; }
}

/// 읽기 전용 변환기. PC는 설정을 JsonNode로 저장하므로 쓰기는 필요 없다.
public sealed class DeckActionConverter : JsonConverter<DeckAction>
{
    public override DeckAction? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        using var doc = JsonDocument.ParseValue(ref reader);
        var el = doc.RootElement;
        if (el.ValueKind != JsonValueKind.Object) return null;
        var type = el.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String ? t.GetString() : null;
        var target = type switch
        {
            "hotkey" => typeof(HotkeyAction),
            "macro" => typeof(MacroAction),
            "open" => typeof(OpenAction),
            "media" => typeof(MediaAction),
            "appVolume" => typeof(AppVolumeAction),
            "folder" => typeof(FolderAction),
            "timer" => typeof(TimerAction),
            "excel" => typeof(ExcelAction),
            _ => typeof(UnknownAction),
        };
        return (DeckAction?)el.Deserialize(target, options);
    }

    public override void Write(Utf8JsonWriter writer, DeckAction value, JsonSerializerOptions options) =>
        throw new NotSupportedException();
}

public static class ConfigQuery
{
    public const string HoldSuffix = "#hold";

    public static Button? FindButton(DeckConfig c, string id) =>
        c.Profiles.SelectMany(p => p.Pages).SelectMany(pg => pg.Buttons).FirstOrDefault(b => b?.Id == id);

    /// 누른 버튼과 할 일. "버튼id#hold"는 그 버튼의 길게 누르기 할 일
    public static (Button? Button, DeckAction? Action) FindPress(DeckConfig c, string id)
    {
        if (id.EndsWith(HoldSuffix, StringComparison.Ordinal))
        {
            var hb = FindButton(c, id[..^HoldSuffix.Length]);
            return (hb, hb?.Hold);
        }
        var b = FindButton(c, id);
        return (b, b?.Action);
    }

    public static string? OpenTarget(OpenAction a, string pcId)
    {
        if (a.Target.TryGetValue(pcId, out var t) && !string.IsNullOrWhiteSpace(t)) return t;
        if (a.Target.TryGetValue("default", out var d) && !string.IsNullOrWhiteSpace(d)) return d;
        return null;
    }
}
