using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Text;

namespace PhoneDeck.Core;

public static class WsRead
{
    /// 텍스트 메시지를 하나씩. 닫히거나 300KB를 넘으면 끝난다.
    public static async IAsyncEnumerable<string> Messages(WebSocket ws, [EnumeratorCancellation] CancellationToken ct = default)
    {
        var buf = new byte[16_384];
        using var ms = new MemoryStream();
        while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
        {
            WebSocketReceiveResult r;
            try { r = await ws.ReceiveAsync(buf, ct); }
            catch (Exception) { yield break; }
            if (r.MessageType == WebSocketMessageType.Close)
            {
                try { await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None); } catch { }
                yield break;
            }
            ms.Write(buf, 0, r.Count);
            if (ms.Length > 2_000_000) yield break;
            if (!r.EndOfMessage) continue;
            if (r.MessageType == WebSocketMessageType.Text) yield return Encoding.UTF8.GetString(ms.ToArray());
            ms.SetLength(0);
        }
    }

    public static Task SendAsync(WebSocket ws, string text, CancellationToken ct = default) =>
        ws.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, ct);
}
