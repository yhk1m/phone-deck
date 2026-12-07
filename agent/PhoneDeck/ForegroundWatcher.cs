using System.Diagnostics;
using static PhoneDeck.Native;

namespace PhoneDeck;

/// 앞 창이 바뀌면 exe 이름을 알린다. UI 스레드에서 만들어야 한다(메시지 루프 필요).
sealed class ForegroundWatcher : IDisposable
{
    readonly WinEventProc proc;
    readonly IntPtr hook;
    readonly Action<string> onChange;
    readonly int selfPid = Environment.ProcessId;

    public ForegroundWatcher(Action<string> onChange)
    {
        this.onChange = onChange;
        proc = OnEvent;
        hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, proc, 0, 0, WINEVENT_OUTOFCONTEXT);
        var now = WindowFocus.ForegroundExe();
        if (now != null) onChange(now);
    }

    void OnEvent(IntPtr h, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time)
    {
        if (hwnd == IntPtr.Zero) return;
        GetWindowThreadProcessId(hwnd, out var pid);
        if (pid == selfPid) return;
        try
        {
            using var p = Process.GetProcessById((int)pid);
            onChange(WindowFocus.ExeName(p));
        }
        catch (Exception) { }
    }

    public void Dispose() => UnhookWinEvent(hook);
}
