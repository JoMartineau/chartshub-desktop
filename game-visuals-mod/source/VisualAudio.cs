using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

namespace ChartsHub.CloneHero.Visuals;

/// <summary>Owns one source and short decoded clips. All Unity calls run on the game thread.</summary>
internal sealed class VisualAudio : IDisposable
{
    private const int MaxPcmBytes = 32 * 1024 * 1024;
    private const int MaxVoices = 8;
    private readonly Dictionary<string, AudioClip> clips = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> memory = new(StringComparer.Ordinal);
    private readonly List<double> voiceEnds = new();
    private GameObject? owner;
    private AudioSource? source;
    private bool disposed;
    internal int Count => clips.Count;
    internal bool HasClip(string? id) => id is not null && clips.TryGetValue(id, out var clip) && clip;

    internal void Load(Dictionary<string, PreparedAsset> assets)
    {
        if (disposed) throw new ObjectDisposedException(nameof(VisualAudio));
        Stop();
        foreach (string id in clips.Keys.Where(id => !assets.ContainsKey(id)).ToArray())
        {
            if (clips[id]) UnityEngine.Object.Destroy(clips[id]);
            clips.Remove(id);
            memory.Remove(id);
        }
        int total = memory.Values.Sum();
        foreach (var asset in assets.Values)
        {
            if (clips.ContainsKey(asset.Id) || !TryReadWave(asset.Bytes, out var samples, out int channels, out int rate)) continue;
            int bytes = checked(samples.Length * sizeof(float));
            if (total + bytes > MaxPcmBytes) throw new InvalidDataException("audio_memory_limit");
            // The generated managed Create/SetData wrappers are stripped in 6161.
            // These verified public bindings call Unity's native icalls directly.
            var clip = AudioClip.Construct_Internal();
            if (!clip) throw new InvalidDataException("audio_clip_creation");
            try
            {
                clip.CreateUserSound("ChartsHub " + asset.Id, samples.Length / channels, channels, rate, false);
                var nativeSamples = new Il2CppStructArray<float>(samples);
                if (!AudioClip.SetData(clip, nativeSamples, samples.Length, 0)) throw new InvalidDataException("audio_clip_data");
                clips.Add(asset.Id, clip);
                memory.Add(asset.Id, bytes);
                total += bytes;
            }
            catch { UnityEngine.Object.Destroy(clip); throw; }
        }
    }

    internal bool Play(string? assetId, float volume)
    {
        if (disposed || !HasClip(assetId) || !float.IsFinite(volume) || volume <= 0) return false;
        double clock = Time.realtimeSinceStartupAsDouble;
        voiceEnds.RemoveAll(until => until <= clock);
        if (voiceEnds.Count >= MaxVoices) return false;
        if (!source)
        {
            if (owner) UnityEngine.Object.Destroy(owner);
            owner = new GameObject("ChartsHub Visual Audio");
            UnityEngine.Object.DontDestroyOnLoad(owner);
            source = owner.AddComponent<AudioSource>();
            if (!source) throw new InvalidDataException("audio_source_creation");
            source.playOnAwake = false;
            source.loop = false;
            source.spatialBlend = 0;
            source.ignoreListenerPause = false;
        }
        var clip = clips[assetId!];
        AudioSource.PlayOneShotHelper(source!, clip, Math.Clamp(volume, 0, 1));
        voiceEnds.Add(clock + clip.length);
        return true;
    }

    internal void Stop()
    {
        if (source) source!.Stop();
        voiceEnds.Clear();
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        Stop();
        foreach (var clip in clips.Values) if (clip) UnityEngine.Object.Destroy(clip);
        clips.Clear();
        memory.Clear();
        if (owner) UnityEngine.Object.Destroy(owner);
        owner = null;
        source = null;
    }

    internal static bool TryReadWave(byte[] bytes, out float[] samples, out int channels, out int rate)
        => WavePcm.TryRead(bytes, out samples, out channels, out rate);
}
