using Il2Cpp;
using Il2CppInterop.Runtime;
using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class HighwayLineTargets
{
    private const string Strike = "strike";
    private const string LaneSeparators = "laneSeparators";
    private const string MeasureMarkers = "measureMarkers";
    private readonly Dictionary<int, SpriteLine> lines = new();
    private readonly Dictionary<int, StrikeGuide> strikes = new();
    private IReadOnlyDictionary<string, HighwayLineStyle>? settings;
    private Sprite? guideSprite;
    private bool custom;

    internal void Scan(IEnumerable<BasePlayer> players)
    {
        var seen = new HashSet<int>();
        var seenStrikes = new HashSet<int>();
        foreach (var player in players)
        {
            if (!player) continue;
            try
            {
                var markers = player.beatRenderer is { } beat && beat
                    ? beat.field_Protected_Il2CppReferenceArray_1_SpriteRenderer_0 : null;
                if (markers is not null)
                    foreach (var marker in markers)
                        Add(marker, MeasureMarkers, true, seen);

                if (player.neckController is { } neck && neck && neck.fretStrings is { } strings)
                {
                    var anchors = new List<Transform>(strings.Length);
                    foreach (var lane in strings)
                    {
                        if (!lane || lane!.GetComponent(Il2CppType.Of<SpriteRenderer>())?.TryCast<SpriteRenderer>() is not { } renderer)
                            continue;
                        Add(renderer, LaneSeparators, false, seen);
                        if (renderer) anchors.Add(renderer.transform);
                    }
                    SpriteRenderer? reference = markers?.FirstOrDefault(item => item);
                    if (reference is not null && reference && anchors.Count >= 2)
                        AddStrike(neck.transform, reference, anchors, seenStrikes);
                }
            }
            catch { /* An instrument can unload its visuals while a song is changing. */ }
        }
        foreach (int id in lines.Keys.Where(id => !seen.Contains(id)).ToArray())
        {
            lines[id].Restore();
            lines.Remove(id);
        }
        foreach (int id in strikes.Keys.Where(id => !seenStrikes.Contains(id)).ToArray())
        {
            strikes[id].Restore();
            strikes.Remove(id);
        }
        if (custom) Refresh();
    }

    private void AddStrike(Transform neck, SpriteRenderer reference, List<Transform> anchors, HashSet<int> seen)
    {
        var positions = anchors.Select(anchor => neck.InverseTransformPoint(anchor.position)).OrderBy(position => position.x).ToArray();
        float width = positions[^1].x - positions[0].x;
        if (!float.IsFinite(width) || width <= .1f || width >= 10f) return;
        int id = neck.GetInstanceID();
        if (!seen.Add(id) || strikes.ContainsKey(id)) return;
        float middleX = (positions[^1].x + positions[0].x) * .5f;
        float fretSpacing = width / (positions.Length - 1);
        var middle = positions[positions.Length / 2];
        var center = new Vector3(middleX, middle.y + .042f, middle.z);
        strikes.Add(id, new StrikeGuide(neck, reference, center, width + fretSpacing * .8f));
    }

    private void Add(SpriteRenderer? renderer, string kind, bool pooled, HashSet<int> seen)
    {
        if (!renderer) return;
        Transform target = renderer!.transform;
        if (!target || target.childCount != 0) return;
        int id = renderer.GetInstanceID();
        if (!seen.Add(id) || lines.ContainsKey(id)) return;
        lines.Add(id, new SpriteLine(renderer, target, kind, pooled));
    }

    internal void Apply(IReadOnlyDictionary<string, HighwayLineStyle>? values)
    {
        settings = values;
        custom = settings?.Values.Any(value => value.Thickness != 100 || value.Opacity != 100) == true;
        if (custom) Refresh();
        else RestoreValues();
    }

    internal void Refresh()
    {
        if (!custom || settings is null) return;
        foreach (var line in lines.Values)
        {
            if (settings.TryGetValue(line.Kind, out var style) && (style.Thickness != 100 || style.Opacity != 100))
                line.Apply(style);
            else line.Restore();
        }
        if (strikes.Count != 0 && settings.TryGetValue(Strike, out var strike) && (strike.Thickness != 100 || strike.Opacity != 100))
        {
            if (!guideSprite) guideSprite = Sprite.Create(Texture2D.whiteTexture,
                new Rect(0, 0, Texture2D.whiteTexture.width, Texture2D.whiteTexture.height), new Vector2(.5f, .5f), Texture2D.whiteTexture.width);
            foreach (var guide in strikes.Values) guide.Apply(strike, guideSprite!);
        }
        else foreach (var guide in strikes.Values) guide.Restore();
    }

    internal void AddCapabilities(List<string> result)
    {
        foreach (string kind in new[] { Strike, LaneSeparators, MeasureMarkers })
        {
            if (kind == Strike ? strikes.Count == 0 : !lines.Values.Any(line => line.Kind == kind)) continue;
            result.Add("highwayLines." + kind + ".thickness");
            result.Add("highwayLines." + kind + ".opacity");
        }
    }

    internal object Snapshot => new
    {
        strike = Describe(Strike), laneSeparators = Describe(LaneSeparators), measureMarkers = Describe(MeasureMarkers)
    };

    private object Describe(string kind) => new
    {
        targets = kind == Strike ? strikes.Count : lines.Values.Count(line => line.Kind == kind),
        thicknessWrites = kind == Strike ? strikes.Values.Count(guide => guide.OwnsThickness) : lines.Values.Count(line => line.Kind == kind && line.OwnsThickness),
        opacityWrites = kind == Strike ? strikes.Values.Count(guide => guide.OwnsOpacity) : lines.Values.Count(line => line.Kind == kind && line.OwnsOpacity)
    };

    internal void Restore()
    {
        RestoreValues();
        lines.Clear();
        strikes.Clear();
        if (guideSprite) UnityEngine.Object.Destroy(guideSprite);
        guideSprite = null;
        settings = null;
        custom = false;
    }

    private void RestoreValues()
    {
        foreach (var line in lines.Values) line.Restore();
        foreach (var guide in strikes.Values) guide.Restore();
    }

    // This game has no standalone strike stripe. Use a neutral solid guide through
    // the native fret positions, and leave the default game visuals alone at 100%.
    private sealed class StrikeGuide
    {
        private readonly Transform neck;
        private readonly SpriteRenderer reference;
        private readonly Vector3 center;
        private readonly float width;
        private SpriteRenderer? renderer;
        internal bool OwnsThickness { get; private set; }
        internal bool OwnsOpacity { get; private set; }

        internal StrikeGuide(Transform neck, SpriteRenderer reference, Vector3 center, float width)
        {
            this.neck = neck;
            this.reference = reference;
            this.center = center;
            this.width = width;
        }

        internal void Apply(HighwayLineStyle style, Sprite sprite)
        {
            try
            {
                if (!neck || !reference) { Restore(); return; }
                if (!renderer)
                {
                    var guide = new GameObject("ChartsHub Strike Guide");
                    guide.layer = reference.gameObject.layer;
                    guide.transform.SetParent(neck, false);
                    guide.transform.localPosition = center;
                    renderer = guide.AddComponent(Il2CppType.Of<SpriteRenderer>()).TryCast<SpriteRenderer>();
                    if (!renderer) { UnityEngine.Object.Destroy(guide); return; }
                    renderer!.sprite = sprite;
                    renderer.sortingLayerID = reference.sortingLayerID;
                    renderer.sortingOrder = reference.sortingOrder - 1;
                }
                float height = width * .008f * (style.Thickness / 100f);
                var transform = renderer!.transform;
                var scale = new Vector3(width, height, 1);
                if (transform.localScale != scale) transform.localScale = scale;
                var color = new Color(1, 1, 1, style.Opacity / 100f);
                if (renderer.color != color) renderer.color = color;
                OwnsThickness = style.Thickness != 100;
                OwnsOpacity = style.Opacity != 100;
            }
            catch { Restore(); }
        }

        internal void Restore()
        {
            try
            {
                if (renderer)
                {
                    renderer!.enabled = false;
                    UnityEngine.Object.Destroy(renderer.gameObject);
                }
            }
            catch { /* The game may have already destroyed the player object. */ }
            renderer = null;
            OwnsThickness = OwnsOpacity = false;
        }
    }

    private sealed class SpriteLine
    {
        private readonly SpriteRenderer renderer;
        private readonly Transform target;
        private readonly bool pooled;
        internal string Kind { get; }
        internal bool OwnsThickness => width.Owned;
        internal bool OwnsOpacity => alpha.Owned;
        private ScalarLease width, alpha;
        private bool dead;

        internal SpriteLine(SpriteRenderer renderer, Transform target, string kind, bool pooled)
        {
            this.renderer = renderer;
            this.target = target;
            this.pooled = pooled;
            Kind = kind;
        }

        internal void Apply(HighwayLineStyle style)
        {
            if (dead) return;
            try
            {
                if (!renderer || !target) { dead = true; return; }
                if (pooled && !renderer.gameObject.activeInHierarchy) return;
                UpdateThickness(style.Thickness);
                UpdateOpacity(style.Opacity);
            }
            catch { Restore(); dead = true; }
        }

        private void UpdateThickness(int percent)
        {
            var scale = target.localScale;
            bool horizontal = Kind != LaneSeparators;
            float actual = horizontal ? scale.y : scale.x;
            float next = width.Update(actual, percent);
            if (next != actual)
                target.localScale = horizontal ? new Vector3(scale.x, next, scale.z) : new Vector3(next, scale.y, scale.z);
        }

        private void UpdateOpacity(int percent)
        {
            var color = renderer.color;
            float next = alpha.Update(color.a, percent);
            if (next == color.a) return;
            color.a = next;
            renderer.color = color;
        }

        internal void Restore()
        {
            if (dead || !(width.Owned || alpha.Owned)) return;
            try
            {
                if (target && width.Owned) UpdateThickness(100);
                if (renderer && alpha.Owned) UpdateOpacity(100);
            }
            catch { /* Destroyed objects have no visual properties left to restore. */ }
        }
    }

    // The native beat pool can rewrite length, scale or fades between frames.
    // Keep only the value we own and restore a more recent game value untouched.
    private struct ScalarLease
    {
        private float source, written;
        internal bool Owned { get; private set; }

        internal float Update(float actual, int percent)
        {
            if (!Owned || !actual.Equals(written)) source = actual;
            float next = percent == 100 ? source : source * (percent / 100f);
            Owned = !next.Equals(source);
            written = next;
            return next;
        }
    }
}
