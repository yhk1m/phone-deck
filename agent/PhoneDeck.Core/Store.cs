using System.Text.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public sealed class Settings
{
    public string PcId { get; set; } = "";
    public string PcSecret { get; set; } = "";
    public string PcName { get; set; } = "";
    public string RelayUrl { get; set; } = "https://phone-deck-relay.phone-deck-relay.workers.dev";
    public string WebUrl { get; set; } = "https://deck.bgnl.kr"; // Cloudflare Pages phone-deck, 가비아 CNAME
    public string? UserId { get; set; }
    public string? PcToken { get; set; }
    public int Port { get; set; } = 8765;
    public List<string> Allowed { get; set; } = [];
}

public sealed class ConfigCache
{
    public long Version { get; set; }
    public JsonNode? Data { get; set; }
    public bool Dirty { get; set; }
}

/// %APPDATA%\PhoneDeck 아래 settings.json, config.json
public sealed class Store
{
    readonly string dir;
    readonly object gate = new();

    public Store(string dir)
    {
        this.dir = dir;
        Directory.CreateDirectory(dir);
    }

    public Settings LoadSettings(string machineName)
    {
        var s = Read<Settings>("settings.json");
        if (s == null || s.PcId == "" || s.PcSecret == "")
        {
            s = new Settings { PcId = "pc_" + Signer.NewId(9), PcSecret = Signer.NewSecret(), PcName = machineName };
            SaveSettings(s);
        }
        return s;
    }

    public void SaveSettings(Settings s) => Write("settings.json", s);

    public ConfigCache LoadConfig() => Read<ConfigCache>("config.json") ?? new ConfigCache();

    /// 덮기 전 설정은 config.bak.json으로 하나 남긴다
    public void SaveConfig(ConfigCache c)
    {
        lock (gate)
        {
            var p = Path.Combine(dir, "config.json");
            if (File.Exists(p)) File.Copy(p, Path.Combine(dir, "config.bak.json"), true);
        }
        Write("config.json", c);
    }

    T? Read<T>(string name) where T : class
    {
        var p = Path.Combine(dir, name);
        if (!File.Exists(p)) return null;
        try { return JsonSerializer.Deserialize<T>(File.ReadAllText(p), Json.Options); }
        catch (JsonException) { return null; }
    }

    void Write<T>(string name, T value)
    {
        lock (gate)
        {
            var p = Path.Combine(dir, name);
            var tmp = p + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(value, Json.Indented));
            File.Move(tmp, p, true);
        }
    }
}
