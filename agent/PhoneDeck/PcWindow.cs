using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PhoneDeck;

/// PC 창: 연결 방식과 버튼 편집(웹 화면). WebView2가 없으면 기본 브라우저로 연다.
sealed class PcWindow : Form
{
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly string url;

    public PcWindow(string url)
    {
        this.url = url;
        Text = "PhoneDeck";
        Width = 1100;
        Height = 760;
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        Load += async (_, _) => await InitAsync();
    }

    async Task InitAsync()
    {
        try
        {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PhoneDeck", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await web.EnsureCoreWebView2Async(env);
            web.CoreWebView2.Settings.AreDevToolsEnabled = false;
            web.Source = new Uri(url);
        }
        catch (Exception)
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })?.Dispose();
            Close();
        }
    }
}
