namespace ChartsHub.CloneHero.Visuals;

// Observe native RGB and native alpha independently. A native fade can leave
// our painted RGB in place; a native RGB change can leave our painted alpha.
// Neither is evidence that the other painted component became the original.
internal sealed class TextColorBaseline
{
    internal float R { get; private set; }
    internal float G { get; private set; }
    internal float B { get; private set; }
    internal float A { get; private set; }
    private float expectedR, expectedG, expectedB, expectedA;

    internal TextColorBaseline(float r, float g, float b, float a)
    {
        R = expectedR = r; G = expectedG = g; B = expectedB = b; A = expectedA = a;
    }
    internal void Observe(float r, float g, float b, float a)
    {
        if (!VisualModel.SameRgb(r, g, b, expectedR, expectedG, expectedB)) { R = r; G = g; B = b; }
        if (Math.Abs(a - expectedA) > .0001f) A = a;
    }
    internal void Expect(float r, float g, float b, float a)
    { expectedR = r; expectedG = g; expectedB = b; expectedA = a; }
    internal (float R, float G, float B, float A) Restore(float r, float g, float b, float a)
    {
        Observe(r, g, b, a);
        bool ownsRgb = VisualModel.SameRgb(r, g, b, expectedR, expectedG, expectedB);
        bool ownsAlpha = Math.Abs(a - expectedA) <= .0001f;
        return (ownsRgb ? R : r, ownsRgb ? G : g, ownsRgb ? B : b, ownsAlpha ? A : a);
    }
}
