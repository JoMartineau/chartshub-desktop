using UnityEngine;
using SpriteArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.Sprite>;

namespace ChartsHub.CloneHero.Visuals;

internal static class NativeNoteModelTargets
{
    internal static HashSet<int> StandardNoteSprites(IEnumerable<Il2Cpp.GuitarNoteRenderer> sources)
    {
        var standard = new HashSet<int>();
        var special = new HashSet<int>();
        foreach (var renderer in sources.Take(16))
        {
            try
            {
                if (!renderer || !renderer.gameObject.activeInHierarchy || renderer.noteSprites is not { } art || !art) continue;
                Add(special, art.TapCapSprite, art.TapStarCapSprite, art.AltTapCapSprite, art.HopoCapSprite,
                    art.StandardStarCapSprite, art.AltTapStarCapSprite, art.HopoStarCapSprite,
                    art.OpenBaseSprite, art.OpenBodySprite, art.OpenHopoGlowSprite);
                Add(standard, art.StandardCapSprite);
            }
            catch { /* The renderer may have been removed during a scene change. */ }
        }
        standard.ExceptWith(special);
        return standard;
    }

    internal static HashSet<int> StandardDrumSprites(IEnumerable<Il2Cpp.DrumsNoteRenderer> sources)
    {
        var standard = new HashSet<int>();
        var special = new HashSet<int>();
        foreach (var renderer in sources.Take(16))
        {
            try
            {
                if (!renderer || !renderer.gameObject.activeInHierarchy || renderer.noteSprites is not { } art || !art) continue;
                Add(special, art.TomSpCapSprite, art.tomSpGhostCap, art.tomGhostCap, art.squareTomGhostCap,
                    art.CymbalCapSprite, art.CymbalGhostCap, art.KickBaseSprite);
                AddAnimation(special, art.tomAccentAnimation);
                AddAnimation(special, art.squareTomAccentCapAnimation);
                Add(standard, art.TomCapSprite, art.squareTomCapSprite);
            }
            catch { /* The renderer may have been removed during a scene change. */ }
        }
        standard.ExceptWith(special);
        return standard;
    }

    private static void Add(HashSet<int> ids, params Sprite?[] sprites)
    {
        foreach (var sprite in sprites)
            if (sprite) ids.Add(sprite!.GetInstanceID());
    }

    private static void AddAnimation(HashSet<int> ids, SpriteArray? sprites)
    {
        if (sprites is null) return;
        foreach (var sprite in sprites.Take(64))
            if (sprite) ids.Add(sprite.GetInstanceID());
    }
}
