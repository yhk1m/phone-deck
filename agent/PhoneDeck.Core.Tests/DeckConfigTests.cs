using System.Text.Json;

namespace PhoneDeck.Core.Tests;

public class DeckConfigTests
{
    const string Sample = """
    {
      "schema": 1, "autoSwitch": true, "defaultProfileId": "p1",
      "profiles": [{
        "id": "p1", "name": "엑셀", "apps": ["EXCEL.EXE"],
        "pages": [{ "id": "pg1", "buttons": [
          null,
          { "id": "b1", "label": "필터", "action": { "keys": "Ctrl+Shift+L", "type": "hotkey", "focus": "EXCEL.EXE" } },
          { "id": "b2", "label": "메모장", "action": { "type": "open", "kind": "program", "target": { "default": "notepad.exe", "pc_home": "C:\\Tools\\np.exe" } } },
          { "id": "b3", "label": "OBS", "action": { "type": "obs", "op": "scene" } },
          { "id": "b4", "label": "인사", "action": { "type": "macro", "steps": [ { "k": "text", "text": "안녕" }, { "k": "wait", "ms": 100 }, { "k": "keys", "keys": "Enter" } ] } },
          { "id": "b5", "label": "음량", "action": { "type": "appVolume", "app": "chrome.exe", "delta": -10 } },
          { "id": "b6", "label": "음소거", "action": { "type": "media", "op": "mute" }, "hold": { "type": "media", "op": "next" } }
        ] }]
      }]
    }
    """;

    static DeckConfig Load() => JsonSerializer.Deserialize<DeckConfig>(Sample, Json.Options)!;

    [Fact]
    public void Hold_suffix_finds_hold_action()
    {
        var c = Load();
        var (b, a) = ConfigQuery.FindPress(c, "b6#hold");
        Assert.Equal("b6", b!.Id);
        Assert.Equal("next", Assert.IsType<MediaAction>(a).Op);
        Assert.Equal("mute", Assert.IsType<MediaAction>(ConfigQuery.FindPress(c, "b6").Action).Op);
        var (b1, none) = ConfigQuery.FindPress(c, "b1#hold");
        Assert.NotNull(b1);
        Assert.Null(none);
    }

    [Fact]
    public void Parses_action_types_even_when_type_is_not_first()
    {
        var c = Load();
        var h = Assert.IsType<HotkeyAction>(ConfigQuery.FindButton(c, "b1")!.Action);
        Assert.Equal("Ctrl+Shift+L", h.Keys);
        Assert.Equal("EXCEL.EXE", h.Focus);
        var m = Assert.IsType<MacroAction>(ConfigQuery.FindButton(c, "b4")!.Action);
        Assert.Equal(["text", "wait", "keys"], m.Steps.Select(s => s.K));
        Assert.Equal(-10, Assert.IsType<AppVolumeAction>(ConfigQuery.FindButton(c, "b5")!.Action).Delta);
        Assert.Equal("mute", Assert.IsType<MediaAction>(ConfigQuery.FindButton(c, "b6")!.Action).Op);
    }

    [Fact]
    public void Unknown_type_falls_back_to_base()
    {
        var a = ConfigQuery.FindButton(Load(), "b3")!.Action;
        Assert.Equal("obs", Assert.IsType<UnknownAction>(a).Type);
    }

    [Fact]
    public void Missing_button_is_null() => Assert.Null(ConfigQuery.FindButton(Load(), "zzz"));

    [Fact]
    public void Open_target_per_pc_then_default()
    {
        var o = Assert.IsType<OpenAction>(ConfigQuery.FindButton(Load(), "b2")!.Action);
        Assert.Equal(@"C:\Tools\np.exe", ConfigQuery.OpenTarget(o, "pc_home"));
        Assert.Equal("notepad.exe", ConfigQuery.OpenTarget(o, "pc_other"));
        Assert.Null(ConfigQuery.OpenTarget(new OpenAction { Kind = "program" }, "pc_home"));
    }
}
