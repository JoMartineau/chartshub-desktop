using System.Buffers.Binary;
using System.Text.Json;
using ChartsHub.CloneHero.Visuals;

static class Program
{
    private static int checks;
    private static void Check(bool condition, string label)
    {
        if (!condition) throw new InvalidOperationException(label);
        checks++;
    }
    private static void Reject(Action action, string label)
    {
        try { action(); }
        catch (InvalidDataException) { checks++; return; }
        throw new InvalidOperationException(label);
    }
    private static bool NearFlame(FlameFrame actual, FlameFrame expected, float tolerance) =>
        Math.Abs(actual.Width - expected.Width) < tolerance
        && Math.Abs(actual.Height - expected.Height) < tolerance
        && Math.Abs(actual.RollDegrees - expected.RollDegrees) < 115 * tolerance
        && Math.Abs(actual.TravelX - expected.TravelX) < tolerance
        && Math.Abs(actual.TravelY - expected.TravelY) < tolerance;
    private static byte[] Command(float scale = 1, string request = "", string action = "apply") => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = request.Length > 0 ? request : Guid.NewGuid().ToString("D"), revision = 7, action,
        theme = new { name = "Contract test", enabled = true, elements = new { note = new { scale, color = "#00d157" } } }
    });
    private static byte[] Diagnostic(params string[] scopes) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 8, action = "apply",
        theme = new { name = "Diagnostic test", enabled = true, elements = new { } },
        diagnostics = new { allowedWrites = scopes }
    });
    private static byte[] FlameCommand(object? flameColors) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 9, action = "apply",
        theme = new { enabled = true, elements = new { }, flameColors }
    });
    private static byte[] AnimationSpeedCommand(object? animationSpeed) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 7, action = "apply",
        theme = new { enabled = true, elements = new { }, animationSpeed }
    });
    private static byte[] TuningCommand(object? animationTuning, string[]? scopes = null) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 9, action = "apply",
        theme = new { enabled = true, elements = new { }, animationSpeed = 66, animationTuning },
        diagnostics = new { allowedWrites = scopes ?? new[] { "animation.speed", "flames.motion", "sparks.motion", "sustain.motion" } }
    });
    private static byte[] SustainCommand(object? sustainAnimation) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 11, action = "apply",
        theme = new { enabled = true, elements = new { }, sustainAnimation,
            flameAnimation = "wave", sparkAnimation = "explosion", lightningColor = "#00ff66", animationSpeed = 70 }
    });
    private static byte[] SustainModelCommand(object? sustainModel) => JsonSerializer.SerializeToUtf8Bytes(new {
        protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 11, action = "apply",
        theme = new { enabled = true, elements = new { }, sustainModel, sustainAnimation = "pulse",
            flameAnimation = "wave", sparkAnimation = "explosion", animationSpeed = 70, lightningColor = "#00ff66" }
    });
    private static byte[] ReactionCommand(string effect, object? lightningColor = null, string flameAnimation = "original", string sparkAnimation = "original")
    {
        var config = new { enabled = true, effect, durationMs = 300, intensity = 1, color = "#ff0000" };
        return JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 9, action = "apply",
            theme = new { enabled = true, elements = new { }, lightningColor, flameAnimation, sparkAnimation,
                events = new { combo = config, miss = config, starPower = config } }
        });
    }

    private static void ReactionContracts()
    {
        foreach (string effect in new[] { "pulse", "bounce", "flash", "shake", "doublePulse", "sway", "zoomOut", "triplePulse", "sweep", "glow", "surge", "drop" })
        {
            var command = VisualModel.Parse(ReactionCommand(effect));
            Check(command.Reactions is { Count: 3 } && command.Reactions.Values.All(reaction => reaction.Effect == effect),
                "Every event must accept the saved animation IDs");
            var neutral = new ReactionFrame(1, 0, 0);
            Check(VisualModel.SampleReaction(effect, 0, 2) == neutral && VisualModel.SampleReaction(effect, 1, 2) == neutral
                && VisualModel.SampleReaction(effect, .5f, 0) == neutral,
                "Temporary motion must start and finish at the normal position and respect zero intensity");
            Check(VisualModel.IsReactionTarget(effect, "hud") && VisualModel.IsReactionTarget(effect, "highway")
                && VisualModel.IsReactionTarget(effect, "fret") == (effect is "pulse" or "bounce" or "shake")
                && !VisualModel.IsReactionTarget(effect, "note") && !VisualModel.IsReactionTarget(effect, "drum"),
                "Legacy reaction targets must stay scoped to cosmetic surfaces");
            Check(Enumerable.Range(0, 101).All(step => VisualModel.SampleReaction(effect, step / 100f, 2)
                is { Scale: >= .74f and <= 1.28f, RollDegrees: >= -8 and <= 8, Tint: >= 0 and <= 1 }),
                "Reactions must remain bounded at maximum intensity");
        }
        Check(VisualModel.SampleReaction("bounce", .11f, 1).Scale < 1
            && VisualModel.SampleReaction("bounce", .31f, 1).Scale > 1.1f
            && VisualModel.SampleReaction("pulse", .11f, 1).Scale > 1,
            "Bounce compresses before springing up while pulse expands on the beat");
        Check(VisualModel.SampleReaction("flash", .1f, 1).Tint > .6f
            && VisualModel.SampleReaction("flash", .6f, 1).Tint < .2f
            && VisualModel.SampleReaction("glow", .45f, 1).Tint > .6f, "Flash decays early while glow holds a softer light");
        Check(VisualModel.SampleReaction("doublePulse", .18f, 1).Scale > 1.1f
            && VisualModel.SampleReaction("doublePulse", .475f, 1).Scale == 1
            && VisualModel.SampleReaction("doublePulse", .67f, 1).Scale > 1.06f, "Double pulse must contract between peaks");
        Check(VisualModel.SampleReaction("sway", .25f, 1).RollDegrees > 0
            && VisualModel.SampleReaction("sway", .75f, 1).RollDegrees < 0, "Sway must turn in both directions");
        Check(VisualModel.SampleReaction("zoomOut", .5f, 2) is { Scale: > .6f and < 1, RollDegrees: 0, Tint: 0 },
            "Zoom out must shrink gradually without touching color or turning the sprite");
        Check(VisualModel.SampleReaction("triplePulse", .12f, 1).Scale > 1.10f
            && VisualModel.SampleReaction("triplePulse", .285f, 1).Scale == 1
            && VisualModel.SampleReaction("triplePulse", .42f, 1).Scale > 1.075f
            && VisualModel.SampleReaction("triplePulse", .75f, 1).Scale > 1.05f, "Triple pulse must have three distinct peaks");
        Check(VisualModel.SampleReaction("sweep", .17f, 1).RollDegrees < -2
            && VisualModel.SampleReaction("sweep", .54f, 1).RollDegrees > 3.9f
            && VisualModel.SampleReaction("glow", .5f, 1) is { Tint: > .65f and < .7f, Scale: 1 }
            && VisualModel.SampleReaction("surge", .43f, 1) is { Scale: > 1.1f, Tint: > .3f }
            && VisualModel.SampleReaction("drop", .26f, 1).Scale > 1.06f
            && VisualModel.SampleReaction("drop", .55f, 1).Scale < .90f, "Reaction shapes have distinct accents");
        Reject(() => VisualModel.Parse(ReactionCommand("unknownMotion")), "Invalid reaction effect accepted");

        var cosmetic = VisualModel.Parse(ReactionCommand("none", "#123abc", "burst"));
        Check(cosmetic.LightningColor == "#123abc" && cosmetic.FlameAnimation == "burst"
            && cosmetic.Unsupported.Contains("lightningColor") && cosmetic.Unsupported.Contains("flameAnimation"),
            "New cosmetic options must reach the provider and report an unsupported scene");
        var originalFlame = new FlameFrame(1, 1);
        foreach (string animation in new[] { "burst", "sway", "doublePulse", "bounce", "swirl", "ripple", "comet", "impact", "fan",
            "arc", "twist", "breath", "wave" })
        {
            var flame = VisualModel.Parse(ReactionCommand("none", null, animation));
            Check(flame.FlameAnimation == animation && flame.AllowsCapability("flameAnimation"),
                "Hit flame animation must reach the adapter independently of reaction effects");
            Check(VisualModel.SampleFlame(animation, 0) == originalFlame && VisualModel.SampleFlame(animation, 1) == originalFlame,
                $"{animation} must start and end at the native transform");
            Check(NearFlame(VisualModel.SampleFlame(animation, .001f), originalFlame, .00015f)
                && NearFlame(VisualModel.SampleFlame(animation, .999f), originalFlame, .00015f),
                $"{animation} must ease into and out of motion");
            Check(Enumerable.Range(0, 101).All(step => VisualModel.SampleFlame(animation, step / 100f)
                is { Width: >= .70f and <= 1.60f, Height: >= .78f and <= 1.57f, RollDegrees: >= -40 and <= 40,
                    TravelX: >= -.36f and <= .36f, TravelY: >= 0 and <= .56f }),
                $"{animation} poses must stay close to the hit line");
        }
        Check(VisualModel.SampleFlame("burst", .12f).Width > 1.27f
            && VisualModel.SampleFlame("burst", .26f) is { Width: < 1.08f, Height: > 1.50f },
            "Burst must open at contact and narrow as the tip rises");
        Check(VisualModel.SampleFlame("sway", .25f) is { RollDegrees: < -20, TravelX: > .20f }
            && VisualModel.SampleFlame("sway", .75f) is { RollDegrees: > 20, TravelX: < -.20f },
            "Sway must shift and lean into both directions");
        Check(VisualModel.SampleFlame("doublePulse", .17f).Width > 1.36f
            && VisualModel.SampleFlame("doublePulse", .47f) == originalFlame
            && VisualModel.SampleFlame("doublePulse", .63f).Width is > 1.24f and < 1.30f,
            "Double pulse must have an early strike and a smaller echo");
        Check(VisualModel.SampleFlame("bounce", .28f).TravelY > .36f
            && VisualModel.SampleFlame("bounce", .70f) is { TravelY: 0, Width: > 1.24f, Height: < .86f }
            && VisualModel.SampleFlame("swirl", .45f) is { RollDegrees: > 38, TravelY: > .18f },
            "Bounce must settle into a squash while swirl lifts into a turn");
        Check(VisualModel.SampleFlame("ripple", .14f) is { Width: > 1.38f, Height: < .90f }
            && VisualModel.SampleFlame("ripple", .54f) is { Width: < .88f, Height: > 1.29f },
            "Ripple must trade horizontal and vertical emphasis");
        Check(VisualModel.SampleFlame("comet", .42f) is { TravelX: < -.30f, TravelY: > .52f, RollDegrees: < -24, Width: < .75f, Height: > 1.48f },
            "Comet must leave a slim angled silhouette as it rises");
        Check(VisualModel.SampleFlame("impact", .11f) is { Width: > 1.5f, Height: < .82f }
            && VisualModel.SampleFlame("impact", .40f) is { Width: < .87f, Height: > 1.38f },
            "Impact must flatten at contact before rebounding vertically");
        Check(VisualModel.SampleFlame("fan", .24f) is { Width: > 1.53f, RollDegrees: < -14 }
            && VisualModel.SampleFlame("fan", .60f).RollDegrees > 12, "Fan must open wide and sweep before folding");
        Check(VisualModel.SampleFlame("arc", .42f) is { TravelX: > .33f, TravelY: > .29f }
            && VisualModel.SampleFlame("twist", .25f) is { Width: < .8f, RollDegrees: > 34 }
            && VisualModel.SampleFlame("twist", .75f).RollDegrees < -34
            && VisualModel.SampleFlame("breath", .47f) is { Width: > 1.33f, Height: > 1.32f }
            && VisualModel.SampleFlame("wave", .16f).TravelX > .26f
            && VisualModel.SampleFlame("wave", .48f).TravelX < -.20f, "Flame choices must create distinct motion");
        Check(Enumerable.Range(0, 21).All(step => VisualModel.SampleFlame("original", step / 20f) == originalFlame),
            "Original flame animation must preserve the native transform throughout the hit");
        var previousFlame = new FlameFrame(1, 2, 20, -.25f, .25f);
        var upcomingFlame = new FlameFrame(2, 1, -20, .25f, .75f);
        Check(VisualModel.BlendFlame(previousFlame, upcomingFlame, 0) == previousFlame
            && VisualModel.BlendFlame(previousFlame, upcomingFlame, 1) == upcomingFlame
            && VisualModel.BlendFlame(previousFlame, upcomingFlame, .5f) == new FlameFrame(1.5f, 1.5f, 0, 0, .5f),
            "Retrigger blending must interpolate every component and visit both endpoint poses");
        Check(NearFlame(VisualModel.BlendFlame(previousFlame, upcomingFlame, .001f), previousFlame, .00015f)
            && NearFlame(VisualModel.BlendFlame(previousFlame, upcomingFlame, .999f), upcomingFlame, .00015f),
            "Retrigger blending must leave the previous pose and reach the new trajectory smoothly");
        Check(VisualModel.Parse(Command()) is { LightningColor: null, FlameAnimation: "original" },
            "Existing native commands must keep original lightning and flame animations");
        Reject(() => VisualModel.Parse(ReactionCommand("none", "#123abc34")), "Alpha in custom lightning color accepted");
        Reject(() => VisualModel.Parse(ReactionCommand("none", null, "unknownMotion")), "Invalid flame motion accepted");
        var lightningOnly = VisualModel.Parse(Diagnostic("lightning.color"));
        Check(lightningOnly.AllowsCapability("lightningColor") && !lightningOnly.AllowsCapability("flameAnimation"),
            "Lightning tint must have an isolated diagnostic scope");
        SparkContracts();
        AnimationSpeedContracts();
        LegacyShapeContracts();
        SustainContracts();
        SustainModelContracts();
        GameVisualModelContracts();
        StarPowerColorContracts();
        AnimationSizeContracts();
        ActiveStarPowerColorContracts();
        AnimationTuningContracts();
    }

    private static void AnimationTuningContracts()
    {
        var defaults = VisualModel.Parse(Command());
        Check(defaults.FlameMotionSpeed == 70 && defaults.SparkMotionSpeed == 70 && defaults.SustainMotionSpeed == 70
            && defaults.FlameMotionIntensity == 1 && defaults.SparkMotionIntensity == 1 && defaults.SustainMotionIntensity == 1,
            "Existing profiles must inherit pace and retain full amplitudes");
        var perEffect = new { flame = new { speed = 35, intensity = 40 }, spark = new { speed = 0, intensity = 0 }, sustain = new { speed = 150 } };
        var command = VisualModel.Parse(TuningCommand(perEffect));
        Check(command.FlameMotionSpeed == 35 && command.SparkMotionSpeed == 66 && command.SustainMotionSpeed == 150
            && command.CustomAnimationSpeed == 66 && command.FlameMotionIntensity == .4f
            && command.SparkMotionIntensity == 0 && command.SustainMotionIntensity == 1,
            "Each visual effect must use independent overrides with a shared fallback and independent reaction timing");
        var scoped = VisualModel.Parse(TuningCommand(perEffect, new[] { "sparks.motion" }));
        Check(scoped.FlameMotionSpeed == 100 && scoped.SparkMotionSpeed == 100 && scoped.SustainMotionSpeed == 100
            && scoped.AllowsCapability("animationTuning.spark.intensity")
            && !scoped.AllowsCapability("animationTuning.spark.speed")
            && !scoped.AllowsCapability("animationTuning.sustain.intensity"),
            "Diagnostic motion scope must not imply permission to change timing or other effects");
        Reject(() => VisualModel.Parse(TuningCommand(null)), "Null tuning accepted");
        Reject(() => VisualModel.Parse(TuningCommand(new { note = new { speed = 67 } })), "Unknown effect group accepted");
        Reject(() => VisualModel.Parse(TuningCommand(new { flame = new { tempo = 67 } })), "Unknown tuning field accepted");
        Reject(() => VisualModel.Parse(TuningCommand(new { spark = new { speed = 34 } })), "Unusable custom rate accepted");
        Reject(() => VisualModel.Parse(TuningCommand(new { sustain = new { speed = 150.5f } })), "Fractional rate accepted");
        Reject(() => VisualModel.Parse(TuningCommand(new { sustain = new { intensity = 101 } })), "Out-of-range amplitude accepted");
    }

    private static void AnimationSpeedContracts()
    {
        static bool Near(float actual, float expected) => Math.Abs(actual - expected) < .00001f;
        var oldProfile = VisualModel.Parse(Command());
        Check(oldProfile.AnimationSpeed == 70 && oldProfile.CustomAnimationSpeed == 70
            && oldProfile.AllowsCapability("animationSpeed") && !oldProfile.Unsupported.Contains("animationSpeed"),
            "Older profiles must pace customized effects at 70% and expose the setting in any scene");
        foreach (int speed in new[] { 35, 70, 100, 150 })
            Check(VisualModel.Parse(AnimationSpeedCommand(speed)).AnimationSpeed == speed, "Integral animation rates in range must be preserved");
        foreach (object? value in new object?[] { 34, 151, 70.5f, "70", true, null })
            Reject(() => VisualModel.Parse(AnimationSpeedCommand(value)), "Invalid animation rate accepted");
        Check(VisualModel.Parse(Diagnostic("sparks.motion")).CustomAnimationSpeed == 100
            && VisualModel.Parse(Diagnostic("animation.speed")).AllowsCapability("animationSpeed"),
            "An effect-only diagnostic must preserve native speed unless animation timing is explicitly allowed");
        Check(Near(VisualModel.PaceAnimationTime(.120f, 70), .1714286f)
            && Near(VisualModel.PaceAnimationTime(.480f, 35), 1.3714286f)
            && Near(VisualModel.PaceAnimationTime(300, 100), 300)
            && Near(VisualModel.PaceAnimationTime(300, 150), 200),
            "Animation speed must pace flames, complete spark cycles and reaction duration with one rate conversion");

        AnimationTimingLease interval = new();
        float slower = interval.Pace(.008f, 70);
        Check(interval.IsOwned && Near(slower, .0114286f) && interval.Pace(slower, 70) == slower,
            "Configuring and refreshing the same timer must not compound rate");
        float slowest = interval.Pace(slower, 35);
        Check(Near(slowest, .0228571f) && Near(interval.Pace(slowest, 100), .008f) && !interval.IsOwned,
            "Changing rates must keep the original interval until reset to native speed");
        _ = interval.Pace(.008f, 70);
        Check(interval.Release(.012f) == .012f && !interval.IsOwned,
            "Restoring a timer must leave a newer game-owned write intact");
        _ = interval.Pace(.008f, 70);
        float changed = interval.Pace(.012f, 70);
        Check(Near(changed, .0171429f) && interval.Release(changed) == .012f,
            "A new game-owned timer must become the new native baseline");
        Check(interval.Pace(0, 70) == 0 && interval.Pace(-.480f, 35) == -.480f && !interval.IsOwned,
            "Uninitialized and endless-loop timers must stay under game control");
    }
    private static void SparkContracts()
    {
        var original = new SparkFrame(1, 1);
        foreach (string animation in new[] { "fountain", "pulse", "fan", "flare", "sweep", "flutter", "ribbon" })
        {
            var command = VisualModel.Parse(ReactionCommand("none", "#123abc", "burst", animation));
            Check(command.SparkAnimation == animation && command.Unsupported.Contains("sparkAnimation")
                && command.LightningColor == "#123abc" && command.FlameAnimation == "burst",
                "Spark animation must reach the adapter separately from hit flames and lightning color");
            Check(VisualModel.SampleSpark(animation, 0) == original && VisualModel.SampleSpark(animation, 1) == original
                && VisualModel.SampleSpark(animation, .25f) == VisualModel.SampleSpark(animation, 1.25f),
                $"{animation} must loop at a neutral boundary");
            Check(Enumerable.Range(0, 101).All(step => VisualModel.SampleSpark(animation, step / 100f)
                is { Width: >= .70f and <= 1.65f, Height: >= .88f and <= 1.70f, RollDegrees: > -30 and < 30 }),
                $"{animation} must stay finite and close to the fret");
            Check(new[] { .001f, .999f }.All(phase => VisualModel.SampleSpark(animation, phase)
                is { Width: > .9999f and < 1.0001f, Height: > .9999f and < 1.0001f, RollDegrees: > -.001f and < .001f }),
                $"{animation} must coast through each loop boundary without a jump");
        }
        Check(VisualModel.SampleSpark("fountain", .11f) is { Width: > 1.10f, Height: < 1 }
            && VisualModel.SampleSpark("fountain", .36f) is { Width: < .80f, Height: > 1.6f }
            && VisualModel.SampleSpark("pulse", .28f) is { Width: > 1.3f, Height: > 1.3f, RollDegrees: 0 }
            && VisualModel.SampleSpark("fan", .35f) is { Width: > 1.49f, RollDegrees: > 15 }
            && VisualModel.SampleSpark("fan", .70f).RollDegrees < -10,
            "The fountain gathers before rising and the fan spreads through both sides of the fret");
        Check(VisualModel.SampleSpark("flare", .20f).Width > 1.60f
            && VisualModel.SampleSpark("sweep", .30f).RollDegrees > 25
            && VisualModel.SampleSpark("sweep", .80f).RollDegrees < -25
            && VisualModel.SampleSpark("flutter", .426f).RollDegrees > 9
            && VisualModel.SampleSpark("ribbon", .39f) is { Width: < .80f, Height: > 1.48f, RollDegrees: > 20 },
            "Each spark style keeps a distinct silhouette and cadence");
        var accent = Enumerable.Range(0, 101).Select(step => SparkMotion.OverlayProgress(step / 100f)).ToArray();
        Check(accent[0] == 0 && accent[100] == 1 && accent[50] is > .40f and < .45f
            && accent.Zip(accent.Skip(1)).All(pair => pair.First < pair.Second),
            "The spark overlay trails the main burst and rejoins it smoothly");
        var defaults = VisualModel.Parse(Command());
        var restored = VisualModel.Parse(ReactionCommand("none", "#123abc", "burst", "original"));
        Check(defaults.SparkAnimation == "original" && !defaults.Unsupported.Contains("sparkAnimation")
            && restored.SparkAnimation == "original" && restored.FlameAnimation == "burst" && restored.LightningColor == "#123abc",
            "Missing or reset spark animation must use the game's appearance and preserve other effects");
        var motionOnly = VisualModel.Parse(Diagnostic("sparks.motion"));
        Check(motionOnly.AllowsCapability("sparkAnimation") && !motionOnly.AllowsCapability("lightningColor")
            && !motionOnly.AllowsCapability("flameAnimation"), "Spark motion must have an isolated diagnostic scope");
        Reject(() => VisualModel.Parse(ReactionCommand("none", null, "original", "unknownMotion")), "Invalid spark motion accepted");
        Check(VisualModel.Parse(ReactionCommand("none", null, "original", "explosion")).SparkAnimation == "explosion",
            "The native spark command must accept Explosion");
        Check(VisualModel.SampleSpark("explosion", .15f) is { Width: > 1.7f, Height: > 1.25f }
            && VisualModel.SampleSpark("explosion", .37f) is { Width: < 1.2f, Height: > 1.4f }
            && VisualModel.SampleSpark("explosion", .94f) == original
            && VisualModel.SampleSpark("explosion", 1.1f) == original
            && VisualModel.SampleSpark("explosion", .001f).Width < 1.0001f,
            "Explosion blooms once, then clears with a narrow rising tail");
    }

    private static void LegacyShapeContracts()
    {
        var oldCommand = VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 10, action = "apply",
            theme = new { enabled = true, elements = new { }, flameShape = "heart", sparkShape = "ring",
                flameAnimation = "wave", sparkAnimation = "explosion", lightningColor = "#00ff66", animationSpeed = 70 }
        }));
        Check(oldCommand.FlameAnimation == "wave" && oldCommand.SparkAnimation == "explosion"
            && oldCommand.LightningColor == "#00ff66" && oldCommand.AnimationSpeed == 70
            && !oldCommand.Unsupported.Contains("flameShape") && !oldCommand.Unsupported.Contains("sparkShape"),
            "An old command with removed shapes must still apply its animations, pacing and lightning color");
    }

    private static void SustainContracts()
    {
        var defaults = VisualModel.Parse(Command());
        Check(defaults.SustainAnimation == "original" && !defaults.Unsupported.Contains("sustainAnimation"),
            "Older profiles must keep native sustain glow");
        var reset = VisualModel.Parse(SustainCommand("original"));
        Check(reset.SustainAnimation == "original" && reset.FlameAnimation == "wave" && reset.SparkAnimation == "explosion"
            && reset.LightningColor == "#00ff66" && reset.AnimationSpeed == 70, "Resetting sustain motion must preserve other visual choices");
        foreach (string animation in new[] { "pulse", "doublePulse", "shimmer", "ramp" })
        {
            var command = VisualModel.Parse(SustainCommand(animation));
            Check(command.SustainAnimation == animation && command.Unsupported.Contains("sustainAnimation"),
                "Configured sustain motion must await a genuine visual target");
            Check(Enumerable.Range(0, 101).All(step => VisualModel.SampleSustain(animation, step / 100f) is >= 1 and <= 1.63f),
                "Sustain glow intensity must stay bounded and finite");
            Check(VisualModel.SampleSustain(animation, 0) == 1 && VisualModel.SampleSustain(animation, 1) == 1
                && VisualModel.SampleSustain(animation, .001f) < 1.001f
                && VisualModel.SampleSustain(animation, .999f) < 1.001f
                && VisualModel.SampleSustain(animation, .25f) == VisualModel.SampleSustain(animation, 1.25f),
                "Held-note glow must loop smoothly without leaking into the following note");
        }
        Check(VisualModel.SampleSustain("original", .5f) == 1
            && VisualModel.SampleSustain("pulse", .33f) > 1.5f && VisualModel.SampleSustain("pulse", .85f) < 1.02f
            && VisualModel.SampleSustain("doublePulse", .20f) > 1.5f && VisualModel.SampleSustain("doublePulse", .45f) == 1
            && VisualModel.SampleSustain("doublePulse", .65f) is > 1.35f and < 1.4f
            && VisualModel.SampleSustain("shimmer", .35f) > VisualModel.SampleSustain("shimmer", .67f)
            && VisualModel.SampleSustain("shimmer", .67f) > VisualModel.SampleSustain("shimmer", .50f)
            && VisualModel.SampleSustain("ramp", .77f) > 1.6f && VisualModel.SampleSustain("ramp", .15f) < 1.1f,
            "Each sustain animation must have a distinct visible timing profile");
        Check(Math.Abs(VisualModel.SustainCycleSeconds("pulse", 70) - .92f / .7f) < .0001f
            && VisualModel.SustainCycleSeconds("ramp", 35) > 3f, "Sustain motion must use the global visual rate");
        var scoped = VisualModel.Parse(Diagnostic("sustain.motion"));
        Check(scoped.AllowsCapability("sustainAnimation") && !scoped.AllowsCapability("sparkAnimation")
            && !scoped.AllowsCapability("flameAnimation"), "Sustain motion must remain independent of spark and flame scopes");
        Reject(() => VisualModel.Parse(SustainCommand("invalid")), "Unknown sustain animation accepted");
        Reject(() => VisualModel.Parse(SustainCommand(15)), "Non-string sustain animation accepted");
    }

    private static void SustainModelContracts()
    {
        var legacy = VisualModel.Parse(Command());
        Check(legacy.SustainModel == "original" && !legacy.Unsupported.Contains("sustainModel"),
            "Earlier profiles must preserve native held trails");
        foreach (string model in new[] { "original", "chain", "crystals", "ribbon", "lightning" })
        {
            var command = VisualModel.Parse(SustainModelCommand(model));
            Check(command.SustainModel == model && command.Unsupported.Contains("sustainModel") == (model != "original")
                && command.SustainAnimation == "pulse" && command.FlameAnimation == "wave" && command.SparkAnimation == "explosion"
                && command.AnimationSpeed == 70 && command.LightningColor == "#00ff66",
                "Sustain model choices must preserve all independent effect selections");
        }
        var modelOnly = VisualModel.Parse(Diagnostic("sustain.model"));
        Check(modelOnly.AllowsCapability("sustainModel") && !modelOnly.AllowsCapability("sustainAnimation")
            && !modelOnly.AllowsCapability("sparkAnimation") && !modelOnly.AllowsCapability("flameAnimation"),
            "Held trail artwork must have an independent diagnostic scope");
        Reject(() => VisualModel.Parse(SustainModelCommand("invalid")), "Unknown held trail artwork accepted");
        Reject(() => VisualModel.Parse(SustainModelCommand(15)), "Non-string held trail artwork accepted");
    }
    private static void GameVisualModelContracts()
    {
        static VisualCommand Selected(object fields, object[]? scopes = null) =>
            VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
                protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 12, action = "apply",
                theme = fields, diagnostics = new { allowedWrites = scopes ?? Array.Empty<object>() }
            }));
        var command = Selected(new {
            elements = new { }, flameModel = "plasma", sparkModel = "embers", noteModel = "hex",
            flameAnimation = "impact", sustainModel = "chain",
            visualModels = new { highway = "grid", text = "italic", lightning = "arc", fret = "original" }
        }, new object[] { "flameModel", "noteModel", "visualModels.highway", "sustain.model" });
        Check(command.Models is { } styles && styles.Get("flameModel") == "plasma" && styles.Get("sparkModel") == "embers"
            && styles.Get("noteModel") == "hex" && styles.Get("visualModels.highway") == "grid"
            && styles.Get("visualModels.lightning") == "arc" && styles.Get("visualModels.fret") == "original"
            && styles.Get("visualModels.menu") == "original", "Independent visual models must reach native theme state");
        Check(command.SustainModel == "chain" && command.FlameAnimation == "impact"
            && command.AllowsCapability("flameModel") && command.AllowsCapability("visualModels.highway")
            && !command.AllowsCapability("sparkModel") && !command.AllowsCapability("visualModels.text"),
            "Visual diagnostics must isolate the requested model without changing animation selections");
        var runtimeProfile = VisualModel.Parse(ReactionCommand("bounce", "#123abc", "burst", "pulse"))
            .WithOriginalAnimationsAndModels();
        Check(runtimeProfile.AllowsCapability("lightningColor") && runtimeProfile.LightningColor == "#123abc"
            && runtimeProfile.AllowsCapability("elements.hud.scale") && runtimeProfile.AllowsCapability("starPowerSustainColor"),
            "Applying an older profile keeps the independent color and layout controls");
        Check(new[] { "flameAnimation", "sparkAnimation", "sustainAnimation", "flameModel", "noteModel", "visualModels.lightning",
                "events.combo", "animationSizes.flame", "animationTuning.spark.speed", "effects.particles", "accessibility.reduceMotion" }
            .All(capability => !runtimeProfile.AllowsCapability(capability)) && runtimeProfile.CustomAnimationSpeed == 100
            && !runtimeProfile.Allows("effects.color") && !runtimeProfile.Allows("effects.visibility") && !runtimeProfile.Allows("effects.speed")
            && !runtimeProfile.Allows("effects.shake") && !runtimeProfile.Allows("reactions"),
            "An older profile cannot replace art, inject reactions, silence original particles, or change the native animation rate");
        Reject(() => Selected(new { elements = new { }, visualModels = new { menu = "hex" } }), "Unsupported category model");
        Reject(() => Selected(new { elements = new { }, visualModels = new { extra = "grid" } }), "Unknown visual category");
        Reject(() => Selected(new { elements = new { }, sparkModel = "chain" }), "Unsupported particle model");
        foreach (string replacement in new[] { "arc", "forks", "shockwave", "shower", "comet", "spiral", "crossStrike", "ricochet", "crown", "cascade" })
        {
            var variant = Selected(new { elements = new { }, visualModels = new { lightning = replacement }, lightningColor = "#ffff00" });
            Check(variant.Models?.Get("visualModels.lightning") == replacement && variant.LightningColor == "#ffff00",
                "Lightning replacements reuse the game's strike and preserve its independent color");
        }
    }

    private static void AnimationSizeContracts()
    {
        static VisualCommand Parse(object settings, string scope = "animation.size") =>
            VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
                protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 17, action = "apply",
                theme = new { elements = new { }, animationSizes = settings },
                diagnostics = new { allowedWrites = new[] { scope } }
            }));
        var baseline = VisualModel.Parse(Command());
        Check(VisualModel.AnimationSizeGroups.All(group => baseline.AnimationSize(group) == 1),
            "Profiles saved before size settings must preserve their artwork size");
        var sized = Parse(new { flame = 50, spark = 125, sustain = 200, lightning = 155, reaction = 65 });
        Check(sized.AnimationSize("flame") == .5f && sized.AnimationSize("spark") == 1.25f
            && sized.AnimationSize("sustain") == 2 && sized.AnimationSize("lightning") == 1.55f
            && sized.AnimationSize("reaction") == .65f && VisualModel.AnimationSizeGroups.All(group =>
                sized.AllowsCapability("animationSizes." + group) && sized.Unsupported.Contains("animationSizes." + group)),
            "The five independent sizes reach the native adapter and respect the diagnostic scope");
        var partial = Parse(new { lightning = 150 });
        var denied = Parse(new { lightning = 150 }, "lightning.color");
        Check(partial.AnimationSize("lightning") == 1.5f && partial.AnimationSize("flame") == 1
            && denied.AnimationSize("lightning") == 1 && !denied.AllowsCapability("animationSizes.lightning")
            && !Parse(new { lightning = 100 }).Unsupported.Contains("animationSizes.lightning"),
            "Partial, denied, and reset sizes preserve their native defaults");
        Reject(() => Parse(new { flame = 49 }), "Size below the supported range");
        Reject(() => Parse(new { spark = 201 }), "Size above the supported range");
        Reject(() => Parse(new { sustain = 110.5 }), "Size must be a whole percentage");
        Reject(() => Parse(new { lightning = "100" }), "Size must be numeric");
        Reject(() => Parse(new { other = 125 }), "Unknown size group");
        var reaction = VisualModel.SampleReaction("surge", .43f, 1);
        var larger = VisualModel.SampleReaction("surge", .43f, 1, 2);
        Check(Math.Abs((larger.Scale - 1) - 2 * (reaction.Scale - 1)) < .0001f
            && larger.Tint == reaction.Tint && VisualModel.SampleReaction("surge", 1, 1, 2) == new ReactionFrame(1, 0, 0),
            "Reaction size changes spatial travel while keeping color and the neutral end");
    }

    private static void StarPowerColorContracts()
    {
        static VisualCommand Parse(object? color, object? meter = null, object? notes = null,
            string scope = "starPower.color", object? sustain = null) =>
            VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 13, action = "apply",
            theme = new {
                elements = new { }, starPowerColor = color, lightningColor = "#ffff00",
                starPowerMeterColor = meter, starPowerNoteColor = notes, starPowerSustainColor = sustain,
                events = new { starPower = new { enabled = true, color = "#ff0080", effect = "flash", durationMs = 300 } }
            },
            diagnostics = new { allowedWrites = new[] { scope } }
        }));
        var selected = Parse("#10efbc", "#ff0000", "#0080ff");
        Check(selected.StarPowerColor == "#10efbc" && selected.LightningColor == "#ffff00"
            && selected.StarPowerMeterColor == "#ff0000" && selected.StarPowerNoteColor == "#0080ff"
            && selected.Reactions?["starPower"].Color == "#ff0080",
            "Each Star Power tint and the reaction use independent colors");
        Check(selected.AllowsCapability("starPowerColor") && !selected.AllowsCapability("lightningColor")
            && !selected.AllowsCapability("starPowerMeterColor") && !selected.AllowsCapability("starPowerNoteColor")
            && !selected.AllowsCapability("events.starPower"), "Star Power color uses its own visual scope");
        var noteOnly = Parse(null, "#ff0000", "#0080ff", "starPower.noteColor");
        var meterOnly = Parse("#10efbc", "#ff0000", null, "starPower.meterColor");
        var sustainOnly = Parse(null, notes: "#ff0000", scope: "starPower.sustainColor", sustain: "#4040ff");
        Check(noteOnly.AllowsCapability("starPowerNoteColor") && !noteOnly.AllowsCapability("starPowerMeterColor")
            && meterOnly.AllowsCapability("starPowerMeterColor") && !meterOnly.AllowsCapability("starPowerNoteColor"),
            "Meter and note colors use separate diagnostic permissions");
        Check(sustainOnly.StarPowerSustainColor == "#4040ff" && sustainOnly.AllowsCapability("starPowerSustainColor")
            && !sustainOnly.AllowsCapability("starPowerNoteColor"), "Phrase trail color uses its own setting and permission");
        Check(VisualModel.Parse(Command()).StarPowerColor is null && !Parse(null).Unsupported.Contains("starPowerColor"),
            "Old profiles and reset must preserve the game palette");
        var reset = Parse(null);
        Check(reset.StarPowerMeterColor is null && reset.StarPowerNoteColor is null
            && !reset.Unsupported.Contains("starPowerMeterColor") && !reset.Unsupported.Contains("starPowerNoteColor"),
            "Resetting meter and notes restores the game palette without selecting an override");
        Reject(() => Parse("red"), "Native Star Power color must be RGB hex");
        Reject(() => Parse("#00ff0080"), "Native Star Power palette must leave alpha alone");
        Reject(() => Parse(null, "#00ff0080"), "Meter tint must leave the native material alpha alone");
        Reject(() => Parse(null, notes: "blue"), "Star Power note tint must be RGB hex");
        Reject(() => Parse(null, sustain: "#4040ff80"), "Star Power trail tint keeps native alpha");
    }

    private static void ActiveStarPowerColorContracts()
    {
        static VisualCommand Parse(object? palette, string scope = "starPower.activeColors") =>
            VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
                protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 18, action = "apply",
                theme = new { elements = new { }, starPowerSustainColor = "#aaff00", starPowerActiveColors = palette },
                diagnostics = new { allowedWrites = new[] { scope } }
            }));
        var selected = Parse(new { all = "#ff0033", flame = "#00aa80", sustain = "#8044ff", meter = (string?)null });
        Check(selected.ActiveStarPowerColor("flame") == "#00aa80" && selected.ActiveStarPowerColor("spark") == "#ff0033"
            && selected.ActiveStarPowerColor("meter") == "#ff0033" && selected.ActiveStarPowerColor("sustain") == "#8044ff"
            && selected.StarPowerSustainColor == "#aaff00"
            && selected.AllowsCapability("starPowerActiveColors.all") && !selected.AllowsCapability("starPowerSustainColor"),
            "Activation uses exact overrides, falls back to the common color, and keeps its own scope");
        var overrideOnly = Parse(new { all = (string?)null, glow = "#00ffff" });
        var denied = Parse(new { all = "#ff0000" }, "starPower.color");
        Check(overrideOnly.ActiveStarPowerColor("glow") == "#00ffff" && overrideOnly.ActiveStarPowerColor("note") is null
            && denied.ActiveStarPowerColor("glow") is null && !denied.AllowsCapability("starPowerActiveColors.glow")
            && VisualModel.Parse(Command()).ActiveStarPowerColor("flame") is null,
            "Empty, denied and existing profiles preserve the native color");
        Reject(() => Parse(new { other = "#000000" }), "Unknown activation color field");
        Reject(() => Parse(new { all = 1234 }), "Activation color must be hex RGB");
        Reject(() => Parse(new { flame = "#11223344" }), "Activation color keeps native alpha");
    }
    private static VisualCommand Colors(params (string Category, string Color, string? Mode)[] values)
    {
        var elements = new Dictionary<string, object>();
        foreach (var value in values)
        {
            var element = new Dictionary<string, object> { ["color"] = value.Color };
            if (value.Mode is not null) element["colorMode"] = value.Mode;
            elements.Add(value.Category, element);
        }
        return VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 10, action = "apply",
            theme = new { enabled = true, elements }
        }));
    }
    private static byte[] Wav(ushort format = 1, ushort channels = 1, int rate = 8000, ushort bits = 16, int frames = 4)
    {
        int alignment = channels * (bits / 8), size = frames * alignment;
        byte[] bytes = new byte[44 + size + (size & 1)];
        using var stream = new MemoryStream(bytes);
        using var writer = new BinaryWriter(stream);
        writer.Write(new byte[] { 82, 73, 70, 70 }); writer.Write(bytes.Length - 8); writer.Write(new byte[] { 87, 65, 86, 69 });
        writer.Write(new byte[] { 102, 109, 116, 32 }); writer.Write(16); writer.Write(format); writer.Write(channels);
        writer.Write(rate); writer.Write(rate * alignment); writer.Write((ushort)alignment); writer.Write(bits);
        writer.Write(new byte[] { 100, 97, 116, 97 }); writer.Write(size);
        return bytes;
    }
    private static void Until(Func<bool> condition, string label)
    {
        long deadline = Environment.TickCount64 + 4000;
        while (Environment.TickCount64 < deadline) { if (condition()) return; Thread.Sleep(10); }
        throw new InvalidOperationException("Timed out: " + label);
    }
    private static void AtomicTestWrite(string destination, byte[] bytes)
    {
        string temporary = destination + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllBytes(temporary, bytes); File.Move(temporary, destination, true);
    }
    private static void HudLayoutBoundsContracts()
    {
        static bool Near(float actual, float expected) => Math.Abs(actual - expected) < .00001f;
        Check(Near(HudLayoutMath.ClampAxis(.23f, -.22f, .03f, .02f), .03f),
            "Moving the combo toward the bottom keeps its full frame exactly at the edge");
        Check(Near(HudLayoutMath.ClampAxis(.92f, 1, .04f, .06f), .94f)
            && Near(HudLayoutMath.ClampAxis(.12f, -1, .04f, .06f), .04f),
            "A full viewport offset reaches both visible frame edges with asymmetric extents");
        Check(HudLayoutMath.ClampAxis(.25f, 1, 0, 0) == 1
            && HudLayoutMath.ClampAxis(.8f, -1, 0, 0) == 0,
            "Zero frame extent leaves neither an artificial margin nor overshoot");
        Check(Near(HudLayoutMath.ClampAxis(.45f, .1f, .03f, .07f), .55f),
            "A feasible position receives the requested offset without adjustment");
        Check(Near(HudLayoutMath.ClampAxis(.18f, -.4f, .7f, .4f), .65f),
            "An oversized frame is centered with its asymmetric bounds");
        Check(Near(HudLayoutMath.ClampAxis(float.NaN, float.PositiveInfinity, float.NaN, -.2f), .5f)
            && Near(HudLayoutMath.ClampAxis(float.MaxValue, float.MaxValue, .04f, .06f), .94f)
            && HudLayoutMath.ClampAxis(.1f, 0, float.MaxValue, float.MaxValue) == .5f,
            "Non-finite geometry and enormous offsets cannot produce non-finite positions");
    }
    private static void LayoutContracts()
    {
        static VisualCommand Layout(object hudLayout, object highwayLines, string? meterColor = null) => VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), action = "apply", revision = 1,
            theme = new { elements = new { }, hudLayout, highwayLines, starPowerMeterColor = meterColor }
        }));
        var old = VisualModel.Parse(Command());
        Check(old.HudLayout is null && old.HighwayLines is null, "Earlier profiles preserve the native positions and line rendering");
        var controls = Layout(new { score = new { visible = false, x = -100, y = 100, scale = 140 }, stars = new { scale = 60 } },
            new { strike = new { opacity = 0 }, laneSeparators = new { thickness = 195, opacity = 85 } }).WithOriginalAnimationsAndModels();
        Check(controls.HudLayout is { } hud && hud["score"] == new HudLayoutStyle(false, -100, 100, 140)
            && hud["stars"] == new HudLayoutStyle(true, 0, 0, 60), "HUD coordinates, visibility and scale must be independent");
        Check(controls.HighwayLines is { } lines && lines["strike"] == new HighwayLineStyle(100, 0)
            && lines["laneSeparators"] == new HighwayLineStyle(195, 85), "Highway line opacity and thickness must be independent");
        Check(controls.AllowsCapability("hudLayout.score.x") && controls.AllowsCapability("highwayLines.strike.opacity"),
            "The original-animation policy must retain the new layout capabilities");
        var colored = Layout(new {
            score = new { color = "#c9396f" }, combo = new { color = "#26cc80" }, stars = new { color = "#ffd02f" },
            starPowerMeter = new { color = "#4da0e8" }, songProgress = new { x = 100, y = -100, scale = 125, color = "#bd71ec" }
        }, new { }, "#e62f34").WithOriginalAnimationsAndModels();
        Check(colored.HudLayout is { Count: 5 } palette && palette["score"].Color == "#c9396f"
            && palette["combo"].Color == "#26cc80" && palette["stars"].Color == "#ffd02f"
            && palette["starPowerMeter"].Color == "#4da0e8"
            && palette["songProgress"] == new HudLayoutStyle(true, 100, -100, 125, "#bd71ec"),
            "All five HUD elements carry independent RGB colors and song progress keeps its placement");
        Check(colored.AllowsCapability("hudLayout.songProgress.x") && colored.AllowsCapability("hudLayout.songProgress.color")
            && colored.NormalMeterColor == "#4da0e8", "New HUD controls survive the original-motion policy and reach the meter shader");
        var reset = Layout(new { songProgress = new { color = (string?)null }, starPowerMeter = new { color = (string?)null } },
            new { }, "#e62f34");
        Check(reset.HudLayout?["songProgress"] == new HudLayoutStyle(true, 0, 0, 100) && reset.NormalMeterColor == "#e62f34",
            "A color reset preserves the older explicitly configured meter color and restores song progress to native");
        Reject(() => Layout(new { songProgress = new { color = "#ffffff80" } }, new { }), "HUD colors must leave alpha to the game");
        Reject(() => Layout(new { combo = new { color = "blue" } }, new { }), "HUD colors must use RGB hex");
        var starOverrides = Layout(new { stars = new { progressColor = "#02cdf0", numberColor = "#f9509b" } },
            new { }).WithOriginalAnimationsAndModels();
        Check(starOverrides.HudLayout?["stars"] is { HasChanges: true, HasBaseStyle: false, Color: null,
            EffectiveProgressColor: "#02cdf0", EffectiveNumberColor: "#f9509b" },
            "The star fill and numeral are independent and can change without separating the score backing");
        Check(starOverrides.AllowsCapability("hudLayout.stars.progressColor") && starOverrides.AllowsCapability("hudLayout.stars.numberColor"),
            "The original-motion policy keeps both star color overrides");
        var starDefaults = Layout(new { stars = new { color = "#a08bf0", progressColor = (string?)null, numberColor = "#06cf98" } },
            new { }).HudLayout?["stars"];
        Check(starDefaults is { EffectiveProgressColor: "#a08bf0", EffectiveNumberColor: "#06cf98" }
            && colored.HudLayout?["stars"] is { EffectiveProgressColor: "#ffd02f", EffectiveNumberColor: "#ffd02f" }
            && Layout(new { stars = new { } }, new { }).HudLayout?["stars"] is { EffectiveProgressColor: null, EffectiveNumberColor: null },
            "A reset follows the generic star color when set and otherwise restores each native color");
        Reject(() => Layout(new { score = new { numberColor = "#ffffff" } }, new { }), "Star overrides are scoped to stars");
        Reject(() => Layout(new { stars = new { progressColor = "#ffffff80" } }, new { }), "Star override cannot own opacity");
        Reject(() => Layout(new { score = new { x = 101 } }, new { }), "HUD horizontal position outside the viewport offset range");
        Reject(() => Layout(new { score = new { y = -101 } }, new { }), "HUD vertical position outside the viewport offset range");
        Reject(() => Layout(new { }, new { measureMarkers = new { thickness = 250.5 } }), "Fractional line thickness must be rejected");
        Reject(() => Layout(new { }, new { invalid = new { opacity = 50 } }), "Unknown highway line category");
    }

    private static void TransportContracts()
    {
        string root = Path.Combine(AppContext.BaseDirectory, "transport-" + Guid.NewGuid().ToString("N"));
        string directory = Path.Combine(root, "UserData", "ChartsHubGameVisuals");
        Directory.CreateDirectory(directory);
        string commandFile = Path.Combine(directory, "command.json"), actionFile = Path.Combine(directory, "ui-action.json");
        File.WriteAllBytes(commandFile, Command());
        File.WriteAllBytes(actionFile, JsonSerializer.SerializeToUtf8Bytes(new { protocol = 1, id = Guid.NewGuid().ToString("D"), action = "toggleEditor" }));
        File.SetLastWriteTimeUtc(commandFile, DateTime.UtcNow.AddDays(-1));
        File.SetLastWriteTimeUtc(actionFile, DateTime.UtcNow.AddDays(-1));
        using var bridge = new VisualBridge(root);
        Thread.Sleep(450);
        Check(!bridge.TryTake(out _) && !bridge.TryTakeAction(out _) && bridge.Error is null,
            "Restart must ignore pre-process commands and UI actions without replaying themes");
        string request = Guid.NewGuid().ToString("D");
        AtomicTestWrite(commandFile, JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = request, revision = 37, action = "configureControls",
            controls = new { controller = new { enabled = false, bindings = Array.Empty<object>() } }
        }));
        VisualCommand? received = null;
        Until(() => bridge.TryTake(out received), "fresh configureControls command");
        Check(received?.RequestId == request && received.Controls is { Enabled: false, Bindings.Length: 0 } && bridge.Error is null,
            "A fresh real configureControls envelope must pass the live file transport");
        AtomicTestWrite(actionFile, JsonSerializer.SerializeToUtf8Bytes(new { protocol = 1, id = Guid.NewGuid().ToString("D"), action = "runShell" }));
        Until(() => bridge.Error == "quick_action", "rejected UI action");
        Check(!bridge.TryTakeAction(out _), "Native transport must reject unknown UI actions");
        AtomicTestWrite(actionFile, JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, id = Guid.NewGuid().ToString("D"), action = "command",
            value = new { command = "gameEditor.updateElement", payload = new { element = "text", patch = new { color = "#ff8800" } } }
        }));
        Until(() => bridge.Error is null, "desktop-owned command accepted without native execution");
        Check(!bridge.TryTakeAction(out _) && !bridge.TryTake(out _), "Generic editor envelopes must not become native game commands");
        string quickId = Guid.NewGuid().ToString("D");
        AtomicTestWrite(actionFile, JsonSerializer.SerializeToUtf8Bytes(new { protocol = 1, id = quickId, action = "toggleEditor" }));
        QuickAction? quick = null;
        Until(() => bridge.TryTakeAction(out quick), "fresh quick editor action");
        Check(quick is { Action: "toggleEditor" } && quick.Id == quickId, "The UI action channel must remain live after a generic command");
        bridge.Publish(new { protocol = 1, requestId = request, applied = true }, true);
        string state = Path.Combine(directory, "state.json");
        Until(() => File.Exists(state), "urgent atomic state acknowledgement");
        using var status = JsonDocument.Parse(File.ReadAllBytes(state));
        Check(status.RootElement.GetProperty("requestId").GetString() == request && status.RootElement.GetProperty("applied").GetBoolean(),
            "Urgent publish must write a valid atomic acknowledgement");
    }
    static void Main()
    {
        HudLayoutBoundsContracts();
        LayoutContracts();
        ReactionContracts();
        var parsed = VisualModel.Parse(Command());
        Check(parsed.Action == "apply" && parsed.Revision == 7 && parsed.Elements["note"].Scale == 1, "Valid native command fields");
        Reject(() => VisualModel.Parse(Command(20)), "Out-of-range scale accepted");
        Reject(() => VisualModel.Parse(Command(request: "invalid")), "Invalid request accepted");
        Reject(() => VisualModel.Parse(Command(action: "execute")), "Unknown native action accepted");
        var disabledControls = VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 11, action = "configureControls",
            controls = new { controller = new { enabled = false, bindings = Array.Empty<object>() } }
        }));
        Check(disabledControls.Action == "configureControls" && disabledControls.Controls is { Enabled: false, Bindings.Length: 0 },
            "The 17-character configureControls action must accept the real disabled-controller envelope");
        var enabledControls = VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), revision = 12, action = "configureControls",
            controls = new { controller = new { enabled = true, bindings = new[] { new { action = "nextProfile", buttons = new[] { 0, 15 } } } } }
        }));
        Check(enabledControls.Controls is { Enabled: true, Bindings.Length: 1 } && enabledControls.Controls.Bindings[0].Mask == 32769,
            "configureControls must preserve valid controller chords without blocking later visual commands");
        Reject(() => VisualModel.Parse(new byte[VisualModel.MaxBytes + 1]), "Oversized native command accepted");
        Check(VisualModel.FretLane(1) == 0, "First native fret must use green palette entry");
        Check(VisualModel.FretLane(5) == 4, "Fifth native fret must use orange palette entry");
        Check(VisualModel.FretLane(6) == 5, "Sixth native fret must use sixth palette entry");
        Check(VisualModel.FretLane(0) is null, "Open/unknown fret must not use green palette entry");
        Check(VisualModel.FretLane(7) is null, "Unknown fret index must preserve source color");
        Check(VisualModel.Parse(Command()).FlameColors is null, "Legacy commands must keep the default flames");
        var flameSettings = new { mode = "custom", green = "#FFFFFF", red = (string?)null, yellow = "#cc3300", blue = (string?)null, orange = "#1100dd" };
        var flameCommand = VisualModel.Parse(FlameCommand(flameSettings));
        var flames = flameCommand.FlameColors!;
        Check(flames.ForLane(0) == "#FFFFFF" && flames.ForLane(1) is null && flames.ForLane(2) == "#cc3300"
            && flames.ForLane(3) is null && flames.ForLane(4) == "#1100dd" && flames.ForLane(-1) is null && flames.ForLane(5) is null,
            "Only selected guitar lanes may receive flame tints");
        Check(flameCommand.Unsupported.Where(key => key.StartsWith("flameColors.", StringComparison.Ordinal))
            .SequenceEqual(new[] { "flameColors.mode", "flameColors.green", "flameColors.yellow", "flameColors.orange" }),
            "The native acknowledgement must track only requested flame colors");
        var nativeFlames = VisualModel.Parse(FlameCommand(flameSettings with { mode = "original" }));
        Check(nativeFlames.FlameColors!.ForLane(0) is null && nativeFlames.FlameColors.Green == "#FFFFFF"
            && !nativeFlames.Unsupported.Any(key => key.StartsWith("flameColors.", StringComparison.Ordinal)),
            "Original mode keeps stored flame colors without touching any lane");
        var flamesOnly = VisualModel.Parse(Diagnostic("flames.color"));
        Check(flamesOnly.AllowsCapability("flameColors.mode") && flamesOnly.AllowsCapability("flameColors.green")
            && !flamesOnly.AllowsCapability("elements.fret.laneColors") && !flamesOnly.AllowsCapability("effects.particles"),
            "The flame diagnostic scope must not write fret palettes or unrelated effects");
        Reject(() => VisualModel.Parse(FlameCommand(null)), "A supplied null flame palette must be rejected");
        Reject(() => VisualModel.Parse(FlameCommand(new { mode = "custom", green = "#aabbcc" })), "An incomplete flame palette must be rejected");
        Reject(() => VisualModel.Parse(FlameCommand(flameSettings with { mode = "invalid" })), "An invalid flame mode must be rejected");
        Reject(() => VisualModel.Parse(FlameCommand(flameSettings with { green = "#77889900" })), "An alpha byte must be rejected");
        Check(!VisualModel.OwnsSpriteColor("note"), "Animated note colors must remain owned by Clone Hero");
        Check(!VisualModel.OwnsSpriteColor("drum"), "Animated drum colors must remain owned by Clone Hero");
        Check(VisualModel.OwnsSpriteColor("fret"), "Verified fixed-index fret palette must remain available");
        Check(VisualModel.NeutralWhite("#FFFFFF") && VisualModel.NeutralWhite("#ffffffff") && !VisualModel.NeutralWhite("#ffffff00")
            && !VisualModel.NeutralWhite("#ff347a"), "Opaque default white must preserve original menu/HUD/text colors without hiding explicit custom colors");
        foreach (string category in VisualModel.Categories)
        {
            Check(Colors((category, "#ffffff", null)).Elements[category].ColorMode == "original", "Legacy white must retain original mode: " + category);
            Check(Colors((category, "#ff347a", null)).Elements[category].ColorMode == "custom", "Legacy tint must retain custom mode: " + category);
            Check(Colors((category, "#ffffff", "custom")).Elements[category].ColorMode == "custom", "Explicit white must remain selectable: " + category);
            Check(Colors((category, "#ff347a", "original")).Elements[category].ColorMode == "original", "Original mode must ignore stored tint: " + category);
        }
        Check(VisualModel.Categories.Length == 10 && VisualModel.Categories[^2] == "logo" && VisualModel.Categories[^1] == "section", "Logo and section text must be independent native categories");
        var logoTheme = Colors(("logo", "#55cc77", "custom"), ("menu", "#ff8800", "custom"), ("text", "#ffffff", "custom"), ("background", "#224466", "custom"));
        Check(logoTheme.Elements["logo"].Color == "#55cc77" && logoTheme.Elements["menu"].Color == "#ff8800"
            && logoTheme.Elements["text"].Color == "#ffffff" && logoTheme.Elements["background"].Color == "#224466",
            "Logo, menus, text and background must keep independent native color settings");
        Check(VisualModel.TextColorStyle("menu", logoTheme.Elements)?.Color == "#ff8800",
            "Logo tint must never become a global text or menu override");
        Check(new[] { "elements.logo.assetId", "elements.logo.x", "elements.logo.y", "elements.logo.width", "elements.logo.height", "elements.logo.fontSize", "elements.logo.laneColors" }
            .All(key => logoTheme.Unsupported.Contains(key)), "Logo must not claim unrequested image/font/absolute-position/palette support");
        Check(VisualModel.Parse(Diagnostic("logo.color")).AllowsCapability("elements.logo.colorMode")
            && !VisualModel.Parse(Diagnostic("logo.color")).AllowsCapability("elements.logo.scale"), "Logo color diagnostics must stay separate from layout");
        var sectionTheme = Colors(("section", "#55cc77", "custom"), ("menu", "#ff8800", "custom"), ("text", "#ffffff", "custom"));
        var normalRow = VisualModel.TextColorStyle("menu", sectionTheme.Elements)! with { Opacity = .4f, Scale = 2 };
        var headerRow = VisualModel.SectionColorStyle(normalRow, sectionTheme.Elements["section"], true);
        Check(headerRow is { Color: "#55cc77", ColorMode: "custom", Opacity: .4f, Scale: 2 },
            "A typed header role must override only color/mode while retaining its original category layout and opacity");
        Check(VisualModel.SectionColorStyle(normalRow, sectionTheme.Elements["section"], false) == normalRow,
            "A virtualized header recycled as a song row must immediately return to its normal menu/text color policy");
        Check(VisualModel.SectionColorStyle(normalRow, sectionTheme.Elements["section"] with { ColorMode = "original" }, true) == normalRow,
            "Original section mode must inherit the primary menu/text rule rather than force a new color");
        Check(VisualModel.Parse(Diagnostic("section.color")).AllowsCapability("elements.section.colorMode")
            && !VisualModel.Parse(Diagnostic("section.color")).AllowsCapability("elements.section.scale"), "Section color diagnostics must not authorize layout");
        Reject(() => Colors(("text", "#ffffff", "execute")), "Unknown text color mode accepted");
        var globalText = Colors(("text", "#ff8800", "custom"), ("hud", "#ffffff", "original"), ("menu", "#ffffff", "original"));
        Check(VisualModel.TextColorCategory("hud", globalText.Elements) == "text" && VisualModel.TextColorCategory("menu", globalText.Elements) == "text",
            "Global text color must include HUD/menu text in original mode");
        var ownHud = Colors(("text", "#ff8800", "custom"), ("hud", "#ffffff", "custom"), ("menu", "#ffffff", "original"));
        Check(VisualModel.TextColorCategory("hud", ownHud.Elements) == "hud" && VisualModel.TextColorCategory("menu", ownHud.Elements) == "text",
            "Explicit HUD color must take priority, including custom white");
        var styles = globalText.Elements;
        styles["hud"] = styles["hud"] with { Opacity = .4f, ContentOpacity = .5f, Scale = 2 };
        var inherited = VisualModel.TextColorStyle("hud", styles);
        Check(inherited is { Color: "#ff8800", ColorMode: "custom", Opacity: .4f, ContentOpacity: .5f, Scale: 2 },
            "Global RGB must preserve local opacity and geometry");
        var protectedProfile = VisualModel.TextColorStyle("hud", styles, true);
        Check(protectedProfile is { ColorMode: "original", Opacity: .4f, ContentOpacity: .5f, Scale: 2 },
            "Explicit profile-name role must retain native RGB while preserving local opacity and layout");
        Check(VisualModel.TextColorStyle("hud", ownHud.Elements, true)?.ColorMode == "original",
            "Profile-name RGB protection must also take priority over explicit HUD custom color");
        Check(VisualModel.PreserveTextBaseColor(false, true, false) && VisualModel.PreserveTextBaseColor(false, false, true),
            "Native vertex gradients and rich gradient tags must protect their base RGB from multiplication by a custom tint");
        Check(!VisualModel.PreserveTextBaseColor(false, false, false)
            && VisualModel.TextColorStyle("text", globalText.Elements, VisualModel.PreserveTextBaseColor(false, false, true))?.ColorMode == "original",
            "Gradient protection must retain native RGB without blocking custom color on ordinary text");
        var markup = new TextMarkupState(new TextMarkupSample("", true, false));
        int markupReads = 0;
        TextMarkupSample pendingMarkup = new("<gradient=Original>Title</gradient>", true, false);
        TextMarkupSample ReadMarkup() { markupReads++; return pendingMarkup; }
        Check(!markup.Refresh(false, ReadMarkup) && markupReads == 0,
            "Clean TMP frames must not read or marshal the native text content");
        Check(markup.Refresh(true, ReadMarkup) && markup.HasGradientTag && markup.HasEmbeddedColors && markupReads == 1,
            "A gradient assigned after discovery must be recognized on the first dirty text frame");
        Check(VisualModel.TextColorStyle("text", globalText.Elements,
                VisualModel.PreserveTextBaseColor(false, markup.VertexGradient, markup.HasGradientTag))?.ColorMode == "original",
            "A late gradient must restore the native base instead of multiplying it by the custom tint");
        pendingMarkup = new TextMarkupSample("Plain title", true, false);
        Check(markup.Refresh(true, ReadMarkup) && !markup.HasGradientTag && !markup.HasEmbeddedColors,
            "Removing a late gradient must clear its cached metadata");
        Check(VisualModel.TextColorStyle("text", globalText.Elements,
                VisualModel.PreserveTextBaseColor(false, markup.VertexGradient, markup.HasGradientTag))?.ColorMode == "custom",
            "Ordinary text must regain its requested custom base after the gradient disappears");
        pendingMarkup = new TextMarkupSample("Title", true, true);
        Check(markup.Refresh(true, ReadMarkup) && markup.VertexGradient && !markup.HasGradientTag,
            "Native vertex-gradient flag changes must be tracked even when the text has no gradient tag");
        Check(!VisualModel.TextOverrideColorTags("custom", true) && !VisualModel.TextOverrideColorTags("custom", false),
            "Custom base color must preserve embedded rich-text color and gradient tags");
        Check(VisualModel.TextOverrideColorTags("original", true) && !VisualModel.TextOverrideColorTags("original", false),
            "Original mode must preserve the native tag flag exactly");
        var nativeFade = new TextColorBaseline(1, 1, 1, 1);
        nativeFade.Expect(1, 0, 0, .5f);
        nativeFade.Observe(1, 0, 0, .8f);
        Check(nativeFade.R == 1 && nativeFade.G == 1 && nativeFade.B == 1 && nativeFade.A == .8f,
            "Native alpha-only change must not adopt the custom RGB as original");
        nativeFade.Expect(1, 0, 0, .4f);
        nativeFade.Observe(1, 0, 0, .4f);
        Check(nativeFade.A == .8f, "Painted opacity must never become the native alpha baseline");
        var nativeRgb = new TextColorBaseline(1, 1, 1, 1);
        nativeRgb.Expect(1, 1, 1, .5f);
        nativeRgb.Observe(0, 1, 0, .5f);
        Check(nativeRgb.R == 0 && nativeRgb.G == 1 && nativeRgb.B == 0 && nativeRgb.A == 1,
            "Native RGB-only change must preserve the unpainted alpha baseline");
        nativeRgb.Expect(0, 1, 0, .5f);
        nativeRgb.Observe(0, 0, 1, .6f);
        Check(nativeRgb.R == 0 && nativeRgb.G == 0 && nativeRgb.B == 1 && nativeRgb.A == .6f,
            "Native RGB and alpha changes must both become the restoration baseline");
        var restoreAfterFade = new TextColorBaseline(1, 1, 1, 1);
        restoreAfterFade.Expect(1, 0, 0, .5f);
        var finalFade = restoreAfterFade.Restore(1, 0, 0, .8f);
        Check(finalFade == (1f, 1f, 1f, .8f), "Restore must clear owned RGB while retaining a last-frame native fade");
        var restoreAfterRgb = new TextColorBaseline(1, 1, 1, 1);
        restoreAfterRgb.Expect(1, 0, 0, .5f);
        var finalRgb = restoreAfterRgb.Restore(0, 1, 0, .5f);
        Check(finalRgb == (0f, 1f, 0f, 1f), "Restore must clear owned opacity while retaining a last-frame native RGB change");
        Check(VisualModel.OwnsFretRoleColor("Base") && VisualModel.OwnsFretRoleColor("head"), "Only primary fret surfaces may own RGB");
        Check(new[] { "headCover", "headLight", "hook", "lift", "halfCover", "cover" }.All(role => !VisualModel.OwnsFretRoleColor(role)), "Animated fret masks must never own RGB");
        var protectedFret = new FretColorLease(false);
        Check(!protectedFret.Observe(0, 0, 1) && !protectedFret.Stable, "Excluded fret role must remain unowned even when chromatic");
        var becameWhiteBeforeFirstFrame = new FretColorLease(true);
        Check(!becameWhiteBeforeFirstFrame.Observe(1, 1, 1) && becameWhiteBeforeFirstFrame.Released, "White source before first active refresh must not be painted");
        var blackMask = new FretColorLease(true);
        Check(!blackMask.Observe(0, 0, 0) && blackMask.Released, "Black mask must not acquire a palette tint");
        var sameInitialPalette = new FretColorLease(true);
        Check(sameInitialPalette.Observe(0, 1, 0), "Initial chromatic source must be observable without a setter");
        sameInitialPalette.Expect(0, 1, 0);
        Check(!sameInitialPalette.Observe(1, 1, 0) && sameInitialPalette.Released && !sameInitialPalette.Observe(0, 1, 0), "Native RGB rewrite after identical initial palette must permanently relinquish ownership");
        var stableTint = new FretColorLease(true);
        stableTint.Observe(0, 0, 1); stableTint.Expect(.2f, .8f, 1);
        stableTint.Observe(.2f, .8f, 1); stableTint.Observe(.2f, .8f, 1);
        Check(stableTint.Stable, "Palette capability requires two stable RGB observations");
        var chosenWhite = new FretColorLease(true);
        chosenWhite.Observe(0, 1, 0); chosenWhite.Expect(1, 1, 1);
        Check(chosenWhite.Observe(1, 1, 1) && !chosenWhite.Released, "User-selected white on a chromatic base is not an authored white mask");
        var invalidTint = new FretColorLease(true);
        Check(!invalidTint.Observe(float.NaN, 0, 1) && invalidTint.Released, "Non-finite native RGB must not acquire ownership");
        var neutral = VisualModel.Parse(Diagnostic());
        Check(neutral.DiagnosticWrites is { Count: 0 } && !neutral.Allows("effects.speed") && !neutral.Allows("fret.color"), "Empty diagnostic mask must disable all component writes");
        var colors = VisualModel.Parse(Diagnostic("fret.color"));
        Check(colors.AllowsCapability("elements.fret.opacity") && !colors.AllowsCapability("elements.fret.scale"), "Fret color diagnostic must exclude geometry");
        var geometry = VisualModel.Parse(Diagnostic("fret.geometry"));
        Check(geometry.AllowsCapability("elements.fret.scale") && !geometry.AllowsCapability("elements.fret.laneColors"), "Fret geometry diagnostic must exclude palette");
        Check(VisualModel.Parse(Diagnostic("text.color")).AllowsCapability("elements.text.colorMode")
            && !VisualModel.Parse(Diagnostic("text.geometry")).AllowsCapability("elements.text.colorMode"), "Color mode must follow the color diagnostic scope");
        Reject(() => VisualModel.Parse(Diagnostic("fret.unknown")), "Unknown diagnostic scope accepted");
        Reject(() => VisualModel.Parse(Diagnostic("fret.color", "fret.color")), "Duplicate diagnostic scopes accepted");
        Check(parsed.DiagnosticWrites is null && parsed.Allows("fret.geometry") && parsed.Allows("effects.speed"), "Missing diagnostic mask must preserve normal behavior");
        string audioId = new('a', 64);
        var visualThemeWithUnsupportedAudio = VisualModel.Parse(JsonSerializer.SerializeToUtf8Bytes(new {
            protocol = 1, requestId = Guid.NewGuid().ToString("D"), action = "apply", revision = 9,
            theme = new { enabled = true, elements = new { }, sounds = new { enabled = true, volume = .7f, hit = audioId, miss = (string?)null, starPower = (string?)null } },
            assetFiles = new Dictionary<string, string> { [audioId] = @"F:\missing-audio-must-not-be-read.wav" }
        }));
        Check(!VisualModel.AudioRuntimeAvailable && visualThemeWithUnsupportedAudio.Assets.Count == 0 && visualThemeWithUnsupportedAudio.Enabled,
            "Unavailable native audio must not read files or block the visual theme");
        Check(new[] { "sounds.enabled", "sounds.volume", "sounds.hit", "sounds.miss", "sounds.starPower" }.All(key => visualThemeWithUnsupportedAudio.Unsupported.Contains(key)),
            "Every unsupported sound field must be reported explicitly");
        byte[] pcm16 = Wav();
        BinaryPrimitives.WriteInt16LittleEndian(pcm16.AsSpan(44, 2), short.MinValue);
        BinaryPrimitives.WriteInt16LittleEndian(pcm16.AsSpan(46, 2), short.MaxValue);
        Check(WavePcm.TryRead(pcm16, out var samples, out int channels, out int rate), "Valid PCM16 rejected");
        Check(channels == 1 && rate == 8000 && samples.Length == 4 && samples[0] == -1 && samples[1] > .99, "PCM16 sample normalization");
        Check(!WavePcm.TryRead(pcm16[..^1], out _, out _, out _), "Truncated PCM accepted");
        Check(!WavePcm.TryRead(Wav(channels: 3), out _, out _, out _), "Unsupported channel count accepted");
        Check(!WavePcm.TryRead(Wav(frames: 80001), out _, out _, out _), "Audio longer than ten seconds accepted");
        byte[] floats = Wav(format: 3, bits: 32);
        BinaryPrimitives.WriteInt32LittleEndian(floats.AsSpan(44, 4), BitConverter.SingleToInt32Bits(float.NaN));
        Check(!WavePcm.TryRead(floats, out _, out _, out _), "Non-finite float audio accepted");
        var overflow = Wav();
        BinaryPrimitives.WriteUInt32LittleEndian(overflow.AsSpan(40, 4), uint.MaxValue);
        Check(!WavePcm.TryRead(overflow, out _, out _, out _), "Overflowing RIFF chunk accepted");
        TransportContracts();
        Console.WriteLine($"PASS {checks} native model, color, file transport and WAV contracts");
    }
}
