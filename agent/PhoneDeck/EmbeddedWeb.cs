using System.Reflection;

namespace PhoneDeck;

/// exe에 넣은 web/ 파일. 키는 "/index.html", "/protocol/sign.js" 꼴
static class EmbeddedWeb
{
    static readonly Dictionary<string, byte[]> Files = Load();

    static Dictionary<string, byte[]> Load()
    {
        var asm = Assembly.GetExecutingAssembly();
        var d = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in asm.GetManifestResourceNames())
        {
            var n = name.Replace('\\', '/');
            if (!n.StartsWith("web/")) continue;
            using var s = asm.GetManifestResourceStream(name)!;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            d["/" + n["web/".Length..]] = ms.ToArray();
        }
        return d;
    }

    public static byte[]? Get(string path) => Files.TryGetValue(path, out var b) ? b : null;
}
