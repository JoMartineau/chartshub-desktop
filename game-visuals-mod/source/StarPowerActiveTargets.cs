using System.Globalization;
using Il2Cpp;
using Il2CppTMPro;
using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class StarPowerActiveTargets
{
    private readonly Dictionary<int, PlayerLayer> players = new();
    private readonly List<ColorLayer> painted = new(64);
    private readonly Dictionary<string, int> tintedByGroup = new(StringComparer.Ordinal);
    private int activePlayers;
    private bool probeFailed;

    internal object Snapshot => new
    {
        players = players.Count, activePlayers, tinted = painted.Count,
        groups = tintedByGroup, error = probeFailed ? "star_power_active_color_probe_unavailable" : null
    };

    internal static bool IsActive(BasePlayer player)
    {
        // In 1.1.0.6161 the activation/deactivation methods on SpNeckRenderer
        // write its Boolean field at 0x2C, before they start the visual fade.
        try { return player && player.spNeckRenderer is { } neck && neck && neck.field_Private_Boolean_0; }
        catch { return false; }
    }

    internal void Scan(VisualCommand command, IEnumerable<BasePlayer> source,
        IEnumerable<GuitarNoteRenderer> guitars, IEnumerable<DrumsNoteRenderer> drums, IEnumerable<GHLNoteRenderer> sixFrets)
    {
        Restore();
        if (command.StarPowerActiveColors is not { Count: > 0 } || !command.Allows("starPower.activeColors")) return;
        var colors = new Dictionary<string, Color>(StringComparer.Ordinal);
        foreach (string group in VisualModel.ActiveStarPowerColorGroups)
            if (group is not ("all" or "sustain") && command.ActiveStarPowerColor(group) is { } color)
                colors.Add(group, Parse(color));

        foreach (var player in source.Take(16))
        {
            try
            {
                if (!player || !player.gameObject.activeInHierarchy) continue;
                var layer = new PlayerLayer(player, colors);
                players.TryAdd(player.GetInstanceID(), layer);
                StarPowerActiveBindings.Discover(player, layer.AddSprite, layer.AddText);
                if (colors.TryGetValue("meter", out var meterColor) && player.spBar is { } bar && bar
                    && bar.starPowerBar is { } fill && fill)
                    layer.AddMeter(fill, meterColor);
            }
            catch { probeFailed = true; }
        }

        if (!colors.ContainsKey("note")) return;
        foreach (var renderer in guitars.Take(16))
            ReadNotes(() => renderer.basePlayer, layer => StarPowerActiveBindings.AddGuitarNotes(renderer, layer.AddNote));
        foreach (var renderer in drums.Take(16))
            ReadNotes(() => renderer.basePlayer, layer => StarPowerActiveBindings.AddDrumNotes(renderer, layer.AddNote));
        foreach (var renderer in sixFrets.Take(16))
            ReadNotes(() => renderer.basePlayer, layer => StarPowerActiveBindings.AddGhlNotes(renderer, layer.AddNote));
    }

    private void ReadNotes(Func<BasePlayer> findOwner, Action<PlayerLayer> add)
    {
        try
        {
            var owner = findOwner();
            if (owner && players.TryGetValue(owner.GetInstanceID(), out var layer)) add(layer);
        }
        catch { probeFailed = true; }
    }

    internal void Update()
    {
        activePlayers = 0;
        tintedByGroup.Clear();
        foreach (var player in players.Values)
        {
            if (!IsActive(player.Owner)) continue;
            activePlayers++;
            foreach (var layer in player.Layers)
            {
                if (!layer.Paint()) continue;
                painted.Add(layer);
                tintedByGroup[layer.Group] = tintedByGroup.GetValueOrDefault(layer.Group) + 1;
            }
        }
    }

    internal void ReleaseFrame()
    {
        // Uncover the underlying theme before its own per-frame color
        // leases read their sources. The activation color is the top layer.
        for (int i = painted.Count - 1; i >= 0; i--) painted[i].Restore();
        painted.Clear();
    }

    internal void Restore()
    {
        ReleaseFrame();
        players.Clear();
        activePlayers = 0;
        tintedByGroup.Clear();
        probeFailed = false;
    }

    internal static Color Parse(string hex)
    {
        uint value = uint.Parse(hex.AsSpan(1, 6), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return new Color((value >> 16) / 255f, ((value >> 8) & 255) / 255f, (value & 255) / 255f);
    }

    private sealed class PlayerLayer
    {
        private readonly Dictionary<string, Color> colors;
        private readonly HashSet<int> renderers = new();
        internal BasePlayer Owner { get; }
        internal List<ColorLayer> Layers { get; } = new();

        internal PlayerLayer(BasePlayer owner, Dictionary<string, Color> colors)
        {
            Owner = owner;
            this.colors = colors;
        }

        internal void AddNote(SpriteRenderer? sprite) => AddSprite("note", sprite);

        internal void AddSprite(string group, SpriteRenderer? sprite)
        {
            if (colors.TryGetValue(group, out var color) && sprite is not null && sprite && renderers.Add(sprite.GetInstanceID()))
                Layers.Add(new SpriteLayer(group, color, sprite));
        }

        internal void AddText(string group, TMP_Text? target)
        {
            if (colors.TryGetValue(group, out var color) && target is not null && target && renderers.Add(target.GetInstanceID()))
                Layers.Add(new TextLayer(group, color, target));
        }

        internal void AddMeter(SpriteRenderer fill, Color color) => Layers.Add(new MeterLayer(color, fill));
    }

    private abstract class ColorLayer
    {
        private readonly Color tint;
        private Color baseline, written;
        internal string Group { get; }

        protected ColorLayer(string group, Color tint) { Group = group; this.tint = tint; }
        protected abstract bool Visible { get; }
        protected abstract Color Value { get; set; }

        internal bool Paint()
        {
            try
            {
                if (!Visible) return false;
                var source = Value;
                if (source.a <= 0 || SameRgb(source, tint)) return false;
                baseline = source;
                Value = new Color(tint.r, tint.g, tint.b, source.a);
                written = Value;
                return true;
            }
            catch { return false; }
        }

        internal void Restore()
        {
            try
            {
                var source = Value;
                if (SameRgb(source, written)) Value = new Color(baseline.r, baseline.g, baseline.b, source.a);
            }
            catch { /* The scene may have destroyed the target already. */ }
        }

        private static bool SameRgb(Color a, Color b) => VisualModel.SameRgb(a.r, a.g, a.b, b.r, b.g, b.b);
    }

    private sealed class SpriteLayer : ColorLayer
    {
        private readonly SpriteRenderer renderer;
        private readonly GameObject owner;
        internal SpriteLayer(string group, Color tint, SpriteRenderer renderer) : base(group, tint)
        { this.renderer = renderer; owner = renderer.gameObject; }
        protected override bool Visible => renderer && owner && owner.activeInHierarchy && renderer.enabled && renderer.sprite;
        protected override Color Value { get => renderer.color; set => renderer.color = value; }
    }

    private sealed class TextLayer : ColorLayer
    {
        private readonly TMP_Text text;
        internal TextLayer(string group, Color tint, TMP_Text text) : base(group, tint) { this.text = text; }
        protected override bool Visible => text && text.isActiveAndEnabled;
        protected override Color Value { get => text.color; set => text.color = value; }
    }

    private sealed class MeterLayer : ColorLayer
    {
        private const string Electricity = "_uElectricityColor";
        private readonly SpriteRenderer fill;
        private Material? material;
        private bool checkedMaterial;

        internal MeterLayer(Color tint, SpriteRenderer fill) : base("meter", tint) { this.fill = fill; }
        protected override bool Visible
        {
            get
            {
                if (!fill || !fill.enabled || !fill.gameObject.activeInHierarchy) return false;
                if (!checkedMaterial)
                {
                    var source = fill.material;
                    if (source && source.HasProperty(Electricity)) material = source;
                    checkedMaterial = true;
                }
                return material;
            }
        }
        protected override Color Value
        {
            get => material!.GetColor(Electricity);
            set => material!.SetColor(Electricity, value);
        }
    }
}
