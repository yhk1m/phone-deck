using System.Text;

namespace PhoneDeck.Core.Tests;

public class MiniHttpTests
{
    [Fact]
    public void Accept_key_rfc6455_example() =>
        Assert.Equal("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", MiniHttp.AcceptKey("dGhlIHNhbXBsZSBub25jZQ=="));

    [Fact]
    public void Parses_head()
    {
        var h = MiniHttp.ParseHead("GET /ws?role=phone&pc=pc_1&sig=a%2Bb HTTP/1.1\r\nHost: x\r\nSec-WebSocket-Key: k==\r\n\r\n")!;
        Assert.Equal("GET", h.Method);
        Assert.Equal("/ws", h.Path);
        Assert.Equal("phone", h.Query("role"));
        Assert.Equal("a+b", h.Query("sig"));
        Assert.Equal("k==", h.Header("sec-websocket-key"));
        Assert.Null(h.Query("nope"));
    }

    [Fact]
    public void Bad_head_is_null() => Assert.Null(MiniHttp.ParseHead("garbage\r\n\r\n"));

    [Fact]
    public async Task Reads_head_and_body_from_stream()
    {
        var raw = "POST /api/local/rename HTTP/1.1\r\nContent-Length: 6\r\n\r\n{\"a\":1}";
        using var ms = new MemoryStream(Encoding.UTF8.GetBytes(raw));
        var h = (await MiniHttp.ReadHeadAsync(ms))!;
        Assert.Equal("/api/local/rename", h.Path);
        Assert.Equal("{\"a\":1", Encoding.UTF8.GetString(await MiniHttp.ReadBodyAsync(ms, h)));
    }

    [Theory]
    [InlineData("/a.html", "text/html; charset=utf-8")]
    [InlineData("/x/y.js", "text/javascript; charset=utf-8")]
    [InlineData("/s.css", "text/css; charset=utf-8")]
    [InlineData("/i.svg", "image/svg+xml")]
    [InlineData("/m.webmanifest", "application/manifest+json")]
    [InlineData("/f.bin", "application/octet-stream")]
    public void Content_types(string path, string type) => Assert.Equal(type, MiniHttp.ContentType(path));
}
