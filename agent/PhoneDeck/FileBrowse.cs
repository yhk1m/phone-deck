using System.Drawing.Imaging;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;

namespace PhoneDeck;

/// 폰의 "PC에서 고르기": 폴더 목록과 파일 아이콘(PNG data URL)
static class FileBrowse
{
    const int MaxItems = 300, MaxIcons = 150, ListIcon = 48, ButtonIcon = 96;

    static readonly string Home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

    static readonly Dictionary<string, (string Title, Func<string[]> Dirs)> Places = new()
    {
        ["@desktop"] = ("바탕 화면", () => [Sf(Environment.SpecialFolder.DesktopDirectory), Sf(Environment.SpecialFolder.CommonDesktopDirectory)]),
        ["@start"] = ("시작 메뉴", () => [Sf(Environment.SpecialFolder.Programs), Sf(Environment.SpecialFolder.CommonPrograms)]),
        ["@docs"] = ("문서", () => [Sf(Environment.SpecialFolder.MyDocuments)]),
        ["@downloads"] = ("다운로드", () => [Path.Combine(Home, "Downloads")]),
    };

    static string Sf(Environment.SpecialFolder f) => Environment.GetFolderPath(f);

    static readonly HashSet<string> ProgramExt = new(StringComparer.OrdinalIgnoreCase) { ".exe", ".lnk", ".url", ".appref-ms", ".bat", ".cmd" };

    public static JsonObject List(string arg)
    {
        var items = new List<(string Name, string Path, string Kind)>();
        string title;
        string? parent;
        if (arg == "@drives")
        {
            title = "내 PC";
            parent = null;
            foreach (var d in DriveInfo.GetDrives().Where(d => d.IsReady))
                items.Add(($"{(string.IsNullOrEmpty(d.VolumeLabel) ? "로컬 디스크" : d.VolumeLabel)} ({d.Name.TrimEnd('\\')})", d.RootDirectory.FullName, "folder"));
        }
        else
        {
            string[] dirs;
            if (Places.TryGetValue(arg, out var place)) { title = place.Title; dirs = place.Dirs(); parent = "@drives"; }
            else
            {
                if (!Directory.Exists(arg)) return new JsonObject { ["error"] = "not_found" };
                dirs = [arg];
                var di = new DirectoryInfo(arg);
                title = di.Parent == null ? di.FullName : di.Name;
                parent = di.Parent?.FullName ?? "@drives";
            }
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var dir in dirs.Where(Directory.Exists).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                var info = new DirectoryInfo(dir);
                IEnumerable<FileSystemInfo> entries;
                try { entries = info.EnumerateFileSystemInfos(); } catch (Exception) { continue; }
                foreach (var e in entries)
                {
                    if ((e.Attributes & (FileAttributes.Hidden | FileAttributes.System)) != 0) continue;
                    var isDir = (e.Attributes & FileAttributes.Directory) != 0;
                    var name = isDir || !ProgramExt.Contains(e.Extension) || e.Extension.Equals(".exe", StringComparison.OrdinalIgnoreCase)
                        ? e.Name : Path.GetFileNameWithoutExtension(e.Name);
                    if (!seen.Add(name)) continue; // 내 바탕 화면과 공용 바탕 화면에 같은 바로 가기
                    items.Add((name, e.FullName, isDir ? "folder" : ProgramExt.Contains(e.Extension) ? "program" : "file"));
                }
            }
        }

        var cmp = StringComparer.Create(CultureInfo.GetCultureInfo("ko-KR"), true);
        var sorted = items.OrderBy(i => i.Kind == "folder" ? 0 : 1).ThenBy(i => i.Name, cmp).Take(MaxItems).ToList();
        var arr = new JsonArray();
        for (var i = 0; i < sorted.Count; i++)
        {
            var it = sorted[i];
            var o = new JsonObject { ["n"] = it.Name, ["p"] = it.Path, ["k"] = it.Kind };
            if (it.Kind != "folder" && i < MaxIcons && IconPng(it.Path, ListIcon) is { } ic) o["ic"] = ic;
            arr.Add(o);
        }
        return new JsonObject
        {
            ["dir"] = arg, ["title"] = title, ["parent"] = parent, ["items"] = arr,
            ["more"] = items.Count > MaxItems,
        };
    }

    public static JsonObject Icon(string path)
    {
        if (!File.Exists(path) && !Directory.Exists(path)) return new JsonObject { ["error"] = "not_found" };
        return IconPng(path, ButtonIcon) is { } ic ? new JsonObject { ["icon"] = ic } : new JsonObject { ["error"] = "failed" };
    }

    // ---- 셸 아이콘 (투명 배경 그대로) ----

    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory
    {
        [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm);
    }

    [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }

    [StructLayout(LayoutKind.Sequential)]
    struct DIBSECTION
    {
        public int bmType, bmWidth, bmHeight, bmWidthBytes;
        public ushort bmPlanes, bmBitsPixel;
        public IntPtr bmBits;
        public uint biSize; public int biWidth, biHeight; public ushort biPlanes, biBitCount;
        public uint biCompression, biSizeImage; public int biXPelsPerMeter, biYPelsPerMeter; public uint biClrUsed, biClrImportant;
        public uint bf0, bf1, bf2;
        public IntPtr dshSection; public uint dsOffset;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int c, out DIBSECTION ds);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);

    const int SIIGBF_ICONONLY = 0x4;

    static string? IconPng(string path, int size)
    {
        IShellItemImageFactory? f = null;
        var hbm = IntPtr.Zero;
        try
        {
            SHCreateItemFromParsingName(path, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out f);
            if (f.GetImage(new SIZE { cx = size, cy = size }, SIIGBF_ICONONLY, out hbm) != 0 || hbm == IntPtr.Zero) return null;
            if (GetObject(hbm, Marshal.SizeOf<DIBSECTION>(), out var ds) == 0 || ds.bmBits == IntPtr.Zero || ds.bmBitsPixel != 32) return null;
            using var src = new Bitmap(ds.bmWidth, ds.bmHeight, ds.bmWidthBytes, PixelFormat.Format32bppPArgb, ds.bmBits);
            using var dst = new Bitmap(ds.bmWidth, ds.bmHeight, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(dst)) g.DrawImage(src, 0, 0, ds.bmWidth, ds.bmHeight);
            if (ds.biHeight > 0) dst.RotateFlip(RotateFlipType.RotateNoneFlipY); // 아래에서 위로 쌓인 그림
            using var ms = new MemoryStream();
            dst.Save(ms, ImageFormat.Png);
            return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch (Exception) { return null; }
        finally
        {
            if (hbm != IntPtr.Zero) DeleteObject(hbm);
            if (f != null) Marshal.ReleaseComObject(f);
        }
    }
}
