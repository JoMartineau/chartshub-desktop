using System.Runtime.InteropServices;

namespace ChartsHub.CloneHero.Telemetry;

// Audio/Video completion loads the Settings class pointer from the selected
// adapter's RVA, then static_fields+0xB8 and its
// Audio+0x18/Video+0x20 config object. The native setter stores int milliseconds
// at config+0x10 before committing AudioFinished2/VideoFinished4.
// This reads populated native fields only; no generated initializer, game
// getter, setter, class initialization, formula or hardware estimate is called.
internal static class NativeCalibrationSettings
{
    internal static int? Read(nint nativeBase, int settingsClassPointerRva, int beforeStage)
    {
        if (nativeBase == 0 || settingsClassPointerRva <= 0 || beforeStage is not (1 or 3)) return null;
        nint klass = Marshal.ReadIntPtr(nativeBase + settingsClassPointerRva);
        if (klass == 0) return null;
        nint statics = Marshal.ReadIntPtr(klass, 0xB8);
        if (statics == 0) return null;
        nint config = Marshal.ReadIntPtr(statics, beforeStage == 1 ? 0x18 : 0x20);
        if (config == 0) return null;
        int value = Marshal.ReadInt32(config, 0x10);
        return value is >= -2000 and <= 2000 ? value : null;
    }
}
