namespace ChartsHub.CloneHero.Visuals;

/// <summary>RGB-only ownership. Alpha belongs exclusively to the game's animation.</summary>
internal sealed class FretColorLease
{
    private readonly bool eligible;
    private bool hasExpected;
    private float expectedR, expectedG, expectedB;
    private int observations;
    internal bool Released { get; private set; }
    internal bool Stable => eligible && !Released && hasExpected && observations >= 2;
    internal FretColorLease(bool eligible) { this.eligible = eligible; }

    internal bool Observe(float r, float g, float b)
    {
        if (!eligible || Released) return false;
        if (hasExpected)
        {
            if (!VisualModel.SameRgb(r, g, b, expectedR, expectedG, expectedB)) { Released = true; return false; }
            observations = Math.Min(observations + 1, 10);
            return true;
        }
        if (!VisualModel.IsChromatic(r, g, b)) { Released = true; return false; }
        Expect(r, g, b);
        return true;
    }
    internal void Expect(float r, float g, float b)
    {
        if (!eligible || Released) return;
        expectedR = r; expectedG = g; expectedB = b; hasExpected = true;
    }
}
