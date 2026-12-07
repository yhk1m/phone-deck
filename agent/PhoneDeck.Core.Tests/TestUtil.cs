using System.Text.Json.Nodes;

namespace PhoneDeck.Core.Tests;

static class TestUtil
{
    public static string RepoFile(string rel)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, rel))) dir = dir.Parent;
        if (dir == null) throw new FileNotFoundException(rel);
        return Path.Combine(dir.FullName, rel);
    }

    public static JsonObject Vectors() =>
        JsonNode.Parse(File.ReadAllText(RepoFile("protocol/vectors.json")))!.AsObject();

    public static string TempDir()
    {
        var d = Path.Combine(Path.GetTempPath(), "phonedeck-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(d);
        return d;
    }
}
