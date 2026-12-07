using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace PhoneDeck;

/// 웹사이트 아이콘(파비콘)을 받아 버튼 아이콘 PNG data URL 로
static partial class SiteIcon
{
    const int Size = 96, MaxPage = 512 * 1024, MaxImage = 1024 * 1024;

    static readonly HttpClient Http = MakeClient();

    static HttpClient MakeClient()
    {
        var h = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = true, MaxAutomaticRedirections = 5 }) { Timeout = TimeSpan.FromSeconds(4) };
        h.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64) PhoneDeck");
        return h;
    }

    [GeneratedRegex(@"<link\b[^>]*>", RegexOptions.IgnoreCase)] private static partial Regex LinkTag();
    [GeneratedRegex(@"\b(rel|href|sizes|type)\s*=\s*(?:""([^""]*)""|'([^']*)'|([^\s>]+))", RegexOptions.IgnoreCase)] private static partial Regex Attr();

    public static JsonObject Get(string url)
    {
        if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var page) || (page.Scheme != "http" && page.Scheme != "https"))
            return new JsonObject { ["error"] = "bad_url" };
        try
        {
            var until = DateTime.UtcNow.AddSeconds(9); // 폰은 12초 기다린다
            var (cands, svgs) = Candidates(page);
            foreach (var cand in cands)
            {
                if (DateTime.UtcNow > until) break;
                if (Fetch(cand) is { } png) return new JsonObject { ["icon"] = png };
            }
            // 그림 아이콘이 없고 SVG 만 있으면 그대로 넘긴다 (폰 브라우저가 그림으로 바꾼다)
            foreach (var u in svgs)
            {
                if (DateTime.UtcNow > until) break;
                if (FetchSvg(u) is { } svg) return new JsonObject { ["svg"] = svg };
            }
            return new JsonObject { ["error"] = "not_found" };
        }
        catch (Exception) { return new JsonObject { ["error"] = "failed" }; }
    }

    /// 큰 것부터: apple-touch-icon, 크기가 큰 icon, 나머지 icon, /favicon.ico
    static (List<Uri> Images, List<Uri> Svgs) Candidates(Uri page)
    {
        var list = new List<(Uri U, int Rank)>();
        var svgs = new List<Uri>();
        var baseUri = page;
        try
        {
            using var res = Http.GetAsync(page, HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult();
            baseUri = res.RequestMessage?.RequestUri ?? page; // 넘겨준 주소 기준
            if (res.IsSuccessStatusCode && (res.Content.Headers.ContentType?.MediaType ?? "").Contains("html"))
            {
                var html = ReadText(res.Content.ReadAsStream(), MaxPage);
                foreach (Match m in LinkTag().Matches(html))
                {
                    string rel = "", href = "", sizes = "", type = "";
                    foreach (Match a in Attr().Matches(m.Value))
                    {
                        var v = a.Groups[2].Success ? a.Groups[2].Value : a.Groups[3].Success ? a.Groups[3].Value : a.Groups[4].Value;
                        switch (a.Groups[1].Value.ToLowerInvariant()) { case "rel": rel = v.ToLowerInvariant(); break; case "href": href = System.Net.WebUtility.HtmlDecode(v); break; case "sizes": sizes = v; break; case "type": type = v; break; }
                    }
                    if (!rel.Contains("icon") || href.Length == 0 || rel.Contains("mask")) continue;
                    if (!Uri.TryCreate(baseUri, href, out var u) || (u.Scheme != "http" && u.Scheme != "https")) continue;
                    if (type.Contains("svg") || u.AbsolutePath.EndsWith(".svg", StringComparison.OrdinalIgnoreCase)) { svgs.Add(u); continue; }
                    var px = 0;
                    var sm = Regex.Match(sizes, @"(\d+)x\d+");
                    if (sm.Success) px = int.Parse(sm.Groups[1].Value);
                    var rank = rel.Contains("apple-touch-icon") ? 1000 + Math.Max(px, 180) : px;
                    list.Add((u, rank));
                }
            }
        }
        catch (Exception) { /* 첫 화면을 못 읽어도 /favicon.ico 는 해 본다 */ }
        var ordered = list.OrderByDescending(x => x.Rank).Select(x => x.U).ToList();
        ordered.Add(new Uri(baseUri, "/favicon.ico"));
        return (ordered.Distinct().Take(5).ToList(), svgs.Take(2).ToList());
    }

    static string? FetchSvg(Uri u)
    {
        try
        {
            using var res = Http.GetAsync(u).GetAwaiter().GetResult();
            if (!res.IsSuccessStatusCode) return null;
            var bytes = res.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
            if (bytes.Length == 0 || bytes.Length > 40_000) return null;
            var text = System.Text.Encoding.UTF8.GetString(bytes);
            if (!text.Contains("<svg", StringComparison.OrdinalIgnoreCase)) return null;
            return "data:image/svg+xml;base64," + Convert.ToBase64String(bytes);
        }
        catch (Exception) { return null; }
    }

    static string ReadText(Stream s, int max)
    {
        var buf = new byte[max];
        int n = 0, r;
        while (n < max && (r = s.Read(buf, n, max - n)) > 0) n += r;
        return System.Text.Encoding.UTF8.GetString(buf, 0, n);
    }

    static string? Fetch(Uri u)
    {
        try
        {
            using var res = Http.GetAsync(u).GetAwaiter().GetResult();
            if (!res.IsSuccessStatusCode) return null;
            var bytes = res.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
            if (bytes.Length == 0 || bytes.Length > MaxImage) return null;
            using var src = Decode(bytes);
            if (src == null || src.Width < 8) return null;
            using var dst = new Bitmap(Size, Size, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(dst))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                var k = Math.Min((float)Size / src.Width, (float)Size / src.Height);
                float w = src.Width * k, h = src.Height * k;
                g.DrawImage(src, (Size - w) / 2, (Size - h) / 2, w, h);
            }
            using var ms = new MemoryStream();
            dst.Save(ms, ImageFormat.Png);
            return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch (Exception) { return null; }
    }

    static Bitmap? Decode(byte[] bytes)
    {
        // ICO: 가장 큰 그림을 고르게 Icon 으로 먼저
        if (bytes.Length > 4 && bytes[0] == 0 && bytes[1] == 0 && bytes[2] == 1 && bytes[3] == 0)
        {
            try { using var ic = new Icon(new MemoryStream(bytes), 256, 256); return ic.ToBitmap(); } catch (Exception) { }
        }
        try { using var img = Image.FromStream(new MemoryStream(bytes)); return new Bitmap(img); } catch (Exception) { return null; }
    }
}
