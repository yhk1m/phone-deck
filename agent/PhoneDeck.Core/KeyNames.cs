namespace PhoneDeck.Core;

/// "Ctrl+Shift+S" 같은 키 조합을 윈도우 가상 키 코드 목록으로
public static class KeyNames
{
    static readonly Dictionary<string, ushort> Named = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Ctrl"] = 0x11, ["Shift"] = 0x10, ["Alt"] = 0x12, ["Win"] = 0x5B,
        ["Enter"] = 0x0D, ["Esc"] = 0x1B, ["Tab"] = 0x09, ["Space"] = 0x20,
        ["Backspace"] = 0x08, ["Delete"] = 0x2E, ["Insert"] = 0x2D,
        ["Home"] = 0x24, ["End"] = 0x23, ["PageUp"] = 0x21, ["PageDown"] = 0x22,
        ["Up"] = 0x26, ["Down"] = 0x28, ["Left"] = 0x25, ["Right"] = 0x27,
        ["+"] = 0xBB, ["="] = 0xBB, ["-"] = 0xBD, ["["] = 0xDB, ["]"] = 0xDD,
        [";"] = 0xBA, ["'"] = 0xDE, [","] = 0xBC, ["."] = 0xBE, ["/"] = 0xBF,
        ["\\"] = 0xDC, ["`"] = 0xC0,
    };

    static readonly HashSet<ushort> ExtendedKeys =
        [0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B];

    public static bool IsExtended(ushort vk) => ExtendedKeys.Contains(vk);

    public static IReadOnlyList<ushort> Parse(string combo)
    {
        var raw = combo.Trim();
        var tokens = new List<string>();
        if (raw == "+") tokens.Add("+");
        else if (raw.EndsWith("++"))
        {
            tokens.AddRange(raw[..^2].Split('+'));
            tokens.Add("+");
        }
        else tokens.AddRange(raw.Split('+'));

        var keys = new List<ushort>();
        foreach (var t0 in tokens)
        {
            var t = t0.Trim();
            if (t.Length == 0) throw new FormatException($"빈 키: {combo}");
            keys.Add(One(t) ?? throw new FormatException($"모르는 키: {t}"));
        }
        return keys;
    }

    static ushort? One(string t)
    {
        if (Named.TryGetValue(t, out var vk)) return vk;
        if (t.Length == 1)
        {
            var c = char.ToUpperInvariant(t[0]);
            if (c is >= 'A' and <= 'Z' or >= '0' and <= '9') return c;
        }
        if (t.Length >= 2 && (t[0] is 'F' or 'f') && int.TryParse(t[1..], out var n) && n is >= 1 and <= 24)
            return (ushort)(0x6F + n);
        return null;
    }
}
