using System.Net.Http.Json;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

public sealed class PairingState
{
    public string State { get; set; } = "waiting"; // waiting | done | expired | error
    public string Code { get; set; } = "";
    public string PairId { get; set; } = "";
    public long ExpiresAt { get; set; }
}

/// 중계 짝짓기: start 후 2초마다 status
public sealed class PairingClient(Settings settings, Action saveSettings, Action onPaired, HttpClient? http = null)
{
    readonly HttpClient http = http ?? new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
    CancellationTokenSource? cts;
    public PairingState? Current { get; private set; }

    public async Task StartAsync()
    {
        cts?.Cancel();
        cts = new CancellationTokenSource();
        var res = await http.PostAsJsonAsync($"{settings.RelayUrl}/api/pair/start",
            new { pcName = settings.PcName, pcSecret = settings.PcSecret, pcId = settings.PcId });
        res.EnsureSuccessStatusCode();
        var b = (await res.Content.ReadFromJsonAsync<JsonObject>())!;
        Current = new PairingState
        {
            Code = (string)b["code"]!, PairId = (string)b["pairId"]!, ExpiresAt = (long)b["expiresAt"]!,
        };
        _ = PollAsync(Current, cts.Token);
    }

    async Task PollAsync(PairingState p, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(2000, ct); } catch (OperationCanceledException) { return; }
            try
            {
                var b = await http.GetFromJsonAsync<JsonObject>(
                    $"{settings.RelayUrl}/api/pair/status?pairId={Uri.EscapeDataString(p.PairId)}", ct);
                var state = (string?)b?["state"];
                if (state == "done")
                {
                    settings.UserId = (string)b!["userId"]!;
                    settings.PcToken = (string)b["pcToken"]!;
                    saveSettings();
                    p.State = "done";
                    onPaired();
                    return;
                }
                if (state == "expired") { p.State = "expired"; return; }
            }
            catch (OperationCanceledException) { return; }
            catch (Exception) { /* 네트워크 오류는 다음 차례에 다시 */ }
        }
    }
}
