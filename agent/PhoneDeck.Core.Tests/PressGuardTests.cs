namespace PhoneDeck.Core.Tests;

public class PressGuardTests
{
    const string Secret = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
    long now = 1_000_000;

    Press Make(long seq, long ts, string button = "b1") =>
        new("pc_x", seq, ts, button, Signer.Press(Secret, "pc_x", seq, ts, button));

    [Fact]
    public void Ok_then_replay()
    {
        var g = new PressGuard(() => now);
        var p = Make(1, now);
        Assert.Null(g.Check(Secret, p));
        Assert.Equal("replay", g.Check(Secret, p));
    }

    [Fact]
    public void Same_seq_different_ts_is_fine()
    {
        var g = new PressGuard(() => now);
        Assert.Null(g.Check(Secret, Make(1, now)));
        Assert.Null(g.Check(Secret, Make(1, now + 1)));
    }

    [Fact]
    public void Bad_sig() =>
        Assert.Equal("bad_sig", new PressGuard(() => now).Check(Secret, Make(1, now) with { ButtonId = "other" }));

    [Fact]
    public void Expired()
    {
        var g = new PressGuard(() => now);
        Assert.Equal("expired", g.Check(Secret, Make(1, now - 30_001)));
        Assert.Equal("expired", g.Check(Secret, Make(2, now + 30_001)));
    }

    [Fact]
    public void Forgets_after_window()
    {
        var g = new PressGuard(() => now);
        var p = Make(1, now);
        Assert.Null(g.Check(Secret, p));
        now += 61_000;
        Assert.Equal("expired", g.Check(Secret, p));
    }
}
