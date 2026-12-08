using System.Text;
using System.Text.Json.Nodes;

namespace PhoneDeck.Core;

/// PC 창(WebView2) 전용 API. 인증은 LocalServer가 한다.
public sealed class LocalApi(Settings settings, Action saveSettings, PairingClient pairing,
    Func<bool> relayConnected, Action relayChanged, Func<List<LocalAddress>>? addresses = null, Func<bool>? usbGateway = null)
{
    /// PC 창의 "업데이트 확인" (트레이 앱이 채운다)
    public Action? CheckUpdate { get; set; }
    public string Version { get; set; } = "";
    /// 블루투스 상태 (off, unsupported, advertising, connected:N). 트레이 앱이 채운다
    public Func<string>? BleState { get; set; }

    readonly Func<List<LocalAddress>> addresses = addresses ?? NetAddresses.List;
    readonly Func<bool> usbGateway = usbGateway ?? NetAddresses.UsbHasGateway;

    public string StateJson()
    {
        var addrs = addresses();
        var p = pairing.Current;
        var warnings = new JsonArray();
        if (usbGateway()) warnings.Add("usb_internet");
        if (addrs.Count == 0) warnings.Add("no_network");
        return new JsonObject
        {
            ["pcId"] = settings.PcId,
            ["pcName"] = settings.PcName,
            ["pcSecret"] = settings.PcSecret, // PC 창이 127.0.0.1 직접 연결로 편집할 때 쓴다
            ["port"] = settings.Port,
            ["version"] = Version,
            ["relay"] = new JsonObject
            {
                ["url"] = settings.RelayUrl, ["paired"] = settings.UserId != null, ["connected"] = relayConnected(),
            },
            ["pairing"] = p == null ? null : new JsonObject
            {
                ["state"] = p.State, ["code"] = p.Code, ["pairId"] = p.PairId, ["expiresAt"] = p.ExpiresAt,
            },
            ["relayQr"] = p == null ? null : $"{settings.WebUrl}/#pair={p.PairId}",
            ["addresses"] = new JsonArray(addrs.Select(a => (JsonNode)new JsonObject
            {
                ["kind"] = a.Kind, ["ip"] = a.Ip, ["name"] = a.Name,
                ["qr"] = $"http://{a.Ip}:{settings.Port}/#direct={settings.PcId}.{settings.PcSecret}",
            }).ToArray()),
            ["ble"] = BleState?.Invoke() ?? "off",
            ["warnings"] = warnings,
        }.ToJsonString();
    }

    public async Task<(int status, string json)> HandleAsync(string method, string path, byte[] body)
    {
        try
        {
            switch (method, path)
            {
                case ("GET", "/api/local/state"):
                    return (200, StateJson());
                case ("POST", "/api/local/pair/start"):
                    await pairing.StartAsync();
                    return (200, StateJson());
                case ("POST", "/api/local/rename"):
                {
                    var name = (string?)JsonNode.Parse(Encoding.UTF8.GetString(body))?["name"];
                    name = name?.Trim();
                    if (string.IsNullOrEmpty(name) || name.Length > 60) return (400, """{"error":"bad_request"}""");
                    settings.PcName = name;
                    saveSettings();
                    return (200, StateJson());
                }
                case ("POST", "/api/local/update/check"):
                    CheckUpdate?.Invoke();
                    return (200, StateJson());
                case ("POST", "/api/local/relay/forget"):
                    settings.UserId = null;
                    settings.PcToken = null;
                    saveSettings();
                    relayChanged();
                    return (200, StateJson());
                default:
                    return (404, """{"error":"not_found"}""");
            }
        }
        catch (HttpRequestException) { return (502, """{"error":"relay_unreachable"}"""); }
        catch (System.Text.Json.JsonException) { return (400, """{"error":"bad_request"}"""); }
    }
}
