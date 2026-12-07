using System.Security.Cryptography;
using System.Text;

namespace PhoneDeck.Core;

public static class Signer
{
    public static string B64UrlEncode(byte[] b) =>
        Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static byte[] B64UrlDecode(string s)
    {
        var t = s.Replace('-', '+').Replace('_', '/');
        t = t.PadRight(t.Length + (4 - t.Length % 4) % 4, '=');
        return Convert.FromBase64String(t);
    }

    static string Mac(string secret, string text)
    {
        using var h = new HMACSHA256(B64UrlDecode(secret));
        return B64UrlEncode(h.ComputeHash(Encoding.UTF8.GetBytes(text)));
    }

    public static string Press(string secret, string pcId, long seq, long ts, string buttonId) =>
        Mac(secret, $"press|{pcId}|{seq}|{ts}|{buttonId}");

    public static string Hello(string secret, string pcId, long ts) => Mac(secret, $"hello|{pcId}|{ts}");

    public static string Config(string secret, string pcId, long ts, string dataJson)
    {
        var hex = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(dataJson))).ToLowerInvariant();
        return Mac(secret, $"config|{pcId}|{ts}|{hex}");
    }

    public static string Browse(string secret, string pcId, long ts, string kind, string arg) =>
        Mac(secret, $"browse|{pcId}|{ts}|{kind}|{arg}");

    public static bool Equal(string a, string b) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));

    public static string NewSecret() => B64UrlEncode(RandomNumberGenerator.GetBytes(32));

    public static string NewId(int bytes) => B64UrlEncode(RandomNumberGenerator.GetBytes(bytes));
}
