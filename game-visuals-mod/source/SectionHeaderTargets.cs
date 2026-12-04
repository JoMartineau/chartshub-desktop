using Il2CppTMPro;
using UnityEngine;
using UnityEngine.UI;

namespace ChartsHub.CloneHero.Visuals;

internal sealed record SectionHeaderTarget(TMP_Text Text, Image RowImage, Sprite HeaderSprite)
{
    internal bool IsHeader
    {
        get { try { return Text && RowImage && RowImage.gameObject.activeInHierarchy && RowImage.sprite == HeaderSprite; } catch { return false; } }
    }
}

internal sealed class SectionHeaderTargets
{
    internal readonly Dictionary<int, SectionHeaderTarget> Targets = new();
    internal int Owners { get; private set; }
    internal bool Failed { get; private set; }
    private int headerImages, songImages;
    private readonly List<int[]> textLengths = new(), imageLengths = new();
    private readonly Dictionary<string, int> rejected = new();
    internal object Snapshot => new {
        owners = Owners, candidates = Targets.Count,
        matchingHeaders = Targets.Values.Count(value => value.IsHeader),
        headerImages, songImages, textArrayLengths = textLengths.ToArray(), imageArrayLengths = imageLengths.ToArray(),
        rejected = new Dictionary<string, int>(rejected),
        error = Failed ? "section_probe_unavailable" : null
    };
    internal void Clear() { Targets.Clear(); Owners = 0; Failed = false; headerImages = songImages = 0; textLengths.Clear(); imageLengths.Clear(); rejected.Clear(); }
    private void Reject(string reason) => rejected[reason] = rejected.TryGetValue(reason, out int count) ? count + 1 : 1;
    internal void Scan(IEnumerable<Il2Cpp.SongSelect> owners)
    {
        Clear();
        try
        {
            foreach (var owner in owners.Take(8))
            {
                var header = owner.ovalSpriteForHeaders;
                var song = owner.boxSpriteForSongs;
                if (header is null || !header || song is null || !song || header == song) continue;
                Owners++;
                // In 1.1.0.6161 SongSelect's row renderer (RVA 0x245580)
                // sets titleBars[i].sprite to oval for sections and box for songs.
                // It writes the section name and count via these two ScrollingText
                // arrays at that same index. ScrollingText owns its display TMP.
                var titleBars = owner.titleBars;
                var names = owner.field_Private_Il2CppReferenceArray_1_ScrollingText_0;
                var counts = owner.field_Private_Il2CppReferenceArray_1_ScrollingText_1;
                textLengths.Add(new[] { names?.Length ?? 0, counts?.Length ?? 0 });
                imageLengths.Add(new[] { titleBars?.Length ?? 0 });
                if (titleBars is null || names is null || counts is null) continue;
                if (names.Length != titleBars.Length || counts.Length != titleBars.Length)
                {
                    Reject("row_array_length");
                    continue;
                }
                for (int index = 0; index < Math.Min(titleBars.Length, 512); index++)
                {
                    var image = titleBars[index];
                    if (image is null || !image) { Reject("row_image_missing"); continue; }
                    var sprite = image.sprite;
                    if (sprite == header) headerImages++;
                    else if (sprite == song) songImages++;
                    Add(names[index], image, header);
                    Add(counts[index], image, header);
                }
            }
        }
        catch { Targets.Clear(); Failed = true; }
    }
    private void Add(Il2Cpp.ScrollingText? scrolling, Image image, Sprite header)
    {
        if (scrolling is null || !scrolling) { Reject("row_scroller_missing"); return; }
        var text = scrolling.field_Private_TextMeshProUGUI_0;
        if (text is null || !text) { Reject("row_text_missing"); return; }
        Targets.TryAdd(text.GetInstanceID(), new SectionHeaderTarget(text, image, header));
    }
}
