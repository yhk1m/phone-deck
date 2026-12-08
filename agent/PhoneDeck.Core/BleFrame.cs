// © 2026 김용현
using System.Text;

namespace PhoneDeck.Core;

/// 블루투스는 한 번에 보내는 양이 작아서 메시지를 조각으로 나눈다.
/// 조각 첫 바이트가 1이면 더 있고 0이면 마지막, 나머지는 UTF-8 바이트.
public static class BleFrame
{
    /// 조각 하나에 머리 1바이트를 포함해 size바이트까지
    public static List<byte[]> Split(string text, int size)
    {
        var body = Encoding.UTF8.GetBytes(text);
        var n = Math.Max(1, size - 1);
        var list = new List<byte[]>();
        var i = 0;
        do
        {
            var len = Math.Min(n, body.Length - i);
            var c = new byte[len + 1];
            c[0] = (byte)(i + len < body.Length ? 1 : 0);
            Array.Copy(body, i, c, 1, len);
            list.Add(c);
            i += len;
        } while (i < body.Length);
        return list;
    }
}

/// 조각을 이어 붙여 메시지 하나를 돌려준다. 너무 길면 그 메시지는 버린다.
public sealed class BleAssembler(int max = 1_000_000)
{
    readonly MemoryStream buf = new();
    bool over;

    public string? Push(byte[] chunk)
    {
        if (chunk.Length == 0) return null;
        if (!over)
        {
            buf.Write(chunk, 1, chunk.Length - 1);
            if (buf.Length > max) { over = true; buf.SetLength(0); }
        }
        if (chunk[0] != 0) return null;
        var text = over ? null : Encoding.UTF8.GetString(buf.GetBuffer(), 0, (int)buf.Length);
        buf.SetLength(0);
        over = false;
        return text;
    }
}
