using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class BleTests
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    const long Now = 5_000_000;

    [Theory]
    [InlineData("", 19)]
    [InlineData("{\"t\":\"hello\"}", 19)]
    [InlineData("가나다라마바사아자차카타파하 abc 가나다라마바사아자차카타파하", 7)]
    public void Split_then_assemble_roundtrips(string text, int size)
    {
        var a = new BleAssembler();
        string? got = null;
        foreach (var c in BleFrame.Split(text, size))
        {
            Assert.True(c.Length <= size);
            Assert.Null(got);
            got = a.Push(c);
        }
        Assert.Equal(text, got);
    }

    [Fact]
    public void Too_long_message_is_dropped_and_assembler_recovers()
    {
        var a = new BleAssembler(max: 10);
        foreach (var c in BleFrame.Split(new string('x', 30), 8)) Assert.Null(a.Push(c));
        Assert.Equal("ok", a.Push(BleFrame.Split("ok", 8)[0]));
    }

    static string Auth(string pc, long ts, string secret) => new JsonObject
        { ["t"] = "auth", ["pc"] = pc, ["ts"] = ts, ["sig"] = Signer.Hello(secret, pc, ts) }.ToJsonString();

    static string T(string json) => (string)JsonNode.Parse(json)!["t"]!;

    static (BleLink link, List<string> sent) MakeLink()
    {
        var s = new Settings { PcId = "pc_x", PcSecret = Secret, PcName = "집 PC" };
        var c = new ConfigCache { Version = 1, Data = JsonNode.Parse("""{"schema":1,"profiles":[]}""") };
        var e = new Engine(s, c, () => { }, new NoExec(), () => Now);
        var sent = new List<string>();
        return (new BleLink(s, e, () => Now, m => { sent.Add(m); return Task.CompletedTask; }), sent);
    }

    sealed class NoExec : IExecutor
    {
        public Task<string?> ExecuteAsync(Button b, DeckAction a) => Task.FromResult<string?>(null);
    }

    [Fact]
    public async Task Link_needs_auth_then_passes_messages()
    {
        var (link, sent) = MakeLink();
        await link.OnMessageAsync("""{"t":"hello"}""");
        Assert.Empty(sent);
        await link.OnMessageAsync(Auth("pc_x", Now, Secret));
        await link.OnMessageAsync("""{"t":"hello"}""");
        Assert.Equal(["auth:ok", "pcs", "config"], sent.Select(T));
    }

    [Theory]
    [InlineData("pc_x", Now, "BAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8")]
    [InlineData("pc_x", Now - 400_000, Secret)]
    [InlineData("pc_y", Now, Secret)]
    public async Task Link_rejects_bad_auth(string pc, long ts, string secret)
    {
        var (link, sent) = MakeLink();
        await link.OnMessageAsync(Auth(pc, ts, secret));
        await link.OnMessageAsync("""{"t":"hello"}""");
        Assert.Equal(["auth:fail"], sent.Select(T));
        Assert.True(link.Closed);
    }
}
