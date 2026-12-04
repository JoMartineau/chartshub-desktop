using System.Globalization;
using UnityEngine;
using SpriteArray = Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppReferenceArray<UnityEngine.Sprite>;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class StarPowerNoteColorTargets
{
    private const int MaxNoteContainers = 4096;
    private readonly Dictionary<int, NoteColors> notes = new();
    private readonly HashSet<int> guitarOutlines = new(), drumOutlines = new();
    private string? selectedHex;
    private Color selected;
    private int tinted;
    private bool probeFailed;

    internal object Snapshot => new
    {
        targets = notes.Count,
        sprites = guitarOutlines.Count + drumOutlines.Count,
        tinted,
        color = selectedHex,
        error = probeFailed ? "star_power_note_color_probe_unavailable" : null
    };

    internal void AddCapabilities(List<string> result)
    {
        if (notes.Count > 0) result.Add("starPowerNoteColor");
    }

    internal void Scan(IEnumerable<Il2Cpp.GuitarNoteRenderer> guitars, IEnumerable<Il2Cpp.DrumsNoteRenderer> drums,
        IEnumerable<Il2Cpp.GuitarNoteContainer> guitarNotes, IEnumerable<Il2Cpp.DrumsNoteContainer> drumNotes)
    {
        guitarOutlines.Clear();
        drumOutlines.Clear();
        probeFailed = false;
        var regularGuitar = new HashSet<int>();
        var regularDrum = new HashSet<int>();
        foreach (var renderer in guitars.Take(16))
        {
            try
            {
                if (!renderer || !renderer.gameObject.activeInHierarchy || renderer.noteSprites is not { } art || !art) continue;
                AddFrames(guitarOutlines, art.starPowerBottomSprites);
                Add(regularGuitar, art.StandardCapSprite, art.HopoCapSprite, art.TapCapSprite, art.AltTapCapSprite,
                    art.StandardBodySprite, art.TapBodySprite, art.OpenBaseSprite, art.OpenBodySprite, art.OpenHopoGlowSprite);
                AddFrames(regularGuitar, art.bodyAnimationSprites, art.openBodyAnimationSprites);
            }
            catch { probeFailed = true; }
        }
        foreach (var renderer in drums.Take(16))
        {
            try
            {
                if (!renderer || !renderer.gameObject.activeInHierarchy || renderer.noteSprites is not { } art || !art) continue;
                AddFrames(drumOutlines, art.tomSpGlowAnimation, art.cymbalSPGlowAnimation);
                Add(regularDrum, art.TomCapSprite, art.TomBodySprite, art.TomGhostBody, art.tomGhostCap,
                    art.squareTomCapSprite, art.squareTomBodySprite, art.squareTomGhostCap, art.squareTomGhostBody,
                    art.CymbalCapSprite, art.CymbalBodySprite, art.CymbalGhostCap, art.CymbalGhostBody,
                    art.KickBaseSprite, art.kickBodySprite);
                AddFrames(regularDrum, art.tomShineAnimation, art.tomAccentAnimation, art.squareTomAccentCapAnimation,
                    art.squareTomShineAnimation, art.cymbalShineAnimation, art.cymbalAccentAnimation,
                    art.kickDrumShineAnimation, art.kickBodyAnimation);
            }
            catch { probeFailed = true; }
        }
        // Some profiles share sprites across note types. Shared artwork is not
        // enough to tell a normal gem from a Star Power gem.
        guitarOutlines.ExceptWith(regularGuitar);
        drumOutlines.ExceptWith(regularDrum);

        var retained = new HashSet<int>();
        if (guitarOutlines.Count > 0)
            foreach (var note in guitarNotes.Take(MaxNoteContainers))
            {
                try
                {
                    if (!note || note.Anim is not { } outline || !outline || !Retain(note, retained, out int id)) continue;
                    notes.Add(id, new NoteColors(note, outline, guitarOutlines));
                }
                catch { probeFailed = true; }
            }
        if (drumOutlines.Count > 0)
            foreach (var note in drumNotes.Take(MaxNoteContainers))
            {
                try
                {
                    if (!note || note.Overlay is not { } outline || !outline || !Retain(note, retained, out int id)) continue;
                    notes.Add(id, new NoteColors(note, outline, drumOutlines));
                }
                catch { probeFailed = true; }
            }
        foreach (int id in notes.Keys.ToArray())
        {
            if (retained.Contains(id)) continue;
            notes[id].Restore();
            notes.Remove(id);
        }
    }

    private bool Retain(Component note, HashSet<int> retained, out int id)
    {
        id = note.GetInstanceID();
        if (!retained.Add(id)) return false;
        if (!notes.TryGetValue(id, out var previous)) return true;
        if (previous.Matches(note)) return false;
        previous.Restore();
        notes.Remove(id);
        return true;
    }

    private static void Add(HashSet<int> ids, params Sprite?[] sprites)
    {
        foreach (var sprite in sprites)
            if (sprite) ids.Add(sprite!.GetInstanceID());
    }

    private static void AddFrames(HashSet<int> ids, params SpriteArray?[] animations)
    {
        foreach (var frames in animations)
            if (frames is not null)
                foreach (var sprite in frames.Take(64))
                    if (sprite) ids.Add(sprite.GetInstanceID());
    }

    internal void Configure(VisualCommand command)
    {
        string? choice = command.Allows("starPower.noteColor") ? command.StarPowerNoteColor : null;
        if (choice != selectedHex) RestoreColors();
        selectedHex = choice;
        if (choice is null) return;

        uint rgb = uint.Parse(choice.AsSpan(1, 6), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        selected = new Color((rgb >> 16) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f);
        Update();
    }

    internal void Update()
    {
        if (selectedHex is null) return;
        tinted = 0;
        foreach (var note in notes.Values)
            if (note.Update(selected)) tinted++;
    }

    internal void Restore()
    {
        RestoreColors();
        notes.Clear();
        selectedHex = null;
        probeFailed = false;
    }

    private void RestoreColors()
    {
        foreach (var note in notes.Values) note.Restore();
        tinted = 0;
    }

    private sealed class NoteColors
    {
        private readonly Component note;
        private readonly GameObject root;
        private readonly SpriteRenderer renderer;
        private readonly HashSet<int> sprites;
        private Color baseline, written;
        private bool owned;

        internal NoteColors(Component note, SpriteRenderer renderer, HashSet<int> sprites)
        {
            this.note = note;
            root = note.gameObject;
            this.renderer = renderer;
            this.sprites = sprites;
        }

        internal bool Matches(Component other) => note == other;

        internal bool Update(Color tint)
        {
            try
            {
                if (sprites.Count == 0 || !root || !root.activeInHierarchy || !renderer || !renderer.enabled
                    || renderer.sprite is not { } sprite || !sprite || !sprites.Contains(sprite.GetInstanceID()))
                {
                    Restore();
                    return false;
                }
                Color current = renderer.color;
                if (!owned || !SameRgb(current, written))
                {
                    baseline = current;
                    owned = false;
                }
                if (!SameRgb(current, tint))
                {
                    renderer.color = new Color(tint.r, tint.g, tint.b, current.a);
                    written = renderer.color;
                    owned = true;
                }
                return current.a > 0;
            }
            catch { Restore(); return false; }
        }

        internal void Restore()
        {
            if (!owned) return;
            try
            {
                if (!renderer) return;
                Color current = renderer.color;
                if (SameRgb(current, written))
                    renderer.color = new Color(baseline.r, baseline.g, baseline.b, current.a);
            }
            catch { /* The pool may be destroyed when leaving a song. */ }
            finally { owned = false; }
        }

        private static bool SameRgb(Color a, Color b) => VisualModel.SameRgb(a.r, a.g, a.b, b.r, b.g, b.b);
    }
}
