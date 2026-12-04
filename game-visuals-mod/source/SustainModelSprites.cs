using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class SustainModelSprites : IDisposable
{
    private const int MaxVariants = 12;
    private const int MaxVariantPixels = 512 * 1024;
    private const int MaxCachedPixels = 2 * 1024 * 1024;
    private readonly Dictionary<Canvas, (Sprite Sprite, Texture2D Texture)> sprites = new();
    private int cachedPixels;
    private bool disposed;

    private readonly record struct Canvas(string Design, int Width, int Height, float Units,
        float PivotX, float PivotY, float Left, float Bottom, float Right, float Top);
    private readonly record struct Point(float X, float Y);
    private readonly record struct Ink(float Tone, float Alpha);

    private static readonly Point[] Crystal = {
        new(-.16f, .72f), new(.30f, .38f), new(.32f, -.22f), new(.10f, -.74f),
        new(-.33f, -.40f), new(-.36f, .23f)
    };
    private static readonly Point[] CrystalLeft = {
        new(-.60f, .69f), new(-.37f, .47f), new(-.42f, .10f), new(-.78f, .23f), new(-.77f, .44f)
    };
    private static readonly Point[] CrystalRight = {
        new(.49f, .22f), new(.78f, -.10f), new(.66f, -.52f), new(.36f, -.41f), new(.36f, -.13f)
    };
    private static readonly Point[] Lightning = {
        new(-.02f, -1), new(-.47f, -.73f), new(.10f, -.64f), new(-.32f, -.44f), new(.48f, -.16f),
        new(.16f, .03f), new(.57f, .22f), new(-.31f, .46f), new(.16f, .62f), new(-.02f, 1)
    };
    private static readonly Point[] LightningForkLeft = {
        new(-.32f, -.44f), new(-.66f, -.13f), new(-.39f, -.18f), new(-.72f, .22f)
    };
    private static readonly Point[] LightningForkRight = {
        new(.48f, -.16f), new(.78f, .07f), new(.61f, .12f), new(.79f, .44f)
    };

    internal Sprite? Get(string design, Sprite original)
    {
        if (disposed || !original || design is not ("chain" or "crystals" or "ribbon" or "lightning")) return null;

        var rect = original.rect;
        if (!(rect.width is >= 8 and <= 1024) || !(rect.height is >= 8 and <= 1024)) return null;
        int nativeWidth = (int)MathF.Round(rect.width), nativeHeight = (int)MathF.Round(rect.height);
        if (MathF.Abs(nativeWidth - rect.width) > .01f || MathF.Abs(nativeHeight - rect.height) > .01f) return null;

        var pivot = original.pivot;
        var border = original.border;
        float units = original.pixelsPerUnit;
        if (!(units is >= 1 and <= 10000) || !(pivot.x >= 0 && pivot.x <= nativeWidth
            && pivot.y >= 0 && pivot.y <= nativeHeight && border.x >= 0 && border.y >= 0
            && border.z >= 0 && border.w >= 0 && border.x + border.z < nativeWidth
            && border.y + border.w < nativeHeight)) return null;

        // Retain all four native slice boundaries. The fixture's open trails
        // give only five native texels to the stretch band, so sample its art
        // at higher resolution while preserving exact physical dimensions.
        float nativeMiddle = nativeHeight - border.y - border.w;
        int pixels = nativeWidth * nativeHeight;
        int factor = nativeMiddle < 12 && 9 * pixels <= MaxVariantPixels ? 3 : 4 * pixels <= MaxVariantPixels ? 2 : 1;
        int width = factor * nativeWidth, height = factor * nativeHeight;
        if (width * height > MaxVariantPixels) return null;
        var canvas = new Canvas(design, width, height, units * factor,
            pivot.x / nativeWidth, pivot.y / nativeHeight, border.x * factor, border.y * factor,
            border.z * factor, border.w * factor);
        if (sprites.TryGetValue(canvas, out var cached)) return cached.Sprite;
        if (sprites.Count >= MaxVariants || cachedPixels + width * height > MaxCachedPixels) return null;

        var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        bool created = false;
        try
        {
            if (!ImageConversion.LoadImage(texture, CreatePng(canvas), false)) return null;
            var sprite = Sprite.Create(texture, new Rect(0, 0, width, height),
                new Vector2(canvas.PivotX, canvas.PivotY), canvas.Units, 0, SpriteMeshType.FullRect,
                new Vector4(canvas.Left, canvas.Bottom, canvas.Right, canvas.Top), false);
            if (!sprite) return null;
            sprites.Add(canvas, (sprite, texture));
            cachedPixels += width * height;
            created = true;
            return sprite;
        }
        finally { if (!created) UnityEngine.Object.Destroy(texture); }
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        foreach (var (sprite, texture) in sprites.Values)
        {
            if (sprite) UnityEngine.Object.Destroy(sprite);
            if (texture) UnityEngine.Object.Destroy(texture);
        }
        sprites.Clear();
        cachedPixels = 0;
    }

    private static Ink Draw(string design, float x, float y) => design switch
    {
        "chain" => DrawChain(x, y),
        "crystals" => DrawCrystals(x, y),
        "ribbon" => DrawRibbon(x, y),
        "lightning" => DrawLightning(x, y),
        _ => default
    };

    private static Ink DrawChain(float x, float y)
    {
        // Two alternating metal links overlap vertically. Keep their interior
        // holes clear, with only a faint connecting glint at the joins.
        var first = Link(x + .10f, Wrap(y + .50f), .43f);
        var second = Link(x - .10f, Wrap(y - .50f), -.43f);
        return MathF.Sin(MathF.PI * y) >= 0 ? Over(first, second) : Over(second, first);
    }

    private static Ink Link(float x, float y, float tilt)
    {
        float cos = MathF.Cos(tilt), sin = MathF.Sin(tilt);
        float u = (cos * x + sin * y) / .56f;
        float v = (-sin * x + cos * y) / .68f;
        float radius = MathF.Sqrt(u * u + v * v);
        float alpha = Cover(MathF.Min(1 - radius, radius - .62f), .030f);
        float highlight = Math.Clamp(.74f + .24f * u + .10f * v, .41f, 1);
        return new(highlight, alpha * (.64f + .36f * highlight));
    }

    private static Ink DrawCrystals(float x, float y)
    {
        // The gaps separate the three shards. A fine glint marks the trace
        // between repeated groups, including at the clipped end of a note.
        var glint = new Ink(.74f, .33f * Cover(.055f - MathF.Abs(x), .018f));
        var main = new Ink(x > .02f - .26f * y ? 1 : .52f, x > .02f - .26f * y ? 1 : .76f);
        float leftTone = x > -.61f + y * .06f ? .88f : .52f;
        float rightTone = x > .54f - y * .14f ? .57f : .95f;
        return Over(Over(Over(glint, Fill(CrystalLeft, x, y, leftTone, .77f)),
            Fill(CrystalRight, x, y, rightTone, .79f)), Fill(Crystal, x, y, main.Tone, main.Alpha));
    }

    private static Ink DrawRibbon(float x, float y)
    {
        float fold = MathF.Cos(MathF.PI * y);
        float center = .24f * MathF.Sin(MathF.PI * y);
        float width = .25f + .43f * MathF.Abs(fold);
        float u = (x - center) / width;
        float edge = MathF.Abs(u);
        float visibleFace = .5f + .5f * MathF.Tanh(fold * 3);
        float light = .52f + .30f * visibleFace + (.06f + .08f * visibleFace) * (1 + u);
        float piping = Cover(.055f - MathF.Abs(edge - .91f), .018f);
        float alpha = Cover(1 - edge, .036f) * (.68f + .27f * visibleFace + .05f * piping);
        return new(Math.Clamp(light + .25f * piping, .35f, 1), alpha);
    }

    private static Ink DrawLightning(float x, float y)
    {
        // Actual branches extend sideways from the main, filled zigzag.
        float core = PathDistance(Lightning, x, y);
        float fork = MathF.Min(PathDistance(LightningForkLeft, x, y), PathDistance(LightningForkRight, x, y));
        float width = .118f + .035f * MathF.Cos(MathF.PI * y);
        float glow = .31f * Cover(width + .08f - core, .05f);
        return Over(Over(new Ink(.58f, glow), new Ink(.88f, .76f * Cover(.063f - fork, .022f))),
            new Ink(1, .99f * Cover(width - core, .022f)));
    }

    private static Ink Fill(Point[] polygon, float x, float y, float tone, float alpha)
    {
        bool inside = false;
        float distance = float.PositiveInfinity;
        for (int i = 0, previous = polygon.Length - 1; i < polygon.Length; previous = i++)
        {
            var a = polygon[previous];
            var b = polygon[i];
            if ((a.Y > y) != (b.Y > y) && x < a.X + (b.X - a.X) * (y - a.Y) / (b.Y - a.Y)) inside = !inside;
            distance = MathF.Min(distance, EdgeDistanceSquared(a, b, x, y));
        }
        return new(tone, alpha * Cover((inside ? 1 : -1) * MathF.Sqrt(distance), .020f));
    }

    private static float PathDistance(Point[] path, float x, float y)
    {
        float distance = float.PositiveInfinity;
        for (int i = 1; i < path.Length; i++)
        {
            var a = path[i - 1];
            var b = path[i];
            distance = MathF.Min(distance, EdgeDistanceSquared(new(a.X, 1.25f * a.Y),
                new(b.X, 1.25f * b.Y), x, 1.25f * y));
        }
        return MathF.Sqrt(distance);
    }

    private static float EdgeDistanceSquared(Point a, Point b, float x, float y)
    {
        float dx = b.X - a.X, dy = b.Y - a.Y;
        float position = Math.Clamp(((x - a.X) * dx + (y - a.Y) * dy) / (dx * dx + dy * dy), 0, 1);
        float ex = x - (a.X + dx * position), ey = y - (a.Y + dy * position);
        return ex * ex + ey * ey;
    }

    private static float Wrap(float coordinate) => coordinate - 2 * MathF.Floor((coordinate + 1) / 2);
    private static float Cover(float distance, float softness) => Math.Clamp(.5f + distance / softness, 0, 1);

    private static Ink Over(Ink bottom, Ink top)
    {
        float remaining = bottom.Alpha * (1 - top.Alpha);
        float alpha = top.Alpha + remaining;
        return alpha <= 0 ? default : new((top.Tone * top.Alpha + bottom.Tone * remaining) / alpha, alpha);
    }

    private static byte[] CreatePng(Canvas canvas)
    {
        int width = canvas.Width, height = canvas.Height;
        var rgba = new byte[width * height * 4];
        float topStart = height - canvas.Top;
        float middle = topStart - canvas.Bottom;
        // Upsampling mainly resolves narrow vertical slices. Reuse each
        // horizontal sample on the large open-note canvas at native detail.
        int horizontalStep = Math.Max(1, width / 512);
        for (int row = 0; row < height; row++)
        {
            float sourceY = height - row - .5f;
            // Each section starts and ends on the same motif boundary. Most
            // of the played trail stretches the tiny middle section alone.
            float repeat = sourceY > topStart ? (sourceY - topStart) / canvas.Top
                : sourceY < canvas.Bottom ? sourceY / canvas.Bottom
                : (sourceY - canvas.Bottom) / middle * (middle >= 32 ? 2 : 1);
            float y = Wrap(2 * repeat - 1);
            for (int column = 0; column < width; column += horizontalStep)
            {
                int columns = Math.Min(horizontalStep, width - column);
                float x = 2 * (column + .5f * columns) / width - 1;
                var ink = Draw(canvas.Design, x, y);
                int pixel = (row * width + column) * 4;
                byte tone = (byte)MathF.Round(255 * ink.Tone);
                byte alpha = (byte)MathF.Round(255 * ink.Alpha);
                for (int end = pixel + 4 * columns; pixel < end; pixel += 4)
                {
                    rgba[pixel] = rgba[pixel + 1] = rgba[pixel + 2] = tone;
                    rgba[pixel + 3] = alpha;
                }
            }
        }
        return VisualArtPng.Encode(width, height, rgba);
    }
}
