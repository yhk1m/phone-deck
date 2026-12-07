using System.Diagnostics;
using System.Security.Principal;
using static PhoneDeck.Native;

namespace PhoneDeck;

static class WindowFocus
{
    public static string ExeName(Process p) => p.ProcessName + ".exe";

    static string Bare(string exe) => exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? exe[..^4] : exe;

    public static string? ForegroundExe()
    {
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return null;
        GetWindowThreadProcessId(h, out var pid);
        try { using var p = Process.GetProcessById((int)pid); return ExeName(p); }
        catch (Exception) { return null; }
    }

    /// 그 프로그램 창을 앞으로. 창이 없으면 false
    public static async Task<bool> BringToFrontAsync(string exe)
    {
        if (string.Equals(ForegroundExe(), exe, StringComparison.OrdinalIgnoreCase)) return true;
        var p = Process.GetProcessesByName(Bare(exe)).FirstOrDefault(x => x.MainWindowHandle != IntPtr.Zero);
        if (p == null) return false;
        var h = p.MainWindowHandle;
        if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
        // 윈도우는 다른 프로그램이 창을 앞으로 가져오는 것을 막는다. Alt를 한 번 눌렀다 떼면 허용된다.
        await Input.SendComboAsync([0x12]);
        SetForegroundWindow(h);
        await Task.Delay(80);
        return true;
    }

    static readonly bool WeAreElevated = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);

    /// 앞 창이 관리자 권한이고 우리는 아니면 키를 보낼 수 없다
    public static bool ForegroundBlocksInput()
    {
        if (WeAreElevated) return false;
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return false;
        GetWindowThreadProcessId(h, out var pid);
        var proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (proc == IntPtr.Zero) return true;
        try
        {
            if (!OpenProcessToken(proc, TOKEN_QUERY, out var tok)) return true;
            try { return GetTokenInformation(tok, TokenElevation, out var elevated, 4, out _) && elevated != 0; }
            finally { CloseHandle(tok); }
        }
        finally { CloseHandle(proc); }
    }
}
