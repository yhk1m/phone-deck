using System.Runtime.InteropServices;
using PhoneDeck.Core;
using static PhoneDeck.Native;

namespace PhoneDeck;

static class Input
{
    // 키 위치 값(scan code)도 함께 보낸다. 일부 프로그램은 가상 키 값만으로는 단축키로 보지 않는다.
    static INPUT Key(ushort vk, bool up) => new()
    {
        type = INPUT_KEYBOARD,
        U = new InputUnion
        {
            ki = new KEYBDINPUT
            {
                wVk = vk,
                wScan = vk is >= 0xA6 and <= 0xB7 ? (ushort)0 : (ushort)MapVirtualKey(vk, 0), // 미디어 키는 위치 값 없이
                dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (KeyNames.IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0),
            },
        },
    };

    static readonly HashSet<ushort> Modifiers = [0x10, 0x11, 0x12, 0x5B];
    const int Gap = 12, Hold = 30;

    /// 사람이 누르듯 하나씩: 수식 키 누르기 → 잠깐 → 나머지 키 누르고 떼기 → 수식 키 떼기.
    /// 한 번에 몰아 보내면 엑셀처럼 키를 받을 때 Alt가 아직 눌려 있는지 다시 보는 프로그램이 조합을 놓친다.
    public static async Task SendComboAsync(IReadOnlyList<ushort> keys)
    {
        var mods = keys.Where(Modifiers.Contains).ToList();
        var rest = keys.Where(k => !Modifiers.Contains(k)).ToList();
        try
        {
            foreach (var m in mods) { Send([Key(m, false)]); await Task.Delay(Gap); }
            foreach (var k in rest)
            {
                Send([Key(k, false)]);
                await Task.Delay(Hold);
                Send([Key(k, true)]);
                await Task.Delay(Gap);
            }
            if (rest.Count == 0 && mods.Count > 0) await Task.Delay(Hold);
        }
        finally
        {
            // 중간에 실패해도 수식 키가 눌린 채 남지 않게
            for (var i = mods.Count - 1; i >= 0; i--) { try { Send([Key(mods[i], true)]); } catch { } }
        }
    }

    /// 한글 포함 글자를 그대로 입력
    public static void SendText(string text)
    {
        var list = new List<INPUT>();
        foreach (var ch in text)
        {
            foreach (var up in new[] { false, true })
                list.Add(new INPUT
                {
                    type = INPUT_KEYBOARD,
                    U = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE | (up ? KEYEVENTF_KEYUP : 0) } },
                });
        }
        Send(list);
    }

    static void Send(IEnumerable<INPUT> list)
    {
        var arr = list.ToArray();
        if (SendInput((uint)arr.Length, arr, Marshal.SizeOf<INPUT>()) != arr.Length)
            throw new InvalidOperationException("SendInput blocked");
    }
}
