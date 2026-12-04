using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using MelonLoader;
using UnityEngine;

[assembly: MelonInfo(typeof(ChartsHub.CloneHero.Visuals.VisualProvider), "ChartsHub Game Visuals", "0.1.24", "ChartsHub")]
[assembly: MelonGame(null, null)]

namespace ChartsHub.CloneHero.Visuals;

public sealed class VisualProvider : MelonMod
{
    internal const string GameHash = "c528a4e00fd14392e9c436ccd2c5a7ed5ff51907295c4d8cf2434b5175a0122f";
    internal const string MetadataHash = "ffaa221195ad5f91e3e4954cd52b1de3a58a4c4a9acc4a425248bc8aba326ae3";
    private readonly string sessionId = Guid.NewGuid().ToString("D");
    private readonly VisualRuntime runtime = new();
    private readonly VisualAudio audio = new();
    private NativeVisualEvents? nativeEvents;
    private VisualBridge? bridge;
    private VisualCommand? active;
    private ControllerControls? controls;
    private readonly Dictionary<(uint Pad, ushort Mask), bool> held = new();
    private object? quickAction;
    private readonly Queue<object> recentActions = new();
    private readonly object eventLock = new();
    private readonly Queue<string> pendingEvents = new(64);
    private string? lastRequest, lastUiActionId, error;
    private int appliedRevision;
    private bool initialized;
    private bool panelVisible;
    private bool panelAvailable;
    private bool lastCommandSucceeded;
    private bool roleDiscoveryPending;
    private long roleDiscoveryAt;
    private long lastPublish, lastDiscovery, lastController;
    private readonly Queue<double> frames = new();
    private double totalFrameMs, updateMs, renderMs;

    public override void OnInitializeMelon()
    {
        try
        {
            string root = Path.GetDirectoryName(Environment.ProcessPath)!;
            if (!OperatingSystem.IsWindows() || !Environment.Is64BitProcess
                || Digest(Path.Combine(root, "GameAssembly.dll")) != GameHash
                || Digest(Path.Combine(root, "Clone Hero_Data", "il2cpp_data", "Metadata", "global-metadata.dat")) != MetadataHash)
                throw new InvalidDataException("unsupported_game_build");
            bridge = new VisualBridge(root);
            try { nativeEvents = new NativeVisualEvents(QueueNativeEvent); nativeEvents.Install(); }
            catch { nativeEvents?.Dispose(); nativeEvents = null; }
            initialized = true;
            LoggerInstance.Msg("ChartsHub visual adapter ready for Clone Hero 1.1.0.6161. Waiting for a theme.");
        }
        catch (Exception problem)
        {
            error = problem is InvalidDataException ? problem.Message : "visual_adapter_unavailable";
            LoggerInstance.Warning("ChartsHub visual adapter could not start: " + error);
        }
    }
    public override void OnUpdate()
    {
        if (!initialized || bridge is null) return;
        long started = Stopwatch.GetTimestamp();
        try
        {
            bool changed = false;
            while (bridge.TryTake(out var command))
            {
                if (command is null) continue;
                changed = true;
                lastRequest = command.RequestId;
                lastCommandSucceeded = false;
                if (command.Controls is not null) { controls = command.Controls; held.Clear(); ScheduleRoleDiscovery(); }
                if (command.Action == "restore")
                {
                    runtime.Restore(); audio.Stop(); active = null; appliedRevision = command.Revision; error = null;
                    ScheduleRoleDiscovery();
                }
                else if (command.Action == "apply")
                {
                    command = command.WithOriginalAnimationsAndModels();
                    runtime.Apply(command);
                    if (VisualModel.AudioRuntimeAvailable && command.Allows("audio")) audio.Load(command.Assets);
                    active = command; appliedRevision = command.Revision; error = null;
                }
                else if (command.Action == "togglePanel") { panelVisible = !panelVisible; if (panelVisible) ScheduleRoleDiscovery(); }
                else if (command.Action == "trigger" && command.Event is { } eventName) Trigger(eventName);
                lastCommandSucceeded = true;
            }
            while (bridge.TryTakeAction(out var action))
            {
                if (action is null) continue;
                changed = true;
                lastUiActionId = action.Id;
                if (action.Action == "panelReady") { panelAvailable = true; ScheduleRoleDiscovery(); }
                else if (action.Action == "togglePanel") { panelAvailable = true; panelVisible = !panelVisible; if (panelVisible) ScheduleRoleDiscovery(); }
                else
                {
                    if (action.Action == "restoreOriginal") { runtime.Restore(); audio.Stop(); active = null; error = null; ScheduleRoleDiscovery(); }
                    if (action.Action == "edit") QueueQuickAction(new { id = action.Id, action = action.Action, element = action.Element, property = action.Property, value = action.Value });
                    else EmitQuickAction(action.Action, action.Id);
                }
            }
            for (int index = 0; index < 64; index++)
            {
                string eventName;
                lock (eventLock) { if (pendingEvents.Count == 0) break; eventName = pendingEvents.Dequeue(); }
                Trigger(eventName);
            }
            long now = Environment.TickCount64;
            if (now - lastController >= 45) { PollController(); lastController = now; }
            if (roleDiscoveryPending && now >= roleDiscoveryAt)
            {
                roleDiscoveryPending = false;
                runtime.DiscoverLogoTargetsReadOnly();
                runtime.DiscoverSectionHeadersReadOnly();
                runtime.DiscoverFlameTargetsReadOnly();
                runtime.DiscoverLightningTargetsReadOnly();
                runtime.DiscoverStarPowerTargetsReadOnly();
                runtime.DiscoverSustainTargetsReadOnly();
                runtime.DiscoverLayoutTargetsReadOnly();
                changed = true;
            }
            // Scene changes and explicit Apply discover new bindings; an infrequent
            // fallback catches late-created pools without allocating scene-wide arrays each second.
            if (runtime.Applied && now - lastDiscovery >= 15000) { runtime.Discover(); lastDiscovery = now; }
            if (changed || now - lastPublish >= 750) { Publish(changed); lastPublish = now; }
        }
        catch (Exception problem)
        {
            LoggerInstance.Error("Visual apply failed at " + runtime.DiagnosticPhase + ": " + problem);
            runtime.Restore(); audio.Stop(); active = null; lastCommandSucceeded = false;
            error = problem is InvalidDataException ? problem.Message : "native_apply_failed";
            Publish();
        }
        finally { updateMs = (Stopwatch.GetTimestamp() - started) * 1000d / Stopwatch.Frequency; }
    }
    public override void OnLateUpdate()
    {
        if (!initialized) return;
        long started = Stopwatch.GetTimestamp();
        try
        {
            runtime.Update();
            double duration = Time.unscaledDeltaTime * 1000;
            if (double.IsFinite(duration) && duration > 0 && duration < 10000)
            {
                frames.Enqueue(duration); totalFrameMs += duration;
                while (frames.Count > 120) totalFrameMs -= frames.Dequeue();
            }
        }
        catch (Exception problem) { LoggerInstance.Error("Visual render failed at " + runtime.DiagnosticPhase + ": " + problem); runtime.Restore(); audio.Stop(); active = null; lastCommandSucceeded = false; error = "native_render_failed"; }
        finally { renderMs = (Stopwatch.GetTimestamp() - started) * 1000d / Stopwatch.Frequency; }
    }
    public override void OnSceneWasLoaded(int buildIndex, string sceneName)
    {
        lastDiscovery = Environment.TickCount64 - 14000;
        ScheduleRoleDiscovery(1000);
    }
    private void ScheduleRoleDiscovery(int delayMs = 0)
    {
        long due = Environment.TickCount64 + delayMs;
        roleDiscoveryAt = roleDiscoveryPending ? Math.Min(roleDiscoveryAt, due) : due;
        roleDiscoveryPending = true;
    }
    private void EmitQuickAction(string action, string? id = null)
    {
        QueueQuickAction(new { id = id ?? Guid.NewGuid().ToString("D"), action });
    }
    private void QueueQuickAction(object action)
    {
        quickAction = action; recentActions.Enqueue(action);
        while (recentActions.Count > 32) recentActions.Dequeue();
    }
    private void PollController()
    {
        if (controls?.Enabled != true) return;
        for (uint pad = 0; pad < 4; pad++)
        {
            XInputState state;
            uint code;
            try { code = XInputGetState(pad, out state); } catch { return; }
            foreach (var binding in controls.Bindings)
            {
                var key = (pad, binding.Mask);
                bool pressed = code == 0 && (state.Gamepad.Buttons & binding.Mask) == binding.Mask;
                bool previous = held.TryGetValue(key, out bool before) && before;
                held[key] = pressed;
                if (pressed && !previous)
                {
                    if (binding.Action == "togglePanel") { panelVisible = !panelVisible; if (panelVisible) ScheduleRoleDiscovery(); }
                    else
                    {
                        if (binding.Action == "restoreOriginal") { runtime.Restore(); audio.Stop(); active = null; error = null; ScheduleRoleDiscovery(); }
                        EmitQuickAction(binding.Action);
                    }
                }
            }
        }
    }
    private void Publish(bool immediately = false)
    {
        if (bridge is null) return;
        double frameMs = frames.Count == 0 ? 0 : totalFrameMs / frames.Count;
        object? live = null;
        try
        {
            var manager = UnityEngine.Object.FindObjectOfType<Il2Cpp.GameManager>();
            if (manager)
                live = new { chartActive = manager.isSongPlaying && !manager.isSongOver, paused = manager.isPaused,
                    positionSeconds = manager.songTime, durationSeconds = manager.songLength, speed = manager.practiceSpeed,
                    players = manager.actualPlayerCount };
        }
        catch { }
        var unavailable = new HashSet<string>(StringComparer.Ordinal);
        if (active is not null)
        {
            foreach (var pair in active.Elements)
                if (pair.Value.AssetId is { } id && !active.Assets.ContainsKey(id)) unavailable.Add($"elements.{pair.Key}.assetId");
            if (active.Sounds is { } sound)
                foreach (var pair in new[] { ("hit", sound.Hit), ("miss", sound.Miss), ("starPower", sound.StarPower) })
                    if (pair.Item2 is not null && !audio.HasClip(pair.Item2)) unavailable.Add("sounds." + pair.Item1);
        }
        var capabilities = runtime.Capabilities
            .Where(key => VisualCommand.RetainsCapability(key) && !unavailable.Contains(key) && active?.AllowsCapability(key) != false).ToArray();
        var supported = new HashSet<string>(capabilities, StringComparer.Ordinal);
        string[] unsupported = (active?.Unsupported.Where(key => !supported.Contains(key)) ?? Enumerable.Empty<string>()).Concat(unavailable).Distinct().ToArray();
        bridge.Publish(new {
            protocol = 1, requestId = lastRequest, applied = lastCommandSucceeded, visualActive = runtime.Applied, appliedRevision,
            processId = Environment.ProcessId, sessionId, writtenAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            gameVersion = "1.1.0.6161", capabilities, unsupported,
            metrics = new { fps = frameMs == 0 ? 0 : 1000 / frameMs, frameMs, cpuMs = updateMs + renderMs,
                boundObjects = runtime.BoundObjects, matchedLaneSprites = runtime.MatchedLaneSprites },
            runtime = live, error = error ?? bridge.Error,
            profileId = active?.ProfileId, themeName = active?.Name,
            objectCounts = runtime.ObjectCounts, quickAction, quickActions = recentActions.ToArray(), panelVisible, panelAvailable, lastUiActionId,
            textColors = runtime.TextColorDiagnostics,
            logo = runtime.LogoDiagnostics,
            section = runtime.SectionDiagnostics,
            flames = runtime.FlameDiagnostics,
            lightning = runtime.LightningDiagnostics,
            starPower = runtime.StarPowerDiagnostics,
            starPowerMeter = runtime.StarPowerMeterDiagnostics,
            starPowerNotes = runtime.StarPowerNoteDiagnostics,
            activeStarPower = runtime.ActiveStarPowerDiagnostics,
            sparks = runtime.SparkDiagnostics,
            sustains = runtime.SustainDiagnostics,
            hudLayout = runtime.HudLayoutDiagnostics,
            highwayLines = runtime.HighwayLineDiagnostics,
            models = runtime.VisualModelDiagnostics,
            diagnostics = active?.DiagnosticWrites is { } writes ? new { allowedWrites = writes.OrderBy(value => value, StringComparer.Ordinal).ToArray() } : null,
            values = active?.Elements.ToDictionary(pair => pair.Key, pair => new { visible = pair.Value.Visible, color = pair.Value.Color,
                opacity = pair.Value.Opacity, scale = pair.Value.Scale }),
            nativeEvents = nativeEvents?.Ready == true ? new[] { "hit", "combo", "miss" } : Array.Empty<string>(),
            stats = new { hits = nativeEvents?.Hits, misses = nativeEvents?.Misses, combo = nativeEvents?.Combo }
        }, immediately);
    }
    public override void OnApplicationQuit()
    {
        runtime.Dispose(); active = null;
        audio.Dispose(); nativeEvents?.Dispose(); nativeEvents = null;
        if (bridge is not null) { Publish(); bridge.Dispose(); bridge = null; }
        initialized = false;
    }
    private static string Digest(string filename)
    {
        using var stream = File.OpenRead(filename);
        using var sha = SHA256.Create();
        return Convert.ToHexString(sha.ComputeHash(stream)).ToLowerInvariant();
    }
    private void Trigger(string eventName)
    {
        if (active is null || !runtime.Applied) return;
        runtime.Trigger(eventName);
        if (!VisualModel.AudioRuntimeAvailable || !active.Allows("audio") || active.Sounds is not { Enabled: true } sound) return;
        string? id = eventName switch { "hit" => sound.Hit, "miss" => sound.Miss, "starPower" => sound.StarPower, _ => null };
        if (id is not null) audio.Play(id, sound.Volume);
    }
    private void QueueNativeEvent(string eventName)
    {
        // Harmony callbacks only enqueue managed data. Every Unity audio/effect
        // action is drained by OnUpdate, even if the game changes callback threads.
        lock (eventLock) { if (pendingEvents.Count < 64) pendingEvents.Enqueue(eventName); }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct XInputGamepad
    {
        internal ushort Buttons;
        internal byte LeftTrigger, RightTrigger;
        internal short LeftX, LeftY, RightX, RightY;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct XInputState { internal uint Packet; internal XInputGamepad Gamepad; }
    [DllImport("xinput1_4.dll")]
    private static extern uint XInputGetState(uint userIndex, out XInputState state);
}
