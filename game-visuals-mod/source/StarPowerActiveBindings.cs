using Il2CppTMPro;
using UnityEngine;
using AnimatorArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Il2Cpp.Animator>;
using FlashArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<Il2Cpp.AnimatorColorBehavior>;
using SpriteArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.SpriteRenderer>;

namespace ChartsHub.CloneHero.Visuals;

internal static class StarPowerActiveBindings
{
    private const int MaxEffectLayers = 32;
    private const int MaxNoteContainers = 4096;

    internal static void Discover(Il2Cpp.BasePlayer player, Action<string, SpriteRenderer?> addSprite,
        Action<string, TMP_Text?> addText)
    {
        if (!player || !player.gameObject.activeInHierarchy) return;
        if (player.neckController is { } neck && neck) AddNeck(neck, addSprite);
        if (player.spNeckRenderer is { } spNeck && spNeck && spNeck.spController is { } power && power)
        {
            AddFlashes(power.spAnimationFlash, addSprite);
            AddFlashes(power.otherSpAnimationColors, addSprite);
            addSprite("glow", power.centerBreathingRenderer);
            AddSprites("glow", power.breathingRenderersHalfIntensity, addSprite);
            AddSprites("glow", power.breathingRenderers, addSprite);
        }
        if (player.spBar is { } meter && meter)
        {
            addSprite("meter", meter.starPowerBar);
            addSprite("meter", meter.field_Private_SpriteRenderer_0);
            addSprite("meter", meter.field_Private_SpriteRenderer_1);
        }
        if (player.highwayScroll is { } highway && highway) addSprite("highway", highway.field_Private_SpriteRenderer_0);
        if (player.trackSidebarLeft is { } left && left) addSprite("highway", left.field_Private_SpriteRenderer_0);
        if (player.trackSidebarRight is { } right && right) addSprite("highway", right.field_Private_SpriteRenderer_0);
        if (player.comboCounter is { } combo && combo)
        {
            addSprite("hud", combo.multiplierRenderer);
            addSprite("hud", combo.glowRenderer);
            addSprite("hud", combo.xRenderer);
            AddSprites("hud", combo.tickRenderers, addSprite);
        }
        addText("hud", player.NameText);
        addText("hud", player.AccuracyText);
    }

    private static void AddNeck(Il2Cpp.BaseNeckController neck, Action<string, SpriteRenderer?> add)
    {
        AddAnimators("flame", neck.FlameAnimators, add);
        if (neck.openHitAnimator is { } open && open)
        {
            add("flame", open.field_Private_SpriteRenderer_0);
            add("flame", open.field_Private_SpriteRenderer_1);
        }
        if (neck.TryCast<Il2Cpp.GuitarNeckController>() is { } guitar && guitar)
        {
            AddAnimators("spark", guitar.sparks, add);
            AddAnimators("spark", guitar.sparksOverlay, add);
            AddAnimators("spark", guitar.SPSparks, add);
        }
        if (neck.TryCast<Il2Cpp.DrumsNeckController>() is { } drums && drums)
        {
            AddAnimators("flame", drums.GhostFlameAnimators, add);
            AddAnimators("flame", drums.AccentFlameAnimators, add);
            AddAnimators("spark", drums.SPSparks, add);
        }
        AddAnimators("lightning", neck.LightningAnimators, add);
        AddAnimators("lightning", neck.LightningAnimators2, add);
        if (neck.FretAnimators is not { } frets) return;
        foreach (var fret in frets.Take(MaxEffectLayers))
        {
            if (!fret) continue;
            if (fret.TryCast<Il2Cpp.GuitarFretAnimator>() is { } guitarFret && guitarFret)
            {
                add("fret", guitarFret.Base);
                add("fret", guitarFret.head);
                add("fret", guitarFret.cover);
                add("fret", guitarFret.halfCover);
                add("fret", guitarFret.headCover);
                add("fret", guitarFret.headLight);
                add("fret", guitarFret.hook);
                add("fret", guitarFret.lift);
            }
            else if (fret.TryCast<Il2Cpp.GHLFretAnimator>() is { } ghlFret && ghlFret)
            {
                add("fret", ghlFret.catcherBaseRenderer);
                add("fret", ghlFret.catcherRingRenderer);
                add("fret", ghlFret.catcherCenterRenderer);
                add("fret", ghlFret.catcherCenterRenderer2);
                add("fret", ghlFret.strikerBaseRenderer);
            }
        }
    }

    internal static void AddGuitarNotes(Il2Cpp.GuitarNoteRenderer renderer, Action<SpriteRenderer?> add)
    {
        if (!renderer || renderer.field_Protected_Il2CppArrayBase_1_TNoteContainer_0 is not { } notes) return;
        foreach (var note in notes.Take(MaxNoteContainers))
        {
            if (!note) continue;
            add(note.Head);
            add(note.Body);
            add(note.Anim);
            add(note.Open_HOPO);
        }
    }

    internal static void AddDrumNotes(Il2Cpp.DrumsNoteRenderer renderer, Action<SpriteRenderer?> add)
    {
        if (!renderer || renderer.field_Protected_Il2CppArrayBase_1_TNoteContainer_0 is not { } notes) return;
        foreach (var note in notes.Take(MaxNoteContainers))
        {
            if (!note) continue;
            add(note.Head);
            add(note.Body);
            add(note.Anim);
            add(note.Overlay);
        }
    }

    internal static void AddGhlNotes(Il2Cpp.GHLNoteRenderer renderer, Action<SpriteRenderer?> add)
    {
        if (!renderer || renderer.field_Protected_Il2CppArrayBase_1_TNoteContainer_0 is not { } notes) return;
        foreach (var note in notes.Take(MaxNoteContainers))
        {
            if (!note) continue;
            add(note.Body);
            add(note.Inside);
            add(note.Inside2);
            add(note.Ring);
            add(note.SP_Bolt);
            add(note.Overlay);
        }
    }

    private static void AddAnimators(string family, AnimatorArray? animators, Action<string, SpriteRenderer?> add)
    {
        if (animators is null) return;
        foreach (var animator in animators.Take(MaxEffectLayers))
            if (animator) add(family, animator.field_Private_SpriteRenderer_0);
    }

    private static void AddFlashes(FlashArray? flashes, Action<string, SpriteRenderer?> add)
    {
        if (flashes is null) return;
        foreach (var flash in flashes.Take(MaxEffectLayers))
            if (flash && flash.ApplyColorization) add("glow", flash.spriteRenderer);
    }

    private static void AddSprites(string family, SpriteArray? sprites, Action<string, SpriteRenderer?> add)
    {
        if (sprites is null) return;
        foreach (var sprite in sprites.Take(MaxEffectLayers)) add(family, sprite);
    }
}
