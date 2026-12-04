using Il2Cpp;
using Il2CppInterop.Runtime;
using UnityEngine;
using Camera = UnityEngine.Camera;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class HudLayoutTargets
{
    private static readonly string[] Properties = { "visible", "x", "y", "scale" };
    private readonly Dictionary<(string Key, int Owner), Group> groups = new();
    private IReadOnlyDictionary<string, HudLayoutStyle>? settings;

    internal object Snapshot => groups.Values.GroupBy(group => group.Key).ToDictionary(
        group => group.Key,
        group => new
        {
            targets = group.Count(),
            renderers = group.Sum(item => item.RendererCount),
            movable = group.Count(item => item.HasCamera),
            moved = group.Sum(item => item.MovedCount),
            offsetApplied = group.Count(item => item.OffsetApplied),
            limited = group.Count(item => item.Limited),
            scaled = group.Sum(item => item.ScaledCount),
            hidden = group.Sum(item => item.HiddenCount),
            separatedBacking = group.Count(item => item.HasSeparateBacking),
            suppressedScoreArt = group.Sum(item => item.SuppressedScoreArt),
            color = group.FirstOrDefault()?.Style?.Color,
            colorTargets = group.Sum(item => item.ColorTargets),
            tinted = group.Sum(item => item.TintedCount),
            progressColor = group.FirstOrDefault()?.Style?.ProgressColor,
            numberColor = group.FirstOrDefault()?.Style?.NumberColor,
            effectiveProgressColor = group.Key == "stars" ? group.FirstOrDefault()?.Style?.EffectiveProgressColor : null,
            effectiveNumberColor = group.Key == "stars" ? group.FirstOrDefault()?.Style?.EffectiveNumberColor : null,
            progressColorTargets = group.Count(item => item.HasProgressTint),
            numberColorTargets = group.Count(item => item.HasNumberTint),
            progressTinted = group.Count(item => item.ProgressTintMatches),
            numberTinted = group.Count(item => item.NumberTintMatches),
            placements = group.Select(item => item.Placement).Where(item => item is not null).ToArray()
        });

    internal void Scan(IEnumerable<ScoreManager> scores, IEnumerable<BasePlayer> players, Camera[] cameras,
        IEnumerable<SongProgress> progressBars)
    {
        var found = new HashSet<(string Key, int Owner)>();
        foreach (var manager in scores)
        {
            if (!manager || !manager.gameObject.activeInHierarchy) continue;
            int owner = manager.GetInstanceID();
            if (manager.scoreFont is { } score && score)
                AddFont("score", owner, score, "Score_BG", cameras, found);
            if (manager.comboFont is { } combo && combo)
                AddFont("combo", owner, combo, "combo_bg", cameras, found);
            if (manager.starProgress is { } stars && stars)
            {
                if (stars.starCountBG is { } background && background)
                {
                    var root = stars.transform;
                    Add("stars", owner, root, background.transform, RenderersBelow(root), cameras, found, tintSprites: new[]
                    {
                        FindSprite(root.Find("star_outer")), FindSprite(root.Find("star_inner"))
                    }, starTints: (FindSprite(stars.progressBar), stars.starCount));
                }
            }
        }
        foreach (var player in players)
        {
            if (!player || !player.gameObject.activeInHierarchy || player.spBar is not { } meter || !meter || !meter.starPowerBar) continue;
            Add("starPowerMeter", player.GetInstanceID(), meter.transform, meter.starPowerBar.transform,
                RenderersBelow(meter.transform), cameras, found, player.mainCamera, tintSprites: new[] { meter.starPowerBar });
        }
        foreach (var progress in progressBars)
        {
            if (!progress || !progress.gameObject.activeInHierarchy || progress.barTransform is not { } bar || !bar
                || progress.endTransform is not { } dot || !dot || bar.parent is not { } root || !root || dot.parent != root
                || root.Find("SongProgressBG") is not { } center || !center) continue;
            // The track, moving fill, and dot share this parent. Their game-owned
            // child transforms advance normally beneath the new layout.
            Add("songProgress", progress.GetInstanceID(), root, center, RenderersBelow(root), cameras, found,
                tintSprites: new[] { FindSprite(bar) }, travelDot: dot);
        }

        foreach (var key in groups.Keys.Where(key => !found.Contains(key)).ToArray())
        {
            groups[key].Restore();
            groups.Remove(key);
        }
    }

    internal void Apply(IReadOnlyDictionary<string, HudLayoutStyle>? layouts)
    {
        settings = layouts;
        bool separateScore = Customized(layouts, "score")?.HasBaseStyle == true || Customized(layouts, "stars")?.HasBaseStyle == true;
        foreach (var group in groups.Values)
            group.Configure(Customized(layouts, group.Key), separateScore);
        Refresh();
    }

    private static HudLayoutStyle? Customized(IReadOnlyDictionary<string, HudLayoutStyle>? layouts, string key) =>
        layouts is not null && layouts.TryGetValue(key, out var style) && style.HasChanges ? style : null;

    internal void Refresh()
    {
        if (settings is null) return;
        foreach (var group in groups.Values)
        {
            if (group.Style is { } style) group.Refresh(style);
            else if (group.HasSeparateBacking) group.RefreshVisibility(true);
        }
    }

    internal void Restore()
    {
        foreach (var group in groups.Values) group.Restore();
        groups.Clear();
        settings = null;
    }

    internal void ReleaseColorFrame()
    {
        if (settings is null) return;
        foreach (var group in groups.Values)
            if (group.Style?.HasTint == true) group.ReleaseTint();
    }

    internal void AddCapabilities(List<string> result)
    {
        foreach (var group in groups.Values.GroupBy(group => group.Key))
        {
            bool movable = group.Any(item => item.HasCamera);
            foreach (string property in Properties)
                if (movable || property is "visible" or "scale") result.Add($"hudLayout.{group.Key}.{property}");
            if (group.Any(item => item.ColorTargets > 0)) result.Add($"hudLayout.{group.Key}.color");
            if (group.Any(item => item.HasProgressTint)) result.Add($"hudLayout.{group.Key}.progressColor");
            if (group.Any(item => item.HasNumberTint)) result.Add($"hudLayout.{group.Key}.numberColor");
        }
    }

    private void AddFont(string key, int owner, SpriteFont font, string frameName,
        IEnumerable<Camera> cameras, HashSet<(string, int)> found)
    {
        var root = font.transform;
        Transform? center = root.Find(frameName);
        if (!center && font.Sprites is { Length: > 0 } glyphs && glyphs[0]) center = glyphs[0].transform;
        if (center is not null && center)
            Add(key, owner, root, center, RenderersBelow(root), cameras, found, scoreFont: key == "score" ? font : null,
                tintSprites: font.Sprites);
    }

    private void Add(string key, int owner, Transform root, Transform center, IEnumerable<Renderer> visuals, IEnumerable<Camera> cameras,
        HashSet<(string, int)> found, Camera? preferred = null, SpriteFont? scoreFont = null,
        IEnumerable<SpriteRenderer?>? tintSprites = null, Transform? travelDot = null,
        (SpriteRenderer? Progress, SpriteRenderer? Number) starTints = default)
    {
        var renderers = visuals.Where(renderer => renderer && (scoreFont is null || renderer.gameObject.name != HudScoreBacking.ObjectName))
            .DistinctBy(renderer => renderer.GetInstanceID()).ToArray();
        if (!root || !center || renderers.Length == 0) return;
        var identity = (key, owner);
        found.Add(identity);
        if (!groups.TryGetValue(identity, out var group) || !group.Matches(root, renderers))
        {
            group?.Restore();
            var scoreBacking = scoreFont is not null ? HudScoreBacking.Find(root, scoreFont, renderers) : null;
            groups[identity] = group = new Group(key, root, center, renderers, scoreBacking, tintSprites, travelDot, starTints);
        }
        if (!group.HasCamera) group.Camera = FindCamera(center, center.gameObject.layer, cameras, preferred);
    }

    private static IEnumerable<Renderer> RenderersBelow(Transform root)
    {
        foreach (var component in root.gameObject.GetComponentsInChildren(Il2CppType.Of<Renderer>(), true))
            if (component is not null && component.TryCast<Renderer>() is { } renderer && renderer) yield return renderer;
    }

    private static SpriteRenderer? FindSprite(Transform? transform) => transform is not null && transform
        ? transform.GetComponent(Il2CppType.Of<SpriteRenderer>())?.TryCast<SpriteRenderer>() : null;

    private static Camera? FindCamera(Transform pivot, int layer, IEnumerable<Camera> cameras, Camera? preferred)
    {
        bool RendersLayer(Camera? camera) => camera is not null && camera && (camera.cullingMask & (1 << layer)) != 0;
        if (RendersLayer(preferred)) return preferred;
        for (Transform? parent = pivot; parent is not null && parent; parent = parent.parent)
        {
            int owner = parent.GetInstanceID();
            var camera = cameras.FirstOrDefault(candidate => RendersLayer(candidate) && candidate.transform.GetInstanceID() == owner);
            if (camera is not null) return camera;
        }
        return cameras.Where(RendersLayer).OrderByDescending(camera => camera.depth).FirstOrDefault();
    }

    private sealed class Group
    {
        internal readonly string Key;
        private readonly int rootId;
        private readonly TransformLease pose;
        private readonly Vector3 localCenter;
        private readonly Vector3[] localFrame;
        private readonly Vector3[] projectedFrame;
        private readonly VisibilityLease[] visuals;
        private readonly TintLease[] tintLayers;
        private readonly TintLease? progressTint, numberTint;
        private readonly HudScoreBacking? scoreBacking;
        private Color? selectedColor, selectedProgressColor, selectedNumberColor;
        private (Vector3 Center, Vector3 Scale, float Zoom, float Aspect, float Size)? footprintKey;
        private Vector4 footprint;
        private int projectedCount;
        private Rect? viewport;
        private Rect? screenBounds;
        internal Camera? Camera;
        internal HudLayoutStyle? Style;
        internal int RendererCount => visuals.Length;
        internal bool HasCamera => Camera;
        internal int MovedCount => pose.HasPosition ? 1 : 0;
        internal bool OffsetApplied { get; private set; }
        internal bool Limited { get; private set; }
        internal int ScaledCount => pose.HasScale ? 1 : 0;
        internal int HiddenCount => Style is { Visible: false } ? visuals.Count(visual => visual.HasWrite) : 0;
        internal bool HasSeparateBacking => scoreBacking?.Mounted == true;
        internal int SuppressedScoreArt => scoreBacking is { Mounted: true } backing
            ? visuals.Count(visual => visual.HasWrite && backing.IsFusedArt(visual.Id)) : 0;
        internal bool HasProgressTint => progressTint is not null;
        internal bool HasNumberTint => numberTint is not null;
        internal bool ProgressTintMatches => progressTint?.MatchesTint == true;
        internal bool NumberTintMatches => numberTint?.MatchesTint == true;
        internal int ColorTargets => tintLayers.Length + (HasProgressTint ? 1 : 0) + (HasNumberTint ? 1 : 0);
        internal int TintedCount => tintLayers.Count(layer => layer.MatchesTint) + (ProgressTintMatches ? 1 : 0) + (NumberTintMatches ? 1 : 0);
        internal object? Placement => screenBounds is { } bounds && viewport is { } clip ? new
        {
            left = bounds.xMin, right = bounds.xMax, bottom = bounds.yMin, top = bounds.yMax,
            viewport = new { left = clip.xMin, right = clip.xMax, bottom = clip.yMin, top = clip.yMax }
        } : null;

        internal Group(string key, Transform root, Transform center, Renderer[] renderers, HudScoreBacking? scoreBacking,
            IEnumerable<SpriteRenderer?>? tintSprites, Transform? travelDot, (SpriteRenderer? Progress, SpriteRenderer? Number) starTints)
        {
            Key = key;
            rootId = root.GetInstanceID();
            pose = new TransformLease(root);
            localCenter = root.InverseTransformPoint(center.position);
            localFrame = FrameCorners(root, renderers, travelDot);
            this.scoreBacking = scoreBacking;
            projectedFrame = new Vector3[Math.Max(localFrame.Length, scoreBacking?.Corners.Length ?? 0)];
            visuals = renderers.Select(renderer => new VisibilityLease(renderer)).ToArray();
            tintLayers = (tintSprites ?? Enumerable.Empty<SpriteRenderer?>()).OfType<SpriteRenderer>()
                .Where(renderer => renderer).DistinctBy(renderer => renderer.GetInstanceID()).Select(renderer => new TintLease(renderer)).ToArray();
            if (starTints.Progress is { } progress && progress) progressTint = new TintLease(progress);
            if (starTints.Number is { } number && number) numberTint = new TintLease(number);
        }

        internal bool Matches(Transform root, Renderer[] renderers) => rootId == root.GetInstanceID()
            && visuals.Length == renderers.Length && renderers.All(renderer => visuals.Any(visual => visual.Id == renderer.GetInstanceID()));

        internal void Configure(HudLayoutStyle? style, bool separateScore)
        {
            Style = style;
            ReleaseTint();
            selectedColor = style?.Color is { } color ? StarPowerActiveTargets.Parse(color) : null;
            selectedProgressColor = HasProgressTint && style?.EffectiveProgressColor is { } progress
                ? StarPowerActiveTargets.Parse(progress) : null;
            selectedNumberColor = HasNumberTint && style?.EffectiveNumberColor is { } number
                ? StarPowerActiveTargets.Parse(number) : null;
            if (style is null) RestorePlacement();
            if (scoreBacking is { } backing && separateScore != backing.Mounted)
            {
                if (separateScore) backing.Mount();
                else backing.Release();
                footprintKey = null;
            }
            RefreshVisibility(style?.Visible ?? true);
        }

        internal void RefreshVisibility(bool visible)
        {
            bool separated = HasSeparateBacking;
            foreach (var visual in visuals)
            {
                if (!visible || (separated && scoreBacking!.IsFusedArt(visual.Id))) visual.Hide();
                else visual.Restore();
            }
            scoreBacking?.SetVisible(visible);
        }

        internal void Refresh(HudLayoutStyle style)
        {
            if (!pose.Alive) return;
            try
            {
                OffsetApplied = false;
                Limited = false;
                viewport = screenBounds = null;
                pose.Observe();
                float scale = style.Scale / 100f;
                bool translate = style.X != 0 || style.Y != 0;
                Camera? camera = Camera;
                if (scale != 1 || translate)
                {
                    // The game positions the digits near a corner of their parent
                    // rather than at its origin. Scale around the visible frame.
                    Vector3 center = pose.WorldPoint(scoreBacking is { Mounted: true } backing ? backing.Center : localCenter);
                    Vector3 world = center + (pose.WorldPoint(Vector3.zero) - center) * scale;
                    if (translate && camera is not null && camera)
                    {
                        Vector3 anchor = camera.WorldToViewportPoint(center);
                        // The native orthographic HUD draws its glyphs on the camera plane.
                        if (camera.orthographic || anchor.z > 0)
                        {
                            var frame = MeasureFootprint(camera, anchor, center, scale);
                            float x = style.X / 100f, y = -style.Y / 100f;
                            float limitedX = HudLayoutMath.ClampAxis(anchor.x, x, frame.x, frame.y);
                            float limitedY = HudLayoutMath.ClampAxis(anchor.y, y, frame.z, frame.w);
                            world += camera.ViewportToWorldPoint(new Vector3(limitedX, limitedY, anchor.z)) - center;
                            MeasureScreenBounds(camera.rect, anchor, limitedX, limitedY);
                            OffsetApplied = true;
                            Limited = MathF.Abs(limitedX - (anchor.x + x)) > .0001f || MathF.Abs(limitedY - (anchor.y + y)) > .0001f;
                        }
                    }
                    pose.SetWorldPosition(world);
                }
                else pose.ReleasePosition();
                pose.SetScale(scale);
                RefreshVisibility(style.Visible);
                if (style.Visible)
                {
                    if (selectedColor is { } tint)
                        foreach (var layer in tintLayers) layer.Paint(tint);
                    if (selectedProgressColor is { } progress) progressTint?.Paint(progress);
                    if (selectedNumberColor is { } number) numberTint?.Paint(number);
                }
            }
            catch { Restore(); }
        }

        internal void Restore()
        {
            RestorePlacement();
            ReleaseTint();
            scoreBacking?.Release();
            foreach (var visual in visuals) visual.Restore();
        }

        internal void ReleaseTint()
        {
            foreach (var layer in tintLayers) layer.Restore();
            progressTint?.Restore();
            numberTint?.Restore();
        }

        private void RestorePlacement()
        {
            OffsetApplied = false;
            Limited = false;
            footprintKey = null;
            viewport = screenBounds = null;
            pose.Restore();
        }

        private Vector4 MeasureFootprint(Camera camera, Vector3 anchor, Vector3 center, float scale)
        {
            var key = (anchor, pose.SourceScale, camera.orthographic ? camera.orthographicSize : camera.fieldOfView, camera.aspect, scale);
            if (footprintKey == key) return footprint;

            float left = 0, right = 0, bottom = 0, top = 0;
            bool orthographic = camera.orthographic;
            projectedCount = 0;
            var points = scoreBacking is { Mounted: true } backing ? backing.Corners : localFrame;
            foreach (var point in points)
            {
                Vector3 viewport = camera.WorldToViewportPoint(center + (pose.WorldPoint(point) - center) * scale);
                float gain = orthographic ? 1 : anchor.z / viewport.z;
                if (!float.IsFinite(viewport.x) || !float.IsFinite(viewport.y) || !float.IsFinite(gain) || gain <= 0) continue;
                projectedFrame[projectedCount++] = new Vector3(viewport.x, viewport.y, gain);
                // Perspective meter corners can sit at different camera depths.
                // Solve each corner's constraint at the reference point's depth.
                left = Math.Max(left, anchor.x - viewport.x / gain);
                right = Math.Max(right, 1 - anchor.x - (1 - viewport.x) / gain);
                bottom = Math.Max(bottom, anchor.y - viewport.y / gain);
                top = Math.Max(top, 1 - anchor.y - (1 - viewport.y) / gain);
            }
            footprintKey = key;
            return footprint = new Vector4(left, right, bottom, top);
        }

        private void MeasureScreenBounds(Rect clip, Vector3 anchor, float x, float y)
        {
            float left = x, right = x, bottom = y, top = y;
            for (int index = 0; index < projectedCount; index++)
            {
                Vector3 point = projectedFrame[index];
                float px = point.x + (x - anchor.x) * point.z;
                float py = point.y + (y - anchor.y) * point.z;
                left = Math.Min(left, px); right = Math.Max(right, px);
                bottom = Math.Min(bottom, py); top = Math.Max(top, py);
            }
            viewport = clip;
            screenBounds = new Rect(clip.x + left * clip.width, clip.y + bottom * clip.height,
                (right - left) * clip.width, (top - bottom) * clip.height);
        }

        private static Vector3[] FrameCorners(Transform root, IEnumerable<Renderer> renderers, Transform? travelDot)
        {
            var points = new List<Vector3>();
            var marker = new List<Vector3>();
            int rootId = root.GetInstanceID();
            int dotId = travelDot is not null && travelDot ? travelDot.GetInstanceID() : 0;
            foreach (var renderer in renderers)
            {
                // Particle bounds are much larger than the star art, and an
                // empty glyph sprite has no footprint before its first number.
                if (renderer.TryCast<SpriteRenderer>() is not { } sprite || !sprite || !sprite.enabled || !sprite.sprite) continue;
                var transform = sprite.transform;
                if (!ChildActive(transform, rootId)) continue;
                Bounds frame = sprite.localBounds;
                Vector3 min = frame.min, max = frame.max;
                if (!(max.x > min.x && max.y > min.y)) continue;
                var destination = dotId != 0 && transform.GetInstanceID() == dotId ? marker : points;
                float z = frame.center.z;
                for (int corner = 0; corner < 4; corner++)
                {
                    var point = new Vector3((corner & 1) == 0 ? min.x : max.x, (corner & 2) == 0 ? min.y : max.y, z);
                    destination.Add(root.InverseTransformPoint(transform.TransformPoint(point)));
                }
            }
            if (marker.Count > 0)
            {
                if (points.Count > 0)
                {
                    // Reserve space for the whole moving marker at either end of
                    // the stock track, regardless of where this scene was sampled.
                    float center = (marker.Min(point => point.x) + marker.Max(point => point.x)) * .5f;
                    float start = points.Min(point => point.x), end = points.Max(point => point.x);
                    foreach (var point in marker)
                    {
                        points.Add(new Vector3(start + point.x - center, point.y, point.z));
                        points.Add(new Vector3(end + point.x - center, point.y, point.z));
                    }
                }
                else points.AddRange(marker);
            }
            return points.ToArray();
        }

        private static bool ChildActive(Transform transform, int rootId)
        {
            // The game can temporarily deactivate the whole meter. Measure its
            // geometry in that state without including hidden child variants.
            for (Transform? item = transform; item is not null && item; item = item.parent)
            {
                if (item.GetInstanceID() == rootId) return true;
                if (!item.gameObject.activeSelf) return false;
            }
            return false;
        }
    }

    private sealed class TintLease
    {
        private readonly SpriteRenderer renderer;
        private Color baseline, written;
        private bool owned;
        internal bool MatchesTint { get; private set; }

        internal TintLease(SpriteRenderer renderer) => this.renderer = renderer;

        internal void Paint(Color tint)
        {
            MatchesTint = false;
            try
            {
                if (!renderer) return;
                Color source = renderer.color;
                if (!SameRgb(source, tint))
                {
                    baseline = source;
                    renderer.color = new Color(tint.r, tint.g, tint.b, source.a);
                    written = renderer.color;
                    owned = true;
                }
                MatchesTint = SameRgb(renderer.color, tint);
            }
            catch { /* The scene may be unloading. */ }
        }

        internal void Restore()
        {
            try
            {
                if (!owned || !renderer) return;
                Color latest = renderer.color;
                if (SameRgb(latest, written)) renderer.color = new Color(baseline.r, baseline.g, baseline.b, latest.a);
            }
            catch { /* The scene may be unloading. */ }
            finally { owned = MatchesTint = false; }
        }

        private static bool SameRgb(Color left, Color right) => VisualModel.SameRgb(left.r, left.g, left.b, right.r, right.g, right.b);
    }

    private sealed class TransformLease
    {
        private readonly Transform transform;
        private Vector3 originalPosition, originalScale;
        private Vector3? writtenPosition, writtenScale;
        internal bool Alive => transform;
        internal bool HasPosition => writtenPosition.HasValue;
        internal bool HasScale => writtenScale.HasValue;
        internal Vector3 SourceScale => originalScale;

        internal TransformLease(Transform transform) => this.transform = transform;

        internal void Observe()
        {
            if (!transform) return;
            var position = transform.localPosition;
            if (!writtenPosition.HasValue || position != writtenPosition.Value) { originalPosition = position; writtenPosition = null; }
            var scale = transform.localScale;
            if (!writtenScale.HasValue || scale != writtenScale.Value) { originalScale = scale; writtenScale = null; }
        }

        internal Vector3 WorldPoint(Vector3 point)
        {
            Vector3 local = originalPosition + transform.localRotation * Vector3.Scale(point, originalScale);
            return transform.parent is { } parent && parent ? parent.TransformPoint(local) : local;
        }

        internal void SetWorldPosition(Vector3 world)
        {
            var value = transform.parent is { } parent && parent ? parent.InverseTransformPoint(world) : world;
            if (transform.localPosition != value) { transform.localPosition = value; writtenPosition = transform.localPosition; }
        }

        internal void SetScale(float factor)
        {
            if (factor == 1)
            {
                if (writtenScale is { } scale && transform.localScale == scale) transform.localScale = originalScale;
                writtenScale = null;
                return;
            }
            var value = originalScale * factor;
            if (transform.localScale != value) { transform.localScale = value; writtenScale = transform.localScale; }
        }

        internal void ReleasePosition()
        {
            if (writtenPosition is { } position && transform.localPosition == position) transform.localPosition = originalPosition;
            writtenPosition = null;
        }

        internal void Restore()
        {
            try
            {
                if (!transform) return;
                ReleasePosition();
                SetScale(1);
            }
            catch { /* The native scene may be unloading. */ }
            finally { writtenPosition = writtenScale = null; }
        }
    }

    private sealed class VisibilityLease
    {
        private readonly Renderer renderer;
        internal readonly int Id;
        internal bool HasWrite { get; private set; }

        internal VisibilityLease(Renderer renderer) { this.renderer = renderer; Id = renderer.GetInstanceID(); }

        internal void Hide()
        {
            if (!renderer || renderer.forceRenderingOff) return;
            renderer.forceRenderingOff = true;
            HasWrite = true;
        }

        internal void Restore()
        {
            try { if (HasWrite && renderer && renderer.forceRenderingOff) renderer.forceRenderingOff = false; }
            catch { /* The native scene may be unloading. */ }
            finally { HasWrite = false; }
        }
    }
}
