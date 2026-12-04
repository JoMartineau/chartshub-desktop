using System.Text.Json;
using System.Text.RegularExpressions;

namespace ChartsHub.CloneHero.Visuals;

internal sealed record ElementStyle(
    bool Visible, string Color, string SecondaryColor, string BackgroundColor,
    float Opacity, float ContentOpacity, float BackgroundOpacity,
    float X, float Y, float Width, float Height, float Scale, float Rotation,
    float FontSize, string FontFamily, string? AssetId, string[] LaneColors, string ColorMode);

internal sealed record EffectStyle(float Particles, float Shake, float Bloom, float Trail, float BeatPulse);
internal sealed record HudLayoutStyle(bool Visible, int X, int Y, int Scale, string? Color = null,
    string? ProgressColor = null, string? NumberColor = null)
{
    internal string? EffectiveProgressColor => ProgressColor ?? Color;
    internal string? EffectiveNumberColor => NumberColor ?? Color;
    internal bool HasBaseStyle => !Visible || X != 0 || Y != 0 || Scale != 100 || Color is not null;
    internal bool HasTint => Color is not null || ProgressColor is not null || NumberColor is not null;
    internal bool HasChanges => HasBaseStyle || HasTint;
}
internal sealed record HighwayLineStyle(int Thickness, int Opacity);
internal sealed record FlameColorStyle(string Mode, string? Green, string? Red, string? Yellow, string? Blue, string? Orange)
{
    internal string? ForLane(int lane) => Mode != "custom" ? null : lane switch
    {
        0 => Green, 1 => Red, 2 => Yellow, 3 => Blue, 4 => Orange, _ => null
    };
}
internal sealed record ReactionStyle(bool Enabled, string Effect, int DurationMs, float Intensity, string Color);
internal readonly record struct ReactionFrame(float Scale, float RollDegrees, float Tint);
internal readonly record struct FlameFrame(float Width, float Height, float RollDegrees = 0, float TravelX = 0, float TravelY = 0);
internal readonly record struct SparkFrame(float Width, float Height, float RollDegrees = 0);
internal readonly record struct EffectTuning(int Speed, int Intensity);
internal sealed record AnimationTuning(EffectTuning Flame, EffectTuning Spark, EffectTuning Sustain);

// Own only the exact value we wrote, and rebase when the game writes a new timer.
internal struct AnimationTimingLease
{
    private float native, written;
    internal bool IsOwned { get; private set; }

    internal float Pace(float current, int speed)
    {
        if (speed == 100 || !float.IsFinite(current) || current <= 0) return Release(current);
        if (!IsOwned || current != written) native = current;
        float desired = VisualModel.PaceAnimationTime(native, speed);
        if (!float.IsFinite(desired)) { IsOwned = false; return current; }
        written = desired;
        IsOwned = desired != native;
        return desired;
    }

    internal float Release(float current)
    {
        float value = IsOwned && current == written ? native : current;
        IsOwned = false;
        return value;
    }
}
internal sealed record SoundStyle(bool Enabled, float Volume, string? Hit, string? Miss, string? StarPower);
internal sealed record PreparedAsset(string Id, byte[] Bytes);
internal sealed record ControllerBinding(string Action, ushort Mask);
internal sealed record ControllerControls(bool Enabled, ControllerBinding[] Bindings);
internal sealed record GameVisualModels(Dictionary<string, string> Selections)
{
    internal static readonly IReadOnlyDictionary<string, string[]> Effects = new Dictionary<string, string[]> {
        ["flameModel"] = new[] { "plasma", "fire", "flare" },
        ["sparkModel"] = new[] { "shards", "embers", "bolts" },
        ["noteModel"] = new[] { "gem", "hex", "disc" }
    };
    internal static readonly IReadOnlyDictionary<string, string[]> Categories = new Dictionary<string, string[]> {
        ["fret"] = new[] { "bevel", "arc" }, ["drum"] = new[] { "pad", "rim" },
        ["highway"] = new[] { "grid", "chevrons" }, ["hud"] = new[] { "glass", "segments" },
        ["text"] = new[] { "bold", "italic" }, ["section"] = new[] { "bold", "italic" },
        ["menu"] = new[] { "graphite", "aurora" }, ["background"] = new[] { "grid", "aurora" },
        ["logo"] = new[] { "chrome", "soft" }, ["lightning"] = new[] {
            "forks", "arc", "shockwave", "shower", "comet", "spiral", "crossStrike", "ricochet", "crown", "cascade"
        }
    };

    internal string Get(string key) => Selections.TryGetValue(key, out var model) ? model : "original";
}

internal sealed record VisualCommand(
    string RequestId, string Action, int Revision, string ProfileId, string Name,
    bool Enabled, Dictionary<string, ElementStyle> Elements, EffectStyle Effects,
    bool ReduceMotion, Dictionary<string, PreparedAsset> Assets, string[] Unsupported,
    string? Event = null, ControllerControls? Controls = null,
    Dictionary<string, ReactionStyle>? Reactions = null, SoundStyle? Sounds = null, HashSet<string>? DiagnosticWrites = null,
    FlameColorStyle? FlameColors = null, string? LightningColor = null, string FlameAnimation = "original", string SparkAnimation = "original",
    int AnimationSpeed = VisualModel.DefaultAnimationSpeed, string SustainAnimation = "original", AnimationTuning? Tuning = null,
    string SustainModel = "original", GameVisualModels? Models = null, string? StarPowerColor = null,
    string? StarPowerMeterColor = null, string? StarPowerNoteColor = null,
    IReadOnlyDictionary<string, int>? AnimationSizes = null, string? StarPowerSustainColor = null,
    IReadOnlyDictionary<string, string>? StarPowerActiveColors = null,
    IReadOnlyDictionary<string, HudLayoutStyle>? HudLayout = null, IReadOnlyDictionary<string, HighwayLineStyle>? HighwayLines = null)
{
    private bool UsesOriginalAnimationsAndModels { get; init; }

    internal VisualCommand WithOriginalAnimationsAndModels() => this with { UsesOriginalAnimationsAndModels = true, ReduceMotion = false };

    internal bool Allows(string scope) => (!UsesOriginalAnimationsAndModels || scope is not ("flames.motion" or "sparks.motion" or "sustain.motion" or "sustain.model"
            or "animation.speed" or "animation.size" or "reactions" or "effects.color" or "effects.visibility" or "effects.speed" or "effects.shake"))
        && (DiagnosticWrites is null || DiagnosticWrites.Contains(scope));

    internal string? NormalMeterColor => Allows("hudLayout") && HudLayout?.TryGetValue("starPowerMeter", out var meter) == true && meter.Color is { } color
        ? color : Allows("starPower.meterColor") ? StarPowerMeterColor : null;

    internal static bool RetainsCapability(string capability) =>
        capability is not ("flameAnimation" or "sparkAnimation" or "sustainAnimation" or "animationSpeed"
            or "flameModel" or "sparkModel" or "noteModel" or "sustainModel" or "accessibility.reduceMotion")
        && !capability.StartsWith("visualModels.", StringComparison.Ordinal)
        && !capability.StartsWith("animationSizes.", StringComparison.Ordinal)
        && !capability.StartsWith("animationTuning.", StringComparison.Ordinal)
        && !capability.StartsWith("events.", StringComparison.Ordinal)
        && !capability.StartsWith("effects.", StringComparison.Ordinal);
    internal float AnimationSize(string group) =>
        Allows("animation.size") && AnimationSizes?.TryGetValue(group, out int percent) == true ? percent / 100f : 1;
    internal string? ActiveStarPowerColor(string group)
    {
        if (!Allows("starPower.activeColors") || StarPowerActiveColors is null) return null;
        return StarPowerActiveColors.TryGetValue(group, out var local) ? local
            : StarPowerActiveColors.TryGetValue("all", out var common) ? common : null;
    }
    internal int CustomAnimationSpeed => Allows("animation.speed") ? AnimationSpeed : 100;
    internal int FlameMotionSpeed => MotionSpeed(Tuning?.Flame);
    internal int SparkMotionSpeed => MotionSpeed(Tuning?.Spark);
    internal int SustainMotionSpeed => MotionSpeed(Tuning?.Sustain);
    internal float FlameMotionIntensity => MotionIntensity(Tuning?.Flame);
    internal float SparkMotionIntensity => MotionIntensity(Tuning?.Spark);
    internal float SustainMotionIntensity => MotionIntensity(Tuning?.Sustain);
    private int MotionSpeed(EffectTuning? tuning) => Allows("animation.speed") && tuning is { Speed: > 0 } custom
        ? custom.Speed : CustomAnimationSpeed;
    private static float MotionIntensity(EffectTuning? tuning) => (tuning?.Intensity ?? 100) / 100f;

    internal bool AllowsCapability(string capability)
    {
        if (UsesOriginalAnimationsAndModels && !RetainsCapability(capability)) return false;
        if (DiagnosticWrites is null) return true;
        if (capability.StartsWith("elements.", StringComparison.Ordinal))
        {
            string[] parts = capability.Split('.');
            if (parts.Length != 3) return false;
            string aspect = parts[2] switch { "visible" => "visibility", "color" or "colorMode" or "opacity" or "contentOpacity" or "laneColors" => "color", "assetId" => "asset", _ => "geometry" };
            return Allows(parts[1] + "." + aspect);
        }
        if (capability.StartsWith("sounds.", StringComparison.Ordinal)) return Allows("audio");
        if (capability.StartsWith("hudLayout.", StringComparison.Ordinal)) return Allows("hudLayout");
        if (capability.StartsWith("highwayLines.", StringComparison.Ordinal)) return Allows("highwayLines");
        if (capability.StartsWith("events.", StringComparison.Ordinal)) return Allows("reactions");
        if (capability.StartsWith("visualModels.", StringComparison.Ordinal)) return Allows(capability);
        if (capability.StartsWith("animationSizes.", StringComparison.Ordinal)) return Allows("animation.size");
        if (capability.StartsWith("starPowerActiveColors.", StringComparison.Ordinal)) return Allows("starPower.activeColors");
        if (capability is "flameColors.mode" or "flameColors.green" or "flameColors.red" or "flameColors.yellow" or "flameColors.blue" or "flameColors.orange")
            return Allows("flames.color");
        return capability switch {
            "effects.shake" => Allows("effects.shake"),
            "effects.particles" => Allows("effects.color") && Allows("effects.visibility") && Allows("effects.speed"),
            "lightningColor" => Allows("lightning.color"),
            "starPowerColor" => Allows("starPower.color"),
            "starPowerMeterColor" => Allows("starPower.meterColor"),
            "starPowerNoteColor" => Allows("starPower.noteColor"),
            "starPowerSustainColor" => Allows("starPower.sustainColor"),
            "flameAnimation" => Allows("flames.motion"),
            "sparkAnimation" => Allows("sparks.motion"),
            "sustainAnimation" => Allows("sustain.motion"),
            "sustainModel" => Allows("sustain.model"),
            "flameModel" or "sparkModel" or "noteModel" => Allows(capability),
            "animationSpeed" => Allows("animation.speed"),
            "animationTuning.flame.speed" or "animationTuning.spark.speed" or "animationTuning.sustain.speed" => Allows("animation.speed"),
            "animationTuning.flame.intensity" => Allows("flames.motion"),
            "animationTuning.spark.intensity" => Allows("sparks.motion"),
            "animationTuning.sustain.intensity" => Allows("sustain.motion"),
            "accessibility.reduceMotion" => Allows("reactions") || Allows("effects.speed") || Allows("effects.shake"),
            _ => false
        };
    }
}

internal static class VisualModel
{
    internal static readonly string[] AnimationSizeGroups = { "flame", "spark", "sustain", "lightning", "reaction" };
    internal static readonly string[] ActiveStarPowerColorGroups = {
        "all", "flame", "spark", "sustain", "lightning", "glow", "meter", "note", "fret", "highway", "hud"
    };
    internal const int MaxBytes = 2 * 1024 * 1024;
    internal const int DefaultAnimationSpeed = 70;
    internal static float PaceAnimationTime(float time, int speed) => time * (100f / speed);
    // This game's Unity audio subsystem rejected a valid PCM clip in live QA.
    // Keep imported sound settings preview-only; never block visual themes on them.
    internal static bool AudioRuntimeAvailable => false;
    internal static readonly string[] Categories = { "note", "fret", "highway", "drum", "hud", "text", "menu", "background", "logo", "section" };
    private static readonly Regex HexColor = new("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$", RegexOptions.CultureInvariant);
    private static readonly Regex AssetId = new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> Actions = new(StringComparer.Ordinal) { "apply", "restore", "trigger", "togglePanel", "configureControls" };

    // Clone Hero frets are numbered 1..6; zero is not the green lane.
    internal static int? FretLane(int nativeIndex) => nativeIndex is >= 1 and <= 6 ? nativeIndex - 1 : null;

    // Note tint is authored continuously by Clone Hero's animation/render code.
    // Writing it from a staggered refresh makes the native and custom colors alternate.
    internal static bool OwnsSpriteColor(string category) => category is not ("note" or "drum");
    internal static bool OwnsFretRoleColor(string? role) => role is "Base" or "head";
    internal static bool IsReactionTarget(string effect, string category) => category is "hud" or "highway"
        || category == "fret" && effect is ("pulse" or "bounce" or "shake");

    internal static ReactionFrame SampleReaction(string effect, float progress, float intensity, float size = 1)
    {
        if (!(progress > 0 && progress < 1 && intensity > 0)) return new(1, 0, 0);
        float strength = Math.Clamp(intensity, 0, 2);
        float Window(float start, float peak, float release, float end) => FlameEnvelope(progress, peak, release, start, end);

        // Start reactions on the beat, then give each one its own cadence and return.
        ReactionFrame frame = effect switch
        {
            "pulse" => Scale(.115f * Window(0, .14f, .19f, .82f)),
            "bounce" => Scale(-.044f * Window(0, .10f, .12f, .18f)
                + .12f * Window(.14f, .30f, .34f, .67f) - .024f * Window(.61f, .72f, .75f, .94f)),
            "flash" => Tint(.66f * Window(0, .09f, .12f, .58f) + .13f * Window(.38f, .56f, .6f, .90f)),
            "shake" => Roll(2.25f * Window(0, .08f, .13f, .62f) * MathF.Sin(4 * MathF.Tau * progress)),
            "doublePulse" => Scale(.105f * Window(0, .16f, .21f, .47f) + .067f * Window(.48f, .65f, .70f, .96f)),
            "sway" => Roll(3.0f * Window(0, .24f, .30f, .53f) - 2.1f * Window(.40f, .68f, .72f, .97f)),
            "zoomOut" => Scale(-.125f * Window(0, .30f, .42f, .98f)),
            "triplePulse" => Scale(.106f * Window(0, .11f, .14f, .28f)
                + .079f * Window(.29f, .41f, .44f, .59f) + .057f * Window(.60f, .74f, .78f, .98f)),
            "sweep" => Roll(-2.1f * Window(0, .16f, .19f, .43f) + 4f * Window(.22f, .52f, .57f, .94f)),
            "glow" => Tint(.68f * Window(0, .32f, .52f, .99f)),
            "surge" => new(1 + .135f * Window(0, .29f, .36f, .86f) * strength, 0,
                Math.Min(1, .36f * Window(.09f, .42f, .49f, .98f) * strength)),
            "drop" => Scale(.066f * Window(0, .25f, .34f, .48f)
                - .105f * Window(.39f, .54f, .57f, .83f) + .022f * Window(.76f, .86f, .89f, .99f)),
            _ => new(1, 0, 0)
        };
        return new(1 + (frame.Scale - 1) * size, frame.RollDegrees * size, frame.Tint);

        ReactionFrame Scale(float amount) => new(1 + amount * strength, 0, 0);
        ReactionFrame Roll(float degrees) => new(1, degrees * strength, 0);
        ReactionFrame Tint(float weight) => new(1, 0, Math.Min(1, weight * strength));
    }

    internal static FlameFrame SampleFlame(string animation, float progress) => FlameMotion.Sample(animation, progress);

    internal static FlameFrame BlendFlame(FlameFrame previous, FlameFrame upcoming, float progress)
    {
        if (!(progress > 0)) return previous;
        if (progress >= 1) return upcoming;
        float eased = FlameEase(progress);
        return new(
            MixFlameValue(previous.Width, upcoming.Width, eased),
            MixFlameValue(previous.Height, upcoming.Height, eased),
            MixFlameValue(previous.RollDegrees, upcoming.RollDegrees, eased),
            MixFlameValue(previous.TravelX, upcoming.TravelX, eased),
            MixFlameValue(previous.TravelY, upcoming.TravelY, eased));
    }

    private static float MixFlameValue(float previous, float next, float eased) => previous + (next - previous) * eased;

    // Both ends of each ramp have zero velocity, including joins with a hold.
    internal static float FlameEnvelope(float progress, float attackEnd, float releaseStart, float start = 0, float end = 1)
        => FlameEase((progress - start) / (attackEnd - start)) * FlameEase((end - progress) / (end - releaseStart));

    private static float FlameEase(float progress)
    {
        double t = Math.Clamp(progress, 0, 1);
        return (float)(t * t * t * (t * (6 * t - 15) + 10));
    }

    internal static SparkFrame SampleSpark(string animation, float progress) => SparkMotion.Sample(animation, progress);

    internal static float SustainCycleSeconds(string animation, int speed) => PaceAnimationTime(SustainMotion.CycleSeconds(animation), speed);

    internal static float SampleSustain(string animation, float progress) => SustainMotion.Sample(animation, progress);

    internal static bool NeutralWhite(string color) => color.Equals("#ffffff", StringComparison.OrdinalIgnoreCase)
        || color.Equals("#ffffffff", StringComparison.OrdinalIgnoreCase);
    internal static string TextColorCategory(string category, IReadOnlyDictionary<string, ElementStyle> elements)
    {
        // Explicit HUD/menu colors take priority over the global text color.
        if (category != "text" && elements.TryGetValue(category, out var own) && own.ColorMode == "custom") return category;
        return elements.TryGetValue("text", out var global) && global.ColorMode == "custom" ? "text" : category;
    }
    internal static ElementStyle? TextColorStyle(string category, IReadOnlyDictionary<string, ElementStyle> elements, bool protectedProfileColor = false)
    {
        string source = TextColorCategory(category, elements);
        if (!elements.TryGetValue(source, out var selected)) return null;
        // The global rule only supplies RGB/mode; local opacity/layout stay local.
        var result = source != category && elements.TryGetValue(category, out var own)
            ? own with { Color = selected.Color, ColorMode = selected.ColorMode } : selected;
        return protectedProfileColor ? result with { ColorMode = "original" } : result;
    }
    internal static bool TextOverrideColorTags(string colorMode, bool original) => colorMode == "custom" ? false : original;
    internal static ElementStyle? SectionColorStyle(ElementStyle? fallback, ElementStyle? section, bool isHeader)
    {
        if (!isHeader || section?.ColorMode != "custom") return fallback;
        return fallback is not null ? fallback with { Color = section.Color, ColorMode = "custom" }
            : section with { Opacity = 1, ContentOpacity = 1 };
    }
    internal static bool PreserveTextBaseColor(bool protectedProfileColor, bool vertexGradient, bool gradientTag) =>
        protectedProfileColor || vertexGradient || gradientTag;
    internal static bool IsChromatic(float r, float g, float b)
    {
        if (!float.IsFinite(r) || !float.IsFinite(g) || !float.IsFinite(b)) return false;
        float largest = Math.Max(r, Math.Max(g, b)), smallest = Math.Min(r, Math.Min(g, b));
        return largest > .05f && largest - smallest > .15f;
    }
    internal static bool SameRgb(float r, float g, float b, float ownR, float ownG, float ownB) =>
        Math.Abs(r - ownR) <= .001f && Math.Abs(g - ownG) <= .001f && Math.Abs(b - ownB) <= .001f;

    internal static VisualCommand Parse(byte[] bytes)
    {
        if (bytes.Length == 0 || bytes.Length > MaxBytes) throw new InvalidDataException("command_size");
        using var document = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 32 });
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object || Integer(root, "protocol", 0, 1) != 1) throw new InvalidDataException("command_protocol");
        string request = String(root, "requestId", 64, "");
        if (!Guid.TryParseExact(request, "D", out _)) throw new InvalidDataException("command_id");
        string action = String(root, "action", 32, "");
        if (!Actions.Contains(action)) throw new InvalidDataException("command_action");
        int revision = Integer(root, "revision", 0, int.MaxValue);
        string profile = String(root, "profileId", 128, "");
        var elements = new Dictionary<string, ElementStyle>(StringComparer.Ordinal);
        var unsupported = new List<string>();
        JsonElement theme = root.TryGetProperty("theme", out var supplied) ? supplied : default;
        bool enabled = action == "apply" && Boolean(theme, "enabled", true);
        string name = String(theme, "name", 120, "ChartsHub");
        if (action == "apply")
        {
            if (theme.ValueKind != JsonValueKind.Object || !theme.TryGetProperty("elements", out var groups) || groups.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("command_theme");
            foreach (string kind in Categories)
            {
                if (!groups.TryGetProperty(kind, out var element) || element.ValueKind != JsonValueKind.Object) continue;
                string[] lanes = ReadColors(element);
                string color = Color(element, "color", "#ffffff");
                string colorMode = String(element, "colorMode", 16, NeutralWhite(color) ? "original" : "custom");
                if (colorMode is not ("original" or "custom")) throw new InvalidDataException("color_mode");
                elements.Add(kind, new ElementStyle(
                    Boolean(element, "visible", true), color, Color(element, "secondaryColor", "#ffffff"), Color(element, "backgroundColor", "#000000"),
                    Number(element, "opacity", 1, 0, 1), Number(element, "contentOpacity", 1, 0, 1), Number(element, "backgroundOpacity", 0, 0, 1),
                    Number(element, "x", 0, -2, 2), Number(element, "y", 0, -2, 2), Number(element, "width", .1f, .001f, 4), Number(element, "height", .1f, .001f, 4),
                    Number(element, "scale", 1, .1f, 4), Number(element, "rotation", 0, -360, 360), Number(element, "fontSize", 28, 6, 256),
                    String(element, "fontFamily", 128, "original"), OptionalAsset(element, "assetId"), lanes, colorMode));
                foreach (var property in element.EnumerateObject()) unsupported.Add($"elements.{kind}.{property.Name}");
                if (kind is not ("hud" or "text"))
                    foreach (string key in new[] { "x", "y", "width", "height" }) unsupported.Add($"elements.{kind}.{key}");
                if (kind is not ("menu" or "background" or "highway")) unsupported.Add($"elements.{kind}.assetId");
                unsupported.Add($"elements.{kind}.laneColors");
                if (kind is not ("hud" or "text")) unsupported.Add($"elements.{kind}.fontSize");
                if (String(element, "fontFamily", 128, "original") != "original") unsupported.Add($"elements.{kind}.fontFamily");
            }
        }
        JsonElement effect = Object(theme, "effects"), access = Object(theme, "accessibility");
        var effects = new EffectStyle(Number(effect, "particles", 0, 0, 3), Number(effect, "shake", 0, 0, 3),
            Number(effect, "bloom", 0, 0, 3), Number(effect, "trail", 0, 0, 3), Number(effect, "beatPulse", 0, 0, 3));
        var flameColors = action == "apply" ? ReadFlameColors(theme, unsupported) : null;
        string? lightningColor = action == "apply" ? OptionalRgb(theme, "lightningColor", "lightning_color") : null;
        if (lightningColor is not null) unsupported.Add("lightningColor");
        string? starPowerColor = action == "apply" ? OptionalRgb(theme, "starPowerColor", "star_power_color") : null;
        if (starPowerColor is not null) unsupported.Add("starPowerColor");
        string? meterColor = action == "apply" ? OptionalRgb(theme, "starPowerMeterColor", "star_power_meter_color") : null;
        if (meterColor is not null) unsupported.Add("starPowerMeterColor");
        string? noteColor = action == "apply" ? OptionalRgb(theme, "starPowerNoteColor", "star_power_note_color") : null;
        if (noteColor is not null) unsupported.Add("starPowerNoteColor");
        string? sustainColor = action == "apply" ? OptionalRgb(theme, "starPowerSustainColor", "star_power_sustain_color") : null;
        if (sustainColor is not null) unsupported.Add("starPowerSustainColor");
        string flameAnimation = action == "apply" ? String(theme, "flameAnimation", 16, "original") : "original";
        if (flameAnimation is not ("original" or "burst" or "sway" or "doublePulse" or "bounce" or "swirl" or "ripple" or "comet" or "impact" or "fan"
            or "arc" or "twist" or "breath" or "wave"))
            throw new InvalidDataException("flame_animation");
        if (flameAnimation != "original") unsupported.Add("flameAnimation");
        string sparkAnimation = action == "apply" ? String(theme, "sparkAnimation", 16, "original") : "original";
        if (sparkAnimation is not ("original" or "fountain" or "pulse" or "fan" or "flare" or "sweep" or "flutter" or "ribbon" or "explosion"))
            throw new InvalidDataException("spark_animation");
        if (sparkAnimation != "original") unsupported.Add("sparkAnimation");
        string sustainAnimation = action == "apply" ? String(theme, "sustainAnimation", 16, "original") : "original";
        if (sustainAnimation is not ("original" or "pulse" or "doublePulse" or "shimmer" or "ramp"))
            throw new InvalidDataException("sustain_animation");
        if (sustainAnimation != "original") unsupported.Add("sustainAnimation");
        string sustainModel = action == "apply" ? String(theme, "sustainModel", 16, "original") : "original";
        if (sustainModel is not ("original" or "chain" or "crystals" or "ribbon" or "lightning"))
            throw new InvalidDataException("sustain_model");
        if (sustainModel != "original") unsupported.Add("sustainModel");
        var models = action == "apply" ? ReadVisualModels(theme, unsupported) : null;
        int animationSpeed = DefaultAnimationSpeed;
        if (action == "apply" && theme.TryGetProperty("animationSpeed", out var speed))
        {
            if (speed.ValueKind != JsonValueKind.Number || !speed.TryGetInt32(out animationSpeed) || animationSpeed is < 35 or > 150)
                throw new InvalidDataException("animation_speed");
        }
        AnimationTuning? tuning = action == "apply" ? ReadAnimationTuning(theme) : null;
        foreach (string key in new[] { "effects.bloom", "effects.trail", "effects.beatPulse" }) unsupported.Add(key);
        bool reduceMotion = Boolean(access, "reduceMotion", false);
        if (String(access, "colorVision", 32, "none") != "none") unsupported.Add("accessibility.colorVision");
        var sizes = action == "apply" ? ReadAnimationSizes(theme, unsupported) : null;
        var activeColors = action == "apply" ? ReadActiveStarPowerColors(theme, unsupported) : null;
        var reactions = ReadReactions(theme);
        JsonElement sound = Object(theme, "sounds");
        var sounds = new SoundStyle(Boolean(sound, "enabled", false), Number(sound, "volume", .7f, 0, 1),
            OptionalAsset(sound, "hit"), OptionalAsset(sound, "miss"), OptionalAsset(sound, "starPower"));
        if (!AudioRuntimeAvailable && sound.ValueKind == JsonValueKind.Object)
            foreach (var property in sound.EnumerateObject()) unsupported.Add("sounds." + property.Name);
        var assets = ReadAssets(root, elements, sounds);
        string? eventName = root.TryGetProperty("event", out var eventValue) && eventValue.ValueKind == JsonValueKind.String ? eventValue.GetString() : null;
        if (eventName is not (null or "combo" or "miss" or "starPower")) throw new InvalidDataException("command_event");
        var hudLayout = action == "apply" ? ReadPresentation(theme, "hudLayout", new[] { "score", "combo", "stars", "starPowerMeter", "songProgress" },
            new[] { "visible", "x", "y", "scale", "color", "progressColor", "numberColor" }, ReadHudLayoutStyle) : null;
        var highwayLines = action == "apply" ? ReadPresentation(theme, "highwayLines", new[] { "strike", "laneSeparators", "measureMarkers" },
            new[] { "thickness", "opacity" }, (_, item) => new HighwayLineStyle(OptionalInteger(item, "thickness", 100, 25, 250),
                OptionalInteger(item, "opacity", 100, 0, 100))) : null;
        return new VisualCommand(request, action, revision, profile, name, enabled, elements, effects, reduceMotion, assets,
            unsupported.Distinct().ToArray(), eventName, ReadControls(root), reactions, sounds, ReadDiagnosticWrites(root), flameColors, lightningColor,
            flameAnimation, sparkAnimation, animationSpeed, sustainAnimation, tuning, sustainModel, models,
            starPowerColor, meterColor, noteColor, sizes, sustainColor, activeColors, hudLayout, highwayLines);
    }

    private static HudLayoutStyle ReadHudLayoutStyle(string group, JsonElement item)
    {
        if (group != "stars" && (item.TryGetProperty("progressColor", out _) || item.TryGetProperty("numberColor", out _)))
            throw new InvalidDataException("hud_layout_star_color");
        return new HudLayoutStyle(Boolean(item, "visible", true), OptionalInteger(item, "x", 0, -100, 100),
            OptionalInteger(item, "y", 0, -100, 100), OptionalInteger(item, "scale", 100, 50, 200),
            OptionalRgb(item, "color", "hud_layout_color"), OptionalRgb(item, "progressColor", "hud_layout_star_color"),
            OptionalRgb(item, "numberColor", "hud_layout_star_color"));
    }

    private static Dictionary<string, T>? ReadPresentation<T>(JsonElement theme, string section, string[] groups, string[] fields,
        Func<string, JsonElement, T> parse)
    {
        if (!theme.TryGetProperty(section, out var settings)) return null;
        if (settings.ValueKind != JsonValueKind.Object) throw new InvalidDataException("presentation_settings");
        var styles = new Dictionary<string, T>(StringComparer.Ordinal);
        foreach (var item in settings.EnumerateObject())
        {
            if (!groups.Contains(item.Name) || item.Value.ValueKind != JsonValueKind.Object
                || item.Value.EnumerateObject().Any(field => !fields.Contains(field.Name)) || styles.ContainsKey(item.Name))
                throw new InvalidDataException("presentation_group");
            styles.Add(item.Name, parse(item.Name, item.Value));
        }
        return styles;
    }

    private static IReadOnlyDictionary<string, string>? ReadActiveStarPowerColors(JsonElement theme, List<string> unsupported)
    {
        if (!theme.TryGetProperty("starPowerActiveColors", out var settings)) return null;
        if (settings.ValueKind != JsonValueKind.Object) throw new InvalidDataException("star_power_active_colors");
        var colors = new Dictionary<string, string>(StringComparer.Ordinal);
        var visited = new HashSet<string>(StringComparer.Ordinal);
        foreach (var option in settings.EnumerateObject())
        {
            if (!ActiveStarPowerColorGroups.Contains(option.Name) || !visited.Add(option.Name))
                throw new InvalidDataException("star_power_active_color");
            if (option.Value.ValueKind == JsonValueKind.Null) continue;
            string? color = option.Value.ValueKind == JsonValueKind.String ? option.Value.GetString() : null;
            if (color is not { Length: 7 } || !HexColor.IsMatch(color)) throw new InvalidDataException("star_power_active_color");
            colors.Add(option.Name, color);
            unsupported.Add("starPowerActiveColors." + option.Name);
        }
        return colors;
    }

    private static IReadOnlyDictionary<string, int>? ReadAnimationSizes(JsonElement theme, List<string> unsupported)
    {
        if (!theme.TryGetProperty("animationSizes", out var settings)) return null;
        if (settings.ValueKind != JsonValueKind.Object) throw new InvalidDataException("animation_sizes");
        var sizes = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var option in settings.EnumerateObject())
        {
            if (!AnimationSizeGroups.Contains(option.Name) || option.Value.ValueKind != JsonValueKind.Number
                || !option.Value.TryGetInt32(out int percent) || percent is < 50 or > 200
                || !sizes.TryAdd(option.Name, percent))
                throw new InvalidDataException("animation_size");
            if (percent != 100) unsupported.Add("animationSizes." + option.Name);
        }
        return sizes;
    }

    private static GameVisualModels ReadVisualModels(JsonElement theme, List<string> unsupported)
    {
        var selections = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (key, options) in GameVisualModels.Effects)
        {
            string option = String(theme, key, 16, "original");
            if (option != "original" && !options.Contains(option)) throw new InvalidDataException("visual_model");
            if (option == "original") continue;
            selections.Add(key, option);
            unsupported.Add(key);
        }
        if (theme.TryGetProperty("visualModels", out var categories))
        {
            if (categories.ValueKind != JsonValueKind.Object) throw new InvalidDataException("visual_model");
            foreach (var field in categories.EnumerateObject())
            {
                if (!GameVisualModels.Categories.TryGetValue(field.Name, out var options)
                    || field.Value.ValueKind != JsonValueKind.String) throw new InvalidDataException("visual_model");
                string option = field.Value.GetString()!;
                if (option == "original") continue;
                if (!options.Contains(option)) throw new InvalidDataException("visual_model");
                string key = "visualModels." + field.Name;
                selections[key] = option;
                unsupported.Add(key);
            }
        }
        return new GameVisualModels(selections);
    }

    private static AnimationTuning? ReadAnimationTuning(JsonElement theme)
    {
        if (!theme.TryGetProperty("animationTuning", out var tuning)) return null;
        if (tuning.ValueKind != JsonValueKind.Object || tuning.EnumerateObject().Any(field => field.Name is not ("flame" or "spark" or "sustain")))
            throw new InvalidDataException("animation_tuning");

        EffectTuning ReadEffect(string key)
        {
            if (!tuning.TryGetProperty(key, out var effect)) return new(0, 100);
            if (effect.ValueKind != JsonValueKind.Object || effect.EnumerateObject().Any(field => field.Name is not ("speed" or "intensity")))
                throw new InvalidDataException("animation_tuning");
            int percent = ReadPercent(effect, "speed", 0);
            int intensity = ReadPercent(effect, "intensity", 100);
            if ((percent != 0 && (percent is < 35 or > 150)) || intensity is < 0 or > 100)
                throw new InvalidDataException("animation_tuning");
            return new(percent, intensity);
        }

        static int ReadPercent(JsonElement settings, string key, int fallback)
        {
            if (!settings.TryGetProperty(key, out var field)) return fallback;
            if (field.ValueKind != JsonValueKind.Number || !field.TryGetInt32(out int number))
                throw new InvalidDataException("animation_tuning");
            return number;
        }

        return new(ReadEffect("flame"), ReadEffect("spark"), ReadEffect("sustain"));
    }

    private static FlameColorStyle? ReadFlameColors(JsonElement theme, List<string> unsupported)
    {
        if (!theme.TryGetProperty("flameColors", out var settings)) return null;
        if (settings.ValueKind != JsonValueKind.Object || settings.EnumerateObject().Count() != 6)
            throw new InvalidDataException("flame_colors");
        string mode = String(settings, "mode", 8, "");
        if (mode is not ("original" or "custom")) throw new InvalidDataException("flame_color_mode");
        if (mode == "custom") unsupported.Add("flameColors.mode");

        string? ReadLane(string lane)
        {
            if (!settings.TryGetProperty(lane, out _)) throw new InvalidDataException("flame_colors");
            string? color = OptionalRgb(settings, lane, "flame_color");
            if (color is not null && mode == "custom") unsupported.Add("flameColors." + lane);
            return color;
        }

        return new FlameColorStyle(mode, ReadLane("green"), ReadLane("red"), ReadLane("yellow"), ReadLane("blue"), ReadLane("orange"));
    }

    private static string? OptionalRgb(JsonElement element, string key, string error)
    {
        if (!element.TryGetProperty(key, out var field) || field.ValueKind == JsonValueKind.Null) return null;
        string? color = field.ValueKind == JsonValueKind.String ? field.GetString() : null;
        return color is { Length: 7 } && HexColor.IsMatch(color) ? color : throw new InvalidDataException(error);
    }

    private static HashSet<string>? ReadDiagnosticWrites(JsonElement root)
    {
        if (!root.TryGetProperty("diagnostics", out var diagnostic)) return null;
        if (diagnostic.ValueKind != JsonValueKind.Object || !diagnostic.TryGetProperty("allowedWrites", out var entries)
            || entries.ValueKind != JsonValueKind.Array || entries.GetArrayLength() > 40) throw new InvalidDataException("diagnostic_scopes");
        var allowed = new HashSet<string>(StringComparer.Ordinal) { "effects.color", "effects.visibility", "effects.speed", "effects.shake",
            "flames.color", "flames.motion", "lightning.color", "starPower.color", "starPower.meterColor", "starPower.noteColor",
            "starPower.sustainColor", "starPower.activeColors",
            "sparks.motion", "sustain.motion", "sustain.model", "animation.speed", "animation.size", "audio", "reactions", "hudLayout", "highwayLines" };
        foreach (string category in Categories)
            foreach (string aspect in new[] { "color", "geometry", "visibility", "asset" }) allowed.Add(category + "." + aspect);
        allowed.UnionWith(GameVisualModels.Effects.Keys);
        allowed.UnionWith(GameVisualModels.Categories.Keys.Select(kind => "visualModels." + kind));
        var result = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in entries.EnumerateArray())
            if (item.ValueKind != JsonValueKind.String || item.GetString() is not { } scope || !allowed.Contains(scope) || !result.Add(scope))
                throw new InvalidDataException("diagnostic_scope");
        return result;
    }

    private static Dictionary<string, PreparedAsset> ReadAssets(JsonElement root, Dictionary<string, ElementStyle> elements, SoundStyle sounds)
    {
        var result = new Dictionary<string, PreparedAsset>(StringComparer.Ordinal);
        long total = 0;
        if (!root.TryGetProperty("assetFiles", out var supplied)) return result;
        if (supplied.ValueKind != JsonValueKind.Object || supplied.EnumerateObject().Count() > 64) throw new InvalidDataException("asset_count");
        var audioIds = AudioRuntimeAvailable ? new[] { sounds.Hit, sounds.Miss, sounds.StarPower } : Array.Empty<string?>();
        var requested = elements.Where(pair => pair.Key is "menu" or "background" or "highway").Select(pair => pair.Value.AssetId)
            .Concat(audioIds).OfType<string>().Distinct();
        foreach (string id in requested)
        {
            if (!supplied.TryGetProperty(id, out var value) || value.ValueKind != JsonValueKind.String) continue;
            string filename = value.GetString()!;
            if (!Path.IsPathFullyQualified(filename) || filename.Length > 1024) throw new InvalidDataException("asset_path");
            string extension = Path.GetExtension(filename).ToLowerInvariant();
            if (extension is not (".png" or ".jpg" or ".jpeg" or ".wav")) continue;
            var file = new FileInfo(filename);
            if (!file.Exists || file.Length < 12 || file.Length > 16 * 1024 * 1024 || file.LinkTarget is not null) throw new InvalidDataException("asset_file");
            byte[] bytes = File.ReadAllBytes(filename);
            total += bytes.Length;
            if (bytes.Length > 16 * 1024 * 1024 || total > 48 * 1024 * 1024) throw new InvalidDataException("asset_memory");
            if (extension == ".wav")
            {
                if (!bytes.AsSpan(0, 4).SequenceEqual(new byte[] { 82, 73, 70, 70 }) || !bytes.AsSpan(8, 4).SequenceEqual(new byte[] { 87, 65, 86, 69 })) throw new InvalidDataException("asset_audio_format");
                result.Add(id, new PreparedAsset(id, bytes));
                continue;
            }
            bool png = bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
            bool jpeg = bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255;
            if (!png && !jpeg) throw new InvalidDataException("asset_format");
            if (png && (ReadBigEndian(bytes, 16) > 4096 || ReadBigEndian(bytes, 20) > 4096)) throw new InvalidDataException("asset_dimensions");
            if (jpeg && !BoundedJpeg(bytes)) throw new InvalidDataException("asset_dimensions");
            result.Add(id, new PreparedAsset(id, bytes));
        }
        return result;
    }

    private static bool BoundedJpeg(byte[] bytes)
    {
        int offset = 2;
        while (offset + 4 < bytes.Length)
        {
            if (bytes[offset++] != 255) return false;
            while (offset < bytes.Length && bytes[offset] == 255) offset++;
            if (offset >= bytes.Length) return false;
            int marker = bytes[offset++];
            if (marker is 0xDA or 0xD9) return false;
            if (marker is 0x01 or >= 0xD0 and <= 0xD8) continue;
            if (offset + 2 > bytes.Length) return false;
            int length = bytes[offset] * 256 + bytes[offset + 1];
            if (length < 2 || length > bytes.Length - offset) return false;
            if (marker is >= 0xC0 and <= 0xCF && marker is not (0xC4 or 0xC8 or 0xCC))
            {
                if (length < 8) return false;
                int height = bytes[offset + 3] * 256 + bytes[offset + 4], width = bytes[offset + 5] * 256 + bytes[offset + 6];
                return width is > 0 and <= 4096 && height is > 0 and <= 4096;
            }
            offset += length;
        }
        return false;
    }

    private static ControllerControls? ReadControls(JsonElement root)
    {
        JsonElement controls = Object(root, "controls"), controller = Object(controls, "controller");
        if (controller.ValueKind == JsonValueKind.Undefined) return null;
        bool enabled = Boolean(controller, "enabled", false);
        if (!controller.TryGetProperty("bindings", out var supplied) || supplied.ValueKind != JsonValueKind.Array || supplied.GetArrayLength() > 16)
            throw new InvalidDataException("controller_bindings");
        var bindings = new List<ControllerBinding>();
        var accepted = new HashSet<string>(new[] { "togglePanel", "toggleEditor", "undo", "redo", "apply", "restoreOriginal", "nextProfile", "previousProfile", "toggleEffects" }, StringComparer.Ordinal);
        foreach (var item in supplied.EnumerateArray())
        {
            string action = String(item, "action", 32, "");
            if (!accepted.Contains(action) || !item.TryGetProperty("buttons", out var buttons) || buttons.ValueKind != JsonValueKind.Array || buttons.GetArrayLength() is < 1 or > 4)
                throw new InvalidDataException("controller_chord");
            ushort mask = 0;
            foreach (var value in buttons.EnumerateArray())
            {
                if (!value.TryGetInt32(out int bit) || bit < 0 || bit > 15 || (mask & 1 << bit) != 0) throw new InvalidDataException("controller_button");
                mask |= (ushort)(1 << bit);
            }
            bindings.Add(new ControllerBinding(action, mask));
        }
        return new ControllerControls(enabled, bindings.ToArray());
    }

    private static Dictionary<string, ReactionStyle> ReadReactions(JsonElement theme)
    {
        var result = new Dictionary<string, ReactionStyle>(StringComparer.Ordinal);
        var events = Object(theme, "events");
        foreach (string kind in new[] { "combo", "miss", "starPower" })
        {
            var config = Object(events, kind);
            if (config.ValueKind == JsonValueKind.Undefined) continue;
            string effect = String(config, "effect", 16, "none");
            if (effect is not ("none" or "pulse" or "flash" or "bounce" or "shake" or "doublePulse" or "sway" or "zoomOut"
                or "triplePulse" or "sweep" or "glow" or "surge" or "drop"))
                throw new InvalidDataException("event_effect");
            result.Add(kind, new ReactionStyle(Boolean(config, "enabled", false), effect,
                Integer(config, "durationMs", 50, 3000), Number(config, "intensity", 1, 0, 2), Color(config, "color", "#ffffff")));
        }
        return result;
    }

    private static uint ReadBigEndian(byte[] bytes, int offset)
    {
        if (bytes.Length < offset + 4) throw new InvalidDataException("asset_header");
        return (uint)(bytes[offset] << 24 | bytes[offset + 1] << 16 | bytes[offset + 2] << 8 | bytes[offset + 3]);
    }
    private static string[] ReadColors(JsonElement element)
    {
        if (!element.TryGetProperty("laneColors", out var colors)) return Array.Empty<string>();
        if (colors.ValueKind != JsonValueKind.Array || colors.GetArrayLength() > 8) throw new InvalidDataException("lane_colors");
        return colors.EnumerateArray().Select(value => value.ValueKind == JsonValueKind.String && HexColor.IsMatch(value.GetString()!) ? value.GetString()! : throw new InvalidDataException("lane_color")).ToArray();
    }
    private static string? OptionalAsset(JsonElement value, string key)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(key, out var supplied) || supplied.ValueKind == JsonValueKind.Null) return null;
        string? id = supplied.ValueKind == JsonValueKind.String ? supplied.GetString() : null;
        return id is not null && AssetId.IsMatch(id) ? id : throw new InvalidDataException("asset_id");
    }
    private static JsonElement Object(JsonElement value, string key) => value.ValueKind == JsonValueKind.Object && value.TryGetProperty(key, out var field) && field.ValueKind == JsonValueKind.Object ? field : default;
    private static string String(JsonElement value, string key, int limit, string fallback)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(key, out var field)) return fallback;
        if (field.ValueKind != JsonValueKind.String) throw new InvalidDataException("string_value");
        string text = field.GetString()!;
        if (text.Length > limit || text.Any(char.IsControl)) throw new InvalidDataException("string_value");
        return text;
    }
    private static bool Boolean(JsonElement value, string key, bool fallback)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(key, out var field)) return fallback;
        return field.ValueKind is JsonValueKind.True or JsonValueKind.False ? field.GetBoolean() : throw new InvalidDataException("boolean_value");
    }
    private static float Number(JsonElement value, string key, float fallback, float minimum, float maximum)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(key, out var field)) return fallback;
        if (!field.TryGetSingle(out float number) || !float.IsFinite(number) || number < minimum || number > maximum) throw new InvalidDataException("number_value");
        return number;
    }
    private static int Integer(JsonElement value, string key, int minimum, int maximum)
    {
        if (!value.TryGetProperty(key, out var field) || !field.TryGetInt32(out int number) || number < minimum || number > maximum) throw new InvalidDataException("integer_value");
        return number;
    }
    private static int OptionalInteger(JsonElement value, string key, int fallback, int minimum, int maximum) =>
        value.TryGetProperty(key, out _) ? Integer(value, key, minimum, maximum) : fallback;
    private static string Color(JsonElement value, string key, string fallback)
    {
        string color = String(value, key, 9, fallback);
        return HexColor.IsMatch(color) ? color : throw new InvalidDataException("color_value");
    }
}
