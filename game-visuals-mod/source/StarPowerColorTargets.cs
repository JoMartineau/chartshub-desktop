using System.Globalization;
using UnityEngine;
using FlashArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Il2Cpp.AnimatorColorBehavior>;
using GlowArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.SpriteRenderer>;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class StarPowerColorTargets
{
    private readonly Dictionary<int, FlashColor> flashes = new();
    private readonly Dictionary<int, GlowColor> glows = new();
    private string? selectedHex;
    private Color selected;
    private int activeGlow;
    private long nextPaletteRefresh;
    private bool probeFailed;

    internal object Snapshot => new
    {
        targets = flashes.Count + glows.Count,
        flashTargets = flashes.Count,
        breathingTargets = glows.Count,
        tinted = flashes.Values.Count(binding => binding.Tinted) + activeGlow,
        activeGlow,
        color = selectedHex,
        error = probeFailed ? "star_power_color_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (flashes.Count > 0 || glows.Count > 0) result.Add("starPowerColor");
    }

    internal void Scan(IEnumerable<Il2Cpp.SpNeckRenderer> necks)
    {
        probeFailed = false;
        var controllers = new HashSet<int>();
        var flashSprites = new HashSet<int>();
        var nextFlashes = new Dictionary<int, Il2Cpp.AnimatorColorBehavior>();
        var nextGlows = new Dictionary<int, (Il2Cpp.SpNeckRenderer Neck, SpriteRenderer Sprite)>();

        void ReadFlashes(FlashArray? items)
        {
            if (items is null) return;
            foreach (var flash in items.Take(24))
            {
                if (!flash || flash.spriteRenderer is not { } sprite || !sprite) continue;
                flashSprites.Add(sprite.GetInstanceID());
                if (flash.ApplyColorization) nextFlashes.TryAdd(flash.GetInstanceID(), flash);
            }
        }

        void ReadGlow(Il2Cpp.SpNeckRenderer neck, SpriteRenderer? sprite)
        {
            if (sprite is not null && sprite) nextGlows.TryAdd(sprite.GetInstanceID(), (neck, sprite));
        }

        void ReadGlows(Il2Cpp.SpNeckRenderer neck, GlowArray? items)
        {
            if (items is null) return;
            foreach (var sprite in items.Take(24)) ReadGlow(neck, sprite);
        }

        foreach (var neck in necks.Take(16))
        {
            try
            {
                if (!neck || !neck.gameObject.activeInHierarchy || neck.spController is not { } controller || !controller
                    || !controllers.Add(controller.GetInstanceID())) continue;
                ReadFlashes(controller.spAnimationFlash);
                ReadFlashes(controller.otherSpAnimationColors);
                ReadGlow(neck, controller.centerBreathingRenderer);
                ReadGlows(neck, controller.breathingRenderersHalfIntensity);
                ReadGlows(neck, controller.breathingRenderers);
            }
            catch { probeFailed = true; }
        }

        // A recolorable animator owns its RGB output. Don't also write its
        // renderer, even if the same object occurs in a breathing array.
        foreach (int id in flashSprites) nextGlows.Remove(id);
        foreach (int id in flashes.Keys.ToArray())
        {
            if (nextFlashes.TryGetValue(id, out var flash) && flashes[id].Matches(flash)) continue;
            flashes[id].Restore();
            flashes.Remove(id);
        }
        foreach (var (id, flash) in nextFlashes)
            if (!flashes.ContainsKey(id)) flashes.Add(id, new FlashColor(flash));

        foreach (int id in glows.Keys.ToArray())
        {
            if (nextGlows.TryGetValue(id, out var glow) && glows[id].Matches(glow.Neck, glow.Sprite)) continue;
            glows[id].Restore();
            glows.Remove(id);
        }
        foreach (var (id, glow) in nextGlows)
            if (!glows.ContainsKey(id)) glows.Add(id, new GlowColor(glow.Neck, glow.Sprite));
    }

    internal void Configure(VisualCommand command)
    {
        string? choice = command.Allows("starPower.color") ? command.StarPowerColor : null;
        if (choice != selectedHex) RestoreColors();
        selectedHex = choice;
        if (choice is null) return;

        uint rgb = uint.Parse(choice.AsSpan(1, 6), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        selected = new Color((rgb >> 16) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f);
        nextPaletteRefresh = 0;
        Update();
    }

    internal void Update()
    {
        if (selectedHex is null) return;
        if (flashes.Count != 0 && Environment.TickCount64 >= nextPaletteRefresh)
        {
            nextPaletteRefresh = Environment.TickCount64 + 100;
            foreach (var binding in flashes.Values) binding.SetColor(selected);
        }
        activeGlow = 0;
        foreach (var binding in glows.Values)
            if (binding.Update(selected)) activeGlow++;
    }

    internal void Restore()
    {
        RestoreColors();
        selectedHex = null;
        flashes.Clear();
        glows.Clear();
        probeFailed = false;
    }

    private void RestoreColors()
    {
        foreach (var binding in flashes.Values) binding.Restore();
        foreach (var binding in glows.Values) binding.Restore();
        activeGlow = 0;
    }

    private sealed class FlashColor
    {
        private readonly Il2Cpp.AnimatorColorBehavior flash;
        private RgbLease lease;
        internal bool Tinted => lease.IsOwned;

        internal FlashColor(Il2Cpp.AnimatorColorBehavior flash) { this.flash = flash; }
        internal bool Matches(Il2Cpp.AnimatorColorBehavior other) => flash == other;

        internal void SetColor(Color tint)
        {
            try
            {
                if (!flash || !flash.ApplyColorization) { Restore(); return; }
                // The native behavior multiplies this tint by its animated
                // RGB, applies authored brightness and retains native alpha.
                Color current = flash.colorizeColor;
                if (lease.TryTint(current, tint, out var replacement))
                {
                    flash.colorizeColor = replacement;
                    lease.Expect(flash.colorizeColor);
                }
            }
            catch { Restore(); }
        }

        internal void Restore()
        {
            try
            {
                if (lease.IsOwned && flash && lease.TryRestore(flash.colorizeColor, out var baseline))
                    flash.colorizeColor = baseline;
            }
            catch { /* Renderer can be destroyed while unloading a chart. */ }
            finally { lease = default; }
        }
    }

    private sealed class GlowColor
    {
        private readonly Il2Cpp.SpNeckRenderer neck;
        private readonly SpriteRenderer sprite;
        private RgbLease lease;

        internal GlowColor(Il2Cpp.SpNeckRenderer neck, SpriteRenderer sprite) { this.neck = neck; this.sprite = sprite; }
        internal bool Matches(Il2Cpp.SpNeckRenderer otherNeck, SpriteRenderer otherSprite) => neck == otherNeck && sprite == otherSprite;

        internal bool Update(Color tint)
        {
            try
            {
                if (!neck || !sprite || !sprite.enabled || !sprite.gameObject.activeInHierarchy)
                { Restore(); return false; }
                // Native Star Power breathing retimes only alpha. Read it
                // back before setting RGB to keep the native fade curves,
                // including the final fade after the active flag clears.
                Color current = sprite.color;
                if (current.a <= 0) { Restore(); return false; }
                if (lease.TryTint(current, tint, out var replacement))
                {
                    sprite.color = replacement;
                    lease.Expect(sprite.color);
                }
                return lease.IsOwned && current.a > 0;
            }
            catch { Restore(); return false; }
        }

        internal void Restore()
        {
            try
            {
                if (lease.IsOwned && sprite && lease.TryRestore(sprite.color, out var baseline))
                    sprite.color = baseline;
            }
            catch { /* Renderer can be destroyed while unloading a chart. */ }
            finally { lease = default; }
        }
    }

    private struct RgbLease
    {
        private Color native, written;
        internal bool IsOwned { get; private set; }

        internal bool TryTint(Color current, Color tint, out Color replacement)
        {
            bool stillOwned = IsOwned && SameRgb(current, written);
            if (!stillOwned) native = current;
            // The typed arrays can also contain neutral art. Keep white
            // highlights/particles and masks in the game's palette.
            if (!VisualModel.IsChromatic(native.r, native.g, native.b))
            {
                IsOwned = false;
                replacement = current;
                return false;
            }
            replacement = new Color(tint.r, tint.g, tint.b, current.a);
            IsOwned = stillOwned;
            return !SameRgb(current, replacement);
        }

        internal void Expect(Color value) { written = value; IsOwned = true; }

        internal bool TryRestore(Color current, out Color replacement)
        {
            replacement = new Color(native.r, native.g, native.b, current.a);
            return IsOwned && SameRgb(current, written);
        }

        private static bool SameRgb(Color a, Color b) => VisualModel.SameRgb(a.r, a.g, a.b, b.r, b.g, b.b);
    }
}
