using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace PhoneDeck.Core;

public sealed record LocalAddress(string Kind, string Ip, string Name);

public static class NetAddresses
{
    static readonly string[] SkipWords = ["Virtual", "Hyper-V", "VMware", "VirtualBox", "Loopback", "WSL", "Bluetooth"];

    public static string Classify(string description, string ip) =>
        description.Contains("Apple Mobile Device", StringComparison.OrdinalIgnoreCase) || ip.StartsWith("172.20.10.")
            ? "usb" : "wifi";

    public static List<LocalAddress> List()
    {
        var list = new List<LocalAddress>();
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up || ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            if (SkipWords.Any(w => ni.Description.Contains(w, StringComparison.OrdinalIgnoreCase))) continue;
            foreach (var ua in ni.GetIPProperties().UnicastAddresses)
            {
                if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                var ip = ua.Address.ToString();
                if (ip.StartsWith("169.254.")) continue;
                list.Add(new LocalAddress(Classify(ni.Description, ip), ip, ni.Name));
            }
        }
        return list;
    }

    /// USB 핫스팟 연결에 게이트웨이가 있으면 PC 인터넷이 폰 데이터를 쓸 수 있다
    public static bool UsbHasGateway()
    {
        foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != OperationalStatus.Up) continue;
            var props = ni.GetIPProperties();
            var isUsb = props.UnicastAddresses.Any(u => Classify(ni.Description, u.Address.ToString()) == "usb");
            if (isUsb && props.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(System.Net.IPAddress.Any)))
                return true;
        }
        return false;
    }
}
