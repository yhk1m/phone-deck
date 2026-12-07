namespace PhoneDeck;

static class Program
{
    [STAThread]
    static void Main()
    {
        using var mutex = new Mutex(true, "PhoneDeck.Agent.SingleInstance", out var first);
        if (!first) return;
        ApplicationConfiguration.Initialize();
        Application.Run(new TrayApp());
    }
}
