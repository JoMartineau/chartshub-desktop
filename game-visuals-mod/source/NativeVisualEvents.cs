using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using HarmonyLib;
using Il2CppInterop.Runtime.InteropTypes;

namespace ChartsHub.CloneHero.Visuals;

internal sealed class NativeVisualEvents : IDisposable
{
    private static NativeVisualEvents? current;
    private readonly Action<string> publish;
    private readonly HarmonyLib.Harmony hooks = new("ca.chartshub.clonehero.visual-events");
    private readonly Dictionary<nint, int> combos = new();
    private nint nativeBase;
    [ThreadStatic] private static MissScope? miss;
    private sealed class MissScope
    {
        internal nint Engine, Note;
        internal ushort Before;
        internal bool Consumed;
    }
    internal bool Ready { get; private set; }
    internal long Hits { get; private set; }
    internal long Misses { get; private set; }
    internal int Combo { get; private set; }

    internal NativeVisualEvents(Action<string> callback) { publish = callback; }
    internal void Install()
    {
        nativeBase = Process.GetCurrentProcess().Modules.Cast<ProcessModule>().Single(module => string.Equals(module.ModuleName, "GameAssembly.dll", StringComparison.OrdinalIgnoreCase)).BaseAddress;
        var gameplay = AppDomain.CurrentDomain.GetAssemblies().Single(assembly => assembly.GetName().Name == "Il2CppCloneHero");
        var player = HookResolver.ResolveType(gameplay, "CloneHero.dll", "", "BasePlayer");
        var strikeCore = AppDomain.CurrentDomain.GetAssemblies().Single(assembly => assembly.GetName().Name == "Il2CppStrikeCore");
        var engine = HookResolver.ResolveType(strikeCore, "StrikeCore.dll", "", "ʿʶʴˀʴʾʵʵʶʳʲ");
        try
        {
            current = this;
            hooks.Patch(Verified(player, 0x06000B98, 1, 0x36E110), postfix: Callback(nameof(AcceptedHit)));
            hooks.Patch(Verified(player, 0x06000BAA, 0, 0x36CEB0), postfix: Callback(nameof(PlayerStarted)));
            hooks.Patch(Verified(player, 0x06000B99, 0, 0x36CE80), postfix: Callback(nameof(PlayerDestroyed)));
            hooks.Patch(Verified(engine, 0x06000714, 1, 0x20EF950), prefix: Callback(nameof(BeginMiss)), postfix: Callback(nameof(EndMiss)), finalizer: Callback(nameof(FinishMiss)));
            hooks.Patch(Verified(player, 0x06000B9B, 1, 0x36E730), postfix: Callback(nameof(PlayerMissed)));
            Ready = true;
        }
        catch { hooks.UnpatchSelf(); current = null; throw; }
    }
    private MethodInfo Verified(Type type, uint token, int arity, int rva)
    {
        var binding = HookResolver.Resolve(type, token, arity);
        if (binding.Method.ReturnType != typeof(void)) throw new InvalidDataException("event_signature");
        HookResolver.ValidateNativePointer(binding, nativeBase, rva);
        return binding.Method;
    }
    private static HarmonyMethod Callback(string name) => new(typeof(NativeVisualEvents), name);
    private static nint Pointer(object value) => value is Il2CppObjectBase instance ? instance.Pointer : 0;
    private static void PlayerStarted(object __instance)
    {
        if (current is not { } instance) return;
        instance.combos[Pointer(__instance)] = 0;
        instance.Combo = 0; instance.Hits = 0; instance.Misses = 0;
    }
    private static void PlayerDestroyed(object __instance) => current?.combos.Remove(Pointer(__instance));
    private static void AcceptedHit(object __instance)
    {
        if (current is not { Ready: true } instance) return;
        try
        {
            nint player = Pointer(__instance);
            if (player == 0) return;
            nint engine = Marshal.ReadIntPtr(player, 0x120);
            if (engine == 0) return;
            int combo = Marshal.ReadInt32(engine, 0x88);
            if (combo < 0 || combo > 10_000_000) return;
            int before = instance.combos.TryGetValue(player, out int previous) ? previous : 0;
            instance.combos[player] = combo; instance.Combo = combo; instance.Hits++;
            instance.publish("hit");
            if (combo / 100 > before / 100) instance.publish("combo");
        }
        catch { }
    }
    private static void BeginMiss(object __instance, object __0, out MissScope? __state)
    {
        __state = miss; miss = null;
        if (current?.Ready != true) return;
        try
        {
            nint engine = Pointer(__instance), note = Pointer(__0);
            if (engine != 0 && note != 0) miss = new MissScope { Engine = engine, Note = note, Before = unchecked((ushort)Marshal.ReadInt16(note, 0x84)) };
        }
        catch { }
    }
    private static void PlayerMissed(object __instance)
    {
        if (current is not { Ready: true } instance || miss is not { Consumed: false } scope) return;
        try
        {
            nint player = Pointer(__instance);
            if (player == 0 || Marshal.ReadIntPtr(player, 0x120) != scope.Engine) return;
            ushort after = unchecked((ushort)Marshal.ReadInt16(scope.Note, 0x84));
            if ((scope.Before & 3) != 0 || (after & 3) != 2) return;
            scope.Consumed = true; instance.Misses++; instance.Combo = 0; instance.combos[player] = 0;
            instance.publish("miss");
        }
        catch { }
    }
    private static void EndMiss(MissScope? __state) => miss = __state;
    private static Exception? FinishMiss(MissScope? __state, Exception? __exception) { miss = __state; return __exception; }
    public void Dispose() { Ready = false; hooks.UnpatchSelf(); if (current == this) current = null; combos.Clear(); }
}
