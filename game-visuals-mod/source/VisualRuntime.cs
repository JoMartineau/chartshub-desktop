using System.Globalization;
using System.Diagnostics;
using Il2CppTMPro;
using UnityEngine;
using UnityEngine.UI;
using NativeAnimator = Il2Cpp.Animator;

namespace ChartsHub.CloneHero.Visuals;

internal sealed partial class VisualRuntime : IDisposable
{
    private readonly Dictionary<int, Binding> bindings = new();
    private readonly Dictionary<string, Texture2D> textures = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Sprite> sprites = new(StringComparer.Ordinal);
    private readonly Dictionary<int, bool> shakeDefaults = new();
    private readonly Dictionary<int, bool> shakeWrites = new();
    private readonly List<Il2Cpp.CameraShake> shakes = new();
    private readonly Dictionary<int, float> animationDefaults = new();
    private readonly Dictionary<int, float> animationWrites = new();
    private readonly List<NativeAnimator> animations = new();
    private readonly List<SpriteBinding> recycledSprites = new();
    private readonly List<SpriteBinding> reactionSprites = new();
    private const int MaxReconciledTexts = 2048;
    private readonly List<TextBinding> colorTexts = new();
    private readonly HashSet<int> colorTextIds = new();
    private const int MaxReconciledImages = 1024;
    private const string StarPowerMeterRole = "starPowerMeter";
    private static readonly ElementStyle DefaultMeterStyle = new(
        Visible: true, Color: "#ffffff", SecondaryColor: "#ffffff", BackgroundColor: "#000000",
        Opacity: 1, ContentOpacity: 1, BackgroundOpacity: 0,
        X: 0, Y: 0, Width: .1f, Height: .1f, Scale: 1, Rotation: 0,
        FontSize: 28, FontFamily: "original", AssetId: null, LaneColors: Array.Empty<string>(), ColorMode: "original");
    private readonly List<SpriteBinding> colorSprites = new();
    private readonly List<GraphicBinding> colorGraphics = new();
    private readonly HashSet<int> colorImageIds = new();
    private double colorUpdateMs;
    private const string MainLogoSpriteName = "Logo_transparent";
    private readonly List<GameObject> logoRoots = new();
    private readonly Dictionary<int, (GameObject Object, string Name)> logoTargets = new();
    private bool logoProbeFailed;
    private readonly SectionHeaderTargets sectionHeaders = new();
    private readonly FlameColorTargets flameColors = new();
    private readonly LightningColorTargets lightningColors = new();
    private readonly StarPowerColorTargets starPowerColors = new();
    private readonly StarPowerNoteColorTargets starPowerNotes = new();
    private readonly StarPowerActiveTargets activeStarPower = new();
    private readonly HudLayoutTargets hudLayout = new();
    private readonly HighwayLineTargets highwayLines = new();
    private bool starPowerMeterAvailable;
    private readonly SparkTargets sparks = new();
    private readonly SustainTargets sustains = new();
    private int recycledCursor;
    private VisualCommand? current;
    private bool applied;
    private ReactionStyle? reaction;
    private long reactionStarted;
    internal int BoundObjects => bindings.Count;
    internal bool Applied => applied;
    internal string DiagnosticPhase { get; private set; } = "waiting";
    internal string[] Capabilities => BuildCapabilities();
    internal Dictionary<string, int> ObjectCounts => bindings.Values.GroupBy(binding => binding.Category).ToDictionary(group => group.Key, group => group.Count());
    internal int MatchedLaneSprites => recycledSprites.Count(binding => binding.MatchedLane);
    internal object SectionDiagnostics => sectionHeaders.Snapshot;
    internal object FlameDiagnostics => flameColors.Snapshot;
    internal object LightningDiagnostics => lightningColors.Snapshot;
    internal object StarPowerDiagnostics => starPowerColors.Snapshot;
    internal object StarPowerNoteDiagnostics => starPowerNotes.Snapshot;
    internal object ActiveStarPowerDiagnostics => activeStarPower.Snapshot;
    internal object StarPowerMeterDiagnostics => bindings.Values.OfType<SpriteBinding>()
        .Where(binding => binding.IsStarPowerMeter).Select(binding => binding.MeterSnapshot).ToArray();
    internal object SparkDiagnostics => sparks.Snapshot;
    internal object SustainDiagnostics => sustains.Snapshot;
    internal object HudLayoutDiagnostics => hudLayout.Snapshot;
    internal object HighwayLineDiagnostics => highwayLines.Snapshot;
    internal object LogoDiagnostics => new {
        roots = logoRoots.Count,
        bound = bindings.Values.Count(binding => binding.Category == "logo"),
        error = logoProbeFailed ? "logo_probe_unavailable" : null,
        activeRoots = logoRoots.Count(ActiveObject),
        targets = logoTargets.Select(pair => new {
            id = pair.Key, kind = "sprite", name = pair.Value.Name, asset = MainLogoSpriteName,
            active = ActiveObject(pair.Value.Object)
        }).ToArray()
    };
    private static bool ActiveObject(GameObject value) { try { return value && value.activeInHierarchy; } catch { return false; } }
    private static string LogoObjectName(GameObject value)
    {
        try { return value ? value.name ?? MainLogoSpriteName : MainLogoSpriteName; }
        catch { return MainLogoSpriteName; }
    }
    internal object TextColorDiagnostics => new {
        bound = bindings.Values.Count(binding => binding is TextBinding),
        protectedProfileBindings = bindings.Values.OfType<TextBinding>().Count(binding => binding.ProtectedProfileColor),
        protectedGradientBindings = bindings.Values.OfType<TextBinding>().Count(binding => binding.ProtectedGradientColor),
        tracked = colorTexts.Count,
        unreconciled = Math.Max(0, bindings.Values.OfType<TextBinding>().Count(binding => binding.RequiresColorReconciliation) - colorTexts.Count),
        custom = colorTexts.Count(binding => binding.CustomColor),
        active = colorTexts.Count(binding => binding.LastActive),
        matchingBase = colorTexts.Count(binding => binding.LastActive && binding.BaseColorMatches),
        preservingInlineColors = colorTexts.Count(binding => binding.LastActive && !binding.LastOverrideColorTags),
        embeddedColorBindings = colorTexts.Count(binding => binding.HasEmbeddedColors),
        gradientBindings = colorTexts.Count(binding => binding.OriginalGradient),
        markupUpdates = colorTexts.Sum(binding => binding.MarkupUpdates),
        colorWrites = colorTexts.Sum(binding => binding.ColorWrites),
        failures = colorTexts.Count(binding => binding.ColorFailed),
        limit = MaxReconciledTexts,
        updateMs = colorUpdateMs,
        images = new {
            sprites = colorSprites.Count, graphics = colorGraphics.Count,
            active = colorSprites.Count(binding => binding.ColorActive) + colorGraphics.Count(binding => binding.ColorActive),
            matchingBase = colorSprites.Count(binding => binding.ColorActive && binding.ColorMatches)
                + colorGraphics.Count(binding => binding.ColorActive && binding.ColorMatches),
            writes = colorSprites.Sum(binding => binding.ColorWrites) + colorGraphics.Sum(binding => binding.ColorWrites),
            failures = colorSprites.Count(binding => binding.ColorFailed) + colorGraphics.Count(binding => binding.ColorFailed),
            limit = MaxReconciledImages
        },
        colors = colorTexts.Where(binding => binding.LastActive).GroupBy(binding => binding.ColorCategory)
            .ToDictionary(group => group.Key, group => group.Select(binding => binding.LastColorHex).Distinct().Take(8).ToArray())
    };

    internal void Apply(VisualCommand command)
    {
        DiagnosticPhase = "restore_previous"; Restore(false);
        current = command;
        if (!command.Enabled) return;
        DiagnosticPhase = "discover"; Discover();
        foreach (string id in textures.Keys.Where(id => !command.Assets.ContainsKey(id)).ToArray())
        {
            UnityEngine.Object.Destroy(sprites[id]); UnityEngine.Object.Destroy(textures[id]); sprites.Remove(id); textures.Remove(id);
        }
        long decodedBytes = textures.Values.Sum(texture => (long)texture.width * texture.height * 4);
        var imageIds = command.Elements.Where(pair => pair.Value.AssetId is not null && command.Allows(pair.Key + ".asset"))
            .Select(pair => pair.Value.AssetId!).ToHashSet(StringComparer.Ordinal);
        foreach (var asset in command.Assets.Values.Where(asset => imageIds.Contains(asset.Id)))
        {
            DiagnosticPhase = "decode_asset";
            if (asset.Bytes.AsSpan(0, 4).SequenceEqual(new byte[] { 82, 73, 70, 70 })) continue;
            if (textures.ContainsKey(asset.Id)) continue;
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            try
            {
                if (!ImageConversion.LoadImage(texture, asset.Bytes, false) || texture.width > 4096 || texture.height > 4096)
                    throw new InvalidDataException("asset_decode");
                decodedBytes += (long)texture.width * texture.height * 4;
                if (decodedBytes > 128 * 1024 * 1024) throw new InvalidDataException("asset_memory");
                texture.name = "ChartsHub Visual " + asset.Id;
                textures.Add(asset.Id, texture);
                sprites.Add(asset.Id, Sprite.Create(texture, new Rect(0, 0, texture.width, texture.height), new Vector2(.5f, .5f), 100));
            }
            catch { UnityEngine.Object.Destroy(texture); throw; }
        }
        applied = true;
        foreach (var binding in bindings.Values) Configure(binding);
        ConfigureEffects();
        ConfigureLayout();
    }

    internal void Discover()
    {
        foreach (int id in bindings.Where(pair => !pair.Value.Alive).Select(pair => pair.Key).ToArray()) bindings.Remove(id);
        recycledSprites.RemoveAll(binding => !binding.Alive);
        reactionSprites.RemoveAll(binding => !binding.Alive);
        colorTexts.RemoveAll(binding => !binding.Alive);
        colorTextIds.Clear();
        foreach (var binding in colorTexts) colorTextIds.Add(binding.Id);
        colorSprites.RemoveAll(binding => !binding.Alive); colorGraphics.RemoveAll(binding => !binding.Alive);
        colorImageIds.Clear();
        foreach (var binding in colorSprites) colorImageIds.Add(binding.Id);
        foreach (var binding in colorGraphics) colorImageIds.Add(binding.Id);
        DiscoverLogo();
        DiscoverModels();
        var guitarNotes = SceneObjects<Il2Cpp.GuitarNoteContainer>().ToArray();
        var drumNotes = SceneObjects<Il2Cpp.DrumsNoteContainer>().ToArray();
        foreach (var note in guitarNotes)
        {
            // Body and interior layers are animated/scaled by native note rendering.
            // Keep them entirely outside ownership, including sustain length.
            Add(note.Head, "note", true);
        }
        foreach (var note in drumNotes)
        {
            Add(note.Head, "drum", true);
        }
        foreach (var fret in SceneObjects<Il2Cpp.GuitarFretAnimator>())
        {
            int lane = fret.FretIndex;
            foreach (var surface in new[] { ("head", fret.head), ("Base", fret.Base), ("cover", fret.cover), ("halfCover", fret.halfCover),
                ("headCover", fret.headCover), ("headLight", fret.headLight), ("hook", fret.hook), ("lift", fret.lift) })
                Add(surface.Item2, "fret", true, VisualModel.FretLane(lane), surface.Item1);
        }
        foreach (var highway in SceneObjects<Il2Cpp.HighwayScroll>()) Add(highway.field_Private_SpriteRenderer_0, "highway");
        var players = SceneObjects<Il2Cpp.BasePlayer>().ToArray();
        ScanLayoutTargets(players);
        foreach (var player in players)
        {
            Add(player.NameText, "hud", true); Add(player.AccuracyText, "hud");
            if (player.comboCounter is { } combo)
            {
                Add(combo.multiplierRenderer, "hud"); Add(combo.glowRenderer, "hud"); Add(combo.xRenderer, "hud");
                if (combo.tickRenderers is { } ticks) foreach (var sprite in ticks) Add(sprite, "hud", role: "comboTick");
            }
            if (player.spBar is { } sp) Add(sp.starPowerBar, "hud", role: StarPowerMeterRole);
            if (player.cameraShake is { } shake && shake)
            {
                int id = shake.GetInstanceID();
                if (!shakeDefaults.ContainsKey(id)) { shakeDefaults.Add(id, shake.enabled); shakes.Add(shake); }
            }
        }
        foreach (var background in SceneObjects<Il2Cpp.SongBackground>()) Add(background.backgroundImage, "background", modelSurface: true);
        foreach (var background in SceneObjects<Il2Cpp.MenuBackground>()) Add(background.backgroundImage, "menu", modelSurface: true);
        foreach (var menu in SceneObjects<Il2Cpp.BaseMenu>())
        {
            if (menu.textObjects is { } texts) foreach (var text in texts) Add(text, "menu");
            if (menu.backgroundObjects is { } graphics) foreach (var graphic in graphics) Add(graphic, "menu");
        }
        foreach (var text in SceneObjects<TMP_Text>()) Add(text, "text");
        sectionHeaders.Scan(SceneObjects<Il2Cpp.SongSelect>());
        BindSectionRoles(true);
        // These profile-name references are typed game fields, not name/color
        // heuristics. Promote an existing menu/text binding without moving it.
        foreach (var menu in SceneObjects<Il2Cpp.PlayerSelectionMenu>()) Add(menu.playerName, "text", true);
        foreach (var box in SceneObjects<Il2Cpp.PlayerStatsBox>()) Add(box.playerName, "text", true);
        foreach (var row in SceneObjects<Il2Cpp.InGameLeaderboardEntry>()) Add(row.playerNameText, "text", true);
        foreach (var row in SceneObjects<Il2Cpp.SonglistLeaderboardEntry>()) Add(row._playerNameText, "text", true);
        foreach (var editor in SceneObjects<Il2Cpp.ColorProfileEditor>()) Add(editor.profileNameText, "text", true);
        foreach (var neck in SceneObjects<Il2Cpp.BaseNeckController>())
        {
            AddAnimations(neck.FlameAnimators); AddAnimations(neck.LightningAnimators); AddAnimations(neck.LightningAnimators2);
        }
        DiscoverFlameTargetsReadOnly();
        DiscoverLightningTargetsReadOnly();
        DiscoverStarPowerTargets(players, guitarNotes, drumNotes);
        DiscoverSustainTargetsReadOnly();
        if (current is { } command)
            activeStarPower.Scan(command, players, SceneObjects<Il2Cpp.GuitarNoteRenderer>(),
                SceneObjects<Il2Cpp.DrumsNoteRenderer>(), SceneObjects<Il2Cpp.GHLNoteRenderer>());
        if (applied)
        {
            ConfigureEffects();
            ConfigureLayout();
        }
    }

    internal void DiscoverLayoutTargetsReadOnly() => ScanLayoutTargets(SceneObjects<Il2Cpp.BasePlayer>().ToArray());

    private void ScanLayoutTargets(Il2Cpp.BasePlayer[] players)
    {
        hudLayout.Scan(SceneObjects<Il2Cpp.ScoreManager>(), players, SceneObjects<Camera>().Where(camera => camera.isActiveAndEnabled).ToArray(),
            SceneObjects<Il2Cpp.SongProgress>());
        highwayLines.Scan(players);
    }

    private void ConfigureLayout()
    {
        if (current is null) return;
        hudLayout.Apply(current.Allows("hudLayout") ? current.HudLayout : null);
        highwayLines.Apply(current.Allows("highwayLines") ? current.HighwayLines : null);
    }

    private static IEnumerable<T> SceneObjects<T>() where T : UnityEngine.Object
    {
        // The generated generic overload is a stripped stub in this exact game.
        // Use the verified native Type/bool entry point, then wrap its real objects.
        foreach (var item in UnityEngine.Object.FindObjectsOfType(Il2CppInterop.Runtime.Il2CppType.Of<T>(), true))
            if (item is not null && item.TryCast<T>() is { } component && component) yield return component;
    }

    internal void DiscoverLogoTargetsReadOnly()
    {
        try { DiscoverLogo(false); }
        catch { logoRoots.Clear(); logoTargets.Clear(); logoProbeFailed = true; }
    }
    internal void DiscoverSectionHeadersReadOnly()
    {
        sectionHeaders.Scan(SceneObjects<Il2Cpp.SongSelect>());
        BindSectionRoles(false);
    }
    internal void DiscoverFlameTargetsReadOnly() => flameColors.Scan(SceneObjects<Il2Cpp.GuitarNeckController>());
    internal void DiscoverSustainTargetsReadOnly() => sustains.Scan(SceneObjects<Il2Cpp.GuitarNoteRenderer>());
    internal void DiscoverStarPowerTargetsReadOnly() => DiscoverStarPowerTargets(
        SceneObjects<Il2Cpp.BasePlayer>(), SceneObjects<Il2Cpp.GuitarNoteContainer>(), SceneObjects<Il2Cpp.DrumsNoteContainer>());

    private void DiscoverStarPowerTargets(IEnumerable<Il2Cpp.BasePlayer> players,
        IEnumerable<Il2Cpp.GuitarNoteContainer> guitarNotes, IEnumerable<Il2Cpp.DrumsNoteContainer> drumNotes)
    {
        starPowerColors.Scan(SceneObjects<Il2Cpp.SpNeckRenderer>());
        starPowerMeterAvailable = players.Any(player =>
            player.gameObject.activeInHierarchy && player.spBar is { } bar && bar && bar.starPowerBar);
        starPowerNotes.Scan(SceneObjects<Il2Cpp.GuitarNoteRenderer>(), SceneObjects<Il2Cpp.DrumsNoteRenderer>(), guitarNotes, drumNotes);
    }
    internal void DiscoverLightningTargetsReadOnly()
    {
        var necks = SceneObjects<Il2Cpp.BaseNeckController>().Take(16).ToArray();
        lightningColors.Scan(necks);
        sparks.Scan(necks);
    }
    private void BindSectionRoles(bool createMissing)
    {
        if (createMissing) foreach (var target in sectionHeaders.Targets.Values)
            if (!bindings.ContainsKey(target.Text.GetInstanceID())) Add(target.Text, "text");
        foreach (var text in bindings.Values.OfType<TextBinding>())
        {
            sectionHeaders.Targets.TryGetValue(text.Id, out var role);
            text.SetSectionRole(role);
            TrackTextColor(text);
        }
    }
    private void TrackTextColor(TextBinding text)
    {
        if ((text.RequiresColorReconciliation || text.HasFontModel) && colorTexts.Count < MaxReconciledTexts && colorTextIds.Add(text.Id)) colorTexts.Add(text);
    }
    private void DiscoverLogo(bool bind = true)
    {
        logoRoots.Clear(); logoTargets.Clear(); logoProbeFailed = false;
        var roots = new HashSet<int>();
        foreach (var owner in SceneObjects<Il2Cpp.NoteBomber>())
        {
            // CHLogo also contains a crown and Note Bomber artwork. Only the
            // title-screen sprite observed in this supported build belongs here.
            var root = owner.CHLogo;
            if (root is null || !root || !roots.Add(root.GetInstanceID())) continue;
            if (logoRoots.Count >= 8) break;
            logoRoots.Add(root);
            foreach (var component in root.GetComponentsInChildren(Il2CppInterop.Runtime.Il2CppType.Of<SpriteRenderer>(), true).Take(64))
            {
                if (component is null || component.TryCast<SpriteRenderer>() is not { } renderer || !renderer) continue;
                if (!string.Equals(renderer.sprite?.name, MainLogoSpriteName, StringComparison.Ordinal)) continue;
                int id = renderer.GetInstanceID();
                if (bind)
                {
                    if (bindings.TryGetValue(id, out var existing) && existing.Category != "logo") continue;
                    Add(renderer, "logo");
                    if (!bindings.TryGetValue(id, out var added) || added.Category != "logo") continue;
                }
                // Keep diagnostic names valid even after the scene destroys the logo.
                var target = renderer.gameObject;
                logoTargets[id] = (target, LogoObjectName(target));
            }
        }
    }

    private void AddAnimations(Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<NativeAnimator>? items)
    {
        if (items is null) return;
        foreach (var animation in items)
        {
            if (animation is null || !animation) continue;
            int id = animation.GetInstanceID();
            if (animationDefaults.ContainsKey(id)) continue;
            animationDefaults.Add(id, animation.animationSpeed); animations.Add(animation);
            Add(animation.field_Private_SpriteRenderer_0, "effects");
        }
    }
    private void Add(SpriteRenderer? renderer, string kind, bool lane = false, int? laneIndex = null, string? role = null)
    {
        if (renderer is null || !renderer || bindings.Count >= 12000) return;
        int id = renderer.GetInstanceID();
        if (!bindings.ContainsKey(id))
        {
            var binding = new SpriteBinding(renderer, kind, lane, laneIndex, role);
            bindings.Add(id, binding);
            if (lane) recycledSprites.Add(binding);
            if (kind is "fret" or "hud" or "highway") reactionSprites.Add(binding);
            if (applied) Configure(binding);
        }
    }
    private void Add(TMP_Text? text, string kind, bool protectedProfileColor = false)
    {
        if (text is null || !text || bindings.Count >= 12000) return;
        int id = text.GetInstanceID();
        if (bindings.TryGetValue(id, out var existing))
        {
            if (protectedProfileColor && existing is TextBinding known) known.ProtectProfileColor();
            return;
        }
        var binding = new TextBinding(text, kind, protectedProfileColor); bindings.Add(id, binding); if (applied) Configure(binding);
    }
    private void Add(Graphic? graphic, string kind, bool modelSurface = false)
    {
        if (graphic is null || !graphic || bindings.Count >= 12000) return;
        int id = graphic.GetInstanceID();
        if (!bindings.ContainsKey(id)) { var binding = new GraphicBinding(graphic, kind, modelSurface); bindings.Add(id, binding); if (applied) Configure(binding); }
    }

    private void Configure(Binding binding)
    {
        DiagnosticPhase = "configure:" + binding.Category + ":" + binding.GetType().Name;
        if (current is null) return;
        bool allowColor = current.Allows(binding.Category + ".color");
        binding.SetPermissions(allowColor, current.Allows(binding.Category + ".geometry"),
            current.Allows(binding.Category + ".visibility"), current.Allows(binding.Category + ".asset"));
        if (binding.Category == "effects") { binding.ApplyEffect(current.ReduceMotion ? 0 : current.Effects.Particles); return; }
        if (binding is TextBinding text)
        {
            string colorCategory = VisualModel.TextColorCategory(binding.Category, current.Elements);
            var colorStyle = VisualModel.TextColorStyle(binding.Category, current.Elements);
            current.Elements.TryGetValue("section", out var sectionStyle);
            text.ConfigureColor(colorStyle, colorCategory, current.Allows(colorCategory + ".color"), sectionStyle, current.Allows("section.color"));
            text.ConfigureFontModels(Model("visualModels.text"), Model("visualModels.section"));
            TrackTextColor(text);
        }
        current.Elements.TryGetValue(binding.Category, out var style);
        if (binding is SpriteBinding { IsStarPowerMeter: true } meter && current.NormalMeterColor is { } meterColor)
        {
            meter.EnableMeterElectricityTint();
            binding.SetPermissions(true, style is not null && current.Allows("hud.geometry"),
                style is not null && current.Allows("hud.visibility"), false);
            var meterStyle = style ?? DefaultMeterStyle;
            style = meterStyle with
            {
                Color = meterColor, ColorMode = "custom",
                Opacity = allowColor ? meterStyle.Opacity : 1,
                ContentOpacity = allowColor ? meterStyle.ContentOpacity : 1
            };
        }
        if (style is null) return;
        // Fret RGB ownership remains governed by the existing stable-surface lease.
        // Original mode does not acquire that lease or paint a palette.
        if (binding.Category == "fret" && style.ColorMode == "original")
            binding.SetPermissions(false, current.Allows("fret.geometry"), current.Allows("fret.visibility"), current.Allows("fret.asset"));
        Texture2D? texture = style.AssetId is { } id && textures.TryGetValue(id, out var found) ? found : null;
        Sprite? sprite = style.AssetId is { } selected && sprites.TryGetValue(selected, out var image) ? image : null;
        ApplyModel(binding, ref style, ref texture, ref sprite);
        binding.Apply(style, texture, sprite);
        if (colorImageIds.Count < MaxReconciledImages)
        {
            if (binding is SpriteBinding colorImage && colorImage.RequiresStaticColorReconciliation && colorImageIds.Add(colorImage.Id)) colorSprites.Add(colorImage);
            if (binding is GraphicBinding graphic && graphic.RequiresColorReconciliation && colorImageIds.Add(graphic.Id)) colorGraphics.Add(graphic);
        }
    }
    private void ConfigureEffects()
    {
        if (current is null) return;
        flameColors.Configure(current);
        lightningColors.Configure(current);
        starPowerColors.Configure(current);
        starPowerNotes.Configure(current);
        sparks.Configure(current);
        sustains.Configure(current);
        ConfigureModels();
        if (current.Allows("effects.shake"))
            foreach (var shake in shakes)
                if (shake)
                {
                    int id = shake.GetInstanceID();
                    bool value = !current.ReduceMotion && current.Effects.Shake > 0 && shakeDefaults[id];
                    if (shake.enabled != value) { shake.enabled = value; shakeWrites[id] = value; }
                }
        bool legacySpeed = current.Allows("effects.speed");
        foreach (var animation in animations)
        {
            if (!animation) continue;
            int id = animation.GetInstanceID();
            if (flameColors.HasMotion(id))
            {
                // The custom flame owns both timers. Relinquish any previous
                // particle-rate write before it acquires the original interval.
                if (animationWrites.Remove(id, out float written) && animation.animationSpeed == written)
                    animation.animationSpeed = animationDefaults[id];
                continue;
            }
            if (!legacySpeed) continue;
            float value = animationDefaults[id] * Math.Clamp(current.Effects.Particles, .1f, 3);
            if (animation.animationSpeed != value) { animation.animationSpeed = value; animationWrites[id] = value; }
        }
        flameColors.ConfigureTiming();
    }

    internal void Update()
    {
        if (!applied || current is null) return;
        activeStarPower.ReleaseFrame();
        hudLayout.ReleaseColorFrame();
        flameColors.UpdateMotion();
        lightningColors.UpdateSize();
        sparks.Update();
        sustains.Update();
        UpdateModels();
        starPowerColors.Update();
        starPowerNotes.Update();
        // Cached text colors are reconciled together, never staggered across frames:
        // a native color update must not alternate with a delayed custom repaint.
        // Geometry and discovery stay outside this loop; setters run only on change.
        long colorStarted = Stopwatch.GetTimestamp();
        foreach (var text in colorTexts) text.RefreshColor();
        foreach (var sprite in colorSprites) sprite.RefreshStaticColor();
        foreach (var graphic in colorGraphics) graphic.RefreshColor();
        colorUpdateMs = (Stopwatch.GetTimestamp() - colorStarted) * 1000d / Stopwatch.Frequency;
        // Pooled notes can be recolored by the game on spawn. Refresh a bounded
        // slice, leaving static HUD/menu/layout writes outside the frame loop.
        long started = Stopwatch.GetTimestamp();
        int limit = Math.Min(recycledSprites.Count, 256);
        for (int index = 0; index < limit; index++)
        {
            if (recycledCursor >= recycledSprites.Count) recycledCursor = 0;
            recycledSprites[recycledCursor++].Refresh();
            if ((index & 31) == 31 && (Stopwatch.GetTimestamp() - started) * 1000d / Stopwatch.Frequency >= .8) break;
        }
        if (reaction is not null)
        {
            float duration = VisualModel.PaceAnimationTime(reaction.DurationMs, current.CustomAnimationSpeed);
            float progress = (Environment.TickCount64 - reactionStarted) / duration;
            if (progress >= 1)
            {
                foreach (var binding in reactionSprites) binding.EndReaction();
                reaction = null;
            }
            else
            {
                var frame = VisualModel.SampleReaction(reaction.Effect, progress, reaction.Intensity, current.AnimationSize("reaction"));
                foreach (var binding in reactionSprites) binding.ApplyReaction(reaction, frame);
            }
        }
        hudLayout.Refresh();
        activeStarPower.Update();
        highwayLines.Refresh();
    }

    internal void Restore(bool clearAssets = true)
    {
        applied = false;
        reaction = null;
        activeStarPower.Restore();
        hudLayout.Restore();
        highwayLines.Restore();
        foreach (var binding in bindings.Values) { try { binding.Restore(); } catch { } }
        flameColors.Restore();
        lightningColors.Restore();
        starPowerColors.Restore();
        starPowerNotes.Restore();
        starPowerMeterAvailable = false;
        sparks.Restore();
        sustains.Restore();
        RestoreModels();
        foreach (var shake in shakes) { try { if (shake && shakeWrites.TryGetValue(shake.GetInstanceID(), out bool value) && shake.enabled == value) shake.enabled = shakeDefaults[shake.GetInstanceID()]; } catch { } }
        foreach (var animation in animations) { try { if (animation && animationWrites.TryGetValue(animation.GetInstanceID(), out float value) && animation.animationSpeed == value) animation.animationSpeed = animationDefaults[animation.GetInstanceID()]; } catch { } }
        bindings.Clear(); shakes.Clear(); shakeDefaults.Clear(); animations.Clear(); animationDefaults.Clear();
        shakeWrites.Clear(); animationWrites.Clear();
        recycledSprites.Clear(); reactionSprites.Clear(); recycledCursor = 0;
        colorTexts.Clear(); colorTextIds.Clear();
        colorSprites.Clear(); colorGraphics.Clear(); colorImageIds.Clear(); colorUpdateMs = 0;
        logoRoots.Clear(); logoTargets.Clear();
        sectionHeaders.Clear();
        if (clearAssets)
        {
            foreach (var sprite in sprites.Values) if (sprite) UnityEngine.Object.Destroy(sprite);
            foreach (var texture in textures.Values) if (texture) UnityEngine.Object.Destroy(texture);
            sprites.Clear(); textures.Clear();
        }
    }

    private string[] BuildCapabilities()
    {
        var result = new List<string>();
        foreach (string kind in VisualModel.Categories)
        {
            if (kind == "section")
            {
                if (sectionHeaders.Targets.Values.Any(target => target.IsHeader))
                    result.AddRange(new[] { "elements.section.color", "elements.section.colorMode" });
                continue;
            }
            if (kind == "logo" && logoTargets.Count == 0) continue;
            foreach (string property in new[] { "visible", "scale", "rotation" }) result.Add($"elements.{kind}.{property}");
            if (VisualModel.OwnsSpriteColor(kind) && kind != "fret")
                foreach (string property in new[] { "opacity", "contentOpacity" }) result.Add($"elements.{kind}.{property}");
            if (kind is not ("note" or "fret" or "drum"))
                foreach (string property in new[] { "color", "colorMode" }) result.Add($"elements.{kind}.{property}");
            if (kind is "menu" or "background" or "highway") result.Add($"elements.{kind}.assetId");
            if (kind is "hud" or "text")
                foreach (string property in new[] { "x", "y", "width", "height", "fontSize" }) result.Add($"elements.{kind}.{property}");
        }
        if (recycledSprites.Any(binding => binding.Category == "fret" && binding.MatchedLane)) result.Add("elements.fret.laneColors");
        result.AddRange(new[] { "effects.particles", "effects.shake", "accessibility.reduceMotion", "animationSpeed" });
        result.AddRange(new[] {
            "animationTuning.flame.speed", "animationTuning.flame.intensity",
            "animationTuning.spark.speed", "animationTuning.spark.intensity",
            "animationTuning.sustain.speed", "animationTuning.sustain.intensity"
        });
        result.AddRange(VisualModel.AnimationSizeGroups.Select(group => "animationSizes." + group));
        result.AddRange(VisualModel.ActiveStarPowerColorGroups.Select(group => "starPowerActiveColors." + group));
        flameColors.AddCapabilities(result);
        lightningColors.AddCapabilities(result);
        starPowerColors.AddCapabilities(result);
        starPowerNotes.AddCapabilities(result);
        if (starPowerMeterAvailable) result.Add("starPowerMeterColor");
        hudLayout.AddCapabilities(result);
        highwayLines.AddCapabilities(result);
        sparks.AddCapabilities(result);
        sustains.AddCapabilities(result);
        AddModelCapabilities(result);
        result.AddRange(new[] { "events.combo", "events.miss", "events.starPower" });
        return result.Where(key => current?.AllowsCapability(key) != false).ToArray();
    }
    public void Dispose()
    {
        Restore();
        sustains.Dispose();
        modelArt.Dispose();
    }

    internal void Trigger(string name)
    {
        if (!applied || current is null || !current.Allows("reactions") || current.ReduceMotion || current.Reactions is null
            || !current.Reactions.TryGetValue(name, out var configured) || !configured.Enabled || configured.Effect == "none") return;
        foreach (var binding in reactionSprites) binding.EndReaction();
        reaction = configured; reactionStarted = Environment.TickCount64;
    }

    private abstract class Binding
    {
        internal string Category { get; }
        internal abstract bool Alive { get; }
        internal virtual bool MatchedLane => false;
        internal virtual bool CanStyleModel => false;
        protected bool AllowColor, AllowGeometry, AllowVisibility, AllowAsset;
        protected Binding(string category) { Category = category; }
        internal void SetPermissions(bool color, bool geometry, bool visibility, bool asset)
        { AllowColor = color; AllowGeometry = geometry; AllowVisibility = visibility; AllowAsset = asset; }
        internal abstract void Apply(ElementStyle style, Texture2D? texture, Sprite? sprite);
        internal virtual void ApplyEffect(float intensity) { }
        internal abstract void Restore();
        protected static Color ReadColor(string value, float opacity)
        {
            uint bits = uint.Parse(value.AsSpan(1, 6), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            float alpha = value.Length == 9 ? byte.Parse(value.AsSpan(7, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture) / 255f : 1;
            return new Color((bits >> 16 & 255) / 255f, (bits >> 8 & 255) / 255f, (bits & 255) / 255f, alpha * opacity);
        }
    }
    private sealed class SpriteBinding : Binding
    {
        private const string MeterElectricity = "_uElectricityColor";
        private readonly SpriteRenderer renderer;
        private readonly Transform transform;
        private readonly GameObject gameObject;
        private Color originalColor;
        private bool originalEnabled;
        private Vector3 originalScale, originalAngles;
        private readonly Sprite originalSprite;
        private readonly bool palette;
        private readonly bool ownsColor;
        private readonly int? fixedLane;
        private readonly string? modelRole;
        private SpriteModelLease? modelLease;
        private ModelArtwork? modelArt;
        private string modelDesign = "";
        private HashSet<int>? modelSourceIds;
        private Color? lastApplied;
        private Vector3? lastScale, lastAngles;
        private bool? lastEnabled;
        private Sprite? lastSprite;
        private ElementStyle? style;
        private Color selectedColor;
        private Color[] colors = Array.Empty<Color>();
        private Color reactionBaseColor;
        private Vector3 reactionBaseScale, reactionBaseAngles;
        private Color? reactionColorWrite;
        private Vector3? reactionScaleWrite, reactionRollWrite;
        private bool reactionColorReleased, reactionScaleReleased, reactionRollReleased;
        private bool dead;
        private readonly FretColorLease? fretLease;
        private readonly TextColorBaseline? nonLaneColorBaseline;
        private bool tintElectricity, meterMaterialChecked;
        private Material? meterMaterial;
        private Color meterElectricityBefore, meterElectricityWritten;
        internal int Id { get; }
        internal bool ColorActive { get; private set; }
        internal bool ColorMatches { get; private set; }
        internal bool ColorFailed { get; private set; }
        internal long ColorWrites { get; private set; }
        internal bool RequiresStaticColorReconciliation => !palette && Category is ("hud" or "highway" or "logo")
            && AllowColor && style is not null && (style.ColorMode == "custom" || style.Opacity * style.ContentOpacity != 1);
        private int lane = -1;
        private static readonly Color[] LanePalette = { new(0, 1, 0), new(1, 0, 0), new(1, 1, 0), new(0, 0, 1), new(1, .5f, 0), new(.65f, .1f, 1) };
        internal SpriteBinding(SpriteRenderer value, string category, bool usePalette, int? laneIndex, string? role) : base(category)
        {
            renderer = value; originalColor = value.color; originalEnabled = value.enabled;
            Id = value.GetInstanceID();
            transform = value.transform; gameObject = value.gameObject;
            originalScale = transform.localScale; originalAngles = transform.localEulerAngles; originalSprite = value.sprite;
            palette = usePalette; fixedLane = laneIndex;
            modelRole = role;
            ownsColor = VisualModel.OwnsSpriteColor(category)
                && (category != "fret" || (VisualModel.OwnsFretRoleColor(role) && laneIndex is not null));
            if (category == "fret") fretLease = new FretColorLease(ownsColor);
            if (!usePalette) nonLaneColorBaseline = new TextColorBaseline(originalColor.r, originalColor.g, originalColor.b, originalColor.a);
        }
        internal override bool Alive => !dead && renderer is not null && renderer;
        internal bool IsStarPowerMeter => modelRole == StarPowerMeterRole;
        internal void EnableMeterElectricityTint() => tintElectricity = true;
        internal object MeterSnapshot => new
        {
            active = ColorActive,
            color = Alive ? ColorUtility.ToHtmlStringRGB(renderer.color) : null,
            electricity = meterMaterial is { } material && material ? ColorUtility.ToHtmlStringRGB(material.GetColor(MeterElectricity)) : null,
            matches = ColorMatches
        };
        internal override bool CanStyleModel => Category is "note" or "drum" or "highway" or "logo"
            || (Category == "fret" && modelRole == "Base") || (Category == "hud" && modelRole == "comboTick");
        internal void ConfigureModel(string design, ModelArtwork artwork, HashSet<int>? validSources)
        {
            modelArt = artwork; modelDesign = design; modelSourceIds = validSources;
            modelLease ??= new SpriteModelLease(renderer);
        }
        internal override bool MatchedLane => ownsColor && palette && lane >= 0 && (Category != "fret" || fretLease?.Stable == true);
        internal override void Apply(ElementStyle style, Texture2D? texture, Sprite? sprite)
        {
            this.style = style;
            colors = style.LaneColors.Select(value => ReadColor(value, 1)).ToArray();
            selectedColor = ReadColor(style.Color, 1);
            Refresh();
            if (AllowAsset && sprite is not null && Category == "highway" && renderer.sprite != sprite) { renderer.sprite = sprite; lastSprite = sprite; }
        }
        internal void Refresh()
        {
            if (dead) return;
            try
            {
                if (!renderer || !gameObject) { dead = true; return; }
                if (modelLease is not null && modelArt is not null && gameObject.activeInHierarchy)
                    modelLease.Update(modelDesign, modelArt, modelSourceIds);
                if (style is null || reactionScaleWrite is not null || reactionRollWrite is not null
                    || (!AllowColor && !AllowGeometry && !AllowVisibility)) return;
                RefreshCore();
            }
            catch
            {
                modelLease?.Restore();
                dead = true;
            }
        }
        internal void RefreshStaticColor()
        {
            ColorActive = false;
            // This path never runs on notes, drums, frets or their animated masks.
            if (ColorFailed || !RequiresStaticColorReconciliation || reactionColorWrite is not null) return;
            try
            {
                if (!Alive || !gameObject.activeInHierarchy || !renderer.enabled) return;
                ColorActive = true;
                Color source = renderer.color;
                nonLaneColorBaseline!.Observe(source.r, source.g, source.b, source.a);
                originalColor = new Color(nonLaneColorBaseline.R, nonLaneColorBaseline.G, nonLaneColorBaseline.B, nonLaneColorBaseline.A);
                Color desired = style!.ColorMode == "original" ? originalColor : selectedColor;
                desired.a *= (style.ColorMode == "original" ? 1 : originalColor.a) * style.Opacity * style.ContentOpacity;
                if (source != desired) { renderer.color = desired; lastApplied = desired; ColorWrites++; }
                nonLaneColorBaseline.Expect(desired.r, desired.g, desired.b, desired.a);
                ColorMatches = (source == desired ? source : renderer.color) == desired;
                if (tintElectricity && !meterMaterialChecked) TintMeterElectricity();
            }
            catch { ColorFailed = true; }
        }
        private void TintMeterElectricity()
        {
            // SPBar.Start creates this instance and sets its electricity RGB.
            // Its gameplay update continues to own all charge and activation uniforms.
            var material = renderer.material;
            if (material && material.HasProperty(MeterElectricity))
            {
                meterElectricityBefore = material.GetColor(MeterElectricity);
                var tint = new Color(selectedColor.r, selectedColor.g, selectedColor.b, meterElectricityBefore.a);
                material.SetColor(MeterElectricity, tint);
                meterElectricityWritten = material.GetColor(MeterElectricity);
                meterMaterial = material;
            }
            meterMaterialChecked = true;
        }
        private void RestoreMeterElectricity()
        {
            if (meterMaterial is not { } material || !material) return;
            var current = material.GetColor(MeterElectricity);
            if (VisualModel.SameRgb(current.r, current.g, current.b, meterElectricityWritten.r, meterElectricityWritten.g, meterElectricityWritten.b))
                material.SetColor(MeterElectricity,
                    new Color(meterElectricityBefore.r, meterElectricityBefore.g, meterElectricityBefore.b, current.a));
        }
        private void RefreshCore()
        {
            if (!gameObject.activeInHierarchy) return;
            if (AllowColor && ownsColor && fretLease?.Released != true)
            {
                Color source = renderer.color;
                // Only stable, owned colors can be refreshed. Native note/drum
                // animation colors never enter this block, even at Apply time.
                if (Category != "fret" || AcquireFretRgb(source))
                {
                    if (Category != "fret" && (lastApplied is null || source != lastApplied.Value))
                    {
                        if (nonLaneColorBaseline is { } baseline)
                        {
                            baseline.Observe(source.r, source.g, source.b, source.a);
                            originalColor = new Color(baseline.R, baseline.G, baseline.B, baseline.A);
                        }
                        else originalColor = source;
                        if (palette) lane = fixedLane ?? Lane(source);
                    }
                    Color color;
                    if (palette)
                    {
                        color = lane >= 0 && lane < colors.Length ? colors[lane] : new Color(originalColor.r, originalColor.g, originalColor.b, 1);
                        color.a = Category == "fret" ? source.a : color.a * originalColor.a * style!.Opacity * style.ContentOpacity;
                    }
                    else
                    {
                        color = style!.ColorMode == "original" ? originalColor : selectedColor;
                        color.a *= (style.ColorMode == "original" ? 1 : originalColor.a) * style.Opacity * style.ContentOpacity;
                    }
                    if (source != color) { renderer.color = color; lastApplied = color; }
                    if (Category == "fret") fretLease!.Expect(color.r, color.g, color.b);
                    else nonLaneColorBaseline?.Expect(color.r, color.g, color.b, color.a);
                }
            }
            // A visible style leaves the game's spawn/animation visibility alone.
            // In particular a renderer disabled in an inactive pool is not forced off forever.
            if (AllowVisibility && !style!.Visible && renderer.enabled) { originalEnabled = true; renderer.enabled = false; lastEnabled = false; }
            if (!AllowGeometry) return;
            var sourceScale = transform.localScale;
            if (lastScale is null || sourceScale != lastScale.Value) originalScale = sourceScale;
            Vector3 scale = originalScale * style!.Scale;
            if (sourceScale != scale) { transform.localScale = scale; lastScale = scale; }
            var sourceAngles = transform.localEulerAngles;
            if (lastAngles is null || sourceAngles != lastAngles.Value) originalAngles = sourceAngles;
            Vector3 rotation = originalAngles + new Vector3(0, 0, style.Rotation);
            if (sourceAngles != rotation) { transform.localEulerAngles = rotation; lastAngles = transform.localEulerAngles; }
        }
        internal override void ApplyEffect(float intensity)
        {
            if (AllowVisibility && intensity <= 0 && renderer.enabled) { originalEnabled = true; renderer.enabled = false; lastEnabled = false; }
            if (!AllowColor) return;
            Color color = originalColor;
            color.a *= Math.Clamp(intensity, 0, 1);
            if (renderer.color != color) { renderer.color = color; lastApplied = color; }
        }
        internal override void Restore()
        {
            modelLease?.Restore();
            RestoreMeterElectricity();
            if (!Alive) return;
            EndReaction();
            if (lastApplied is { } ownColor)
            {
                Color source = renderer.color;
                if (Category == "fret")
                {
                    if (VisualModel.SameRgb(source.r, source.g, source.b, ownColor.r, ownColor.g, ownColor.b))
                    { var restored = originalColor; restored.a = source.a; renderer.color = restored; }
                }
                else if (Category is ("hud" or "highway" or "logo") && nonLaneColorBaseline is { } baseline)
                {
                    var parts = baseline.Restore(source.r, source.g, source.b, source.a);
                    var restored = new Color(parts.R, parts.G, parts.B, parts.A);
                    if (source != restored) renderer.color = restored;
                }
                else if (source == ownColor) renderer.color = originalColor;
            }
            if (lastEnabled is { } ownEnabled && renderer.enabled == ownEnabled) renderer.enabled = originalEnabled;
            if (lastSprite is not null && renderer.sprite == lastSprite) renderer.sprite = originalSprite;
            if (lastScale is { } ownScale && transform.localScale == ownScale) transform.localScale = originalScale;
            if (lastAngles is { } ownAngles && transform.localEulerAngles == ownAngles) transform.localEulerAngles = originalAngles;
        }
        internal void ApplyReaction(ReactionStyle style, ReactionFrame frame)
        {
            if (dead || !VisualModel.IsReactionTarget(style.Effect, Category)) return;
            try
            {
                if (!renderer || !gameObject.activeInHierarchy || !renderer.enabled) { EndReaction(); return; }
                if (frame.Scale != 1 || reactionScaleWrite is not null) AnimateScale(frame.Scale);
                if (frame.RollDegrees != 0 || reactionRollWrite is not null) AnimateRoll(frame.RollDegrees);
                if (frame.Tint > 0 || reactionColorWrite is not null) AnimateFlash(style.Color, frame.Tint);
            }
            catch { EndReaction(); dead = true; }
        }

        private void AnimateScale(float factor)
        {
            if (reactionScaleReleased) return;
            Vector3 source = transform.localScale;
            if (reactionScaleWrite is { } owned)
            {
                if (source != owned)
                {
                    reactionScaleWrite = null;
                    reactionScaleReleased = true;
                    return;
                }
            }
            else reactionBaseScale = source;
            Vector3 next = reactionBaseScale * factor;
            if (source == next) return;
            transform.localScale = next;
            reactionScaleWrite = next;
        }

        private void AnimateRoll(float degrees)
        {
            if (reactionRollReleased) return;
            Vector3 source = transform.localEulerAngles;
            if (reactionRollWrite is { } owned)
            {
                if (source != owned)
                {
                    reactionRollWrite = null;
                    reactionRollReleased = true;
                    return;
                }
            }
            else reactionBaseAngles = source;
            Vector3 next = reactionBaseAngles + new Vector3(0, 0, degrees);
            if (source == next) return;
            transform.localEulerAngles = next;
            // Unity normalizes rotations on assignment. Store its actual value.
            reactionRollWrite = transform.localEulerAngles;
        }

        private void AnimateFlash(string color, float weight)
        {
            if (reactionColorReleased) return;
            Color source = renderer.color;
            if (reactionColorWrite is { } owned)
            {
                if (!VisualModel.SameRgb(source.r, source.g, source.b, owned.r, owned.g, owned.b))
                {
                    reactionColorWrite = null;
                    reactionColorReleased = true;
                    return;
                }
            }
            else reactionBaseColor = source;
            Color next = Color.Lerp(reactionBaseColor, ReadColor(color, 1), weight);
            next.a = source.a;
            if (source == next) return;
            renderer.color = next;
            reactionColorWrite = next;
        }

        internal void EndReaction()
        {
            try
            {
                if (reactionColorWrite is { } painted && renderer)
                {
                    Color source = renderer.color;
                    if (VisualModel.SameRgb(source.r, source.g, source.b, painted.r, painted.g, painted.b))
                        renderer.color = new Color(reactionBaseColor.r, reactionBaseColor.g, reactionBaseColor.b, source.a);
                }
                if (reactionScaleWrite is { } scaled && transform && transform.localScale == scaled) transform.localScale = reactionBaseScale;
                if (reactionRollWrite is { } turned && transform && transform.localEulerAngles == turned) transform.localEulerAngles = reactionBaseAngles;
            }
            catch { dead = true; }
            finally
            {
                reactionScaleWrite = reactionRollWrite = null;
                reactionColorWrite = null;
                reactionScaleReleased = reactionRollReleased = reactionColorReleased = false;
            }
        }
        private bool AcquireFretRgb(Color source)
        {
            if (fretLease is null || !fretLease.Observe(source.r, source.g, source.b))
            { originalColor = source; lastApplied = null; lane = -1; return false; }
            if (lane < 0) { originalColor = source; lane = fixedLane ?? -1; }
            return true;
        }
        private static int Lane(Color color)
        {
            float largest = Math.Max(color.r, Math.Max(color.g, color.b));
            float smallest = Math.Min(color.r, Math.Min(color.g, color.b));
            if (largest <= .05f || largest - smallest < .15f) return -1;
            int found = 0; float distance = float.MaxValue;
            for (int index = 0; index < LanePalette.Length; index++)
            {
                var c = LanePalette[index];
                float r = color.r / largest - c.r, g = color.g / largest - c.g, b = color.b / largest - c.b;
                float next = r * r + g * g + b * b;
                if (next < distance) { distance = next; found = index; }
            }
            return found;
        }
    }
    private sealed class GraphicBinding : Binding
    {
        private readonly Graphic graphic;
        private readonly GameObject gameObject;
        private Color color;
        private readonly TextColorBaseline colorBaseline;
        private readonly bool visible;
        private readonly Vector3 scale, angles;
        private readonly Texture? texture;
        private readonly Sprite? sprite;
        private Color? ownColor;
        private bool? ownVisible;
        private Vector3? ownScale, ownAngles;
        private Texture? ownTexture;
        private Sprite? ownSprite;
        private ElementStyle? style;
        private Color selectedColor;
        internal int Id { get; }
        internal bool ColorActive { get; private set; }
        internal bool ColorMatches { get; private set; }
        internal bool ColorFailed { get; private set; }
        internal long ColorWrites { get; private set; }
        internal bool RequiresColorReconciliation => AllowColor && style is not null
            && (style.ColorMode == "custom" || style.Opacity * style.ContentOpacity != 1);
        internal override bool CanStyleModel { get; }
        internal GraphicBinding(Graphic value, string category, bool modelSurface) : base(category)
        {
            graphic = value; color = value.color; visible = value.enabled;
            gameObject = value.gameObject; Id = value.GetInstanceID();
            colorBaseline = new TextColorBaseline(color.r, color.g, color.b, color.a);
            scale = value.transform.localScale; angles = value.transform.localEulerAngles;
            texture = value.TryCast<RawImage>()?.texture; sprite = value.TryCast<Image>()?.sprite;
            CanStyleModel = modelSurface && (value.TryCast<RawImage>() is not null || value.TryCast<Image>() is not null);
        }
        internal override bool Alive => graphic is not null && graphic;
        internal override void Apply(ElementStyle style, Texture2D? selectedTexture, Sprite? selectedSprite)
        {
            this.style = style; selectedColor = ReadColor(style.Color, 1); RefreshColor();
            if (AllowVisibility && !style.Visible && graphic.enabled) { graphic.enabled = false; ownVisible = false; }
            if (AllowGeometry)
            {
            if (graphic.transform.localScale != scale * style.Scale) { graphic.transform.localScale = scale * style.Scale; ownScale = graphic.transform.localScale; }
            Vector3 rotation = angles + new Vector3(0, 0, style.Rotation);
            if (graphic.transform.localEulerAngles != rotation) { graphic.transform.localEulerAngles = rotation; ownAngles = graphic.transform.localEulerAngles; }
            }
            if (AllowAsset && selectedTexture is not null && graphic.TryCast<RawImage>() is { } raw && raw.texture != selectedTexture) { raw.texture = selectedTexture; ownTexture = selectedTexture; }
            if (AllowAsset && selectedSprite is not null && graphic.TryCast<Image>() is { } image && image.sprite != selectedSprite) { image.sprite = selectedSprite; ownSprite = selectedSprite; }
        }
        internal void RefreshColor()
        {
            ColorActive = false;
            if (ColorFailed || !RequiresColorReconciliation) return;
            try
            {
                if (!Alive || !gameObject.activeInHierarchy || !graphic.enabled) return;
                ColorActive = true;
                Color source = graphic.color;
                colorBaseline.Observe(source.r, source.g, source.b, source.a);
                color = new Color(colorBaseline.R, colorBaseline.G, colorBaseline.B, colorBaseline.A);
                Color desired = style!.ColorMode == "original" ? color : selectedColor;
                desired.a *= (style.ColorMode == "original" ? 1 : color.a) * style.Opacity * style.ContentOpacity;
                if (source != desired) { graphic.color = desired; ownColor = desired; ColorWrites++; }
                colorBaseline.Expect(desired.r, desired.g, desired.b, desired.a);
                ColorMatches = (source == desired ? source : graphic.color) == desired;
            }
            catch { ColorFailed = true; }
        }
        internal override void Restore()
        {
            if (!Alive) return;
            if (ownColor is not null)
            {
                Color source = graphic.color;
                var parts = colorBaseline.Restore(source.r, source.g, source.b, source.a);
                var restored = new Color(parts.R, parts.G, parts.B, parts.A);
                if (source != restored) graphic.color = restored;
            }
            if (ownVisible is { } hidden && graphic.enabled == hidden) graphic.enabled = visible;
            if (ownScale is { } scaled && graphic.transform.localScale == scaled) graphic.transform.localScale = scale;
            if (ownAngles is { } turned && graphic.transform.localEulerAngles == turned) graphic.transform.localEulerAngles = angles;
            if (ownTexture is not null && graphic.TryCast<RawImage>() is { } raw && raw.texture == ownTexture) raw.texture = texture;
            if (ownSprite is not null && graphic.TryCast<Image>() is { } image && image.sprite == ownSprite) image.sprite = sprite;
        }
    }
    private sealed class TextBinding : Binding
    {
        private readonly TMP_Text text;
        private readonly GameObject gameObject;
        private Color color;
        private readonly TextColorBaseline colorBaseline;
        private readonly bool visible;
        private readonly float fontSize;
        private readonly Vector3 scale, angles, position;
        private readonly Vector2 size;
        private Color? ownColor;
        private bool? ownVisible;
        private float? ownFontSize;
        private Vector3? ownScale, ownAngles, ownPosition;
        private Vector2? ownSize;
        private ElementStyle? colorStyle;
        private ElementStyle? requestedColorStyle;
        private ElementStyle? fallbackColorStyle, headerColorStyle;
        private bool fallbackColorAllowed, headerColorAllowed, usingSection;
        private string fallbackColorCategory = "text";
        private SectionHeaderTarget? sectionRole;
        private readonly TextMarkupState markup;
        private readonly Func<TextMarkupSample> readMarkup;
        private Color selectedColor;
        private bool colorAllowed;
        private bool originalOverrideColorTags;
        private bool? ownOverrideColorTags;
        private string defaultFontModel = "original", sectionFontModel = "original";
        private FontStyles? fontModelBase, fontModelWrite;
        internal bool HasFontModel => defaultFontModel != "original" || (sectionFontModel != "original" && sectionRole is not null);
        internal override bool CanStyleModel => true;
        internal int Id { get; }
        internal string ColorCategory { get; private set; }
        internal bool CustomColor => colorStyle?.ColorMode == "custom";
        internal bool RequiresColorReconciliation => (fallbackColorAllowed && fallbackColorStyle is not null
            && (fallbackColorStyle.ColorMode == "custom" || fallbackColorStyle.Opacity * fallbackColorStyle.ContentOpacity != 1))
            || (headerColorAllowed && headerColorStyle?.ColorMode == "custom" && sectionRole is not null) || usingSection;
        internal bool LastActive { get; private set; }
        internal bool BaseColorMatches { get; private set; }
        internal bool LastOverrideColorTags { get; private set; }
        internal bool HasEmbeddedColors => markup.HasEmbeddedColors;
        internal bool OriginalGradient => markup.VertexGradient;
        internal long MarkupUpdates => markup.Updates;
        internal bool ProtectedProfileColor { get; private set; }
        internal bool ProtectedGradientColor => markup.VertexGradient || markup.HasGradientTag;
        internal bool PreserveNativeBaseColor => VisualModel.PreserveTextBaseColor(ProtectedProfileColor, markup.VertexGradient, markup.HasGradientTag);
        internal long ColorWrites { get; private set; }
        internal bool ColorFailed { get; private set; }
        private Color lastObservedColor;
        internal string LastColorHex => $"#{Channel(lastObservedColor.r):x2}{Channel(lastObservedColor.g):x2}{Channel(lastObservedColor.b):x2}";
        private static int Channel(float value) => Math.Clamp((int)Math.Round(value * 255), 0, 255);
        internal TextBinding(TMP_Text value, string category, bool protectedProfileColor) : base(category)
        {
            text = value; color = value.color; visible = value.enabled; fontSize = value.fontSize;
            colorBaseline = new TextColorBaseline(color.r, color.g, color.b, color.a);
            scale = value.transform.localScale; angles = value.transform.localEulerAngles; position = value.transform.localPosition; size = value.rectTransform.sizeDelta;
            Id = value.GetInstanceID(); gameObject = value.gameObject; ColorCategory = category;
            ProtectedProfileColor = protectedProfileColor;
            originalOverrideColorTags = value.overrideColorTags; LastOverrideColorTags = originalOverrideColorTags;
            readMarkup = () => new TextMarkupSample(text.text ?? "", text.richText, text.enableVertexGradient);
            markup = new TextMarkupState(readMarkup());
        }
        internal override bool Alive => text is not null && text;
        internal void SetSectionRole(SectionHeaderTarget? role) { sectionRole = role; }
        internal void ConfigureFontModels(string normal, string section)
        {
            defaultFontModel = normal; sectionFontModel = section;
            RefreshFontModel();
        }
        private void RefreshFontModel()
        {
            if (!HasFontModel && fontModelWrite is null) return;
            if (!Alive || !text.enabled || !gameObject.activeInHierarchy) return;
            var currentStyle = text.fontStyle;
            if (currentStyle != fontModelWrite) fontModelBase = currentStyle;
            string selection = ProtectedProfileColor ? "original"
                : sectionRole?.IsHeader == true && sectionFontModel != "original" ? sectionFontModel : defaultFontModel;
            FontStyles original = fontModelBase ?? currentStyle;
            var desired = selection switch {
                "bold" => (original & ~FontStyles.Italic) | FontStyles.Bold,
                "italic" => (original & ~FontStyles.Bold) | FontStyles.Italic,
                _ => original
            };
            if (currentStyle != desired) text.fontStyle = desired;
            fontModelWrite = selection == "original" || desired == original ? null : desired;
        }
        internal void ConfigureColor(ElementStyle? style, string category, bool allowed, ElementStyle? sectionStyle, bool sectionAllowed)
        {
            fallbackColorStyle = style; fallbackColorCategory = category; fallbackColorAllowed = allowed;
            headerColorStyle = sectionStyle; headerColorAllowed = sectionAllowed;
            SelectColorStyle(HeaderColorActive());
            RefreshColor();
        }
        private bool HeaderColorActive() => headerColorAllowed && headerColorStyle?.ColorMode == "custom" && sectionRole?.IsHeader == true;
        private void SelectColorStyle(bool header)
        {
            usingSection = header;
            requestedColorStyle = VisualModel.SectionColorStyle(fallbackColorStyle, headerColorStyle, header);
            colorAllowed = header ? headerColorAllowed : fallbackColorAllowed;
            ColorCategory = header ? "section" : fallbackColorCategory;
            colorStyle = PreserveNativeBaseColor && requestedColorStyle is not null
                ? requestedColorStyle with { ColorMode = "original" } : requestedColorStyle;
            if (colorStyle is not null) selectedColor = ReadColor(colorStyle.Color, 1);
        }
        internal void ProtectProfileColor()
        {
            if (ProtectedProfileColor) return;
            RestoreColor(); ProtectedProfileColor = true;
            if (colorStyle is not null) colorStyle = colorStyle with { ColorMode = "original" };
        }
        internal void RefreshColor()
        {
            RefreshFontModel();
            LastActive = false;
            if (ColorFailed || !RequiresColorReconciliation) return;
            try
            {
                if (!Alive || !gameObject.activeInHierarchy || !text.enabled) return;
                LastActive = true;
                bool protectedBefore = PreserveNativeBaseColor;
                bool headerNow = HeaderColorActive();
                bool markupChanged = markup.Refresh(text.havePropertiesChanged, readMarkup);
                if (markupChanged || headerNow != usingSection)
                {
                    if (headerNow != usingSection || (!protectedBefore && PreserveNativeBaseColor)) RestoreColor();
                    SelectColorStyle(headerNow);
                }
                if (!colorAllowed || colorStyle is null) { LastActive = false; return; }
                Color source = text.color;
                // Retain the latest game-authored base, including native fades.
                // A previously painted alpha is never multiplied a second time.
                colorBaseline.Observe(source.r, source.g, source.b, source.a);
                color = new Color(colorBaseline.R, colorBaseline.G, colorBaseline.B, colorBaseline.A);
                Color desired = CustomColor ? selectedColor : color;
                desired.a *= (CustomColor ? color.a : 1) * colorStyle!.Opacity * colorStyle.ContentOpacity;
                if (CustomColor)
                {
                    bool sourceOverride = text.overrideColorTags;
                    if (ownOverrideColorTags is null || sourceOverride != ownOverrideColorTags.Value) originalOverrideColorTags = sourceOverride;
                    bool target = VisualModel.TextOverrideColorTags(colorStyle.ColorMode, originalOverrideColorTags);
                    if (sourceOverride != target) { text.overrideColorTags = target; ownOverrideColorTags = target; }
                    LastOverrideColorTags = target;
                }
                else LastOverrideColorTags = text.overrideColorTags;
                // Preserve rich text, per-word colors, gradients and font styling.
                // Only the untagged/default vertex color belongs to this theme.
                if (source != desired) { text.color = desired; ownColor = desired; ColorWrites++; }
                colorBaseline.Expect(desired.r, desired.g, desired.b, desired.a);
                lastObservedColor = source == desired ? source : text.color;
                BaseColorMatches = lastObservedColor == desired;
            }
            catch { ColorFailed = true; }
        }
        internal override void Apply(ElementStyle style, Texture2D? texture, Sprite? sprite)
        {
            if (AllowVisibility && !style.Visible && text.enabled) { text.enabled = false; ownVisible = false; }
            if (!AllowGeometry) return;
            float relativeFontSize = fontSize * (style.FontSize / (Category == "text" ? 34 : 28));
            if (text.fontSize != relativeFontSize) { text.fontSize = relativeFontSize; ownFontSize = relativeFontSize; }
            if (text.transform.localScale != scale * style.Scale) { text.transform.localScale = scale * style.Scale; ownScale = text.transform.localScale; }
            Vector3 rotation = angles + new Vector3(0, 0, style.Rotation);
            if (text.transform.localEulerAngles != rotation) { text.transform.localEulerAngles = rotation; ownAngles = text.transform.localEulerAngles; }
            if (Category is "hud" or "text")
            {
                float baseX = Category == "hud" ? .78f : .15f, baseY = Category == "hud" ? .5f : .05f;
                float baseWidth = Category == "hud" ? .18f : .7f, baseHeight = Category == "hud" ? .28f : .08f;
                var parent = text.rectTransform.parent?.TryCast<RectTransform>();
                float width = parent is not null ? parent.rect.width : Screen.width;
                float height = parent is not null ? parent.rect.height : Screen.height;
                Vector3 next = position + new Vector3((style.X - baseX) * width, -(style.Y - baseY) * height, 0);
                Vector2 nextSize = new(size.x * style.Width / baseWidth, size.y * style.Height / baseHeight);
                if (text.transform.localPosition != next) { text.transform.localPosition = next; ownPosition = next; }
                if (text.rectTransform.sizeDelta != nextSize) { text.rectTransform.sizeDelta = nextSize; ownSize = nextSize; }
            }
        }
        internal override void Restore()
        {
            if (!Alive) return;
            RestoreColor();
            if (fontModelWrite is { } owned && text.fontStyle == owned && fontModelBase is { } original)
                text.fontStyle = original;
            if (ownVisible is { } hidden && text.enabled == hidden) text.enabled = visible;
            if (ownFontSize is { } resized && text.fontSize == resized) text.fontSize = fontSize;
            if (ownScale is { } scaled && text.transform.localScale == scaled) text.transform.localScale = scale;
            if (ownAngles is { } turned && text.transform.localEulerAngles == turned) text.transform.localEulerAngles = angles;
            if (ownPosition is { } moved && text.transform.localPosition == moved) text.transform.localPosition = position;
            if (ownSize is { } rect && text.rectTransform.sizeDelta == rect) text.rectTransform.sizeDelta = size;
        }
        private void RestoreColor()
        {
            if (!Alive) return;
            if (ownColor is not null)
            {
                Color source = text.color;
                var parts = colorBaseline.Restore(source.r, source.g, source.b, source.a);
                var restored = new Color(parts.R, parts.G, parts.B, parts.A);
                if (source != restored) text.color = restored;
            }
            if (ownOverrideColorTags is { } ownOverride && text.overrideColorTags == ownOverride) text.overrideColorTags = originalOverrideColorTags;
            ownColor = null; ownOverrideColorTags = null;
        }
    }
}
