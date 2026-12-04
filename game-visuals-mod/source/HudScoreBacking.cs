using Il2Cpp;
using Il2CppInterop.Runtime;
using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class HudScoreBacking
{
    internal const string ObjectName = "ChartsHub Score Backing";
    private readonly Transform root;
    private readonly SpriteRenderer nativeBack;
    private readonly int backgroundId, overlayId;
    private readonly Vector2 size;
    private GameObject? gameObject;
    private SpriteRenderer? renderer;
    private Sprite? sprite;

    internal Vector3 Center { get; }
    internal Vector3[] Corners { get; }
    internal bool Mounted => renderer;

    private HudScoreBacking(Transform root, SpriteRenderer background, SpriteRenderer overlay, Vector3 minimum, Vector3 maximum)
    {
        this.root = root;
        nativeBack = background;
        backgroundId = background.GetInstanceID();
        overlayId = overlay.GetInstanceID();
        Center = (minimum + maximum) * .5f;
        size = new Vector2(maximum.x - minimum.x, maximum.y - minimum.y);
        Corners = new[]
        {
            new Vector3(minimum.x, minimum.y, Center.z), new Vector3(maximum.x, minimum.y, Center.z),
            new Vector3(minimum.x, maximum.y, Center.z), new Vector3(maximum.x, maximum.y, Center.z)
        };
    }

    internal static HudScoreBacking? Find(Transform root, SpriteFont font, Renderer[] allRenderers)
    {
        // Only the original combined scoreboard's exact two art surfaces are
        // substituted. Numeric glyphs and the separate star HUD stay native.
        var background = FindNative(root.Find("Score_BG"), "score_back", allRenderers);
        var overlay = FindNative(root.Find("overlay"), "score_overlay", allRenderers);
        if (background is null || overlay is null || font.Sprites is not { } glyphs || font.fontSprites is not { } art) return null;

        float left = float.PositiveInfinity, bottom = float.PositiveInfinity;
        float right = float.NegativeInfinity, top = float.NegativeInfinity;
        foreach (var glyph in art)
        {
            if (!glyph) continue;
            var bounds = glyph.bounds;
            left = Math.Min(left, bounds.min.x);
            right = Math.Max(right, bounds.max.x);
            bottom = Math.Min(bottom, bounds.min.y);
            top = Math.Max(top, bounds.max.y);
        }
        if (!(right > left && top > bottom)) return null;

        float minX = float.PositiveInfinity, minY = float.PositiveInfinity;
        float maxX = float.NegativeInfinity, maxY = float.NegativeInfinity;
        float z = 0;
        foreach (var glyph in glyphs)
        {
            if (!glyph) continue;
            var transform = glyph.transform;
            for (int corner = 0; corner < 4; corner++)
            {
                var point = root.InverseTransformPoint(transform.TransformPoint(new Vector3(
                    (corner & 1) == 0 ? left : right, (corner & 2) == 0 ? bottom : top, 0)));
                minX = Math.Min(minX, point.x); maxX = Math.Max(maxX, point.x);
                minY = Math.Min(minY, point.y); maxY = Math.Max(maxY, point.y);
                z = point.z;
            }
        }
        if (!(maxX > minX && maxY > minY)) return null;
        float padding = (maxY - minY) * .42f;
        return new HudScoreBacking(root, background, overlay,
            new Vector3(minX - padding, minY - padding, z), new Vector3(maxX + padding, maxY + padding, z));
    }

    private static SpriteRenderer? FindNative(Transform? transform, string spriteName, Renderer[] renderers)
    {
        if (transform is null || !transform) return null;
        int id = transform.GetInstanceID();
        foreach (var renderer in renderers)
            if (renderer.transform.GetInstanceID() == id && renderer.TryCast<SpriteRenderer>() is { } candidate
                && candidate && candidate.sprite is { } sprite && sprite && sprite.name == spriteName) return candidate;
        return null;
    }

    internal bool IsFusedArt(int id) => id == backgroundId || id == overlayId;

    internal bool Mount()
    {
        if (Mounted) return true;
        if (!root || !nativeBack) return false;
        try
        {
            sprite = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 1, 1), new Vector2(.5f, .5f), 1);
            if (!sprite) { Release(); return false; }
            gameObject = new GameObject(ObjectName);
            gameObject.layer = nativeBack.gameObject.layer;
            var transform = gameObject.transform;
            transform.SetParent(root, false);
            transform.localPosition = Center;
            transform.localScale = new Vector3(size.x, size.y, 1);
            renderer = gameObject.AddComponent(Il2CppType.Of<SpriteRenderer>()).TryCast<SpriteRenderer>();
            if (renderer is null || !renderer) { Release(); return false; }
            renderer.sharedMaterial = nativeBack.sharedMaterial;
            renderer.sortingLayerID = nativeBack.sortingLayerID;
            renderer.sortingOrder = nativeBack.sortingOrder;
            renderer.sprite = sprite;
            renderer.color = new Color(.030f, .046f, .065f, .92f);
            return true;
        }
        catch
        {
            Release();
            return false;
        }
    }

    internal void SetVisible(bool visible)
    {
        if (renderer is { } plate && plate && plate.enabled != visible) plate.enabled = visible;
    }

    internal void Release()
    {
        try
        {
            if (gameObject is { } plate && plate)
            {
                plate.SetActive(false);
                UnityEngine.Object.Destroy(plate);
            }
            if (sprite is { } artwork && artwork) UnityEngine.Object.Destroy(artwork);
        }
        catch { /* The native scene may be unloading. */ }
        finally
        {
            renderer = null;
            gameObject = null;
            sprite = null;
        }
    }
}
