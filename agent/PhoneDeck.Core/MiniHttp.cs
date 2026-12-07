using System.Security.Cryptography;
using System.Text;

namespace PhoneDeck.Core;

public sealed record HttpHead(string Method, string Path, Dictionary<string, string> QueryMap, Dictionary<string, string> Headers)
{
    public string? Header(string name) => Headers.TryGetValue(name, out var v) ? v : null;
    public string? Query(string name) => QueryMap.TryGetValue(name, out var v) ? v : null;
}

public static class MiniHttp
{
    public static string AcceptKey(string key) =>
        Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));

    public static HttpHead? ParseHead(string text)
    {
        var lines = text.Split("\r\n");
        var first = lines[0].Split(' ');
        if (first.Length < 3 || !first[2].StartsWith("HTTP/")) return null;
        var target = first[1];
        var qi = target.IndexOf('?');
        var path = qi < 0 ? target : target[..qi];
        var qs = qi < 0 ? "" : target[(qi + 1)..];
        var q = new Dictionary<string, string>();
        foreach (var part in qs.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = part.IndexOf('=');
            var k = eq < 0 ? part : part[..eq];
            var v = eq < 0 ? "" : part[(eq + 1)..];
            q[Uri.UnescapeDataString(k)] = Uri.UnescapeDataString(v);
        }
        var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var line in lines.Skip(1))
        {
            var c = line.IndexOf(':');
            if (c > 0) h[line[..c].Trim()] = line[(c + 1)..].Trim();
        }
        return new HttpHead(first[0], Uri.UnescapeDataString(path), q, h);
    }

    public static async Task<HttpHead?> ReadHeadAsync(Stream s, int max = 16_384)
    {
        var buf = new List<byte>(512);
        var one = new byte[1];
        while (buf.Count < max)
        {
            if (await s.ReadAsync(one) == 0) return null;
            buf.Add(one[0]);
            var n = buf.Count;
            if (n >= 4 && buf[n - 4] == '\r' && buf[n - 3] == '\n' && buf[n - 2] == '\r' && buf[n - 1] == '\n')
                return ParseHead(Encoding.Latin1.GetString(buf.ToArray()));
        }
        return null;
    }

    public static async Task<byte[]> ReadBodyAsync(Stream s, HttpHead head, int max = 300_000)
    {
        if (!int.TryParse(head.Header("content-length"), out var len) || len <= 0) return [];
        if (len > max) throw new InvalidDataException("body too large");
        var body = new byte[len];
        await s.ReadExactlyAsync(body);
        return body;
    }

    static string Reason(int status) => status switch
    {
        200 => "OK", 204 => "No Content", 400 => "Bad Request", 401 => "Unauthorized", 403 => "Forbidden",
        404 => "Not Found", 405 => "Method Not Allowed", _ => "Error",
    };

    public static async Task WriteAsync(Stream s, int status, string type, byte[] body)
    {
        var head = $"HTTP/1.1 {status} {Reason(status)}\r\nContent-Type: {type}\r\nContent-Length: {body.Length}\r\n" +
                   "Cache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
        await s.WriteAsync(Encoding.ASCII.GetBytes(head));
        await s.WriteAsync(body);
        await s.FlushAsync();
    }

    public static string ContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".webmanifest" => "application/manifest+json",
        ".woff2" => "font/woff2",
        _ => "application/octet-stream",
    };
}
