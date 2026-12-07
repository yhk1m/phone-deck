using System.Net;
using System.Net.Sockets;
using PhoneDeck.Core;

namespace PhoneDeck;

sealed class TrayApp : ApplicationContext
{
    readonly NotifyIcon tray;
    readonly Store store;
    readonly Settings settings;
    readonly Engine engine;
    readonly RelayClient relay;
    readonly LocalServer? server;
    readonly ForegroundWatcher watcher;
    readonly SynchronizationContext ui;
    PcWindow? window;
    EventWaitHandle? openSignal;

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public TrayApp()
    {
        ui = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PhoneDeck");
        store = new Store(dir);
        settings = store.LoadSettings(Environment.MachineName);
        var cache = store.LoadConfig();
        void SaveSettings() => store.SaveSettings(settings);

        var exec = new WindowsExecutor(settings, SaveSettings, AskAllowAsync);
        engine = new Engine(settings, cache, () => store.SaveConfig(cache), exec, Now);
        relay = new RelayClient(settings, engine, SaveSettings);
        var pairing = new PairingClient(settings, SaveSettings, relay.Restart);
        var api = new LocalApi(settings, SaveSettings, pairing, () => relay.Connected, relay.Restart);

        tray = new NotifyIcon
        {
            Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!) ?? SystemIcons.Application,
            Text = "PhoneDeck",
            Visible = true,
            ContextMenuStrip = new ContextMenuStrip(),
        };
        tray.ContextMenuStrip.Items.Add("연결과 편집 열기", null, (_, _) => OpenWindow());
        tray.ContextMenuStrip.Items.Add("끝내기", null, (_, _) => Quit());
        tray.DoubleClick += (_, _) => OpenWindow();

        try
        {
            server = new LocalServer(IPAddress.Any, settings.Port, settings, engine, api, EmbeddedWeb.Get, Now);
            server.Start();
            var tokenFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PhoneDeck", "local-token.txt");
            Directory.CreateDirectory(Path.GetDirectoryName(tokenFile)!);
            File.WriteAllText(tokenFile, server.LocalToken);
        }
        catch (SocketException)
        {
            tray.ShowBalloonTip(5000, "PhoneDeck", $"{settings.Port}번 포트를 쓸 수 없어요. 직접 연결은 꺼집니다.", ToolTipIcon.Warning);
        }

        relay.StateChanged += UpdateTrayText;
        relay.Restart();
        watcher = new ForegroundWatcher(engine.OnAppChanged);
        UpdateTrayText();

        // 사용자가 exe를 직접 눌러 켰으니 창을 연다. 두 번째로 누르면 켜져 있는 쪽이 창을 연다.
        openSignal = new EventWaitHandle(false, EventResetMode.AutoReset, Program.OpenSignalName);
        ThreadPool.RegisterWaitForSingleObject(openSignal, (_, _) => ui.Post(_ => OpenWindow(), null), null, -1, false);
        Shortcut.EnsureStartMenu();
        OpenWindow();
        tray.ShowBalloonTip(4000, "PhoneDeck이 켜졌어요", "창을 닫아도 여기 작업 표시줄 아이콘에 남아 있어요. 다시 열려면 아이콘을 두 번 눌러요.", ToolTipIcon.Info);
    }

    void UpdateTrayText() => ui.Post(_ =>
        tray.Text = relay.Connected ? $"PhoneDeck: {settings.PcName} 중계 연결됨" : $"PhoneDeck: {settings.PcName}", null);

    void OpenWindow()
    {
        if (server == null) return;
        if (window is { IsDisposed: false, WindowState: FormWindowState.Minimized }) window.WindowState = FormWindowState.Normal;
        if (window is { IsDisposed: false }) { window.Activate(); return; }
        window = new PcWindow($"http://127.0.0.1:{server.Port}/pc.html#token={server.LocalToken}");
        window.Show();
    }

    Task<bool> AskAllowAsync(string label, string path)
    {
        var tcs = new TaskCompletionSource<bool>();
        ui.Post(_ =>
        {
            var r = MessageBox.Show(
                $"폰의 \"{label}\" 버튼이 이 PC에서 다음을 실행하려고 해요.\n\n{path}\n\n허락할까요? 한 번 허락하면 다음부터는 묻지 않아요.",
                "PhoneDeck", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2,
                MessageBoxOptions.DefaultDesktopOnly);
            tcs.SetResult(r == DialogResult.Yes);
        }, null);
        return tcs.Task;
    }

    void Quit()
    {
        watcher.Dispose();
        relay.Dispose();
        server?.Dispose();
        tray.Visible = false;
        ExitThread();
    }
}
