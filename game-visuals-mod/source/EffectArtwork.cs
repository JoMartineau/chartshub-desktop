namespace ChartsHub.CloneHero.Visuals;

internal static class EffectArtwork
{
    internal const int LightningFrameCount = 8;

    internal static bool IsLightning(string design) =>
        design is "lightning.forks" or "lightning.arc" or "lightning.shockwave" or "lightning.shower" or "lightning.comet"
            or "lightning.spiral" or "lightning.crossStrike" or "lightning.ricochet" or "lightning.crown" or "lightning.cascade";

    internal static byte[]? CreateImage(string design, int width, int height)
    {
        int separator = design.IndexOf('@');
        string effect = separator < 0 ? design : design[..separator];
        bool lightning = IsLightning(effect);
        if (!lightning && effect is not ("flame.plasma" or "flame.fire" or "flame.flare" or
            "spark.shards" or "spark.embers" or "spark.bolts")) return null;

        var canvas = new Canvas(width, height);
        if (!lightning)
        {
            DrawHit(canvas, effect);
            return canvas.Encode();
        }

        float phase = 2f / (LightningFrameCount - 1);
        if (separator >= 0)
        {
            if (separator + 2 != design.Length
                || design[separator + 1] < '0' || design[separator + 1] >= '0' + LightningFrameCount)
                throw new ArgumentException("Unknown effect frame.", nameof(design));
            phase = (design[separator + 1] - '0') / (float)(LightningFrameCount - 1);
        }
        switch (effect)
        {
            case "lightning.forks": DrawForks(canvas, phase); break;
            case "lightning.arc": DrawArc(canvas, phase); break;
            case "lightning.shockwave": DrawShockwave(canvas, phase); break;
            case "lightning.shower": DrawShower(canvas, phase); break;
            case "lightning.comet": DrawComet(canvas, phase); break;
            case "lightning.spiral": DrawSpiral(canvas, phase); break;
            case "lightning.crossStrike": DrawCrossStrike(canvas, phase); break;
            case "lightning.ricochet": DrawRicochet(canvas, phase); break;
            case "lightning.crown": DrawCrown(canvas, phase); break;
            case "lightning.cascade": DrawCascade(canvas, phase); break;
        }
        return canvas.Encode();
    }

    private static void DrawForks(Canvas canvas, float phase)
    {
        float growth = .24f + .76f * Rise(phase, .35f);
        float opacity = Flash(phase, .24f);
        float drift = .12f * Ease(phase);
        float tremor = MathF.Sin(phase * MathF.PI * 5) * .035f * (1 - phase);
        Point root = new(-.12f + drift, -.66f);
        Point first = new(-.27f + drift, -.66f + .23f * growth);
        Point split = new(.03f + drift + tremor, -.66f + .43f * growth);
        Point third = new(-.04f + drift, -.66f + .69f * growth);
        Point tip = new(.40f + drift, -.66f + 1.33f * growth);
        canvas.Stroke(root, first, .072f, .048f, opacity);
        canvas.Stroke(first, split, .048f, .052f, opacity);
        canvas.Stroke(split, third, .052f, .034f, opacity);
        canvas.Stroke(third, tip, .034f, .008f, opacity * .94f);

        Point right = new(.35f + drift, split.Y + .05f * growth);
        Point rightTip = new(.61f + drift, right.Y + .30f * growth);
        canvas.Stroke(split, right, .045f, .026f, opacity * .84f);
        canvas.Stroke(right, rightTip, .026f, .006f, opacity * .69f);
        Point left = new(-.36f + drift, third.Y + .14f * growth);
        canvas.Stroke(third, left, .032f, .021f, opacity * .84f);
        canvas.Stroke(left, new(-.58f + drift, left.Y + .17f * growth), .021f, .006f, opacity * .64f);
        canvas.Pin(root, .074f, opacity);
        canvas.Pin(new(.63f + drift, rightTip.Y + .14f * growth), .017f, opacity * phase);
    }

    private static void DrawArc(Canvas canvas, float phase)
    {
        float opening = .30f + .70f * Rise(phase, .36f);
        float fade = Flash(phase, .18f);
        float lift = .23f * Ease(phase);
        Point Arc(float t) => new(
            -.57f + .94f * t + .11f * MathF.Sin(MathF.PI * t),
            -.55f + lift + .94f * opening * MathF.Sin(2.45f * t));
        float head = .43f + .57f * Rise(phase, .45f);
        float tail = .47f * Ease((phase - .24f) / .76f);
        canvas.Curve(Arc, tail, head, 14, .027f, .063f, fade);
        canvas.Pin(Arc(head), .058f, fade);

        // A thinner broken echo traces the inner curve after the leading arc.
        float echo = fade * .48f * Ease(phase * 4);
        Point Echo(float t)
        {
            Point p = Arc(t);
            return new(p.X - .08f, p.Y - .13f * opening);
        }
        canvas.Curve(Echo, head * .45f, head * .69f, 5, .013f, .025f, echo);
        canvas.Curve(Echo, head * .75f, head * .92f, 4, .02f, .009f, echo);
    }

    private static void DrawShockwave(Canvas canvas, float phase)
    {
        float spread = 1 - (1 - phase) * (1 - phase);
        float width = .18f + .67f * spread;
        float height = .085f + .32f * spread;
        float lift = -.52f + .19f * spread;
        float fade = Flash(phase, .31f);
        Point Ring(float t) => new(width * MathF.Cos(t), lift + height * MathF.Sin(t));
        // The front edge carries the impact. Break the rear into two short
        // arcs so the middle of the effect stays clear.
        canvas.Curve(Ring, MathF.PI, MathF.Tau, 18, .048f, .026f, fade);
        canvas.Curve(Ring, .09f, 1.24f, 8, .026f, .017f, fade * .68f);
        canvas.Curve(Ring, 1.91f, 3.04f, 8, .016f, .027f, fade * .68f);
        if (phase < .42f)
        {
            float echo = .64f * fade * (1 - Ease(phase / .42f));
            canvas.Pin(new(0, -.52f), .066f, echo);
            canvas.Stroke(new(-.17f, -.52f), new(.16f, -.52f), .014f, .007f, echo);
        }
        else
        {
            Point Echo(float t) => new(width * .7f * MathF.Cos(t), lift + .06f + height * .67f * MathF.Sin(t));
            canvas.Curve(Echo, MathF.PI * 1.08f, MathF.PI * 1.91f, 12, .025f, .009f, fade * .48f);
        }
    }

    private static void DrawShower(Canvas canvas, float phase)
    {
        const int count = 9;
        for (int index = 0; index < count; index++)
        {
            float spread = (index - (count - 1) / 2f) / ((count - 1) / 2f);
            float weight = ((index * 7 + 2) % 11) / 10f;
            float t = Math.Clamp((phase - .14f * weight) / (1 - .14f * weight), 0, 1);
            float lift = .50f + .38f * weight;
            Point Flight(float age) => new(spread * (.11f + .61f * age),
                -.59f + lift * (2.5f * age - 1.63f * age * age));
            float trail = .11f * (1 - .6f * t);
            float fade = Flash(t, .15f) * (.64f + .26f * weight) * (.32f + .68f * Rise(phase, .16f));
            float size = (.024f + .018f * weight) * (1 - .50f * t);
            canvas.Stroke(Flight(t - trail), Flight(t), size * .26f, size, fade);
            if (index % 3 == 1)
                canvas.Pin(Flight(t + .055f), size * .49f, fade * .68f);
        }
        canvas.Pin(new(0, -.59f), .080f, .94f * (1 - Rise(phase, .46f)));
    }

    private static void DrawComet(Canvas canvas, float phase)
    {
        Point Flight(float t) => new(-.42f + 1.03f * t * t, -.59f + 1.27f * t - .16f * t * t);
        float head = .2f + .8f * (1 - MathF.Pow(1 - phase, 1.5f));
        float tail = MathF.Max(0, head - .48f + .16f * phase);
        float fade = Flash(phase, .26f);
        canvas.Curve(Flight, tail, head, 11, .006f, .069f * (1 - .31f * phase), fade);
        canvas.Pin(Flight(head), .074f * (1 - .38f * phase), fade);

        Point Echo(float t)
        {
            Point p = Flight(t);
            return new(p.X - .15f * t, p.Y + .05f + .095f * t);
        }
        canvas.Curve(Echo, tail + .05f, head * .93f, 8, .006f, .027f, .62f * fade);
        for (int index = 0; index < 3; index++)
        {
            Point ember = Flight(MathF.Max(0, head - .24f - .11f * index));
            ember = new(ember.X + .09f + .052f * index, ember.Y - .056f * index);
            canvas.Pin(ember, .018f + .003f * (2 - index), fade * (.62f - .12f * index));
        }
    }

    private static void DrawSpiral(Canvas canvas, float phase)
    {
        float fade = Flash(phase, .26f);
        float head = .27f + .73f * Rise(phase, .67f);
        float tail = .73f * Ease((phase - .25f) / .75f);
        float rotation = -3.4f * phase;
        Point Coil(float t, float offset) => new(
            (.24f + .20f * MathF.Sin(MathF.PI * t)) * MathF.Sin(MathF.Tau * 1.7f * t + rotation + offset),
            -.67f + 1.32f * t);

        // The two strands wind in opposite banks around the same rising front.
        canvas.Curve(t => Coil(t, 0), tail, head, 20, .020f, .061f, fade);
        canvas.Curve(t => Coil(t, MathF.PI), tail + .035f, head - .09f, 16, .016f, .039f, fade * .73f);
        canvas.Pin(Coil(head, 0), .059f, fade);
        canvas.Pin(Coil(head - .09f, MathF.PI), .033f, fade * .63f);
        float sparkT = MathF.Max(tail, head - .26f);
        Point spark = Coil(sparkT, .55f);
        canvas.Stroke(spark, new(spark.X + .12f, spark.Y + .07f), .012f, .005f, fade * .55f);
    }

    private static void DrawCrossStrike(Canvas canvas, float phase)
    {
        float fade = Flash(phase, .28f);
        float advance = .32f + .68f * Rise(phase, .52f);
        float tail = .65f * Ease((phase - .36f) / .64f);
        for (int direction = -1; direction <= 1; direction += 2)
        {
            float head = advance - (direction < 0 ? .035f : 0);
            // A quiet center lets the two channels meet at the same impact point.
            Point Beam(float t)
            {
                float legs = MathF.Min(1, MathF.Abs(t - .5f) * 4);
                float kink = .082f * MathF.Sin(5 * MathF.PI * t) * legs;
                return new(direction * (-.69f + 1.38f * t + kink), .55f - 1.15f * t);
            }
            canvas.Curve(Beam, tail, head, 17, .018f, .056f, fade);
            canvas.Pin(Beam(head), .046f, fade * .86f);
        }

        float impact = fade * Ease(1 - MathF.Abs(phase - .28f) / .21f);
        Point center = new(0, -.025f);
        canvas.Pin(center, .092f, impact);
        canvas.Stroke(new(-.24f, -.025f), new(-.103f, -.025f), .011f, .024f, impact * .8f);
        canvas.Stroke(new(.24f, -.025f), new(.103f, -.025f), .011f, .024f, impact * .8f);
    }

    private static void DrawRicochet(Canvas canvas, float phase)
    {
        float fade = Flash(phase, .42f);
        float head = .12f + .88f * phase;
        float tail = MathF.Max(0, head - (.28f - .09f * phase));
        Point left = new(-.68f, -.57f);
        Point right = new(.42f, -.42f);
        Point rebound = new(-.29f, -.31f);
        Point end = new(.69f, -.21f);
        Point Flight(float t)
        {
            if (t < .36f) return Hop(left, right, t / .36f, .37f);
            if (t < .68f) return Hop(right, rebound, (t - .36f) / .32f, .34f);
            return Hop(rebound, end, (t - .68f) / .32f, .28f);
        }
        canvas.Curve(Flight, tail, head, 14, .009f, .049f, fade);
        canvas.Pin(Flight(head), .073f * (1 - .21f * phase), fade);

        void Contact(Point point, float at, float direction)
        {
            float age = head - at;
            if (age < 0 || age >= .24f) return;
            float echo = .86f * fade * (1 - Ease(age / .24f));
            float spread = .10f + age * .7f;
            canvas.Pin(point, .046f, echo);
            canvas.Stroke(point, new(point.X + direction * spread, point.Y + .13f + age * .18f),
                .026f, .006f, echo);
            canvas.Stroke(point, new(point.X - direction * spread * .8f, point.Y - .07f),
                .023f, .007f, echo * .78f);
        }
        Contact(left, 0, -1);
        Contact(right, .36f, 1);
        Contact(rebound, .68f, -1);
    }

    private static Point Hop(Point from, Point to, float fraction, float height) => new(
        from.X + (to.X - from.X) * fraction,
        from.Y + (to.Y - from.Y) * fraction + 4 * height * fraction * (1 - fraction));

    private static void DrawCrown(Canvas canvas, float phase)
    {
        float fade = Flash(phase, .33f);
        float spread = .35f + .65f * Rise(phase, .48f);
        float height = .32f + .68f * Rise(phase, .42f);
        Point Place(float x, float y) => new(spread * x, -.56f + height * y);
        Point central = Place(0, 1.24f);
        for (int direction = -1; direction <= 1; direction += 2)
        {
            Point shoulder = Place(direction * .68f, .18f);
            Point outerTip = Place(direction * .70f, .99f);
            Point notch = Place(direction * .30f, .58f);
            canvas.Stroke(shoulder, outerTip, .031f, .051f, fade * .86f);
            canvas.Stroke(outerTip, notch, .048f, .024f, fade * .79f);
            canvas.Stroke(notch, central, .027f, .047f, fade);
            canvas.Pin(outerTip, .051f, fade * .94f);
            canvas.Pin(Place(direction * .51f, 1.17f + .10f * phase), .021f, fade * .62f);
        }

        canvas.Curve(t => Place(t, .19f - .23f * t * t), -.71f, .71f, 12, .036f, .036f, fade);
        canvas.Curve(t => Place(t, .01f - .14f * t * t), -.54f, .54f, 9, .014f, .014f, fade * .52f);
        canvas.Pin(central, .060f, fade);
        canvas.Pin(Place(0, .50f), .033f, fade * .71f);
    }

    private static void DrawCascade(Canvas canvas, float phase)
    {
        float fade = Flash(phase, .23f);
        const int count = 7;
        for (int index = 0; index < count; index++)
        {
            float rank = ((index * 5 + 3) % count) / (count - 1f);
            float lag = .13f * rank;
            float fall = Math.Clamp((phase - lag) / (1 - lag), 0, 1);
            float head = .18f + .82f * fall;
            float tail = MathF.Max(0, head - (.21f + .19f * fall));
            float x = -.66f + .22f * index;
            float sway = (index % 2 == 0 ? 1 : -1) * (.045f + .025f * rank);
            Point Track(float t) => new(
                x + sway * MathF.Sin(4.5f * MathF.PI * t),
                .64f - .16f * rank - (.92f + .24f * rank) * (.71f * t + .29f * t * t));
            float light = fade * (.55f + .45f * rank) * (.42f + .58f * Rise(phase, .17f));
            canvas.Curve(Track, tail, head, 9, .005f, .033f + .015f * rank, light);
            canvas.Pin(Track(head), .032f, light * .92f);
            if (index % 2 == 1)
            {
                Point echo = Track(MathF.Max(.02f, tail - .09f));
                canvas.Pin(new(echo.X + sway, echo.Y + .035f), .015f, light * .63f);
            }
        }
    }

    private static void DrawHit(Canvas canvas, string effect)
    {
        switch (effect)
        {
            case "flame.plasma":
                canvas.Curve(t => new(.22f * MathF.Sin(t * 4.8f), -.68f + 1.32f * t),
                    0, 1, 12, .21f, .023f, .96f);
                canvas.Curve(t => new(-.11f - .21f * MathF.Sin(t * 3.2f), -.65f + .96f * t),
                    0, 1, 9, .11f, .015f, .74f);
                canvas.Pin(new(.15f, .57f), .029f, .71f);
                break;
            case "flame.fire":
                canvas.Curve(t => new(-.16f * MathF.Sin(t * 3.9f) + .18f * t, -.65f + 1.23f * t),
                    0, 1, 14, .29f, .022f, .98f);
                canvas.Curve(t => new(.12f * t + .17f * MathF.Sin(t * 2.5f), -.63f + .86f * t),
                    0, 1, 10, .17f, .012f, .81f);
                canvas.Pin(new(.34f, .38f), .037f, .66f);
                canvas.Pin(new(-.22f, .54f), .023f, .58f);
                break;
            case "flame.flare":
                canvas.Stroke(new(0, -.65f), new(.02f, .60f), .12f, .018f, 1);
                canvas.Stroke(new(-.05f, -.65f), new(-.47f, .22f), .081f, .01f, .82f);
                canvas.Stroke(new(.08f, -.65f), new(.49f, .32f), .079f, .013f, .87f);
                canvas.Stroke(new(-.14f, -.65f), new(-.52f, -.18f), .055f, .009f, .66f);
                canvas.Stroke(new(.18f, -.65f), new(.61f, -.07f), .053f, .009f, .66f);
                canvas.Pin(new(0, -.65f), .17f, .96f);
                break;
            case "spark.shards":
                canvas.Stroke(new(0, -.53f), new(-.40f, .29f), .042f, .014f, .89f);
                canvas.Stroke(new(.02f, -.39f), new(.17f, .63f), .069f, .010f, .98f);
                canvas.Stroke(new(.24f, -.31f), new(.55f, .34f), .046f, .008f, .77f);
                canvas.Pin(new(-.51f, .49f), .027f, .71f);
                break;
            case "spark.embers":
                canvas.Pin(new(-.38f, -.37f), .085f, .96f);
                canvas.Pin(new(.3f, -.46f), .068f, .92f);
                canvas.Pin(new(.45f, .05f), .065f, .88f);
                canvas.Pin(new(-.51f, .15f), .041f, .82f);
                canvas.Pin(new(.01f, .37f), .052f, .86f);
                canvas.Pin(new(.20f, .66f), .028f, .67f);
                break;
            case "spark.bolts":
                Point basePoint = new(-.03f, -.62f), joint = new(-.24f, -.22f), split = new(.08f, .06f);
                canvas.Stroke(basePoint, joint, .067f, .06f, .96f);
                canvas.Stroke(joint, split, .06f, .035f, .97f);
                canvas.Stroke(split, new(-.22f, .53f), .035f, .009f, .91f);
                canvas.Stroke(joint, new(.32f, -.15f), .033f, .028f, .74f);
                canvas.Stroke(new(.32f, -.15f), new(.53f, .24f), .028f, .007f, .71f);
                canvas.Pin(new(.26f, .37f), .025f, .72f);
                break;
        }
    }

    private static float Rise(float value, float end) => Ease(value / end);
    private static float Flash(float phase, float releaseStart) => (.78f + .22f * Rise(phase, .16f))
        * (1 - .98f * Ease((phase - releaseStart) / (1 - releaseStart)));

    private static float Ease(float value)
    {
        float t = Math.Clamp(value, 0, 1);
        return t * t * (3 - 2 * t);
    }

    private readonly record struct Point(float X, float Y);

    // Keep the atlas grayscale. The game renderer still owns the selected RGB.
    private sealed class Canvas
    {
        private const float Halo = .064f;
        private readonly int width, height;
        private readonly float yMetric, antialias;
        private readonly byte[] pixels;

        internal Canvas(int width, int height)
        {
            this.width = width;
            this.height = height;
            yMetric = Math.Clamp(height / (float)width, .67f, 1.8f);
            antialias = 1.3f / Math.Min(width, height);
            pixels = new byte[width * height * 4];
        }

        internal byte[] Encode() => VisualArtPng.Encode(width, height, pixels);

        internal void Pin(Point center, float radius, float opacity) =>
            Stroke(center, center, radius, radius, opacity);

        internal void Curve(Func<float, Point> position, float from, float to, int steps, float startRadius,
            float endRadius, float opacity)
        {
            if (!(to > from) || opacity <= 0) return;
            var previous = position(from);
            float previousRadius = startRadius;
            for (int step = 1; step <= steps; step++)
            {
                float t = step / (float)steps;
                var next = position(from + (to - from) * t);
                float radius = startRadius + (endRadius - startRadius) * t;
                Stroke(previous, next, previousRadius, radius, opacity);
                previous = next;
                previousRadius = radius;
            }
        }

        internal void Stroke(Point start, Point end, float startRadius, float endRadius, float opacity)
        {
            if (opacity <= 0) return;
            float reach = Math.Max(startRadius, endRadius) + Halo + antialias;
            int left = Pixel(MathF.Min(start.X, end.X) - reach, width);
            int right = Pixel(MathF.Max(start.X, end.X) + reach, width);
            int top = Pixel(-MathF.Max(start.Y, end.Y) - reach / yMetric, height);
            int bottom = Pixel(-MathF.Min(start.Y, end.Y) + reach / yMetric, height);
            float deltaX = end.X - start.X, deltaY = (end.Y - start.Y) * yMetric;
            float length = deltaX * deltaX + deltaY * deltaY;
            for (int row = top; row <= bottom; row++)
            {
                float y = (1 - 2f * (row + .5f) / height - start.Y) * yMetric;
                for (int column = left; column <= right; column++)
                {
                    float x = 2f * (column + .5f) / width - 1 - start.X;
                    float t = length > 0 ? Math.Clamp((x * deltaX + y * deltaY) / length, 0, 1) : 0;
                    float ox = x - t * deltaX, oy = y - t * deltaY;
                    float distance = MathF.Sqrt(ox * ox + oy * oy) - (startRadius + t * (endRadius - startRadius));
                    float light = Ease(.5f - distance / (2 * antialias));
                    float halo = .26f * Ease(1 - Math.Max(0, distance) / Halo);
                    byte coverage = Channel(opacity * Math.Max(light, halo));
                    int offset = (row * width + column) * 4;
                    if (coverage <= pixels[offset + 3]) continue;
                    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = Channel(.63f + .37f * light);
                    pixels[offset + 3] = coverage;
                }
            }
        }

        private static int Pixel(float value, int dimension) =>
            Math.Clamp((int)MathF.Floor((value + 1) * .5f * dimension), 0, dimension - 1);

        private static byte Channel(float value) => (byte)MathF.Round(Math.Clamp(value, 0, 1) * 255);
    }
}
