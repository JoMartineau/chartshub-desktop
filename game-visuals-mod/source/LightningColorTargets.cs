using System.Globalization;
using UnityEngine;
using NativeAnimator = Il2Cpp.Animator;
using AnimatorArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Il2Cpp.Animator>;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class LightningColorTargets
{
    private readonly Dictionary<int, Target> targets = new();
    private readonly Dictionary<int, Lease> leases = new();
    private readonly Dictionary<int, SizeLease> bounds = new();
    private float size = 1;
    private bool probeFailed;

    private sealed record Target(NativeAnimator Animator, int RendererId);
    private sealed record Lease(NativeAnimator Animator, Color? OriginalNormal, Color? OriginalAlternate, Color Tint);

    internal IEnumerable<(NativeAnimator Animator, SpriteRenderer Sprite)> ModelTargets
    {
        get
        {
            foreach (var target in targets.Values)
                if (target.Animator && target.Animator.field_Private_SpriteRenderer_0 is { } sprite && sprite)
                    yield return (target.Animator, sprite);
        }
    }

    internal object Snapshot => new {
        targets = targets.Count, tinted = leases.Count, sizePercent = (int)MathF.Round(size * 100),
        sizeTargets = bounds.Count, resized = bounds.Values.Count(binding => binding.OwnsScale),
        error = probeFailed ? "lightning_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (targets.Count > 0) result.AddRange(new[] { "lightningColor", "visualModels.lightning" });
    }

    internal void Scan(IEnumerable<Il2Cpp.BaseNeckController> necks)
    {
        targets.Clear();
        probeFailed = false;
        var flameRenderers = new HashSet<int>();
        void ReadFlameRenderers(AnimatorArray? animators)
        {
            if (animators is null) return;
            foreach (var animator in animators.Take(16))
                if (animator && animator.field_Private_SpriteRenderer_0 is { } sprite && sprite)
                    flameRenderers.Add(sprite.GetInstanceID());
        }
        void ReadLightning(AnimatorArray? animators)
        {
            if (animators is null) return;
            foreach (var animator in animators.Take(16))
                if (animator && animator.field_Private_SpriteRenderer_0 is { } sprite && sprite)
                    targets.TryAdd(animator.GetInstanceID(), new Target(animator, sprite.GetInstanceID()));
        }
        try
        {
            foreach (var neck in necks.Take(16))
            {
                if (!neck.gameObject.activeInHierarchy) continue;
                ReadFlameRenderers(neck.FlameAnimators);
                if (neck.TryCast<Il2Cpp.DrumsNeckController>() is { } drums)
                {
                    ReadFlameRenderers(drums.GhostFlameAnimators);
                    ReadFlameRenderers(drums.AccentFlameAnimators);
                }
                ReadLightning(neck.LightningAnimators);
                ReadLightning(neck.LightningAnimators2);
            }
            foreach (var target in targets.Where(pair => flameRenderers.Contains(pair.Value.RendererId)).ToArray())
                targets.Remove(target.Key);
        }
        catch
        {
            targets.Clear();
            probeFailed = true;
        }
        FindSizeTargets();
    }

    private void FindSizeTargets()
    {
        var active = new HashSet<int>();
        foreach (var (animator, sprite) in ModelTargets)
        {
            var transform = sprite.transform;
            if (sprite.gameObject != animator.gameObject || transform.childCount != 0) continue;
            int id = sprite.GetInstanceID();
            if (active.Add(id) && !bounds.ContainsKey(id)) bounds.Add(id, new SizeLease(sprite, transform));
        }
        foreach (int id in bounds.Keys.Where(id => !active.Contains(id)).ToArray())
        {
            bounds[id].Restore();
            bounds.Remove(id);
        }
    }

    internal void Configure(VisualCommand command)
    {
        size = command.AnimationSize("lightning");
        if (size == 1)
            foreach (var binding in bounds.Values) binding.Restore();
        var selected = command.Allows("lightning.color") ? command.LightningColor : null;
        foreach (int id in leases.Keys.ToArray())
            if (selected is null || !targets.ContainsKey(id)) RestoreColor(id);
        if (selected is null) return;

        uint value = uint.Parse(selected.AsSpan(1, 6), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        var tint = new Color((value >> 16) / 255f, ((value >> 8) & 255) / 255f, (value & 255) / 255f);
        foreach (var (id, target) in targets)
        {
            var animator = target.Animator;
            if (!animator) continue;
            var normal = animator.defaultColor;
            var alternate = animator.alternateColor;
            if (SameRgb(normal, tint) && SameRgb(alternate, tint)) continue;
            leases.TryGetValue(id, out var previous);
            var originalNormal = SameRgb(normal, tint) ? previous?.OriginalNormal : normal;
            var originalAlternate = SameRgb(alternate, tint) ? previous?.OriginalAlternate : alternate;
            leases[id] = new Lease(animator, originalNormal, originalAlternate, tint);
            // Native Animator copies one of these two colors on playback and owns the alpha.
            if (!SameRgb(normal, tint)) animator.defaultColor = WithAlpha(tint, normal.a);
            if (!SameRgb(alternate, tint)) animator.alternateColor = WithAlpha(tint, alternate.a);
        }
    }

    internal void UpdateSize()
    {
        if (size == 1) return;
        foreach (var binding in bounds.Values) binding.Update(size);
    }

    internal void Restore()
    {
        foreach (int id in leases.Keys.ToArray()) RestoreColor(id);
        foreach (var binding in bounds.Values) binding.Restore();
        bounds.Clear();
        targets.Clear();
        size = 1;
        probeFailed = false;
    }

    private void RestoreColor(int id)
    {
        if (!leases.Remove(id, out var lease)) return;
        try
        {
            if (!lease.Animator) return;
            var normal = lease.Animator.defaultColor;
            var alternate = lease.Animator.alternateColor;
            if (lease.OriginalNormal is { } beforeNormal && SameRgb(normal, lease.Tint))
                lease.Animator.defaultColor = WithAlpha(beforeNormal, normal.a);
            if (lease.OriginalAlternate is { } beforeAlternate && SameRgb(alternate, lease.Tint))
                lease.Animator.alternateColor = WithAlpha(beforeAlternate, alternate.a);
        }
        catch { /* Animator destroyed by the game during a scene change. */ }
    }

    private static Color WithAlpha(Color source, float alpha) => new(source.r, source.g, source.b, alpha);
    private static bool SameRgb(Color left, Color right) => left.r == right.r && left.g == right.g && left.b == right.b;

    private sealed class SizeLease
    {
        private readonly SpriteRenderer sprite;
        private readonly Transform transform;
        private Vector3 native, written;
        internal bool OwnsScale { get; private set; }

        internal SizeLease(SpriteRenderer sprite, Transform transform)
        {
            this.sprite = sprite;
            this.transform = transform;
        }

        internal void Update(float scale)
        {
            try
            {
                if (!sprite || !transform || !sprite.enabled || !sprite.gameObject.activeInHierarchy)
                { Restore(); return; }
                var current = transform.localScale;
                if (!OwnsScale || current.x != written.x) native.x = current.x;
                if (!OwnsScale || current.y != written.y) native.y = current.y;
                var desired = new Vector3(native.x * scale, native.y * scale, current.z);
                if (current != desired) transform.localScale = desired;
                written = transform.localScale;
                OwnsScale = true;
            }
            catch { Restore(); }
        }

        internal void Restore()
        {
            try
            {
                if (!OwnsScale || !transform) return;
                var current = transform.localScale;
                if (current.x == written.x) current.x = native.x;
                if (current.y == written.y) current.y = native.y;
                transform.localScale = current;
            }
            catch { /* The game owns the renderer across scene changes. */ }
            finally { OwnsScale = false; }
        }
    }
}
