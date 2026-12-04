using System.Globalization;
using UnityEngine;
using NativeAnimator = Il2Cpp.Animator;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class FlameColorTargets
{
    private static readonly string[] LaneKeys = { "green", "red", "yellow", "blue", "orange" };
    private readonly Dictionary<int, Target> targets = new();
    private readonly Dictionary<int, OwnedColor> owned = new();
    private readonly Dictionary<int, FlameMotion> motions = new();
    private readonly bool[] matchedLanes = new bool[LaneKeys.Length];
    private int neckCount;
    private int animating;
    private bool failed;
    private string motionStyle = "original";
    private int speedPercent = 100;
    private float motionIntensity = 1;
    private float motionSize = 1;

    private sealed record Target(NativeAnimator Animator, int Lane, SpriteRenderer? MotionRenderer);
    private sealed record OwnedColor(NativeAnimator Animator, Color Original, Color Tint);

    internal IEnumerable<(NativeAnimator Animator, SpriteRenderer Sprite)> ModelTargets =>
        targets.Values.Where(target => target.MotionRenderer is not null).Select(target => (target.Animator, target.MotionRenderer!));

    internal object Snapshot => new
    {
        necks = neckCount,
        targets = targets.Count,
        lanes = LaneKeys.Where((_, index) => matchedLanes[index]).ToArray(),
        tinted = owned.Count,
        motionTargets = targets.Values.Count(target => target.MotionRenderer is not null),
        animation = motionStyle,
        speedPercent,
        intensityPercent = (int)MathF.Round(100 * motionIntensity),
        sizePercent = (int)MathF.Round(100 * motionSize),
        sized = motionSize == 1 ? 0 : motions.Values.Count(motion => motion.HasScale),
        retimed = motions.Values.Count(motion => motion.HasTiming),
        intervalSeconds = motions.Values.FirstOrDefault()?.IntervalSeconds,
        durationSeconds = motions.Values.FirstOrDefault()?.DurationSeconds,
        animating,
        error = failed ? "flame_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (targets.Count == 0) return;
        result.Add("flameColors.mode");
        for (int lane = 0; lane < matchedLanes.Length; lane++)
            if (matchedLanes[lane]) result.Add("flameColors." + LaneKeys[lane]);
        if (targets.Values.Any(target => target.MotionRenderer is not null)) result.Add("flameAnimation");
        if (ModelTargets.Any()) result.Add("flameModel");
    }

    internal void Scan(IEnumerable<Il2Cpp.GuitarNeckController> necks)
    {
        targets.Clear();
        Array.Clear(matchedLanes);
        neckCount = 0;
        failed = false;
        var ambiguous = new HashSet<int>();
        var occupiedTransforms = new HashSet<int>();
        var sharedTransforms = new HashSet<int>();
        try
        {
            foreach (var neck in necks.Take(16))
            {
                if (!neck.gameObject.activeInHierarchy) continue;
                var flames = neck.FlameAnimators;
                var frets = neck.FretAnimators;
                if (flames is null || frets is null || flames.Length < LaneKeys.Length || frets.Length < LaneKeys.Length) continue;
                neckCount++;

                // On 1.1.0.6161 GuitarNeckController's hit routine (0x06001345)
                // reads both FretAnimators and FlameAnimators at fret index - 1.
                // Cross-check that index against the actual fret in this neck.
                for (int lane = 0; lane < LaneKeys.Length; lane++)
                {
                    var fret = frets[lane];
                    var flame = flames[lane];
                    if (fret is null || !fret || VisualModel.FretLane(fret.FretIndex) != lane || flame is null || !flame) continue;
                    var renderer = flame.field_Private_SpriteRenderer_0;
                    if (renderer is null || !renderer) continue;
                    int id = flame.GetInstanceID();
                    if (ambiguous.Contains(id)) continue;
                    if (targets.TryGetValue(id, out var previous) && previous.Lane != lane)
                    {
                        targets.Remove(id);
                        ambiguous.Add(id);
                        continue;
                    }
                    var transform = renderer.transform;
                    // The effect must have its own leaf transform. The fret and
                    // the note geometry may be on the parent or another object.
                    var motionSprite = renderer.gameObject == flame.gameObject
                        && transform != fret.transform && transform.childCount == 0 ? renderer : null;
                    if (motionSprite is not null && !occupiedTransforms.Add(transform.GetInstanceID()))
                        sharedTransforms.Add(transform.GetInstanceID());
                    targets.TryAdd(id, new Target(flame, lane, motionSprite));
                }
            }
            foreach (var (id, target) in targets.ToArray())
                if (target.MotionRenderer is { } sprite && sharedTransforms.Contains(sprite.transform.GetInstanceID()))
                    targets[id] = target with { MotionRenderer = null };
            foreach (var target in targets.Values) matchedLanes[target.Lane] = true;
        }
        catch
        {
            targets.Clear();
            failed = true;
        }
    }

    internal void Configure(VisualCommand command)
    {
        ConfigureMotion(command);
        var colors = command.Allows("flames.color") ? command.FlameColors : null;
        foreach (int id in owned.Keys.ToArray())
            if (!targets.TryGetValue(id, out var target) || colors?.ForLane(target.Lane) is null)
                RestoreOwned(id);

        if (colors is null) return;
        foreach (var (id, target) in targets)
        {
            if (colors.ForLane(target.Lane) is not { } tint || !target.Animator) continue;
            var current = target.Animator.defaultColor;
            var desired = WithTint(tint, current.a);
            if (SameRgb(current, desired)) continue;
            // The Animator itself copies defaultColor into its SpriteRenderer at
            // the start of a normal hit (0x060015C4). Leave the current sprite,
            // the alternate hit color, and the animation's alpha under game control.
            target.Animator.defaultColor = desired;
            owned[id] = new OwnedColor(target.Animator, current, desired);
        }
    }

    internal void Restore()
    {
        ClearMotion();
        foreach (int id in owned.Keys.ToArray())
            RestoreOwned(id);
        targets.Clear();
        Array.Clear(matchedLanes);
        neckCount = 0;
        failed = false;
    }

    private void ConfigureMotion(VisualCommand command)
    {
        var style = !command.ReduceMotion && command.Allows("flames.motion") ? command.FlameAnimation : "original";
        float size = command.AnimationSize("flame");
        if (style != motionStyle || (style == "original" && size == 1 && motions.Count != 0)) ClearMotion();
        motionStyle = style;
        motionSize = size;
        if (motionStyle == "original" && motionSize == 1) return;
        if (motionStyle != "original")
        {
            speedPercent = command.FlameMotionSpeed;
            motionIntensity = command.FlameMotionIntensity;
        }
        foreach (int id in motions.Keys.ToArray())
        {
            if (targets.TryGetValue(id, out var target) && target.MotionRenderer is { } existing
                && motions[id].Matches(target.Animator, existing)) continue;
            motions[id].Restore();
            motions.Remove(id);
        }
        foreach (var (id, target) in targets)
            if (!motions.ContainsKey(id) && target.MotionRenderer is { } sprite)
                motions.Add(id, new FlameMotion(target.Animator, sprite));
    }

    internal void ConfigureTiming()
    {
        if (motionStyle == "original") return;
        foreach (var motion in motions.Values) motion.ConfigureTiming(speedPercent);
    }

    internal void UpdateMotion()
    {
        if (motions.Count == 0) return;
        animating = 0;
        foreach (var motion in motions.Values)
            if (motion.Update(motionStyle, motionIntensity, motionSize)) animating++;
    }

    internal bool HasMotion(int animatorId) => motionStyle != "original" && motions.ContainsKey(animatorId);

    private void ClearMotion()
    {
        foreach (var motion in motions.Values) motion.Restore();
        motions.Clear();
        motionStyle = "original";
        speedPercent = 100;
        motionIntensity = 1;
        motionSize = 1;
        animating = 0;
    }

    private sealed class FlameMotion
    {
        private const float RehitBlendSeconds = .03f;
        private readonly NativeAnimator animator;
        private readonly SpriteRenderer sprite;
        private readonly Transform transform;
        private Vector3 baseScale, baseAngles, basePosition;
        private Quaternion travelRotation;
        private Vector3? ownedScale, ownedAngles, ownedPosition;
        private float travelHeight, lastElapsed = -1;
        private FlameFrame shownFrame;
        private FlameFrame? rehitFrame;
        private AnimationTimingLease intervalTiming, lengthTiming;
        private int speed = 100;
        private bool timingReady;
        private bool failed;
        internal float? IntervalSeconds { get; private set; }
        internal float? DurationSeconds { get; private set; }
        internal bool HasTiming => intervalTiming.IsOwned || lengthTiming.IsOwned;
        internal bool HasScale => ownedScale.HasValue;

        internal FlameMotion(NativeAnimator animator, SpriteRenderer sprite)
        {
            this.animator = animator;
            this.sprite = sprite;
            transform = sprite.transform;
        }

        internal bool Matches(NativeAnimator otherAnimator, SpriteRenderer otherSprite) => animator == otherAnimator && sprite == otherSprite;

        internal void ConfigureTiming(int percent)
        {
            speed = percent;
            try { if (!failed && animator) RefreshTiming(); }
            catch { Restore(); failed = true; }
        }

        private void RefreshTiming()
        {
            float interval = animator.animationSpeed;
            float length = animator.playLength;
            // Native Start builds the positive lifetime from the original interval.
            // Wait for that lifetime before changing either field.
            timingReady = float.IsFinite(length) && length > 0 && float.IsFinite(interval) && interval > 0;
            float pacedInterval = timingReady ? intervalTiming.Pace(interval, speed) : intervalTiming.Release(interval);
            float pacedLength = timingReady ? lengthTiming.Pace(length, speed) : lengthTiming.Release(length);
            if (!interval.Equals(pacedInterval)) animator.animationSpeed = pacedInterval;
            if (!length.Equals(pacedLength)) animator.playLength = pacedLength;
            IntervalSeconds = float.IsFinite(pacedInterval) && pacedInterval > 0 ? pacedInterval : null;
            DurationSeconds = float.IsFinite(pacedLength) && pacedLength > 0 ? pacedLength : null;
        }

        internal bool Update(string style, float intensity, float size)
        {
            if (failed || !animator || !sprite || !transform) return false;
            try
            {
                // Animator.Update at RVA 0xB9C60 gates playback on the bool at
                // +0x48 and advances the elapsed seconds at +0x4C.
                bool playing = animator.field_Private_Boolean_0 && sprite.enabled;
                bool customMotion = style != "original";
                if (customMotion && (playing || (!timingReady && speed != 100))) RefreshTiming();
                if (!playing)
                {
                    RestorePose();
                    return false;
                }
                if (!customMotion || intensity <= 0)
                {
                    ApplyStaticSize(size);
                    return false;
                }
                float elapsed = animator.field_Private_Single_0;
                if (!float.IsFinite(elapsed)) { ApplyStaticSize(size); return false; }
                float duration = DurationSeconds ?? Math.Clamp((animator.Sprites?.Length ?? 15) * (IntervalSeconds ?? .008f), .025f, 2f);
                float progress = Math.Clamp(elapsed / duration, 0, 1);
                if (progress >= 1) { ApplyStaticSize(size); return false; }
                FlameFrame frame = VisualModel.SampleFlame(style, progress);
                if (intensity < 1)
                    frame = new(1 + (frame.Width - 1) * intensity, 1 + (frame.Height - 1) * intensity,
                        frame.RollDegrees * intensity, frame.TravelX * intensity, frame.TravelY * intensity);
                // Quick repeats restart the native clock while the last flame
                // is still visible. Ease out of its current pose instead of
                // snapping the same sprite back to the new hit's starting pose.
                if (lastElapsed >= 0 && elapsed < lastElapsed) rehitFrame = shownFrame;
                if (rehitFrame is { } previous)
                {
                    float blend = elapsed / Math.Min(VisualModel.PaceAnimationTime(RehitBlendSeconds, speed), duration / 4);
                    if (blend >= 1) rehitFrame = null;
                    else frame = VisualModel.BlendFlame(previous, frame, blend);
                }
                lastElapsed = elapsed;
                shownFrame = frame;
                if (frame.TravelX != 0 || frame.TravelY != 0 || ownedPosition.HasValue) ApplyTravel(frame);
                if (frame.RollDegrees != 0 || ownedAngles.HasValue) ApplyRoll(frame.RollDegrees);
                if (size != 1 || frame.Width != 1 || frame.Height != 1 || ownedScale.HasValue)
                    ApplyScale(frame.Width * size, frame.Height * size);
                return true;
            }
            catch { Restore(); failed = true; return false; }
        }

        private void ApplyStaticSize(float size)
        {
            if (lastElapsed >= 0) RestorePose();
            if (size != 1 || ownedScale.HasValue) ApplyScale(size, size);
        }

        private void ApplyScale(float width, float height)
        {
            var current = transform.localScale;
            if (ownedScale is null || current != ownedScale.Value) baseScale = current;
            // Scale the effect leaf around its native pivot at the hit.
            var desired = new Vector3(baseScale.x * width, baseScale.y * height, baseScale.z);
            if (current != desired) transform.localScale = desired;
            ownedScale = desired == baseScale ? null : desired;
        }

        private void ApplyRoll(float degrees)
        {
            var current = transform.localEulerAngles;
            if (ownedAngles is null || current != ownedAngles.Value) baseAngles = current;
            transform.localEulerAngles = baseAngles + new Vector3(0, 0, degrees);
            ownedAngles = transform.localEulerAngles;
        }

        private void ApplyTravel(FlameFrame frame)
        {
            var position = transform.localPosition;
            if (ownedPosition is null || position != ownedPosition.Value) basePosition = position;
            if (ownedPosition is null)
            {
                // Measure every offset in heights of the original sprite.
                var art = sprite.sprite;
                var scale = transform.localScale;
                if (ownedScale is { } lastScale && scale == lastScale) scale = baseScale;
                float height = art is not null && art ? art.bounds.size.y * MathF.Abs(scale.y) : 0f;
                travelHeight = float.IsFinite(height) ? height : 0;
                travelRotation = ownedAngles is { } lastAngles && transform.localEulerAngles == lastAngles
                    ? Quaternion.Euler(baseAngles)
                    : transform.localRotation;
            }
            var offset = new Vector3(frame.TravelX * travelHeight, frame.TravelY * travelHeight, 0);
            var desired = basePosition + travelRotation * offset;
            if (position != desired) transform.localPosition = desired;
            ownedPosition = desired;
        }

        internal void Restore()
        {
            RestorePose();
            try
            {
                if (!animator) return;
                if (intervalTiming.IsOwned)
                {
                    float current = animator.animationSpeed;
                    float original = intervalTiming.Release(current);
                    if (!current.Equals(original)) animator.animationSpeed = original;
                }
                if (lengthTiming.IsOwned)
                {
                    float current = animator.playLength;
                    float original = lengthTiming.Release(current);
                    if (!current.Equals(original)) animator.playLength = original;
                }
            }
            catch { /* Scene change destroyed the animator. */ }
        }

        private void RestorePose()
        {
            if (lastElapsed < 0 && !ownedScale.HasValue) return;
            try
            {
                if (!transform) return;
                if (ownedScale is { } scale && transform.localScale == scale) transform.localScale = baseScale;
                if (ownedAngles is { } angles && transform.localEulerAngles == angles) transform.localEulerAngles = baseAngles;
                if (ownedPosition is { } position && transform.localPosition == position) transform.localPosition = basePosition;
            }
            catch { /* Effect object destroyed as the chart ends. */ }
            finally
            {
                ownedScale = ownedAngles = ownedPosition = null;
                lastElapsed = -1;
                rehitFrame = null;
            }
        }
    }

    private void RestoreOwned(int id)
    {
        if (!owned.Remove(id, out var color)) return;
        try
        {
            if (!color.Animator) return;
            var current = color.Animator.defaultColor;
            if (SameRgb(current, color.Tint))
                color.Animator.defaultColor = new Color(color.Original.r, color.Original.g, color.Original.b, current.a);
        }
        catch
        {
            // A neck may have been destroyed during a scene change.
        }
    }

    private static Color WithTint(string hex, float alpha)
    {
        uint rgb = uint.Parse(hex.AsSpan(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return new Color((rgb >> 16) / 255f, ((rgb >> 8) & 0xff) / 255f, (rgb & 0xff) / 255f, alpha);
    }

    private static bool SameRgb(Color first, Color second) => first.r == second.r && first.g == second.g && first.b == second.b;
}
