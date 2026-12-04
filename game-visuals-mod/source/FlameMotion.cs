using static ChartsHub.CloneHero.Visuals.VisualModel;

namespace ChartsHub.CloneHero.Visuals;

internal static class FlameMotion
{
    internal static FlameFrame Sample(string animation, float progress)
    {
        if (!(progress > 0 && progress < 1)) return new(1, 1);

        switch (animation)
        {
            case "burst":
                // The base opens at contact and the tip keeps rising as it closes.
                float opening = FlameEnvelope(progress, .10f, .14f, end: .35f);
                float lift = FlameEnvelope(progress, .23f, .30f, start: .05f, end: .87f);
                return new(1 + .34f * opening - .12f * lift, 1 + .52f * lift, TravelY: .16f * lift);
            case "sway":
                float sway = MathF.Sin(MathF.Tau * progress) * FlameEnvelope(progress, .19f, .81f);
                return new(1 - .12f * MathF.Abs(sway), 1 + .13f * MathF.Abs(sway), -22f * sway, .22f * sway);
            case "doublePulse":
                float leadPulse = FlameEnvelope(progress, .15f, .20f, end: .47f);
                float echoPulse = FlameEnvelope(progress, .61f, .66f, start: .48f, end: .96f);
                return new(1 + .38f * leadPulse + .26f * echoPulse,
                    1 + .43f * leadPulse + .35f * echoPulse, TravelY: .08f * leadPulse + .11f * echoPulse);
            case "bounce":
                float hop = FlameEnvelope(progress, .24f, .33f, end: .65f);
                float landing = FlameEnvelope(progress, .68f, .74f, start: .55f, end: .92f);
                return new(1 - .14f * hop + .26f * landing,
                    1 + .18f * hop - .17f * landing, TravelY: .39f * hop);
            case "swirl":
                float turn = FlameEnvelope(progress, .37f, .53f, end: .94f);
                float across = MathF.Sin(MathF.Tau * progress) * turn;
                return new(1 - .20f * turn, 1 + .23f * turn, 40f * turn, .24f * across, .21f * turn);
            case "ripple":
                float outward = FlameEnvelope(progress, .12f, .17f, end: .44f);
                float upward = FlameEnvelope(progress, .48f, .59f, start: .33f, end: .91f);
                return new(1 + .40f * outward - .14f * upward, 1 - .14f * outward + .31f * upward,
                    TravelY: .12f * upward);
            case "comet":
                float tail = FlameEnvelope(progress, .39f, .48f, start: .05f);
                float departure = tail * tail;
                return new(1 - .28f * departure, 1 + .51f * tail, -26f * departure, -.34f * departure, .55f * departure);
            case "impact":
                float contact = FlameEnvelope(progress, .09f, .14f, end: .33f);
                float rebound = FlameEnvelope(progress, .36f, .44f, start: .14f, end: .86f);
                return new(1 + .53f * contact - .16f * rebound, 1 - .20f * contact + .41f * rebound,
                    TravelY: .15f * rebound);
            case "fan":
                float spread = FlameEnvelope(progress, .22f, .47f, end: .92f);
                float sweep = MathF.Cos(MathF.PI * progress / .82f) * spread;
                return new(1 + .56f * spread, 1 - .09f * spread, -26f * sweep, .16f * sweep, .08f * spread);
            case "arc":
                float arc = FlameEnvelope(progress, .32f, .54f, end: .95f);
                float approach = FlameEnvelope(progress, .16f, .20f, end: .52f);
                return new(1 - .15f * approach, 1 + .30f * arc, -21f * arc, .35f * arc, .31f * arc);
            case "twist":
                float coil = FlameEnvelope(progress, .20f, .80f, end: .98f);
                float twist = MathF.Sin(MathF.Tau * progress) * coil;
                return new(1 - .23f * twist * twist, 1 + .27f * coil, 36f * twist, TravelY: .07f * coil);
            case "breath":
                float breath = FlameEnvelope(progress, .43f, .48f, start: .05f);
                return new(1 + .35f * breath, 1 + .34f * breath, TravelY: .06f * breath);
            case "wave":
                float current = FlameEnvelope(progress, .14f, .72f, end: .98f);
                float drift = MathF.Sin(1.5f * MathF.Tau * progress) * current * (1 - .46f * progress);
                return new(1 + .10f * drift, 1 + .20f * current, -20f * drift, .31f * drift, .11f * current);
            default:
                return new(1, 1);
        }
    }
}
