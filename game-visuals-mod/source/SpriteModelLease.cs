using UnityEngine;
using NativeAnimator = Il2Cpp.Animator;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class SpriteModelLease
{
    private readonly SpriteRenderer renderer;
    private Sprite? native, replacement, rejected;
    private bool failed;

    internal SpriteModelLease(SpriteRenderer renderer) => this.renderer = renderer;

    internal Sprite? ReadNativeSprite()
    {
        if (!renderer) return null;
        var current = renderer.sprite;
        return current && current == replacement ? native : current;
    }

    internal bool Update(string design, ModelArtwork artwork, HashSet<int>? nativeIds = null)
    {
        if (failed || !renderer || !renderer.enabled) return false;
        try
        {
            var current = renderer.sprite;
            if (current == replacement && replacement) return true;
            replacement = null;
            native = null;
            if (!current || current == rejected) return false;
            if (nativeIds is not null && !nativeIds.Contains(current.GetInstanceID())) { rejected = current; return false; }
            replacement = artwork.Sprite(design, current);
            if (!replacement) { rejected = current; return false; }
            native = current;
            renderer.sprite = replacement;
            return true;
        }
        catch
        {
            Restore();
            failed = true;
            return false;
        }
    }

    internal bool UpdateFrame(Sprite frame)
    {
        if (failed || !renderer || !renderer.enabled) return false;
        try
        {
            var current = renderer.sprite;
            // Native advances independently of the replacement sequence.
            // Follow its latest real frame for a compare-owned restore.
            if (!current) { native = replacement = null; return false; }
            if (current != replacement) native = current;
            if (current == frame) return true;
            replacement = frame;
            renderer.sprite = frame;
            return true;
        }
        catch
        {
            Restore();
            failed = true;
            return false;
        }
    }

    internal void Restore()
    {
        try { if (native && replacement && renderer && renderer.sprite == replacement) renderer.sprite = native; }
        catch { /* The scene owns this renderer's lifetime. */ }
        native = replacement = rejected = null;
    }
}

internal sealed class AnimatorModels
{
    private const int FrameCount = EffectArtwork.LightningFrameCount;
    private readonly Dictionary<int, Binding> bindings = new();
    private string design = "";
    private string[]? animationFrames;
    private int modeled, renderedFrame = -1;

    internal object Diagnostics => new { design, modeled, frame = renderedFrame };

    internal static bool UsesAnimationFrames(string design) => EffectArtwork.IsLightning(design);

    internal void Configure(string category, string model, IEnumerable<(NativeAnimator Animator, SpriteRenderer Sprite)> targets,
        ModelArtwork? lightningArtwork = null, bool animate = true)
    {
        if (model == "original")
        {
            Restore();
            lightningArtwork?.KeepLightningModel(null);
            return;
        }
        string next = category + "." + model;
        bool usesFrames = animate && lightningArtwork is not null && UsesAnimationFrames(next);
        if (next != design || usesFrames != (animationFrames is not null))
        {
            Restore();
            design = next;
            lightningArtwork?.KeepLightningModel(next);
            if (usesFrames)
                animationFrames = Enumerable.Range(0, FrameCount).Select(index => design + "@" + index).ToArray();
        }
        var retained = new HashSet<int>();
        foreach (var (animator, sprite) in targets)
        {
            int id = sprite.GetInstanceID();
            if (!retained.Add(id)) continue;
            if (!bindings.TryGetValue(id, out var binding))
            {
                binding = new Binding(animator, sprite);
                bindings.Add(id, binding);
            }
            if (animationFrames is not null && lightningArtwork is not null) binding.PrepareFrames(animationFrames, lightningArtwork);
        }
        foreach (int id in bindings.Keys.Where(id => !retained.Contains(id)).ToArray())
        {
            bindings[id].Lease.Restore();
            bindings.Remove(id);
        }
    }

    internal void Update(ModelArtwork art)
    {
        modeled = 0;
        renderedFrame = -1;
        foreach (var binding in bindings.Values)
        {
            if (!binding.Animator || !binding.Animator.field_Private_Boolean_0)
            { binding.Lease.Restore(); continue; }
            if (animationFrames is null)
            {
                if (binding.Lease.Update(design, art)) modeled++;
                continue;
            }

            int frame = binding.FrameAtNativeTime();
            if (frame >= 0 && binding.GetFrame(frame, animationFrames, art) is { } sprite && sprite)
            {
                if (!binding.Lease.UpdateFrame(sprite)) continue;
                modeled++;
                renderedFrame = Math.Max(renderedFrame, frame);
            }
            else binding.Lease.Restore();
        }
    }

    internal void Restore()
    {
        foreach (var binding in bindings.Values) binding.Lease.Restore();
        bindings.Clear();
        design = "";
        animationFrames = null;
        modeled = 0;
        renderedFrame = -1;
    }

    private sealed class Binding
    {
        private Sprite? representative;
        private Sprite?[]? frames;
        private int nativeFrameCount;
        private int prepared;
        internal NativeAnimator Animator { get; }
        internal SpriteModelLease Lease { get; }

        internal Binding(NativeAnimator animator, SpriteRenderer sprite)
        {
            Animator = animator;
            Lease = new SpriteModelLease(sprite);
        }

        internal void PrepareFrames(string[] keys, ModelArtwork art)
        {
            if (prepared == (1 << FrameCount) - 1 || !SelectRepresentative()) return;
            for (int index = 0; index < FrameCount; index++) GetFrame(index, keys, art);
        }

        internal Sprite? GetFrame(int index, string[] keys, ModelArtwork art)
        {
            if (!SelectRepresentative()) return null;
            frames ??= new Sprite?[FrameCount];
            int flag = 1 << index;
            if ((prepared & flag) != 0) return frames[index];
            prepared |= flag;
            try { return frames[index] = art.Sprite(keys[index], representative); }
            catch { return null; }
        }

        private bool SelectRepresentative()
        {
            if (representative) return true;
            try
            {
                var sprites = Animator.Sprites;
                nativeFrameCount = sprites?.Length ?? 0;
                float largest = 0;
                // One native frame establishes a stable size and pivot for
                // all eight replacements, while the lease tracks the live one.
                if (sprites is not null)
                    foreach (var sprite in sprites.Take(64))
                    {
                        if (!sprite) continue;
                        var size = sprite.bounds.size;
                        float area = size.x * size.y;
                        if (!float.IsFinite(area) || area <= largest) continue;
                        representative = sprite;
                        largest = area;
                    }
                if (!representative) representative = Lease.ReadNativeSprite();
                return representative;
            }
            catch { return false; }
        }

        internal int FrameAtNativeTime()
        {
            try
            {
                float elapsed = Animator.field_Private_Single_0;
                if (!float.IsFinite(elapsed) || elapsed < 0) return -1;
                float duration = Animator.playLength;
                bool finite = float.IsFinite(duration) && duration > .005f;
                if (!finite)
                {
                    if (nativeFrameCount == 0) nativeFrameCount = Animator.Sprites?.Length ?? 0;
                    duration = nativeFrameCount * Animator.animationSpeed;
                    if (!float.IsFinite(duration) || duration <= .005f) duration = .2f;
                }
                float progress = finite ? Math.Min(1, elapsed / duration) : elapsed % duration / duration;
                return Math.Min(FrameCount - 1, (int)(progress * FrameCount));
            }
            catch { return -1; }
        }
    }
}
