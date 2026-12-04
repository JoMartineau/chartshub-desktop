using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

internal sealed partial class VisualRuntime
{
    private readonly ModelArtwork modelArt = new();
    private readonly AnimatorModels flameModels = new(), sparkModels = new(), lightningModels = new();
    private readonly HashSet<int> noteModelSprites = new(), drumModelSprites = new();

    internal object VisualModelDiagnostics => new {
        flames = flameModels.Diagnostics, sparks = sparkModels.Diagnostics, lightning = lightningModels.Diagnostics,
        noteSources = noteModelSprites.Count, drumSources = drumModelSprites.Count
    };

    private string Model(string path) => current is { } command && command.AllowsCapability(path)
        ? command.Models?.Get(path) ?? "original" : "original";

    private void DiscoverModels()
    {
        noteModelSprites.Clear(); drumModelSprites.Clear();
        if (Model("noteModel") != "original") noteModelSprites.UnionWith(NativeNoteModelTargets.StandardNoteSprites(SceneObjects<Il2Cpp.GuitarNoteRenderer>()));
        if (Model("visualModels.drum") != "original") drumModelSprites.UnionWith(NativeNoteModelTargets.StandardDrumSprites(SceneObjects<Il2Cpp.DrumsNoteRenderer>()));
    }

    private void ConfigureModels()
    {
        bool animateLightning = current?.ReduceMotion != true;
        flameModels.Configure("flame", Model("flameModel"), flameColors.ModelTargets);
        sparkModels.Configure("spark", Model("sparkModel"), sparks.ModelTargets);
        lightningModels.Configure("lightning", Model("visualModels.lightning"), lightningColors.ModelTargets, modelArt, animateLightning);
        // Warm the few selected images before the first successful gameplay hit.
        foreach (var (path, kind) in new[] { ("flameModel", "flame"), ("sparkModel", "spark"), ("visualModels.lightning", "lightning") })
        {
            string model = Model(path);
            string design = kind + "." + model;
            if (model != "original" && (!animateLightning || !AnimatorModels.UsesAnimationFrames(design))) modelArt.Texture(design);
        }
    }

    private void UpdateModels()
    {
        flameModels.Update(modelArt); sparkModels.Update(modelArt); lightningModels.Update(modelArt);
    }

    private void RestoreModels()
    {
        flameModels.Restore(); sparkModels.Restore(); lightningModels.Restore();
        noteModelSprites.Clear(); drumModelSprites.Clear();
    }

    private void AddModelCapabilities(List<string> results)
    {
        if (noteModelSprites.Count > 0 || recycledSprites.Any(binding => binding.Category == "note")) results.Add("noteModel");
        if (sectionHeaders.Targets.Values.Any(target => target.IsHeader)) results.Add("visualModels.section");
        foreach (string kind in GameVisualModels.Categories.Keys)
            if (kind is not ("section" or "lightning") && bindings.Values.Any(binding => binding.CanStyleModel && binding.Category == kind))
                results.Add("visualModels." + kind);
    }

    private void ApplyModel(Binding binding, ref ElementStyle style, ref Texture2D? image, ref Sprite? sprite)
    {
        string selected = Model(binding.Category == "note" ? "noteModel" : "visualModels." + binding.Category);
        if (binding is SpriteBinding world)
        {
            if (world.CanStyleModel && selected != "original")
            {
                // Custom imported backgrounds take precedence over the built-in options.
                if (binding.Category == "highway" && style.AssetId is not null) return;
                if (binding.Category == "logo")
                {
                    if (style.ColorMode == "original")
                        style = style with { ColorMode = "custom", Color = selected == "chrome" ? "#d0e9ff" : "#f4ddff" };
                    style = style with { Scale = style.Scale * (selected == "chrome" ? 1.12f : .87f),
                        ContentOpacity = style.ContentOpacity * (selected == "chrome" ? 1f : .83f) };
                    return;
                }
                world.ConfigureModel(binding.Category + "." + selected, modelArt, binding.Category switch {
                    "note" => noteModelSprites, "drum" => drumModelSprites, _ => null
                });
            }
        }
        else if (binding is GraphicBinding { CanStyleModel: true } && selected != "original" && style.AssetId is null)
        {
            string design = binding.Category + "." + selected;
            image = modelArt.Texture(design);
            sprite = modelArt.FlatSprite(design);
        }
    }
}
