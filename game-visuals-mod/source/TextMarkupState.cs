namespace ChartsHub.CloneHero.Visuals;

internal readonly record struct TextMarkupSample(string Content, bool RichText, bool VertexGradient);

internal sealed class TextMarkupState
{
    private TextMarkupSample current;
    internal bool VertexGradient => current.VertexGradient;
    internal bool HasGradientTag { get; private set; }
    internal bool HasEmbeddedColors { get; private set; }
    internal long Updates { get; private set; }
    internal TextMarkupState(TextMarkupSample initial) { Capture(initial); }
    internal bool Refresh(bool havePropertiesChanged, Func<TextMarkupSample> read)
    {
        // Clean render frames must not marshal a new native text string.
        if (!havePropertiesChanged) return false;
        var next = read();
        if (next == current) return false;
        Capture(next); Updates++; return true;
    }
    private void Capture(TextMarkupSample sample)
    {
        current = sample;
        HasGradientTag = sample.RichText && sample.Content.Contains("<gradient", StringComparison.OrdinalIgnoreCase);
        HasEmbeddedColors = sample.RichText && (HasGradientTag || sample.Content.Contains("<color", StringComparison.OrdinalIgnoreCase)
            || sample.Content.Contains("<#", StringComparison.Ordinal));
    }
}
