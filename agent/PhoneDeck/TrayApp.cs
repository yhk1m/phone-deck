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
    readonly BleServer ble;
    readonly ForegroundWatcher watcher;
    readonly SynchronizationContext ui;
    PcWindow? window;
    EventWaitHandle? openSignal;

    static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    readonly bool afterUpdate;
    readonly System.Windows.Forms.Timer updateTimer = new() { Interval = 6 * 60 * 60 * 1000 };
    Updater.Release? askedFor;
    bool updating;

    public TrayApp(bool afterUpdate = false)
    {
        this.afterUpdate = afterUpdate;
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
        var api = new LocalApi(settings, SaveSettings, pairing, () => relay.Connected, relay.Restart) { Version = Updater.Current.ToString() };
        api.CheckUpdate = () => ui.Post(_ => _ = CheckUpdateAsync(manual: true), null);

        tray = new NotifyIcon
        {
            Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!) ?? SystemIcons.Application,
            Text = "PhoneDeck",
            Visible = true,
            ContextMenuStrip = new ContextMenuStrip(),
        };
        tray.ContextMenuStrip.Items.Add("연결과 편집 열기", null, (_, _) => OpenWindow());
        tray.ContextMenuStrip.Items.Add("설정 파일 폴더 열기", null, (_, _) =>
        {
            try { System.Diagnostics.Process.Start("explorer.exe", dir); } catch { }
        });
        tray.ContextMenuStrip.Items.Add("업데이트 확인", null, (_, _) => _ = CheckUpdateAsync(manual: true));
        tray.ContextMenuStrip.Items.Add($"버전 {Updater.Current}", null, null).Enabled = false;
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

        // 블루투스: 안드로이드 크롬이 인터넷 없이 붙는다. 못 쓰는 PC면 상태만 unsupported
        ble = new BleServer(settings, engine, Now);
        api.BleState = () => ble.State;
        _ = ble.StartAsync();

        relay.StateChanged += UpdateTrayText;
        relay.Restart();
        watcher = new ForegroundWatcher(engine.OnAppChanged);
        UpdateTrayText();

        // 사용자가 exe를 직접 눌러 켰으니 창을 연다. 두 번째로 누르면 켜져 있는 쪽이 창을 연다.
        openSignal = new EventWaitHandle(false, EventResetMode.AutoReset, Program.OpenSignalName);
        ThreadPool.RegisterWaitForSingleObject(openSignal, (_, _) => ui.Post(_ => OpenWindow(), null), null, -1, false);
        Shortcut.EnsureStartMenu();
        OpenWindow();
        if (afterUpdate)
            tray.ShowBalloonTip(4000, $"PhoneDeck {Updater.Current}으로 업데이트했어요", "폰 연결은 그대로 이어져요.", ToolTipIcon.Info);
        else
            tray.ShowBalloonTip(4000, "PhoneDeck이 켜졌어요", "창을 닫아도 여기 작업 표시줄 아이콘에 남아 있어요. 다시 열려면 아이콘을 두 번 눌러요.", ToolTipIcon.Info);
        updateTimer.Tick += (_, _) => _ = CheckUpdateAsync(manual: false);
        updateTimer.Start();
        _ = Task.Delay(5000).ContinueWith(_ => ui.Post(_ => _ = CheckUpdateAsync(manual: false), null));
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

    async Task CheckUpdateAsync(bool manual)
    {
        if (updating) return;
        updating = true;
        try
        {
            var rel = await Updater.CheckAsync();
            if (rel == null)
            {
                if (manual) MessageBox.Show($"지금 버전 {Updater.Current}이 가장 새 버전이에요.", "PhoneDeck", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            // 자동 확인에서는 한 번 "나중에"를 고른 버전을 다시 묻지 않는다
            if (!manual && askedFor?.Version == rel.Version) return;
            askedFor = rel;
            var notes = rel.Notes.Length > 600 ? rel.Notes[..600] + "..." : rel.Notes;
            var r = MessageBox.Show(
                $"새 버전 {rel.Version}이 나왔어요. 지금 버전은 {Updater.Current}이에요.\n\n{notes}\n\n지금 업데이트할까요? 받는 데 몇 초 걸리고, 끝나면 저절로 다시 켜져요.",
                "PhoneDeck 업데이트", MessageBoxButtons.YesNo, MessageBoxIcon.Information, MessageBoxDefaultButton.Button1,
                MessageBoxOptions.DefaultDesktopOnly);
            if (r != DialogResult.Yes) return;
            tray.Text = "PhoneDeck: 업데이트 받는 중";
            if (await Updater.InstallAsync(rel)) Quit();
        }
        catch (Exception ex)
        {
            CrashLog.Write(ex);
            MessageBox.Show($"업데이트하지 못했어요. 지금 버전을 그대로 쓸 수 있어요.\n\n{ex.Message}\n\nGitHub에서 직접 받아도 돼요.\nhttps://github.com/yhk1m/phone-deck/releases/latest",
                "PhoneDeck", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            UpdateTrayText();
        }
        finally { updating = false; }
    }

    void Quit()
    {
        updateTimer.Stop();
        watcher.Dispose();
        relay.Dispose();
        server?.Dispose();
        ble.Dispose();
        tray.Visible = false;
        ExitThread();
    }
}
