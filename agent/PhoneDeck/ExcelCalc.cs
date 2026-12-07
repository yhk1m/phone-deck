using System.Runtime.InteropServices;
using PhoneDeck.Core;

namespace PhoneDeck;

/// 켜져 있는 엑셀에 직접 수식을 넣는다 (단축키가 막힌 엑셀에서도 되게).
static class ExcelCalc
{
    [DllImport("ole32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void CLSIDFromProgID(string progId, out Guid clsid);

    [DllImport("oleaut32.dll", PreserveSig = false)]
    static extern void GetActiveObject(ref Guid clsid, IntPtr reserved, [MarshalAs(UnmanagedType.IUnknown)] out object obj);

    /// 성공이면 null, 아니면 reason
    public static string? Run(string op)
    {
        if (!ExcelPlan.Functions.TryGetValue(op, out var fn)) return "failed";
        dynamic xl;
        try
        {
            CLSIDFromProgID("Excel.Application", out var clsid);
            GetActiveObject(ref clsid, IntPtr.Zero, out var o);
            xl = o;
        }
        catch (Exception) { return "excel_not_found"; }

        try
        {
            dynamic sel = xl.Selection;
            int r1 = sel.Row, c1 = sel.Column, rows = sel.Rows.Count, cols = sel.Columns.Count;
            if (rows > 10000 || cols > 1000) return "failed";
            dynamic ws = sel.Worksheet;
            int maxR = ws.Rows.Count, maxC = ws.Columns.Count;
            string Formula(int r, int c) => r < 1 || c < 1 || r > maxR || c > maxC ? "x" : (string)(ws.Cells[r, c].Formula ?? "");
            bool Empty(int r, int c) => Formula(r, c).Length == 0;
            bool Number(int r, int c) => r >= 1 && c >= 1 && r <= maxR && c <= maxC && ws.Cells[r, c].Value2 is double;

            var plan = ExcelPlan.Plan(r1, c1, rows, cols, Empty, Number);
            if (plan == null) return "no_empty_cell";
            foreach (var p in plan)
                ws.Cells[p.Row, p.Col].Formula = $"={fn}({ExcelPlan.Address(p.R1, p.C1, p.R2, p.C2)})";
            var first = plan[0];
            var last = plan[^1];
            ws.Range[ws.Cells[first.Row, first.Col], ws.Cells[last.Row, last.Col]].Select();
            return null;
        }
        catch (COMException ex) when ((uint)ex.HResult is 0x80010001 or 0x800AC472) { return "excel_busy"; } // 칸을 입력하는 중
        catch (Exception) { return "failed"; }
        finally { Marshal.FinalReleaseComObject(xl); }
    }
}
