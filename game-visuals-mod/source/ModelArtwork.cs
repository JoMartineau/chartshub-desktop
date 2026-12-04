using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class ModelArtwork : IDisposable
{
    private readonly Dictionary<string, Texture2D> textures = new(StringComparer.Ordinal);
    private readonly Dictionary<SpriteKey, Sprite?> sprites = new();
    private string? lightningDesign;
    private const int Resolution = 128;
    private readonly record struct SpriteKey(string Design, int Width, int Height, float Units, float PivotX, float PivotY);

    internal Texture2D Texture(string design)
    {
        if (textures.TryGetValue(design, out var cached)) return cached;
        var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        try
        {
            if (!ImageConversion.LoadImage(texture, CreateImage(design), true)) throw new InvalidDataException("model_texture");
            textures.Add(design, texture);
            return texture;
        }
        catch { UnityEngine.Object.Destroy(texture); throw; }
    }

    internal Sprite? Sprite(string design, Sprite? original)
    {
        if (original is null || !original) return null;
        var bounds = original.bounds;
        float width = bounds.size.x, height = bounds.size.y;
        if (!(width > .001f && width <= 150 && height > .001f && height <= 150)) return null;
        float pixelsPerUnit = Resolution / MathF.Max(width, height);
        int w = Math.Clamp((int)MathF.Round(width * pixelsPerUnit), 1, Resolution);
        int h = Math.Clamp((int)MathF.Round(height * pixelsPerUnit), 1, Resolution);
        var pivot = new Vector2(Math.Clamp(.5f - bounds.center.x / width, 0, 1), Math.Clamp(.5f - bounds.center.y / height, 0, 1));
        if (!float.IsFinite(pivot.x) || !float.IsFinite(pivot.y)) return null;
        var key = new SpriteKey(design, w, h, pixelsPerUnit, pivot.x, pivot.y);
        if (sprites.TryGetValue(key, out var cached)) return cached;
        // Separate native frames with the same geometry can share all eight
        // custom animation poses, without accumulating one copy per frame ID.
        if (sprites.Count >= 512) return null;
        var texture = GetAspectTexture(design, w, h);
        var rect = new Rect(0, 0, w, h);
        var result = design.Contains('@')
            ? UnityEngine.Sprite.Create(texture, rect, pivot, pixelsPerUnit, 0, SpriteMeshType.FullRect, new Vector4(0, 0, 0, 0), false)
            : UnityEngine.Sprite.Create(texture, rect, pivot, pixelsPerUnit);
        sprites.Add(key, result ? result : null);
        return result ? result : null;
    }

    internal Sprite FlatSprite(string design)
    {
        var key = new SpriteKey(design, Resolution, Resolution, Resolution, .5f, .5f);
        if (sprites.TryGetValue(key, out var cached) && cached) return cached!;
        var sprite = UnityEngine.Sprite.Create(Texture(design), new Rect(0, 0, Resolution, Resolution), new Vector2(.5f, .5f), Resolution);
        sprites[key] = sprite;
        return sprite;
    }

    private Texture2D GetAspectTexture(string design, int width, int height)
    {
        if (width == Resolution && height == Resolution) return Texture(design);
        string key = design + "." + width + "." + height;
        if (textures.TryGetValue(key, out var cached)) return cached;
        var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        try
        {
            if (!ImageConversion.LoadImage(texture, CreateImage(design, width, height), true)) throw new InvalidDataException("model_texture");
            textures.Add(key, texture);
            return texture;
        }
        catch { UnityEngine.Object.Destroy(texture); throw; }
    }

    internal void KeepLightningModel(string? design)
    {
        if (lightningDesign == design) return;
        if (lightningDesign is { } previous)
        {
            // The animator has released these sprites before changing the
            // selection. Keep one atlas so browsing cannot fill the cache.
            foreach (var key in sprites.Keys.Where(key => key.Design == previous
                || key.Design.StartsWith(previous + "@", StringComparison.Ordinal)).ToArray())
            {
                if (sprites[key]) UnityEngine.Object.Destroy(sprites[key]);
                sprites.Remove(key);
            }
            foreach (string key in textures.Keys.Where(key => key == previous
                || key.StartsWith(previous + "@", StringComparison.Ordinal)
                || key.StartsWith(previous + ".", StringComparison.Ordinal)).ToArray())
            {
                UnityEngine.Object.Destroy(textures[key]);
                textures.Remove(key);
            }
        }
        lightningDesign = design;
    }

    public void Dispose()
    {
        foreach (var sprite in sprites.Values) if (sprite) UnityEngine.Object.Destroy(sprite);
        foreach (var texture in textures.Values) if (texture) UnityEngine.Object.Destroy(texture);
        sprites.Clear();
        textures.Clear();
        lightningDesign = null;
    }

    private readonly record struct Shape(float Distance, float Light);

    internal static byte[] CreateImage(string design, int width = Resolution, int height = Resolution)
    {
        if (EffectArtwork.CreateImage(design, width, height) is { } effect) return effect;
        var pixels = new byte[width * height * 4];
        for (int row = 0; row < height; row++)
            for (int column = 0; column < width; column++)
            {
                float x = 2f * (column + .5f) / width - 1, y = 1 - 2f * (row + .5f) / height;
                var pixel = pixels.AsSpan((row * width + column) * 4, 4);
                if (design is "highway.grid" or "highway.chevrons" or "menu.graphite" or "menu.aurora" or "background.grid" or "background.aurora")
                {
                    SetSurfacePixel(pixel, design, x, y);
                    continue;
                }
                var shape = Sample(design, x, y);
                float alpha = Clamp(.5f - shape.Distance * Math.Min(width, height) * .85f);
                pixel[0] = pixel[1] = pixel[2] = Channel(shape.Light);
                pixel[3] = Channel(alpha);
            }
        return VisualArtPng.Encode(width, height, pixels);
    }

    private static float Clamp(float value) => Math.Clamp(value, 0, 1);
    private static byte Channel(float value) => (byte)MathF.Round(255 * Clamp(value));
    private static float Pulse(float value, float spacing) => MathF.Abs(value - MathF.Round(value / spacing) * spacing);
    private static float Ellipse(float x, float y, float w, float h) => (MathF.Sqrt(x * x / (w * w) + y * y / (h * h)) - 1) * MathF.Min(w, h);
    private static float Diamond(float x, float y, float w, float h) => (MathF.Abs(x) / w + MathF.Abs(y) / h - 1) * MathF.Min(w, h);
    private static float Box(float x, float y, float w, float h) => MathF.Max(MathF.Abs(x) - w, MathF.Abs(y) - h);

    private static Shape Sample(string design, float x, float y)
    {
        float shine = .55f + .4f * Clamp((y + 1) / 2);
        switch (design)
        {
            case "note.gem":
                return new(Diamond(x, y, .94f, .82f), x > .35f * y ? .45f + .25f * (y + 1) : shine + .14f);
            case "note.hex":
                return new(MathF.Max(MathF.Abs(y) - .73f, MathF.Abs(x) + .58f * MathF.Abs(y) - .91f),
                    Diamond(x, y, .53f, .53f) < 0 ? .98f : shine * .72f);
            case "note.disc":
                return new(Ellipse(x, y, .93f, .74f), MathF.Abs(Ellipse(x, y, .65f, .5f)) < .075f ? 1 : shine * .65f);
            case "fret.bevel":
                float baseShape = Box(x, y, .89f, .68f);
                return new(MathF.Max(baseShape, MathF.Abs(x) + MathF.Abs(y) - 1.3f), MathF.Abs(baseShape) < .15f ? .98f : .52f);
            case "fret.arc":
                float arc = Ellipse(x, y, .91f, .7f);
                return new(MathF.Max(MathF.Abs(arc + .08f) - .08f, -y - .5f), .67f + .32f * Clamp(y + .5f));
            case "drum.pad":
                return new(Ellipse(x, y, .91f, .84f), MathF.Abs(x) + MathF.Abs(y) < .59f ? 1 : .48f + .38f * Clamp(y + .6f));
            case "drum.rim":
                float rim = Ellipse(x, y, .92f, .83f);
                return new(MathF.Min(MathF.Abs(rim + .085f) - .085f, Diamond(x, y, .32f, .49f)), .8f + .2f * Clamp(y));
            case "hud.glass":
                return new(Box(x, y, .99f, .84f), MathF.Abs(y) > .55f ? .95f : shine);
            case "hud.segments":
                return new(MathF.Max(Box(x, y, .99f, .9f), Pulse(x, .23f) - .086f), shine);
            default: throw new ArgumentException("Unknown visual design.", nameof(design));
        }
    }

    private static void SetSurfacePixel(Span<byte> pixel, string design, float x, float y)
    {
        float grain = .012f * MathF.Sin(91 * x + 55 * y);
        float shade = .1f + .03f * (y + 1) + grain;
        float blue = shade + .04f;
        float green = shade + .015f;
        if (design.EndsWith(".aurora", StringComparison.Ordinal))
        {
            float light = MathF.Exp(-11 * MathF.Pow(y - .32f * MathF.Sin(x * 4) - .33f, 2));
            shade += .12f * light; green += .39f * light; blue += .43f * light;
        }
        else
        {
            float spacing = design == "menu.graphite" ? .12f : .32f;
            float bands = design == "highway.chevrons" ? Pulse(y - .45f * MathF.Abs(x), spacing)
                : design == "menu.graphite" ? Pulse(y + x * .34f, spacing)
                : MathF.Min(Pulse(y, spacing), Pulse(x, spacing));
            float accent = Clamp(1 - bands / .028f) * (design.StartsWith("highway", StringComparison.Ordinal) ? .27f : .15f);
            shade += accent * .45f; green += accent * .8f; blue += accent;
        }
        pixel[0] = Channel(shade); pixel[1] = Channel(green); pixel[2] = Channel(blue); pixel[3] = 255;
    }
}
