using System.Diagnostics;
using NAudio.CoreAudioApi;

namespace PhoneDeck;

static class AppVolume
{
    /// delta: -100~100 (퍼센트), 0이면 음소거 토글. 그 앱 소리가 없으면 false
    public static bool Change(string exe, int delta)
    {
        var bare = exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? exe[..^4] : exe;
        using var en = new MMDeviceEnumerator();
        using var dev = en.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
        var sessions = dev.AudioSessionManager.Sessions;
        var found = false;
        for (var i = 0; i < sessions.Count; i++)
        {
            var s = sessions[i];
            string name;
            try { using var p = Process.GetProcessById((int)s.GetProcessID); name = p.ProcessName; }
            catch (Exception) { continue; }
            if (!string.Equals(name, bare, StringComparison.OrdinalIgnoreCase)) continue;
            var v = s.SimpleAudioVolume;
            if (delta == 0) v.Mute = !v.Mute;
            else v.Volume = Math.Clamp(v.Volume + delta / 100f, 0f, 1f);
            found = true;
        }
        return found;
    }
}
