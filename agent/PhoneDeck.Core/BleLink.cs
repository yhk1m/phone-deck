// © 2026 김용현
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

/// 블루투스로 붙은 폰 하나. 첫 메시지로 서명 확인(auth)을 통과해야 그 뒤 메시지를 엔진에 넘긴다.
/// 와이파이 직접 연결(LocalServer)의 쿼리 확인과 같은 규칙이다.
public sealed class BleLink(Settings settings, Engine engine, Func<long> now, Func<string, Task> send)
{
    public bool Authed { get; private set; }
    public bool Closed { get; private set; }

    public async Task OnMessageAsync(string json)
    {
        if (Closed) return;
        if (!Authed)
        {
            JsonObject? m = null;
            try { m = JsonNode.Parse(json) as JsonObject; } catch (JsonException) { }
            if (m == null || m["t"] is not JsonValue tv || !tv.TryGetValue<string>(out var t) || t != "auth") return;
            var ts = m["ts"] is JsonValue v && v.TryGetValue<long>(out var l) ? l : 0;
            var pc = m["pc"] is JsonValue pv && pv.TryGetValue<string>(out var p) ? p : null;
            var sig = m["sig"] is JsonValue sv && sv.TryGetValue<string>(out var s) ? s : "";
            var ok = pc == settings.PcId
                     && Signer.Equal(Signer.Hello(settings.PcSecret, settings.PcId, ts), sig)
                     && Math.Abs(now() - ts) <= 300_000;
            if (!ok) { Closed = true; await send("""{"t":"auth:fail"}"""); return; }
            Authed = true;
            await send("""{"t":"auth:ok"}""");
            return;
        }
        foreach (var r in await engine.OnDirectMessageAsync(json)) await send(r);
    }
}
