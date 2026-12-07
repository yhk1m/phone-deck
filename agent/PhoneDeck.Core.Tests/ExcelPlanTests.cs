namespace PhoneDeck.Core.Tests;

public class ExcelPlanTests
{
    // 칸 내용: 숫자는 "n", 글자는 "t", 없으면 빈칸
    static (Func<int, int, bool> empty, Func<int, int, bool> num) Sheet(params (int r, int c, string v)[] cells)
    {
        var d = cells.ToDictionary(x => (x.r, x.c), x => x.v);
        return ((r, c) => !d.ContainsKey((r, c)), (r, c) => d.TryGetValue((r, c), out var v) && v == "n");
    }

    [Fact]
    public void ColumnGoesBelow()
    {
        var (e, n) = Sheet((1, 1, "n"), (2, 1, "n"), (3, 1, "n"));
        var p = ExcelPlan.Plan(1, 1, 3, 1, e, n)!;
        Assert.Equal(new ExcelPlan.Put(4, 1, 1, 1, 3, 1), Assert.Single(p));
    }

    [Fact]
    public void ColumnBelowTakenGoesRight()
    {
        var (e, n) = Sheet((1, 1, "n"), (2, 1, "n"), (3, 1, "n"), (4, 1, "t"));
        Assert.Equal(new ExcelPlan.Put(3, 2, 1, 1, 3, 1), Assert.Single(ExcelPlan.Plan(1, 1, 3, 1, e, n)!));
    }

    [Fact]
    public void RowGoesRightThenBelow()
    {
        var (e, n) = Sheet((2, 1, "n"), (2, 2, "n"), (2, 3, "n"));
        Assert.Equal(new ExcelPlan.Put(2, 4, 2, 1, 2, 3), Assert.Single(ExcelPlan.Plan(2, 1, 1, 3, e, n)!));
        var (e2, n2) = Sheet((2, 1, "n"), (2, 2, "n"), (2, 3, "n"), (2, 4, "t"));
        Assert.Equal(new ExcelPlan.Put(3, 3, 2, 1, 2, 3), Assert.Single(ExcelPlan.Plan(2, 1, 1, 3, e2, n2)!));
    }

    [Fact]
    public void NoEmptyCellIsNull()
    {
        var (e, n) = Sheet((1, 1, "n"), (2, 1, "n"), (3, 1, "t"), (2, 2, "t"));
        Assert.Null(ExcelPlan.Plan(1, 1, 2, 1, e, n));
    }

    [Fact]
    public void BlockSumsEachColumnBelow()
    {
        var (e, n) = Sheet((1, 1, "n"), (1, 2, "n"), (2, 1, "n"), (2, 2, "n"));
        var p = ExcelPlan.Plan(1, 1, 2, 2, e, n)!;
        Assert.Equal([new ExcelPlan.Put(3, 1, 1, 1, 2, 1), new ExcelPlan.Put(3, 2, 1, 2, 2, 2)], p);
    }

    [Fact]
    public void EmptySingleCellSumsNumbersAbove()
    {
        var (e, n) = Sheet((1, 1, "t"), (2, 1, "n"), (3, 1, "n"));
        Assert.Equal(new ExcelPlan.Put(4, 1, 2, 1, 3, 1), Assert.Single(ExcelPlan.Plan(4, 1, 1, 1, e, n)!));
    }

    [Fact]
    public void Addresses()
    {
        Assert.Equal("A1:A3", ExcelPlan.Address(1, 1, 3, 1));
        Assert.Equal("AB12", ExcelPlan.Address(12, 28, 12, 28));
        Assert.Equal("Z1:AA1", ExcelPlan.Address(1, 26, 1, 27));
    }
}
