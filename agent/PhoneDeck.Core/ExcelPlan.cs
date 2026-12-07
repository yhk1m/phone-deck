namespace PhoneDeck.Core;

/// 엑셀 합계를 어느 칸에 넣을지 정한다 (엑셀을 몰라도 시험할 수 있게 순수 함수로).
/// 행, 열은 1부터.
public static class ExcelPlan
{
    public sealed record Put(int Row, int Col, int R1, int C1, int R2, int C2);

    /// isEmpty(r, c): 값도 수식도 없는 칸. isNumber(r, c): 숫자가 든 칸.
    /// 넣을 빈칸이 없으면 null.
    public static List<Put>? Plan(int r1, int c1, int rows, int cols, Func<int, int, bool> isEmpty, Func<int, int, bool> isNumber)
    {
        int r2 = r1 + rows - 1, c2 = c1 + cols - 1;

        // 한 칸만 고름: 그 칸이 비었으면 위쪽(없으면 왼쪽)에 붙은 숫자들을 더해 그 칸에
        if (rows == 1 && cols == 1 && isEmpty(r1, c1))
        {
            var top = r1;
            while (top > 1 && isNumber(top - 1, c1)) top--;
            if (top < r1) return [new Put(r1, c1, top, c1, r1 - 1, c1)];
            var left = c1;
            while (left > 1 && isNumber(r1, left - 1)) left--;
            if (left < c1) return [new Put(r1, c1, r1, left, r1, c1 - 1)];
            return null;
        }

        // 세로로 고름 (한 칸 포함): 바로 아래, 아니면 마지막 칸 오른쪽
        if (cols == 1)
        {
            if (isEmpty(r2 + 1, c1)) return [new Put(r2 + 1, c1, r1, c1, r2, c1)];
            if (isEmpty(r2, c1 + 1)) return [new Put(r2, c1 + 1, r1, c1, r2, c1)];
            return null;
        }

        // 가로로 고름: 바로 오른쪽, 아니면 마지막 칸 아래
        if (rows == 1)
        {
            if (isEmpty(r1, c2 + 1)) return [new Put(r1, c2 + 1, r1, c1, r1, c2)];
            if (isEmpty(r1 + 1, c2)) return [new Put(r1 + 1, c2, r1, c1, r1, c2)];
            return null;
        }

        // 여러 줄 여러 칸: 열마다 아래 줄에, 아니면 줄마다 오른쪽 칸에
        if (Enumerable.Range(c1, cols).All(c => isEmpty(r2 + 1, c)))
            return Enumerable.Range(c1, cols).Select(c => new Put(r2 + 1, c, r1, c, r2, c)).ToList();
        if (Enumerable.Range(r1, rows).All(r => isEmpty(r, c2 + 1)))
            return Enumerable.Range(r1, rows).Select(r => new Put(r, c2 + 1, r, c1, r, c2)).ToList();
        return null;
    }

    public static string Col(int c)
    {
        var s = "";
        while (c > 0) { c--; s = (char)('A' + c % 26) + s; c /= 26; }
        return s;
    }

    public static string Address(int r1, int c1, int r2, int c2) =>
        r1 == r2 && c1 == c2 ? $"{Col(c1)}{r1}" : $"{Col(c1)}{r1}:{Col(c2)}{r2}";

    public static readonly Dictionary<string, string> Functions = new() { ["sum"] = "SUM", ["average"] = "AVERAGE" };
}
