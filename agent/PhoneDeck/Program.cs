namespace PhoneDeck;

static class Program
{
    public const string OpenSignalName = "PhoneDeck.Agent.OpenWindow";

    [STAThread]
    static void Main(string[] args)
    {
        using var mutex = new Mutex(true, "PhoneDeck.Agent.SingleInstance", out var first);
        if (!first && args.Contains(Updater.AfterUpdateArg))
        {
            // 업데이트로 켜졌으면 옛 프로그램이 끝나기를 기다린다
            try { first = mutex.WaitOne(TimeSpan.FromSeconds(20)); } catch (AbandonedMutexException) { first = true; }
        }
        if (!first)
        {
            // 이미 켜져 있으면 그쪽 창을 열게 하고 끝낸다
            try { using var ev = EventWaitHandle.OpenExisting(OpenSignalName); ev.Set(); } catch { }
            return;
        }
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Crash(e.Exception, fatal: false);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Crash(e.ExceptionObject as Exception, fatal: true);
        TaskScheduler.UnobservedTaskException += (_, e) => { CrashLog.Write(e.Exception); e.SetObserved(); };
        ApplicationConfiguration.Initialize();
        Updater.CleanUp();
        try
        {
            Application.Run(new TrayApp(args.Contains(Updater.AfterUpdateArg)));
        }
        catch (Exception ex)
        {
            Crash(ex, fatal: true);
        }
    }

    static void Crash(Exception? ex, bool fatal)
    {
        var file = CrashLog.Write(ex);
        try
        {
            MessageBox.Show(
                (fatal ? "PhoneDeck을 켜지 못했어요." : "PhoneDeck에서 문제가 생겼어요.") +
                $"\n\n{ex?.Message}\n\n자세한 기록을 이 파일에 남겼어요.\n{file}",
                "PhoneDeck", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch { }
    }
}

static class CrashLog
{
    public static string Write(Exception? ex)
    {
        var file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PhoneDeck", "crash.log");
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.AppendAllText(file, $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {Environment.OSVersion} {System.Runtime.InteropServices.RuntimeInformation.OSArchitecture}\n{ex}\n\n");
        }
        catch { }
        return file;
    }
}
