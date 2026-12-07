using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

public class LocalServerTests : IDisposable
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    readonly Settings settings = new() { PcId = "pc_srv", PcSecret = Secret, PcName = "서버 PC", Port = 0 };
    readonly LocalServer server;
    readonly Engine engine;
    readonly List<string> ran = [];
    readonly HttpClient http = new();

    sealed class Exec(List<string> ran) : IExecutor
    {
        public Task<string?> ExecuteAsync(Button b, DeckAction a) { ran.Add(b.Id); return Task.FromResult<string?>(null); }
    }

    public LocalServerTests()
    {
        var cache = new ConfigCache
        {
            Data = JsonNode.Parse("""{"profiles":[{"id":"p","pages":[{"id":"g","buttons":[{"id":"b1","label":"x","action":{"type":"media","op":"mute"}}]}]}]}"""),
        };
        engine = new Engine(settings, cache, () => { }, new Exec(ran), () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        var pairing = new PairingClient(settings, () => { }, () => { });
        var api = new LocalApi(settings, () => { }, pairing, () => false, () => { }, () => [new LocalAddress("wifi", "192.168.0.5", "Wi-Fi")], () => false);
        var files = new Dictionary<string, byte[]> { ["/index.html"] = Encoding.UTF8.GetBytes("<p>폰</p>") };
        server = new LocalServer(IPAddress.Loopback, 0, settings, engine, api,
            p => files.TryGetValue(p, out var b) ? b : null, () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        server.Start();
    }

    public void Dispose() => server.Dispose();

    string Base => $"http://127.0.0.1:{server.Port}";

    [Fact]
    public async Task Serves_index_and_404()
    {
        var r = await http.GetAsync(Base + "/");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("<p>폰</p>", await r.Content.ReadAsStringAsync());
        Assert.Equal("text/html; charset=utf-8", r.Content.Headers.ContentType!.ToString());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync(Base + "/nope.js")).StatusCode);
    }

    [Fact]
    public async Task Local_api_needs_token()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await http.GetAsync(Base + "/api/local/state")).StatusCode);
        var req = new HttpRequestMessage(HttpMethod.Get, Base + "/api/local/state");
        req.Headers.Add("X-Local-Token", server.LocalToken);
        var r = await http.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var s = JsonNode.Parse(await r.Content.ReadAsStringAsync())!;
        Assert.Equal("서버 PC", (string)s["pcName"]!);
        Assert.Equal($"http://192.168.0.5:{settings.Port}/#direct=pc_srv.{Secret}", (string)s["addresses"]![0]!["qr"]!);
    }

    [Fact]
    public async Task Rename_through_api()
    {
        var req = new HttpRequestMessage(HttpMethod.Post, Base + "/api/local/rename")
        {
            Content = new StringContent("""{"name":"교실 PC"}""", Encoding.UTF8, "application/json"),
        };
        req.Headers.Add("X-Local-Token", server.LocalToken);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(req)).StatusCode);
        Assert.Equal("교실 PC", settings.PcName);
    }

    async Task<ClientWebSocket> Connect(string sig, long ts)
    {
        var ws = new ClientWebSocket();
        ws.Options.CollectHttpResponseDetails = true;
        await ws.ConnectAsync(new Uri($"ws://127.0.0.1:{server.Port}/ws?role=phone&pc=pc_srv&ts={ts}&sig={Uri.EscapeDataString(sig)}"), default);
        return ws;
    }

    static async Task<JsonObject> Next(ClientWebSocket ws, string t)
    {
        using var cts = new CancellationTokenSource(3000);
        await foreach (var m in WsRead.Messages(ws, cts.Token))
        {
            var o = JsonNode.Parse(m)!.AsObject();
            if ((string)o["t"]! == t) return o;
        }
        throw new TimeoutException(t);
    }

    [Fact]
    public async Task Ws_rejects_bad_sig()
    {
        var ws = new ClientWebSocket();
        ws.Options.CollectHttpResponseDetails = true;
        await Assert.ThrowsAsync<WebSocketException>(() =>
            ws.ConnectAsync(new Uri($"ws://127.0.0.1:{server.Port}/ws?role=phone&pc=pc_srv&ts=1&sig=bad"), default));
        Assert.Equal(HttpStatusCode.Unauthorized, ws.HttpStatusCode);
    }

    [Fact]
    public async Task Ws_hello_press_and_broadcast()
    {
        var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        using var a = await Connect(Signer.Hello(Secret, "pc_srv", ts), ts);
        using var b = await Connect(Signer.Hello(Secret, "pc_srv", ts), ts);

        await WsRead.SendAsync(a, """{"t":"hello"}""");
        Assert.Equal("서버 PC", (string)(await Next(a, "pcs"))["list"]![0]!["name"]!);

        var pts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        await WsRead.SendAsync(a, new JsonObject
        {
            ["t"] = "press", ["pcId"] = "pc_srv", ["seq"] = 1, ["ts"] = pts, ["buttonId"] = "b1",
            ["sig"] = Signer.Press(Secret, "pc_srv", 1, pts, "b1"),
        }.ToJsonString());
        Assert.True((bool)(await Next(a, "result"))["ok"]!);
        Assert.Equal(["b1"], ran);

        engine.OnAppChanged("EXCEL.exe");
        Assert.Equal("EXCEL.exe", (string)(await Next(b, "app"))["app"]!);
    }
}
