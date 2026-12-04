namespace ChartsHub.CloneHero.Visuals;

internal static class SustainMotion
{
    internal static float CycleSeconds(string animation) => animation switch
    {
        "doublePulse" => .86f,
        "shimmer" => 1.08f,
        "ramp" => 1.26f,
        _ => .92f
    };

    internal static float Sample(string animation, float progress)
    {
        if (!float.IsFinite(progress)) return 1;
        float phase = progress - MathF.Floor(progress);
        if (phase == 0) return 1;
        return animation switch
        {
            "pulse" => 1 + .52f * VisualModel.FlameEnvelope(phase, .28f, .39f, start: .05f, end: .91f),
            "doublePulse" => 1
                + .53f * VisualModel.FlameEnvelope(phase, .18f, .23f, start: .03f, end: .45f)
                + .38f * VisualModel.FlameEnvelope(phase, .61f, .69f, start: .46f, end: .96f),
            "shimmer" => 1
                + .18f * VisualModel.FlameEnvelope(phase, .20f, .73f, start: .04f, end: .97f)
                + .20f * VisualModel.FlameEnvelope(phase, .34f, .36f, start: .21f, end: .48f)
                + .12f * VisualModel.FlameEnvelope(phase, .67f, .72f, start: .52f, end: .88f),
            "ramp" => 1 + .62f * VisualModel.FlameEnvelope(phase, .74f, .80f, start: .06f, end: .99f),
            _ => 1
        };
    }
}
