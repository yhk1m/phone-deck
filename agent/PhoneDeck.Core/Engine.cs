using System.Text.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public interface IExecutor
{
    /// 성공이면 null, 실패면 PROTOCOL.md의 reason 값
    Task<string?> ExecuteAsync(Button button, DeckAction action);

    /// kind "list": 폴더 목록 (arg는 경로나 @desktop, @start, @docs, @downloads), kind "icon": 파일 아이콘 PNG data URL
    Task<JsonObject> BrowseAsync(string kind, string arg) => Task.FromResult(new JsonObject { ["error"] = "unsupported" });
}

public sealed class Engine
{
    readonly Settings settings;
    readonly ConfigCache cache;
    readonly Action saveCache;
    readonly IExecutor exec;
    readonly Func<long> now;
    readonly PressGuard guard;
    readonly SemaphoreSlim gate = new(1, 1);
    DeckConfig? parsed;

    public event Action<string>? ToRelay;
    public event Action<string>? ToDirect;
    public string CurrentApp { get; private set; } = "";
    public bool RelayConnected { get; private set; }

    public Engine(Settings settings, ConfigCache cache, Action saveCache, IExecutor exec, Func<long> nowMs)
    {
        this.settings = settings;
        this.cache = cache;
        this.saveCache = saveCache;
        this.exec = exec;
        now = nowMs;
        guard = new PressGuard(nowMs);
        Reparse();
    }

    void Reparse()
    {
        parsed = null;
        if (cache.Data is JsonObject)
        {
            try { parsed = cache.Data.Deserialize<DeckConfig>(Json.Options); }
            catch (JsonException) { }
        }
    }

    static JsonObject? Parse(string json)
    {
        try { return JsonNode.Parse(json) as JsonObject; }
        catch (JsonException) { return null; }
    }

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    static long Num(JsonNode? n)
    {
        if (n is not JsonValue v) return 0;
        if (v.TryGetValue<long>(out var l)) return l;
        if (v.TryGetValue<double>(out var d)) return (long)d;
        return 0;
    }

    /// 설정 내용의 짧은 지문: 폰이 같은 설정을 갖고 있으면 다시 보내지 않는다(블루투스는 느리다)
    public string ConfigHash() => cache.Data == null ? "" :
        Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(cache.Data.ToJsonString())))[..16];

    public string ConfigMsg() => new JsonObject
    {
        ["t"] = "config", ["version"] = cache.Version, ["hash"] = ConfigHash(), ["data"] = cache.Data?.DeepClone(),
    }.ToJsonString();

    string PcsMsg() => new JsonObject
    {
        ["t"] = "pcs",
        ["list"] = new JsonArray(new JsonObject
        {
            ["pcId"] = settings.PcId, ["name"] = settings.PcName, ["online"] = true, ["app"] = CurrentApp,
        }),
    }.ToJsonString();

    // ---- 중계 ----

    public async Task OnRelayConnectedAsync()
    {
        await gate.WaitAsync();
        try
        {
            RelayConnected = true;
            // 설정의 기준은 이 PC의 config.json: 중계에는 사본만 둔다
            if (cache.Data != null)
                ToRelay?.Invoke(new JsonObject { ["t"] = "config:put", ["data"] = cache.Data.DeepClone() }.ToJsonString());
            ToRelay?.Invoke("""{"t":"hello"}""");
            if (CurrentApp != "")
                ToRelay?.Invoke(new JsonObject { ["t"] = "app", ["app"] = CurrentApp }.ToJsonString());
        }
        finally { gate.Release(); }
    }

    public void OnRelayDisconnected() => RelayConnected = false;

    public async Task OnRelayMessageAsync(string json)
    {
        var m = Parse(json);
        if (m == null) return;
        switch (Str(m["t"]))
        {
            case "press":
                ToRelay?.Invoke(await HandlePressAsync(m));
                break;
            case "browse":
                if (await HandleBrowseAsync(m) is { } list) ToRelay?.Invoke(list);
                break;
            case "config":
                await gate.WaitAsync();
                try
                {
                    cache.Version = Num(m["version"]);
                    cache.Data = m["data"]?.DeepClone();
                    cache.Dirty = false;
                    saveCache();
                    Reparse();
                }
                finally { gate.Release(); }
                ToDirect?.Invoke(ConfigMsg());
                break;
        }
    }

    // ---- 직접 연결 ----

    /// 보낸 폰에게만 돌려줄 메시지들
    public async Task<IReadOnlyList<string>> OnDirectMessageAsync(string json)
    {
        var m = Parse(json);
        if (m == null) return [];
        switch (Str(m["t"]))
        {
            case "hello":
                var have = Str(m["have"]);
                return [PcsMsg(), have != null && cache.Data != null && have == ConfigHash()
                    ? new JsonObject { ["t"] = "config:same", ["hash"] = have }.ToJsonString() : ConfigMsg()];
            case "press": return [await HandlePressAsync(m)];
            case "browse": return await HandleBrowseAsync(m) is { } list ? [list] : [];
            case "config:put": await HandleDirectConfigAsync(m); return [];
            default: return [];
        }
    }

    async Task HandleDirectConfigAsync(JsonObject m)
    {
        var dataJson = Str(m["dataJson"]);
        var ts = Num(m["ts"]);
        var sig = Str(m["sig"]) ?? "";
        if (dataJson == null || dataJson.Length > MaxConfig) return;
        if (!Signer.Equal(Signer.Config(settings.PcSecret, settings.PcId, ts, dataJson), sig)) return;
        if (Math.Abs(now() - ts) > 300_000) return;
        JsonNode? data;
        try { data = JsonNode.Parse(dataJson); }
        catch (JsonException) { return; }
        if (data is not JsonObject) return;

        await gate.WaitAsync();
        try
        {
            cache.Version += 1;
            cache.Data = data;
            cache.Dirty = true;
            saveCache();
            Reparse();
            if (RelayConnected)
                ToRelay?.Invoke(new JsonObject { ["t"] = "config:put", ["data"] = data.DeepClone() }.ToJsonString());
        }
        finally { gate.Release(); }
        ToDirect?.Invoke(ConfigMsg());
    }

    // ---- 공통 ----

    /// 설정 JSON 최대 길이. 버튼 이미지 아이콘(작은 data URL)이 들어가서 넉넉히 잡는다
    public const int MaxConfig = 900_000;

    async Task<string?> HandleBrowseAsync(JsonObject m)
    {
        var kind = Str(m["kind"]) ?? "";
        var arg = Str(m["arg"]) ?? "";
        var ts = Num(m["ts"]);
        if (Str(m["pcId"]) != settings.PcId || (kind is not ("list" or "icon" or "search" or "favicon")) || arg.Length > 1000) return null;
        if (!Signer.Equal(Signer.Browse(settings.PcSecret, settings.PcId, ts, kind, arg), Str(m["sig"]) ?? "")) return null;
        if (Math.Abs(now() - ts) > 60_000) return null;
        JsonObject r;
        try { r = await exec.BrowseAsync(kind, arg); }
        catch (Exception) { r = new JsonObject { ["error"] = "failed" }; }
        r["t"] = "browse:result";
        r["pcId"] = settings.PcId;
        r["rid"] = Str(m["rid"]) ?? "";
        r["kind"] = kind;
        return r.ToJsonString();
    }

    async Task<string> HandlePressAsync(JsonObject m)
    {
        var seq = Num(m["seq"]);
        string Result(bool ok, string? reason)
        {
            var o = new JsonObject { ["t"] = "result", ["pcId"] = settings.PcId, ["seq"] = seq, ["ok"] = ok };
            if (reason != null) o["reason"] = reason;
            return o.ToJsonString();
        }

        var p = new Press(Str(m["pcId"]) ?? "", seq, Num(m["ts"]), Str(m["buttonId"]) ?? "", Str(m["sig"]) ?? "");
        if (p.PcId != settings.PcId) return Result(false, "bad_sig");
        var bad = guard.Check(settings.PcSecret, p);
        if (bad != null) return Result(false, bad);

        var (button, action) = parsed == null ? (null, null) : ConfigQuery.FindPress(parsed, p.ButtonId);
        if (button == null || action == null) return Result(false, "unknown_button");

        await gate.WaitAsync();
        try
        {
            var reason = await exec.ExecuteAsync(button, action);
            return Result(reason == null, reason);
        }
        catch (Exception) { return Result(false, "failed"); }
        finally { gate.Release(); }
    }

    public void OnAppChanged(string app)
    {
        if (app == CurrentApp) return;
        CurrentApp = app;
        if (RelayConnected) ToRelay?.Invoke(new JsonObject { ["t"] = "app", ["app"] = app }.ToJsonString());
        ToDirect?.Invoke(new JsonObject { ["t"] = "app", ["pcId"] = settings.PcId, ["app"] = app }.ToJsonString());
    }
}
