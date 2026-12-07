namespace PhoneDeck.Core.Tests;

public class KeyNamesTests
{
    [Theory]
    [InlineData("Ctrl+Shift+S", new ushort[] { 0x11, 0x10, 0x53 })]
    [InlineData("ctrl + c", new ushort[] { 0x11, 0x43 })]
    [InlineData("Alt+F4", new ushort[] { 0x12, 0x73 })]
    [InlineData("F24", new ushort[] { 0x87 })]
    [InlineData("Win+Shift+Left", new ushort[] { 0x5B, 0x10, 0x25 })]
    [InlineData("Ctrl++", new ushort[] { 0x11, 0xBB })]
    [InlineData("Ctrl+-", new ushort[] { 0x11, 0xBD })]
    [InlineData("Alt+=", new ushort[] { 0x12, 0xBB })]
    [InlineData("Ctrl+0", new ushort[] { 0x11, 0x30 })]
    [InlineData("PageDown", new ushort[] { 0x22 })]
    [InlineData("B", new ushort[] { 0x42 })]
    public void Parses(string combo, ushort[] want) => Assert.Equal(want, KeyNames.Parse(combo));

    [Theory]
    [InlineData("")]
    [InlineData("Ctrl+")]
    [InlineData("Ctrl+Nope")]
    [InlineData("F25")]
    public void Rejects(string combo) => Assert.Throws<FormatException>(() => KeyNames.Parse(combo));

    [Fact]
    public void Extended() 
    {
        Assert.True(KeyNames.IsExtended(0x25));
        Assert.False(KeyNames.IsExtended(0x41));
    }
}
