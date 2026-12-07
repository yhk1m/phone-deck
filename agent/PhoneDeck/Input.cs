using System.Runtime.InteropServices;
using PhoneDeck.Core;
using static PhoneDeck.Native;

namespace PhoneDeck;

static class Input
{
    static INPUT Key(ushort vk, bool up) => new()
    {
        type = INPUT_KEYBOARD,
        U = new InputUnion
        {
            ki = new KEYBDINPUT
            {
                wVk = vk,
                dwFlags = (up ? KEYEVENTF_KEYUP : 0) | (KeyNames.IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0),
            },
        },
    };

    /// 누르기는 순서대로, 떼기는 거꾸로
    public static void SendCombo(IReadOnlyList<ushort> keys)
    {
        var list = new List<INPUT>();
        foreach (var k in keys) list.Add(Key(k, false));
        for (var i = keys.Count - 1; i >= 0; i--) list.Add(Key(keys[i], true));
        Send(list);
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

    static void Send(List<INPUT> list)
    {
        var arr = list.ToArray();
        if (SendInput((uint)arr.Length, arr, Marshal.SizeOf<INPUT>()) != arr.Length)
            throw new InvalidOperationException("SendInput blocked");
    }
}
