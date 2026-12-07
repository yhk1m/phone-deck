namespace PhoneDeck.Core.Tests;

public class SignerTests
{
    [Fact]
    public void PressVectors()
    {
        var v = TestUtil.Vectors();
        var secret = (string)v["secret"]!;
        foreach (var p in v["press"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Press(secret, (string)p["pcId"]!, (long)p["seq"]!, (long)p["ts"]!, (string)p["buttonId"]!));
    }

    [Fact]
    public void HelloVectors()
    {
        var v = TestUtil.Vectors();
        foreach (var p in v["hello"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Hello((string)v["secret"]!, (string)p["pcId"]!, (long)p["ts"]!));
    }

    [Fact]
    public void BrowseVectors()
    {
        var v = TestUtil.Vectors();
        foreach (var p in v["browse"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Browse((string)v["secret"]!, (string)p["pcId"]!, (long)p["ts"]!, (string)p["kind"]!, (string)p["arg"]!));
    }

    [Fact]
    public void ConfigVectors()
    {
        var v = TestUtil.Vectors();
        foreach (var p in v["config"]!.AsArray())
            Assert.Equal((string)p!["sig"]!, Signer.Config((string)v["secret"]!, (string)p["pcId"]!, (long)p["ts"]!, (string)p["data"]!));
    }

    [Fact]
    public void Base64UrlRoundTrip()
    {
        var b = new byte[] { 0, 1, 250, 251, 252, 253, 254, 255 };
        Assert.Equal(b, Signer.B64UrlDecode(Signer.B64UrlEncode(b)));
        Assert.Matches("^[A-Za-z0-9_-]{43}$", Signer.NewSecret());
    }

    [Fact]
    public void SafeEqual()
    {
        Assert.True(Signer.Equal("abc", "abc"));
        Assert.False(Signer.Equal("abc", "abd"));
        Assert.False(Signer.Equal("abc", "ab"));
    }
}
