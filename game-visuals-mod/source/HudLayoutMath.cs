namespace ChartsHub.CloneHero.Visuals;

internal static class HudLayoutMath
{
    internal static float ClampAxis(float center, float requestedOffset, float lowerExtent, float upperExtent)
    {
        double lower = float.IsFinite(lowerExtent) ? Math.Max(0f, lowerExtent) : 0;
        double upper = float.IsFinite(upperExtent) ? Math.Max(0f, upperExtent) : 0;
        double minimum = lower;
        double maximum = 1 - upper;
        if (minimum > maximum)
            return (float)(0.5 + (lower - upper) / 2);

        double position = float.IsFinite(center) ? center : 0.5;
        double offset = float.IsFinite(requestedOffset) ? requestedOffset : 0;
        return (float)Math.Clamp(position + offset, minimum, maximum);
    }
}
