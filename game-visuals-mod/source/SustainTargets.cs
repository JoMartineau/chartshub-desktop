using System.Globalization;
using System.Numerics;
using UnityEngine;
using Note = Il2Cpp.ObjectPublicObInObDoSiDoUIInBoInUnique;
using NoteFlags = Il2Cpp.ObjectPublicObInObDoSiDoUIInBoInUnique.EnumNPublicSealedvaNoChDiExChHoStTaSoUnique;
using NoteState = Il2Cpp.ObjectPublicObInObDoSiDoUIInBoInUnique.EnumNPublicSealedvaNoHiMiDyIsWa8vWaUnique;
using SpriteArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.SpriteRenderer>;
using TransformArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.Transform>;
using Vector4 = UnityEngine.Vector4;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class SustainTargets
{
    private readonly Dictionary<(int Renderer, bool Open), GlowPool> pools = new();
    private readonly SustainModelSprites modelSprites = new();
    private string animation = "original";
    private string model = "original";
    private string? phraseColor, activeColor;
    private Color? phraseTint, activeTint;
    private float intensity = 1, cycleSeconds, width = 1;
    private int speedPercent = 100, animating, modeled, resized, incomingTinted, heldTinted;
    private bool probeFailed;

    internal object Snapshot => new
    {
        targets = pools.Values.Sum(pool => pool.SlotCount), animation, animating, speedPercent,
        model, modeled, modelTargets = pools.Values.Where(pool => pool.ModelReady).Sum(pool => pool.SlotCount),
        modelUvRejected = pools.Values.Any(pool => pool.ModelUvRejected),
        intensityPercent = (int)MathF.Round(100 * intensity), cycleSeconds,
        sizePercent = (int)MathF.Round(width * 100), resized,
        phraseColor, activeColor, incomingTinted, heldTinted,
        error = probeFailed ? "sustain_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (pools.Count == 0) return;
        result.Add("sustainAnimation");
        result.Add("starPowerSustainColor");
        if (model == "original" || pools.Values.Any(pool => pool.ModelReady)) result.Add("sustainModel");
    }

    internal void Scan(IEnumerable<Il2Cpp.GuitarNoteRenderer> renderers)
    {
        var retained = new HashSet<(int Renderer, bool Open)>();
        probeFailed = false;
        foreach (var renderer in renderers.Take(16))
        {
            try
            {
                if (!renderer.gameObject.activeInHierarchy || renderer.Sustains is not { Length: >= 5 } sustainSprites) continue;
                int id = renderer.GetInstanceID();
                ReadPool(renderer, id, open: false, renderer.field_Private_Il2CppReferenceArray_1_Transform_0,
                    renderer.field_Private_Il2CppReferenceArray_1_SpriteRenderer_0,
                    renderer.field_Private_Il2CppReferenceArray_1_SpriteRenderer_1, sustainSprites[3], retained);
                ReadPool(renderer, id, open: true, renderer.field_Private_Il2CppReferenceArray_1_Transform_1,
                    renderer.field_Private_Il2CppReferenceArray_1_SpriteRenderer_2,
                    renderer.field_Private_Il2CppReferenceArray_1_SpriteRenderer_3, sustainSprites[4], retained);
            }
            catch { probeFailed = true; }
        }
        foreach (var id in pools.Keys.ToArray())
        {
            if (retained.Contains(id)) continue;
            pools[id].Restore();
            pools.Remove(id);
        }
        if (pools.Count == 0) animating = modeled = resized = incomingTinted = heldTinted = 0;
    }

    private void ReadPool(Il2Cpp.GuitarNoteRenderer renderer, int id, bool open, TransformArray? positions, SpriteArray? strips,
        SpriteArray? glows, Sprite? heldSprite, HashSet<(int Renderer, bool Open)> retained)
    {
        if (strips is null || glows is null || heldSprite is null || !heldSprite) return;
        var key = (id, open);
        if (pools.TryGetValue(key, out var existing))
        {
            if (existing.Matches(renderer, positions, strips, glows, heldSprite))
            {
                retained.Add(key);
                return;
            }
            existing.Restore();
            pools.Remove(key);
        }
        var pool = new GlowPool(renderer, positions, strips, glows, heldSprite, open);
        if (pool.SlotCount == 0) return;
        pools.Add(key, pool);
        retained.Add(key);
    }

    internal void Configure(VisualCommand command)
    {
        string? nextPhraseColor = command.Allows("starPower.sustainColor") ? command.StarPowerSustainColor : null;
        string? nextActiveColor = command.ActiveStarPowerColor("sustain");
        if (phraseColor != nextPhraseColor || activeColor != nextActiveColor)
        {
            foreach (var pool in pools.Values) pool.ClearTint();
            incomingTinted = heldTinted = 0;
            phraseColor = nextPhraseColor;
            activeColor = nextActiveColor;
            phraseTint = ReadColor(phraseColor);
            activeTint = ReadColor(activeColor);
        }
        string selected = !command.ReduceMotion && command.Allows("sustain.motion")
            ? command.SustainAnimation : "original";
        float strength = command.SustainMotionIntensity;
        if (animation != selected || strength <= 0) ClearGlow();
        animation = selected;
        intensity = strength;
        width = command.AnimationSize("sustain");
        speedPercent = selected == "original" ? 100 : command.SustainMotionSpeed;
        cycleSeconds = selected == "original" ? 0 : VisualModel.SustainCycleSeconds(selected, speedPercent);
        string selectedModel = command.Allows("sustain.model") ? command.SustainModel : "original";
        if (selectedModel != model) modeled = 0;
        model = selectedModel;
        foreach (var pool in pools.Values) pool.SelectModel(model, modelSprites);
    }

    internal void Update()
    {
        bool animate = animation != "original" && intensity > 0;
        if ((!animate && model == "original" && width == 1 && phraseTint is null && activeTint is null) || pools.Count == 0) return;
        animating = modeled = resized = incomingTinted = heldTinted = 0;
        float delta = animate ? Time.deltaTime : 0;
        float phaseStep = float.IsFinite(delta) && delta > 0 ? delta / cycleSeconds : 0;
        foreach (var pool in pools.Values)
        {
            var changed = pool.Update(animation, animate ? intensity : 0, phaseStep, width, phraseTint, activeTint);
            animating += changed.Animating;
            modeled += changed.Modeled;
            resized += changed.Resized;
            incomingTinted += changed.IncomingTinted;
            heldTinted += changed.HeldTinted;
        }
    }

    internal void Restore()
    {
        foreach (var pool in pools.Values) pool.Restore();
        pools.Clear();
        animation = "original";
        model = "original";
        animating = modeled = resized = incomingTinted = heldTinted = 0;
        phraseColor = activeColor = null;
        phraseTint = activeTint = null;
        speedPercent = 100;
        intensity = 1;
        width = 1;
        cycleSeconds = 0;
        probeFailed = false;
    }

    private void ClearGlow()
    {
        foreach (var pool in pools.Values) pool.ClearGlow();
        animating = 0;
    }

    private static Color? ReadColor(string? hex)
    {
        if (hex is null) return null;
        uint bits = uint.Parse(hex.AsSpan(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return new Color((bits >> 16) / 255f, ((bits >> 8) & 255) / 255f, (bits & 255) / 255f);
    }

    internal void Dispose()
    {
        Restore();
        modelSprites.Dispose();
    }

    private sealed record TrailModel(Sprite Sprite, int UvProperty, Vector4 NativeUv, Vector4 ModelUv);

    private sealed class GlowPool
    {
        private readonly Il2Cpp.GuitarNoteRenderer owner;
        private readonly TransformArray? positions;
        private readonly SpriteArray strips, glows;
        private readonly Sprite heldSprite;
        private readonly GlowSlot?[] slots;
        private readonly List<GlowSlot> active = new(8);
        private readonly List<GlowSlot> tinted = new(16);
        private readonly List<bool> heldPhrases = new(8);
        private readonly Dictionary<float, bool> incomingPhrases = new(32);
        private readonly bool open;
        private long frame;
        private string modelName = "original";
        private TrailModel? model;
        private MaterialPropertyBlock? modelProperties;
        internal int SlotCount { get; }
        internal bool ModelReady => model is not null;
        internal bool ModelUvRejected { get; private set; }

        internal GlowPool(Il2Cpp.GuitarNoteRenderer owner, TransformArray? positions, SpriteArray strips, SpriteArray glows,
            Sprite heldSprite, bool open)
        {
            this.owner = owner;
            this.positions = positions;
            this.strips = strips;
            this.glows = glows;
            this.heldSprite = heldSprite;
            this.open = open;
            slots = new GlowSlot?[Math.Min(strips.Length, glows.Length)];
            var rendererIds = new HashSet<int>();
            for (int i = 0; i < slots.Length; i++)
            {
                var strip = strips[i];
                var glow = glows[i];
                if (!strip || !glow || strip == glow || glow.transform.parent != strip.transform
                    || !rendererIds.Add(glow.GetInstanceID())) continue;
                slots[i] = new GlowSlot(strip, glow);
                SlotCount++;
            }
        }

        internal bool Matches(Il2Cpp.GuitarNoteRenderer other, TransformArray? positions, SpriteArray strips, SpriteArray glows, Sprite sprite)
            => owner == other && this.positions?.Pointer == positions?.Pointer && this.strips.Pointer == strips.Pointer
                && this.glows.Pointer == glows.Pointer && heldSprite == sprite;

        internal void SelectModel(string name, SustainModelSprites sprites)
        {
            if (name == modelName) return;
            foreach (var slot in active) slot.RestoreModel(heldSprite, modelProperties);
            modelName = name;
            model = null;
            ModelUvRejected = false;
            if (name == "original") return;
            try
            {
                var sprite = sprites.Get(name, heldSprite);
                var nativeUv = sprite ? SpriteUv(heldSprite) : null;
                var modelUv = sprite ? SpriteUv(sprite!) : null;
                if (sprite is null || !sprite || nativeUv is null || modelUv is null) return;
                modelProperties ??= new MaterialPropertyBlock();
                model = new TrailModel(sprite, owner.field_Private_Int32_1, nativeUv.Value, modelUv.Value);
            }
            catch { /* Keep the original texture if custom artwork is unavailable. */ }
        }

        // Clone Hero's held pass caches exactly these two atlas corners and
        // publishes them in the core renderer's texture-vector property.
        private static Vector4? SpriteUv(Sprite sprite)
        {
            var uv = sprite.uv;
            if (uv is null || uv.Length < 4) return null;
            var first = uv[0];
            var last = uv[3];
            return float.IsFinite(first.x) && float.IsFinite(first.y) && float.IsFinite(last.x) && float.IsFinite(last.y)
                ? new Vector4(first.x, first.y, last.x, last.y) : null;
        }

        internal (int Animating, int Modeled, int Resized, int IncomingTinted, int HeldTinted)
            Update(string animation, float intensity, float phaseStep, float width, Color? phraseTint, Color? activeTint)
        {
            try
            {
                if (!owner) { Restore(); return default; }
                Color? activation = activeTint is not null && owner.basePlayer is { } player && player
                    && StarPowerActiveTargets.IsActive(player) ? activeTint : null;
                Color? selection = activation ?? phraseTint;
                int drawnModels = 0;
                int resized = 0;
                int incomingTinted = 0;
                int heldTinted = 0;
                ModelUvRejected = false;
                frame++;
                // The native held pass appends strips to each pool after the
                // incoming chart. Only held strips have their glow enabled.
                int rendered = Math.Clamp(open ? owner.field_Private_Int32_4 : owner.field_Private_Int32_3, 0, slots.Length);
                int heldStart = rendered;
                if (owner.HeldSustainNotes is { Count: > 0 } held)
                {
                    while (heldStart > 0 && slots[heldStart - 1] is { } next && next.IsHeld(heldSprite)) heldStart--;
                    if (heldStart < rendered && phraseTint is not null && activation is null)
                        ReadHeldPhrases(held);
                }
                bool matchedHeld = heldPhrases.Count == rendered - heldStart;
                for (int i = rendered - 1; i >= heldStart; i--)
                {
                    var slot = slots[i]!;
                    Color? color = activation ?? (matchedHeld && heldPhrases[i - heldStart] ? phraseTint : null);
                    if (!slot.Active) active.Add(slot);
                    slot.Update(frame, animation, intensity, phaseStep, color);
                    if (color is { } ink)
                    {
                        Tint(slot, ink);
                        heldTinted++;
                    }
                    if (slot.ResizeGlow(width)) resized++;
                    if (model is not null && modelProperties is not null)
                    {
                        if (slot.ApplyModel(heldSprite, model, modelProperties)) drawnModels++;
                        else
                        {
                            slot.RestoreModel(heldSprite, modelProperties);
                            ModelUvRejected = true;
                        }
                    }
                }
                for (int i = active.Count - 1; i >= 0; i--)
                {
                    if (active[i].Frame == frame) continue;
                    active[i].Restore(heldSprite, modelProperties);
                    active.RemoveAt(i);
                }
                heldPhrases.Clear();
                if (selection is { } selected && positions is not null && heldStart > 0)
                {
                    ReadIncomingPhrases(activation is not null);
                    for (int i = 0; i < Math.Min(positions.Length, heldStart); i++)
                    {
                        if (slots[i] is not { } slot || !slot.IsIncoming || positions[i] is not { } position || !position
                            || !incomingPhrases.TryGetValue(position.localPosition.z, out bool matches) || !matches) continue;
                        Tint(slot, selected);
                        incomingTinted++;
                    }
                    incomingPhrases.Clear();
                }
                for (int i = tinted.Count - 1; i >= 0; i--)
                {
                    if (tinted[i].TintFrame == frame) continue;
                    tinted[i].RestoreStripTint();
                    tinted.RemoveAt(i);
                }
                return (intensity > 0 ? active.Count : 0, drawnModels, resized, incomingTinted, heldTinted);
            }
            catch
            {
                Restore();
                ModelUvRejected = model is not null;
                return default;
            }
        }

        private void ReadHeldPhrases(Il2CppSystem.Collections.Generic.List<Note> notes)
        {
            // The verified held pass enumerates these notes in insertion
            // order and expands each remapped pitch mask into its strip pool.
            bool hasOpen = owner.field_Protected_Boolean_0;
            long gate = owner.sustainRenderTickThreshold;
            for (int index = 0; index < notes.Count; index++)
            {
                var note = notes[index];
                if (note is null || note.field_Public_Int64_3 < gate) continue;
                ushort lanes = owner.Method_Protected_Virtual_UInt16_UInt16_0(note.field_Public_UInt16_0);
                int count = open ? hasOpen ? lanes & 1 : 0
                    : BitOperations.PopCount((uint)(hasOpen ? lanes & ~1 : lanes));
                bool phrase = InPhrase(note);
                for (int lane = 0; lane < count; lane++) heldPhrases.Add(phrase);
            }
        }

        private void ReadIncomingPhrases(bool active)
        {
            if (owner.field_Protected_GameManager_0 is not { } game || !game
                || owner.basePlayer is not { } player || !player
                || player.engine?.prop_List_1_ObjectPublicObInObDoSiDoUIInBoInUnique_0 is not { Count: > 0 } chart) return;
            double songTime = game.songTime;
            double speed = owner.noteSpeed;
            double strike = owner.strikeLine;
            if (!double.IsFinite(songTime) || !double.IsFinite(speed) || speed <= 0 || !double.IsFinite(strike)) return;
            bool hasOpen = owner.field_Protected_Boolean_0;
            int start = Math.Clamp(owner.field_Protected_Int32_0, 0, chart.Count);
            int end = Math.Clamp(owner.field_Protected_Int32_4, start, chart.Count);
            for (int index = start; index < end; index++)
            {
                var note = chart[index];
                if (note is null || note.field_Public_Single_0 <= 0) continue;
                ushort lanes = note.field_Public_UInt16_0;
                if (open ? !hasOpen || (lanes & 1) == 0 : hasOpen && (lanes & ~1) == 0) continue;
                // Same double math and float rounding as the renderer. The
                // engine clamps very late trails to -1, losing their identity.
                float depth = (float)((note.field_Public_Double_0 - songTime) * speed + strike);
                if (!float.IsFinite(depth) || depth <= -1) continue;
                bool eligible = (note.field_Public_EnumNPublicSealedvaNoHiMiDyIsWa8vWaUnique_0 & NoteState.Missed) == 0
                    && (active || InPhrase(note));
                if (incomingPhrases.TryGetValue(depth, out bool previous)) eligible &= previous;
                incomingPhrases[depth] = eligible;
            }
        }

        private static bool InPhrase(Note note) =>
            (note.field_Public_EnumNPublicSealedvaNoChDiExChHoStTaSoUnique_0 & NoteFlags.StarPower) != 0;

        private void Tint(GlowSlot slot, Color color)
        {
            if (!slot.Tinted) tinted.Add(slot);
            slot.TintStrip(frame, color);
        }

        internal void ClearGlow()
        {
            foreach (var slot in active) slot.RestoreGlow();
        }

        internal void ClearTint()
        {
            foreach (var slot in tinted) slot.RestoreStripTint();
            foreach (var slot in active) slot.RestoreGlow(resetPhase: false);
            tinted.Clear();
        }

        internal void Restore()
        {
            foreach (var slot in active) slot.Restore(heldSprite, modelProperties);
            ClearTint();
            active.Clear();
            heldPhrases.Clear();
            incomingPhrases.Clear();
            ModelUvRejected = false;
        }
    }

    private sealed class GlowSlot
    {
        private readonly SpriteRenderer strip, glow;
        private readonly Transform glowTransform;
        private Color original, written, stripOriginal, stripWritten;
        private TrailModel? ownedModel;
        private bool ownsColor, ownsStripColor;
        private float nativeWidth, writtenWidth;
        private bool ownsWidth;
        private float phase;
        internal bool Active { get; private set; }
        internal long Frame { get; private set; }
        internal bool Tinted { get; private set; }
        internal long TintFrame { get; private set; }

        internal GlowSlot(SpriteRenderer strip, SpriteRenderer glow)
        {
            this.strip = strip;
            this.glow = glow;
            glowTransform = glow.transform;
        }

        internal bool IsHeld(Sprite expected)
        {
            if (!strip || !strip.enabled || !glow || !glow.enabled || !glow.gameObject.activeInHierarchy || !glow.sprite)
                return false;
            var sprite = strip.sprite;
            return sprite == expected || (ownedModel is { } custom && sprite == custom.Sprite);
        }

        internal bool IsIncoming => strip && strip.enabled && strip.gameObject.activeInHierarchy && glow && !glow.enabled && strip.sprite;

        internal void Update(long frame, string animation, float intensity, float phaseStep, Color? tint)
        {
            Frame = frame;
            phase = Active ? (phase + phaseStep) % 1 : 0;
            Active = true;
            if (intensity <= 0 && tint is null) { RestoreGlow(resetPhase: false); return; }
            var color = glow.color;
            if (!ownsColor || !SameRgb(color, written)) original = color;
            float strength = (VisualModel.SampleSustain(animation, phase) - 1) * intensity;
            Color basis = tint ?? original;
            // A small neutral lift shows the pulse even on saturated lane
            // colors. Equal lift across channels keeps the native hue.
            float peak = Math.Max(basis.r, Math.Max(basis.g, basis.b));
            float raised = Math.Min(Math.Max(1, peak), peak * (1 + .57f * strength));
            float lift = .28f * strength * raised;
            float gain = peak > 0 ? (raised - lift) / peak : 1;
            var desired = new Color(
                basis.r * gain + lift,
                basis.g * gain + lift,
                basis.b * gain + lift, color.a);
            if (!SameRgb(color, desired))
            {
                glow.color = desired;
                written = glow.color;
                ownsColor = !SameRgb(written, original);
            }
            if (SameRgb(color, original) && SameRgb(desired, original)) ownsColor = false;
        }

        internal void TintStrip(long frame, Color tint)
        {
            TintFrame = frame;
            Tinted = true;
            var current = strip.color;
            if (!ownsStripColor || !SameRgb(current, stripWritten)) stripOriginal = current;
            if (!SameRgb(current, tint)) strip.color = new Color(tint.r, tint.g, tint.b, current.a);
            stripWritten = strip.color;
            ownsStripColor = !SameRgb(stripWritten, stripOriginal);
        }

        internal void RestoreStripTint()
        {
            try
            {
                if (ownsStripColor && strip)
                {
                    var current = strip.color;
                    if (SameRgb(current, stripWritten))
                        strip.color = new Color(stripOriginal.r, stripOriginal.g, stripOriginal.b, current.a);
                }
            }
            catch { /* The native pool may have been destroyed. */ }
            finally { ownsStripColor = Tinted = false; }
        }

        internal bool ResizeGlow(float multiplier)
        {
            if (multiplier == 1) { RestoreWidth(); return false; }
            var scale = glowTransform.localScale;
            if (!ownsWidth || scale.x != writtenWidth) nativeWidth = scale.x;
            float desired = nativeWidth * multiplier;
            if (scale.x != desired)
            {
                scale.x = desired;
                glowTransform.localScale = scale;
            }
            writtenWidth = glowTransform.localScale.x;
            ownsWidth = true;
            return true;
        }

        internal bool ApplyModel(Sprite heldSprite, TrailModel model, MaterialPropertyBlock properties)
        {
            strip.GetPropertyBlock(properties);
            if (!properties.HasVector(model.UvProperty)) return false;
            var currentUv = properties.GetVector(model.UvProperty);
            if (!SameUv(currentUv, model.NativeUv) && !(ownedModel == model && SameUv(currentUv, model.ModelUv)))
                return false;

            var currentSprite = strip.sprite;
            if (currentSprite != heldSprite && !(ownedModel == model && currentSprite == model.Sprite)) return false;
            ownedModel = model;
            if (currentSprite != model.Sprite) SwapSprite(model.Sprite);
            if (!SameUv(currentUv, model.ModelUv))
            {
                properties.SetVector(model.UvProperty, model.ModelUv);
                strip.SetPropertyBlock(properties);
            }
            return true;
        }

        internal void Restore(Sprite heldSprite, MaterialPropertyBlock? properties)
        {
            RestoreModel(heldSprite, properties);
            RestoreGlow();
            RestoreWidth();
            Active = false;
        }

        private void RestoreWidth()
        {
            try
            {
                if (!ownsWidth || !glowTransform) return;
                var scale = glowTransform.localScale;
                if (scale.x == writtenWidth)
                {
                    scale.x = nativeWidth;
                    glowTransform.localScale = scale;
                }
            }
            catch { /* The native pool may already be destroyed. */ }
            finally { ownsWidth = false; }
        }

        internal void RestoreModel(Sprite heldSprite, MaterialPropertyBlock? properties)
        {
            try
            {
                if (ownedModel is not { } model || !strip) return;
                // A released or recycled slot can already contain null or a
                // different native sprite. Restore only our actual writes.
                if (heldSprite && strip.sprite == model.Sprite) SwapSprite(heldSprite);
                if (properties is null) return;
                strip.GetPropertyBlock(properties);
                if (!properties.HasVector(model.UvProperty) || !SameUv(properties.GetVector(model.UvProperty), model.ModelUv)) return;
                properties.SetVector(model.UvProperty, model.NativeUv);
                strip.SetPropertyBlock(properties);
            }
            catch { /* The native trail may already have returned to the pool. */ }
            finally { ownedModel = null; }
        }

        private void SwapSprite(Sprite sprite)
        {
            // Maintain the original Sliced topology and native renderer size.
            // Actual held length/viewport clipping live in another shader field.
            var size = strip.size;
            strip.sprite = sprite;
            if (strip.size != size) strip.size = size;
        }

        internal void RestoreGlow(bool resetPhase = true)
        {
            try
            {
                if (ownsColor && glow)
                {
                    var color = glow.color;
                    if (SameRgb(color, written)) glow.color = new Color(original.r, original.g, original.b, color.a);
                }
            }
            catch { /* The native pool may have been destroyed. */ }
            finally
            {
                ownsColor = false;
                if (resetPhase) phase = 0;
            }
        }

        private static bool SameRgb(Color a, Color b) => VisualModel.SameRgb(a.r, a.g, a.b, b.r, b.g, b.b);
        private static bool SameUv(Vector4 a, Vector4 b) => Math.Abs(a.x - b.x) < .00001f && Math.Abs(a.y - b.y) < .00001f
            && Math.Abs(a.z - b.z) < .00001f && Math.Abs(a.w - b.w) < .00001f;
    }
}
