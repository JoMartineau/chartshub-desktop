namespace ChartsHub.CloneHero.Visuals;

internal static class SparkMotion
{
    internal static SparkFrame Sample(string animation, float progress)
    {
        if (!float.IsFinite(progress)) return new(1, 1);
        if (animation == "explosion") return Explosion(progress);

        float phase = progress - MathF.Floor(progress);
        if (phase == 0) return new(1, 1);
        switch (animation)
        {
            case "fountain":
                float gather = VisualModel.FlameEnvelope(phase, .10f, .12f, end: .26f);
                float jet = VisualModel.FlameEnvelope(phase, .32f, .40f, start: .09f, end: .95f);
                return new(1 + .14f * gather - .28f * jet, 1 - .10f * gather + .68f * jet, 6 * jet);
            case "pulse":
                float beat = VisualModel.FlameEnvelope(phase, .25f, .34f, start: .04f, end: .92f);
                return new(1 + .32f * beat, 1 + .34f * beat);
            case "fan":
                float spread = VisualModel.FlameEnvelope(phase, .32f, .50f, start: .03f, end: .96f);
                return new(1 + .52f * spread, 1 - .11f * spread, 20 * spread * MathF.Sin(MathF.Tau * phase));
            case "flare":
                float flare = VisualModel.FlameEnvelope(phase, .18f, .24f, start: .02f, end: .76f);
                return new(1 + .64f * flare, 1 + .22f * flare);
            case "sweep":
                float sweep = VisualModel.FlameEnvelope(phase, .21f, .79f);
                return new(1 - .12f * sweep, 1 + .26f * sweep, 29 * sweep * MathF.Sin(MathF.Tau * (phase - .05f)));
            case "flutter":
                float drift = VisualModel.FlameEnvelope(phase, .22f, .64f, start: .02f, end: .97f);
                float flutter = drift * MathF.Sin(3 * MathF.Tau * (phase - .01f));
                return new(1 + .13f * drift + .07f * flutter, 1 + .20f * drift - .08f * flutter, 10 * flutter);
            case "ribbon":
                float ribbon = VisualModel.FlameEnvelope(phase, .30f, .64f, start: .05f, end: .98f);
                float curl = MathF.Sin(MathF.Tau * (phase - .13f));
                return new(1 - .24f * ribbon, 1 + .51f * ribbon, 24 * ribbon * curl);
            default:
                return new(1, 1);
        }
    }

    internal static float OverlayProgress(float progress)
    {
        // The two layers keep their native pivot. The accent catches up to the
        // main burst as it settles, with no phase jump when a loop restarts.
        float lag = VisualModel.FlameEnvelope(progress, .24f, .67f);
        return progress - .08f * lag;
    }

    private static SparkFrame Explosion(float progress)
    {
        if (!(progress > 0 && progress < 1)) return new(1, 1);
        float flash = VisualModel.FlameEnvelope(progress, .13f, .18f, start: .015f, end: .52f);
        float tail = VisualModel.FlameEnvelope(progress, .37f, .44f, start: .18f, end: .90f);
        return new(1 + .78f * flash - .22f * tail, 1 + .31f * flash + .45f * tail, 9 * tail);
    }
}
