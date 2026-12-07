namespace PhoneDeck.Core;

public sealed record Press(string PcId, long Seq, long Ts, string ButtonId, string Sig);

/// 서명, 시각(±30초), 60초 안 같은 서명 거부
public sealed class PressGuard(Func<long> nowMs, long windowMs = 30_000)
{
    readonly Dictionary<string, long> seen = new();
    readonly object gate = new();

    public string? Check(string secret, Press p)
    {
        var expect = Signer.Press(secret, p.PcId, p.Seq, p.Ts, p.ButtonId);
        if (!Signer.Equal(expect, p.Sig)) return "bad_sig";
        var now = nowMs();
        if (Math.Abs(now - p.Ts) > windowMs) return "expired";
        lock (gate)
        {
            foreach (var k in seen.Where(kv => kv.Value < now - 2 * windowMs).Select(kv => kv.Key).ToList())
                seen.Remove(k);
            if (seen.ContainsKey(p.Sig)) return "replay";
            seen[p.Sig] = now;
        }
        return null;
    }
}
