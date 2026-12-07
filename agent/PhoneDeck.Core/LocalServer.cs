using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;

namespace PhoneDeck.Core;

/// 작은 HTTP 서버: web/ 파일, 직접 연결 /ws, PC 창용 /api/local/*
public sealed class LocalServer : IDisposable
{
    readonly TcpListener listener;
    readonly Settings settings;
    readonly Engine engine;
    readonly LocalApi api;
    readonly Func<string, byte[]?> files;
    readonly Func<long> now;
    readonly ConcurrentDictionary<WebSocket, SemaphoreSlim> phones = new();

    public string LocalToken { get; } = Signer.NewId(24);
    public int Port => ((IPEndPoint)listener.LocalEndpoint).Port;
    public int DirectCount => phones.Count;

    public LocalServer(IPAddress bind, int port, Settings settings, Engine engine, LocalApi api, Func<string, byte[]?> files, Func<long> now)
    {
        listener = new TcpListener(bind, port);
        this.settings = settings;
        this.engine = engine;
        this.api = api;
        this.files = files;
        this.now = now;
        engine.ToDirect += Broadcast;
    }

    public void Start()
    {
        listener.Start();
        if (settings.Port == 0) settings.Port = Port;
        _ = AcceptLoop();
    }

    async Task AcceptLoop()
    {
        while (true)
        {
            TcpClient c;
            try { c = await listener.AcceptTcpClientAsync(); }
            catch (Exception) { return; }
            _ = Task.Run(() => HandleAsync(c));
        }
    }

    async Task HandleAsync(TcpClient client)
    {
        using var _ = client;
        var stream = client.GetStream();
        try
        {
            var req = await MiniHttp.ReadHeadAsync(stream);
            if (req == null) return;
            var remote = (IPEndPoint)client.Client.RemoteEndPoint!;

            if (req.Path == "/ws")
            {
                await HandleWsAsync(stream, req);
                return;
            }
            if (req.Path.StartsWith("/api/local/"))
            {
                if (!IPAddress.IsLoopback(remote.Address) || req.Header("x-local-token") is not { } tok || !Signer.Equal(tok, LocalToken))
                {
                    await MiniHttp.WriteAsync(stream, 403, "text/plain", "forbidden"u8.ToArray());
                    return;
                }
                var body = await MiniHttp.ReadBodyAsync(stream, req);
                var (status, json) = await api.HandleAsync(req.Method, req.Path, body);
                await MiniHttp.WriteAsync(stream, status, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
                return;
            }
            if (req.Method != "GET")
            {
                await MiniHttp.WriteAsync(stream, 405, "text/plain", "method not allowed"u8.ToArray());
                return;
            }
            var path = req.Path == "/" ? "/index.html" : req.Path;
            var file = files(path);
            if (file == null) await MiniHttp.WriteAsync(stream, 404, "text/plain", "not found"u8.ToArray());
            else await MiniHttp.WriteAsync(stream, 200, MiniHttp.ContentType(path), file);
        }
        catch (Exception) { /* 연결 하나의 오류는 무시 */ }
    }

    async Task HandleWsAsync(NetworkStream stream, HttpHead req)
    {
        var key = req.Header("sec-websocket-key");
        _ = long.TryParse(req.Query("ts"), out var ts);
        var ok = key != null && req.Query("role") == "phone" && req.Query("pc") == settings.PcId
                 && Signer.Equal(Signer.Hello(settings.PcSecret, settings.PcId, ts), req.Query("sig") ?? "")
                 && Math.Abs(now() - ts) <= 300_000;
        if (!ok)
        {
            await MiniHttp.WriteAsync(stream, 401, "text/plain", "unauthorized"u8.ToArray());
            return;
        }
        var resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                   $"Sec-WebSocket-Accept: {MiniHttp.AcceptKey(key!)}\r\n\r\n";
        await stream.WriteAsync(Encoding.ASCII.GetBytes(resp));

        using var ws = WebSocket.CreateFromStream(stream, new WebSocketCreationOptions
        {
            IsServer = true, KeepAliveInterval = TimeSpan.FromSeconds(20),
            KeepAliveTimeout = TimeSpan.FromSeconds(15), // 잠긴 폰처럼 답 없는 연결은 끊어 정리
        });
        var sendLock = new SemaphoreSlim(1, 1);
        phones[ws] = sendLock;
        try
        {
            await foreach (var msg in WsRead.Messages(ws))
                foreach (var reply in await engine.OnDirectMessageAsync(msg))
                    await SendAsync(ws, sendLock, reply);
        }
        finally { phones.TryRemove(ws, out _); }
    }

    static async Task SendAsync(WebSocket ws, SemaphoreSlim sendLock, string text)
    {
        await sendLock.WaitAsync();
        try { if (ws.State == WebSocketState.Open) await WsRead.SendAsync(ws, text); }
        catch (Exception) { }
        finally { sendLock.Release(); }
    }

    void Broadcast(string text)
    {
        foreach (var (ws, l) in phones) _ = SendAsync(ws, l, text);
    }

    public void Dispose()
    {
        engine.ToDirect -= Broadcast;
        listener.Stop();
    }
}
