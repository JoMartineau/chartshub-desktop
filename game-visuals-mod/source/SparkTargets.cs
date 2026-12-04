using UnityEngine;
using NativeAnimator = Il2Cpp.Animator;
using AnimatorArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Il2Cpp.Animator>;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class SparkTargets
{
    private readonly Dictionary<int, Target> targets = new();
    private readonly Dictionary<int, Motion> motions = new();
    private string animation = "original";
    private int speedPercent = 100;
    private float motionIntensity = 1;
    private float motionSize = 1;
    private int candidates, animating;
    private bool probeFailed;

    private sealed record Target(NativeAnimator Animator, SpriteRenderer Sprite, Transform Transform, bool Overlay);

    internal IEnumerable<(NativeAnimator Animator, SpriteRenderer Sprite)> ModelTargets =>
        targets.Values.Select(target => (target.Animator, target.Sprite));

    internal object Snapshot => new
    {
        candidates, targets = targets.Count, animation, animating, speedPercent,
        intensityPercent = (int)MathF.Round(100 * motionIntensity),
        sizePercent = (int)MathF.Round(100 * motionSize),
        sized = motionSize == 1 ? 0 : motions.Values.Count(motion => motion.HasScale),
        retimed = motions.Values.Count(motion => motion.HasTiming),
        intervalSeconds = motions.Values.FirstOrDefault()?.IntervalSeconds,
        cycleSeconds = motions.Values.FirstOrDefault()?.CycleSeconds,
        error = probeFailed ? "spark_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (targets.Count > 0) result.AddRange(new[] { "sparkAnimation", "sparkModel" });
    }

    internal void Scan(IEnumerable<Il2Cpp.BaseNeckController> necks)
    {
        targets.Clear();
        candidates = 0;
        probeFailed = false;
        var found = new Dictionary<int, Target>();
        var excluded = new HashSet<int>();
        void Exclude(AnimatorArray? animators)
        {
            if (animators is null) return;
            foreach (var animator in animators.Take(16))
                if (animator && animator.field_Private_SpriteRenderer_0 is { } sprite && sprite)
                    excluded.Add(sprite.transform.GetInstanceID());
        }
        void Find(AnimatorArray? animators, bool overlay)
        {
            if (animators is null) return;
            foreach (var animator in animators.Take(16))
                if (animator && animator.field_Private_SpriteRenderer_0 is { } sprite && sprite)
                    found.TryAdd(animator.GetInstanceID(), new Target(animator, sprite, sprite.transform, overlay));
        }
        try
        {
            foreach (var neck in necks.Take(16))
            {
                if (!neck.gameObject.activeInHierarchy) continue;
                Exclude(neck.FlameAnimators);
                Exclude(neck.LightningAnimators);
                Exclude(neck.LightningAnimators2);
                if (neck.TryCast<Il2Cpp.DrumsNeckController>() is { } drums)
                {
                    Exclude(drums.GhostFlameAnimators);
                    Exclude(drums.AccentFlameAnimators);
                    Exclude(drums.SPSparks);
                }
                if (neck.TryCast<Il2Cpp.GuitarNeckController>() is not { } guitar) continue;
                Exclude(guitar.SPSparks);
                if (guitar.FretAnimators is { } frets)
                    foreach (var fret in frets.Take(16))
                        if (fret) excluded.Add(fret.transform.GetInstanceID());

                // Clone Hero 1.1.0.6161 starts these two layers only for a
                // sustained hit and stops both when its lane is released.
                Find(guitar.sparks, overlay: false);
                Find(guitar.sparksOverlay, overlay: true);
            }
            candidates = found.Count;
            var ambiguous = found.Values.GroupBy(target => target.Transform.GetInstanceID())
                .Where(group => group.Count() > 1).Select(group => group.Key).ToHashSet();
            foreach (var (id, target) in found)
            {
                int transformId = target.Transform.GetInstanceID();
                if (excluded.Contains(transformId) || ambiguous.Contains(transformId) || target.Transform.childCount != 0
                    || target.Sprite.gameObject != target.Animator.gameObject) continue;
                var renderers = target.Sprite.gameObject.GetComponentsInChildren(Il2CppInterop.Runtime.Il2CppType.Of<Renderer>(), true);
                if (renderers.Length != 1 || renderers[0].GetInstanceID() != target.Sprite.GetInstanceID()) continue;
                targets.Add(id, target);
            }
        }
        catch
        {
            targets.Clear();
            probeFailed = true;
        }
    }

    internal void Configure(VisualCommand command)
    {
        string selected = !command.ReduceMotion && command.Allows("sparks.motion") ? command.SparkAnimation : "original";
        float size = command.AnimationSize("spark");
        if (selected != animation || (selected == "original" && size == 1 && motions.Count != 0)) ClearMotion();
        animation = selected;
        motionSize = size;
        if (animation == "original" && motionSize == 1) return;
        if (animation != "original")
        {
            speedPercent = command.SparkMotionSpeed;
            motionIntensity = command.SparkMotionIntensity;
        }
        foreach (int id in motions.Keys.ToArray())
        {
            if (targets.TryGetValue(id, out var target) && motions[id].Matches(target)) continue;
            motions[id].Restore();
            motions.Remove(id);
        }
        foreach (var (id, target) in targets)
            if (!motions.ContainsKey(id)) motions.Add(id, new Motion(target));
        if (animation != "original")
            foreach (var motion in motions.Values) motion.ConfigureTiming(speedPercent);
    }

    internal void Update()
    {
        if (motions.Count == 0) return;
        animating = 0;
        foreach (var motion in motions.Values)
            if (motion.Update(animation, motionIntensity, motionSize)) animating++;
    }

    internal void Restore()
    {
        ClearMotion();
        targets.Clear();
        candidates = 0;
        probeFailed = false;
    }

    private void ClearMotion()
    {
        foreach (var motion in motions.Values) motion.Restore();
        motions.Clear();
        animation = "original";
        speedPercent = 100;
        motionIntensity = 1;
        motionSize = 1;
        animating = 0;
    }

    private sealed class Motion
    {
        // Both sustained layers have 16 frames at 30 ms in Clone Hero 1.1.0.6161.
        private const float NativeCycleSeconds = .48f;
        private readonly Target target;
        private Vector3 baseScale;
        private Quaternion baseRotation;
        private Vector3? ownedScale;
        private Quaternion? ownedRotation;
        private AnimationTimingLease intervalTiming;
        private float lastElapsed = -1, phase;
        private int speed = 100, spriteCount;
        private bool timingReady;
        private bool failed;
        internal float? IntervalSeconds { get; private set; }
        internal float CycleSeconds { get; private set; } = NativeCycleSeconds;
        internal bool HasTiming => intervalTiming.IsOwned;
        internal bool HasScale => ownedScale.HasValue;

        internal Motion(Target target) { this.target = target; }

        internal bool Matches(Target other) => target.Animator == other.Animator && target.Sprite == other.Sprite
            && target.Overlay == other.Overlay;

        internal void ConfigureTiming(int percent)
        {
            speed = percent;
            try { if (!failed && target.Animator) RefreshTiming(); }
            catch { Restore(); failed = true; }
        }

        private void RefreshTiming()
        {
            var animator = target.Animator;
            float interval = animator.animationSpeed;
            float lifetime = animator.playLength;
            // Start resolves the negative endless-loop sentinel from the native
            // interval. Do not change that interval before Start, or write lifetime.
            timingReady = float.IsFinite(lifetime) && lifetime < 0 && float.IsFinite(interval) && interval > 0;
            float pacedInterval = timingReady ? intervalTiming.Pace(interval, speed) : intervalTiming.Release(interval);
            if (!interval.Equals(pacedInterval)) animator.animationSpeed = pacedInterval;
            IntervalSeconds = float.IsFinite(pacedInterval) && pacedInterval > 0 ? pacedInterval : null;
            if (spriteCount == 0) spriteCount = animator.Sprites?.Length ?? 0;
            float cycle = spriteCount * (IntervalSeconds ?? 0);
            CycleSeconds = float.IsFinite(cycle) && cycle > 0 ? cycle : NativeCycleSeconds;
        }

        internal bool Update(string animation, float intensity, float size)
        {
            if (failed) return false;
            try
            {
                if (!target.Animator || !target.Sprite || !target.Transform) return false;
                bool playing = target.Animator.field_Private_Boolean_0 && target.Sprite.enabled;
                bool customMotion = animation != "original";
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
                float elapsed = target.Animator.field_Private_Single_0;
                if (!float.IsFinite(elapsed) || elapsed < 0) { ApplyStaticSize(size); return false; }
                float progress;
                if (animation == "explosion")
                {
                    progress = elapsed / CycleSeconds;
                    if (progress >= 1) { ApplyStaticSize(size); return false; }
                }
                else
                {
                    float step = lastElapsed >= 0 && elapsed >= lastElapsed ? elapsed - lastElapsed : elapsed;
                    phase = (phase + step % CycleSeconds / CycleSeconds) % 1;
                    progress = phase;
                }
                lastElapsed = elapsed;
                if (target.Overlay) progress = SparkMotion.OverlayProgress(progress);
                SparkFrame frame = VisualModel.SampleSpark(animation, progress);
                if (target.Overlay) intensity *= .76f;
                if (intensity < 1)
                    frame = new(1 + (frame.Width - 1) * intensity, 1 + (frame.Height - 1) * intensity, frame.RollDegrees * intensity);
                Apply(frame, size);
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
            var transform = target.Transform;
            var scale = transform.localScale;
            if (ownedScale is null || scale != ownedScale.Value) baseScale = scale;
            // Both layers share the same native pivot at the fret head.
            var desired = new Vector3(baseScale.x * width, baseScale.y * height, baseScale.z);
            if (scale != desired) transform.localScale = desired;
            ownedScale = desired == baseScale ? null : desired;
        }

        private void Apply(SparkFrame frame, float size)
        {
            ApplyScale(frame.Width * size, frame.Height * size);
            var transform = target.Transform;
            var rotation = transform.localRotation;
            if (ownedRotation is null || rotation != ownedRotation.Value) baseRotation = rotation;

            var nextRotation = frame.RollDegrees == 0 ? baseRotation
                : baseRotation * Quaternion.Euler(new Vector3(0, 0, frame.RollDegrees));
            if (rotation != nextRotation) transform.localRotation = nextRotation;
            ownedRotation = nextRotation;
        }

        internal void Restore()
        {
            RestorePose();
            try
            {
                if (!intervalTiming.IsOwned || !target.Animator) return;
                float current = target.Animator.animationSpeed;
                float original = intervalTiming.Release(current);
                if (!current.Equals(original)) target.Animator.animationSpeed = original;
            }
            catch { /* Scene change destroyed the animator. */ }
        }

        private void RestorePose()
        {
            if (lastElapsed < 0 && !ownedScale.HasValue) return;
            try
            {
                var transform = target.Transform;
                if (!transform) return;
                if (ownedScale is { } scale && transform.localScale == scale) transform.localScale = baseScale;
                if (ownedRotation is { } rotation && transform.localRotation == rotation) transform.localRotation = baseRotation;
            }
            catch { /* Scene change destroyed the native sprite. */ }
            finally
            {
                ownedScale = null;
                ownedRotation = null;
                lastElapsed = -1;
                phase = 0;
            }
        }
    }
}
