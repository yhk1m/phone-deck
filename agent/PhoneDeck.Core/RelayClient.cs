using System.Net;
using System.Net.WebSockets;
using System.Threading.Channels;

namespace PhoneDeck.Core;

/// 중계 WebSocket. 끊기면 1, 2, 4 ... 30초 간격으로 다시 붙는다.
public sealed class RelayClient : IDisposable
{
    readonly Settings settings;
    readonly Engine engine;
    readonly Action saveSettings;
    Channel<string> outbox = Channel.CreateUnbounded<string>();
    CancellationTokenSource? cts;

    public bool Connected { get; private set; }
    public event Action? StateChanged;

    public RelayClient(Settings settings, Engine engine, Action saveSettings)
    {
        this.settings = settings;
        this.engine = engine;
        this.saveSettings = saveSettings;
        engine.ToRelay += m => { if (Connected) outbox.Writer.TryWrite(m); };
    }

    public void Restart()
    {
        cts?.Cancel();
        cts = new CancellationTokenSource();
        _ = RunAsync(cts.Token);
    }

    string Url() =>
        settings.RelayUrl.Replace("https://", "wss://").Replace("http://", "ws://") +
        $"/ws?role=pc&user={Uri.EscapeDataString(settings.UserId!)}&pc={Uri.EscapeDataString(settings.PcId)}&token={Uri.EscapeDataString(settings.PcToken!)}";

    async Task RunAsync(CancellationToken ct)
    {
        var delay = 1;
        while (!ct.IsCancellationRequested && settings.UserId != null && settings.PcToken != null)
        {
            using var ws = new ClientWebSocket();
            ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(10);
            ws.Options.KeepAliveTimeout = TimeSpan.FromSeconds(10); // 중계 연결이 조용히 죽으면 알아채고 다시 붙는다
            ws.Options.CollectHttpResponseDetails = true;
            var removed = false;
            try
            {
                await ws.ConnectAsync(new Uri(Url()), ct);
                delay = 1;
                outbox = Channel.CreateUnbounded<string>();
                Connected = true;
                StateChanged?.Invoke();
                await engine.OnRelayConnectedAsync();

                using var loop = CancellationTokenSource.CreateLinkedTokenSource(ct);
                var sender = SendLoopAsync(ws, outbox.Reader, loop.Token);
                await foreach (var msg in WsRead.Messages(ws, ct)) await engine.OnRelayMessageAsync(msg);
                loop.Cancel();
                try { await sender; } catch { }
                removed = (int?)ws.CloseStatus == 4001;
            }
            catch (WebSocketException) when (ws.HttpStatusCode == HttpStatusCode.Unauthorized) { removed = true; }
            catch (Exception) when (!ct.IsCancellationRequested) { }
            catch (OperationCanceledException) { }
            finally
            {
                if (Connected)
                {
                    Connected = false;
                    engine.OnRelayDisconnected();
                    StateChanged?.Invoke();
                }
            }

            if (removed)
            {
                // 폰에서 이 PC를 지웠다
                settings.UserId = null;
                settings.PcToken = null;
                saveSettings();
                StateChanged?.Invoke();
                return;
            }
            try { await Task.Delay(TimeSpan.FromSeconds(delay), ct); } catch (OperationCanceledException) { return; }
            delay = Math.Min(delay * 2, 30);
        }
    }

    static async Task SendLoopAsync(ClientWebSocket ws, ChannelReader<string> reader, CancellationToken ct)
    {
        await foreach (var m in reader.ReadAllAsync(ct))
            await WsRead.SendAsync(ws, m, ct);
    }

    public void Dispose() => cts?.Cancel();
}
