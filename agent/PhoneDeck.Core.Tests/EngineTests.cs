using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class EngineTests
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    long now = 5_000_000;

    sealed class FakeExec : IExecutor
    {
        public List<string> Ran = [];
        public string? Reply;
        public Task<string?> ExecuteAsync(Button b, DeckAction a) { Ran.Add(b.Id); return Task.FromResult(Reply); }
    }

    static readonly JsonNode SampleConfig = JsonNode.Parse("""
      {"schema":1,"profiles":[{"id":"p","name":"기본","apps":[],"pages":[{"id":"g","buttons":[
        {"id":"b1","label":"복사","action":{"type":"hotkey","keys":"Ctrl+C"}}]}]}]}
      """)!;

    (Engine e, FakeExec x, Settings s, ConfigCache c, List<string> relay, List<string> direct, int[] saves) Make(bool withConfig = true)
    {
        var s = new Settings { PcId = "pc_x", PcSecret = Secret, PcName = "집 PC" };
        var c = new ConfigCache { Version = 4, Data = withConfig ? SampleConfig.DeepClone() : null };
        var x = new FakeExec();
        var saves = new int[1];
        var e = new Engine(s, c, () => saves[0]++, x, () => now);
        var relay = new List<string>();
        var direct = new List<string>();
        e.ToRelay += relay.Add;
        e.ToDirect += direct.Add;
        return (e, x, s, c, relay, direct, saves);
    }

    string PressJson(long seq, string button = "b1", long? ts = null, string pcId = "pc_x")
    {
        var t = ts ?? now;
        return new JsonObject
        {
            ["t"] = "press", ["pcId"] = pcId, ["seq"] = seq, ["ts"] = t, ["buttonId"] = button,
            ["sig"] = Signer.Press(Secret, pcId, seq, t, button),
        }.ToJsonString();
    }

    static JsonObject J(string s) => JsonNode.Parse(s)!.AsObject();

    [Fact]
    public async Task Relay_press_runs_and_replies_result()
    {
        var (e, x, _, _, relay, _, _) = Make();
        await e.OnRelayMessageAsync(PressJson(7));
        Assert.Equal(["b1"], x.Ran);
        Assert.Equal("""{"t":"result","pcId":"pc_x","seq":7,"ok":true}""", relay.Single());
    }

    [Fact]
    public async Task Executor_reason_is_passed_back()
    {
        var (e, x, _, _, _, _, _) = Make();
        x.Reply = "app_not_found";
        var replies = (await e.OnDirectMessageAsync(PressJson(1))).ToList();
        Assert.Equal("app_not_found", (string)J(replies.Single())["reason"]!);
        Assert.False((bool)J(replies.Single())["ok"]!);
    }

    [Theory]
    [InlineData("nope", "unknown_button")]
    public async Task Unknown_button(string button, string reason)
    {
        var (e, x, _, _, _, _, _) = Make();
        var r = J((await e.OnDirectMessageAsync(PressJson(1, button))).Single());
        Assert.Equal(reason, (string)r["reason"]!);
        Assert.Empty(x.Ran);
    }

    [Fact]
    public async Task Bad_sig_wrong_pc_and_replay()
    {
        var (e, x, _, _, _, _, _) = Make();
        var bad = J(PressJson(1));
        bad["sig"] = "x";
        Assert.Equal("bad_sig", (string)J((await e.OnDirectMessageAsync(bad.ToJsonString())).Single())["reason"]!);
        Assert.Equal("bad_sig", (string)J((await e.OnDirectMessageAsync(PressJson(1, pcId: "pc_other"))).Single())["reason"]!);
        var ok = PressJson(2);
        await e.OnDirectMessageAsync(ok);
        Assert.Equal("replay", (string)J((await e.OnDirectMessageAsync(ok)).Single())["reason"]!);
        Assert.Single(x.Ran);
    }

    [Fact]
    public async Task Direct_hello_returns_pcs_and_config()
    {
        var (e, _, _, _, _, _, _) = Make();
        var r = (await e.OnDirectMessageAsync("""{"t":"hello"}""")).Select(J).ToList();
        Assert.Equal("pcs", (string)r[0]["t"]!);
        Assert.Equal("집 PC", (string)r[0]["list"]![0]!["name"]!);
        Assert.True((bool)r[0]["list"]![0]!["online"]!);
        Assert.Equal("config", (string)r[1]["t"]!);
        Assert.Equal(4, (long)r[1]["version"]!);
    }

    string ConfigPut(string dataJson, long? ts = null)
    {
        var t = ts ?? now;
        return new JsonObject { ["t"] = "config:put", ["dataJson"] = dataJson, ["ts"] = t, ["sig"] = Signer.Config(Secret, "pc_x", t, dataJson) }.ToJsonString();
    }

    [Fact]
    public async Task Direct_config_put_offline_saves_dirty_and_broadcasts()
    {
        var (e, _, _, c, relay, direct, saves) = Make();
        await e.OnDirectMessageAsync(ConfigPut("""{"schema":1,"profiles":[]}"""));
        Assert.Equal(5, c.Version);
        Assert.True(c.Dirty);
        Assert.Equal(1, saves[0]);
        Assert.Equal("config", (string)J(direct.Single())["t"]!);
        Assert.Empty(relay);
    }

    [Fact]
    public async Task Direct_config_put_bad_sig_ignored()
    {
        var (e, _, _, c, _, direct, _) = Make();
        var m = J(ConfigPut("{}"));
        m["dataJson"] = """{"evil":1}""";
        await e.OnDirectMessageAsync(m.ToJsonString());
        Assert.Equal(4, c.Version);
        Assert.Empty(direct);
    }

    [Fact]
    public async Task Direct_config_put_online_also_goes_to_relay()
    {
        var (e, _, _, _, relay, _, _) = Make();
        await e.OnRelayConnectedAsync();
        relay.Clear();
        await e.OnDirectMessageAsync(ConfigPut("""{"x":1}"""));
        Assert.Equal("""{"t":"config:put","data":{"x":1}}""", relay.Single());
    }

    [Fact]
    public async Task Relay_config_clears_dirty_and_broadcasts()
    {
        var (e, _, _, c, _, direct, _) = Make();
        c.Dirty = true;
        await e.OnRelayMessageAsync("""{"t":"config","version":9,"data":{"schema":1,"profiles":[]}}""");
        Assert.Equal(9, c.Version);
        Assert.False(c.Dirty);
        Assert.Equal(9, (long)J(direct.Single())["version"]!);
    }

    [Fact]
    public async Task Relay_connect_pushes_dirty_before_hello_and_sends_app()
    {
        var (e, _, _, c, relay, _, _) = Make();
        c.Dirty = true;
        e.OnAppChanged("EXCEL.exe");
        await e.OnRelayConnectedAsync();
        Assert.Equal(["config:put", "hello", "app"], relay.Select(r => (string)J(r)["t"]!));
    }

    [Fact]
    public async Task Relay_connect_pushes_local_config_even_when_clean()
    {
        // PC 파일이 기준: 중계에 있던 옛 설정이 PC 설정을 덮지 않게 연결하자마자 올린다
        var (e, _, _, c, relay, _, _) = Make();
        c.Dirty = false;
        await e.OnRelayConnectedAsync();
        Assert.Equal(["config:put", "hello"], relay.Select(r => (string)J(r)["t"]!));
    }

    [Fact]
    public async Task Relay_connect_without_local_config_takes_relay_copy()
    {
        var (e, _, _, _, relay, _, _) = Make(withConfig: false);
        await e.OnRelayConnectedAsync();
        Assert.Equal(["hello"], relay.Select(r => (string)J(r)["t"]!));
    }

    [Fact]
    public async Task App_change_goes_to_direct_and_relay_once()
    {
        var (e, _, _, _, relay, direct, _) = Make();
        await e.OnRelayConnectedAsync();
        relay.Clear();
        e.OnAppChanged("EXCEL.exe");
        e.OnAppChanged("EXCEL.exe");
        Assert.Equal("""{"t":"app","app":"EXCEL.exe"}""", relay.Single());
        Assert.Equal("""{"t":"app","pcId":"pc_x","app":"EXCEL.exe"}""", direct.Single());
    }

    [Fact]
    public async Task Garbage_is_ignored()
    {
        var (e, _, _, _, relay, _, _) = Make();
        await e.OnRelayMessageAsync("not json");
        await e.OnRelayMessageAsync("[1,2]");
        var r = await e.OnDirectMessageAsync("""{"t":"press"}""");
        Assert.Equal("bad_sig", (string)J(r.Single())["reason"]!);
        Assert.Empty(relay);
    }

    [Fact]
    public async Task Direct_hello_with_same_hash_skips_config()
    {
        var (e, _, _, _, _, _, _) = Make();
        var full = J((await e.OnDirectMessageAsync("""{"t":"hello"}"""))[1]);
        var hash = (string)full["hash"]!;
        Assert.Equal(16, hash.Length);
        var again = await e.OnDirectMessageAsync(new JsonObject { ["t"] = "hello", ["have"] = hash }.ToJsonString());
        Assert.Equal("config:same", (string)J(again[1])["t"]!);
        var other = await e.OnDirectMessageAsync("""{"t":"hello","have":"0000000000000000"}""");
        Assert.Equal("config", (string)J(other[1])["t"]!);
    }
}
