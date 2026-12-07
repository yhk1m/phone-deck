using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class StoreTests
{
    [Fact]
    public void Creates_identity_once()
    {
        var dir = TestUtil.TempDir();
        var a = new Store(dir).LoadSettings("MY-PC");
        Assert.Matches("^pc_[A-Za-z0-9_-]{12}$", a.PcId);
        Assert.Equal("MY-PC", a.PcName);
        Assert.Equal(8765, a.Port);
        var b = new Store(dir).LoadSettings("OTHER");
        Assert.Equal(a.PcId, b.PcId);
        Assert.Equal(a.PcSecret, b.PcSecret);
    }

    [Fact]
    public void Settings_round_trip_korean()
    {
        var dir = TestUtil.TempDir();
        var st = new Store(dir);
        var s = st.LoadSettings("PC");
        s.PcName = "교실 PC";
        s.Allowed.Add(@"C:\프로그램\a.exe");
        st.SaveSettings(s);
        var r = new Store(dir).LoadSettings("PC");
        Assert.Equal("교실 PC", r.PcName);
        Assert.Equal([@"C:\프로그램\a.exe"], r.Allowed);
    }

    [Fact]
    public void Config_round_trip_and_default()
    {
        var dir = TestUtil.TempDir();
        var st = new Store(dir);
        Assert.Equal(0, st.LoadConfig().Version);
        st.SaveConfig(new ConfigCache { Version = 3, Data = JsonNode.Parse("""{"a":"한글"}"""), Dirty = true });
        var c = new Store(dir).LoadConfig();
        Assert.Equal(3, c.Version);
        Assert.True(c.Dirty);
        Assert.Equal("한글", (string)c.Data!["a"]!);
    }

    [Fact]
    public void Save_config_keeps_previous_as_backup()
    {
        var dir = TestUtil.TempDir();
        var st = new Store(dir);
        st.SaveConfig(new ConfigCache { Version = 1, Data = JsonNode.Parse("""{"a":1}""") });
        st.SaveConfig(new ConfigCache { Version = 2, Data = JsonNode.Parse("""{"a":2}""") });
        Assert.Contains("\"version\": 1", File.ReadAllText(Path.Combine(dir, "config.bak.json")), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(2, st.LoadConfig().Version);
    }

    [Fact]
    public void Broken_config_file_gives_empty()
    {
        var dir = TestUtil.TempDir();
        File.WriteAllText(Path.Combine(dir, "config.json"), "{not json");
        Assert.Null(new Store(dir).LoadConfig().Data);
    }
}
