namespace ChartsHub.QuickImport;

internal readonly record struct ImportBinding(uint Token, int Rva);

internal sealed record ImportBuildProfile(
    string Build, string GameVersion, string GameAssemblySha256, string MetadataSha256,
    ImportBinding ConstructEntry, ImportBinding ParseEntry, ImportBinding FinalizeMetadata,
    ImportBinding ValidateChart, ImportBinding ReadChartPath, ImportBinding Add, ImportBinding Remove,
    ImportBinding RebuildViews, ImportBinding SaveCache, ImportBinding SerializeTables,
    ImportBinding SerializeEntry, ImportBinding CacheHashToArray, ImportBinding MenuEnabled,
    ImportBinding RefreshMenu, ImportBinding ApplySort, ImportBinding LocalizationInstance,
    ImportBinding Localize, ImportBinding Count, ImportBinding ConstructMetadata,
    ImportBinding ReadPersistentPath, ImportBinding LoadCache, ImportBinding MenuDisabled)
{
    internal const string ExecutableSha256 = "3ff57876872fdeac94cf88052a69b19e70c7fc58a70919353c9bfcf64dfd2c87";

    private static readonly ImportBuildProfile[] Supported =
    {
        new("CH-1.1.0.6142-win-x64-12bc21e5a88a2fc9", "1.1.0.6142",
            "12bc21e5a88a2fc9abc259d5d67f24835145eabca6c3f863b075ba37ad75f197",
            "5f14231810f2641639167eb72956e85cced2f36cb4a84682bdefb1e9da3e3d42",
            ConstructEntry: new(0x06000960, 0x35fc60), ParseEntry: new(0x0600095f, 0x35b5d0),
            FinalizeMetadata: new(0x06000926, 0x35ace0), ValidateChart: new(0x06003066, 0x27e730),
            ReadChartPath: new(0x06000929, 0x3602c0), Add: new(0x06001e42, 0x171d30),
            Remove: new(0x06001e3c, 0x1726f0), RebuildViews: new(0x06001e68, 0x1719f0),
            SaveCache: new(0x0600306e, 0x27f4b0), SerializeTables: new(0x06001e52, 0x1716f0),
            SerializeEntry: new(0x06000942, 0x35f050), CacheHashToArray: new(0x0600027c, 0x20fa600),
            MenuEnabled: new(0x06000fc7, 0x883f0), RefreshMenu: new(0x06000fb2, 0x89080),
            ApplySort: new(0x06001e49, 0x16fef0), LocalizationInstance: new(0x0600187b, 0x12f120),
            Localize: new(0x0600187c, 0x12ee30), Count: new(0x06001e30, 0x173740),
            ConstructMetadata: new(0x06002427, 0x5570), ReadPersistentPath: new(0x060000fc, 0x2859290),
            LoadCache: new(0x06003086, 0x27da30), MenuDisabled: new(0x06000fcb, 0x882b0)),
        new("CH-1.1.0.6161-win-x64-c528a4e00fd14392", "1.1.0.6161",
            "c528a4e00fd14392e9c436ccd2c5a7ed5ff51907295c4d8cf2434b5175a0122f",
            "ffaa221195ad5f91e3e4954cd52b1de3a58a4c4a9acc4a425248bc8aba326ae3",
            ConstructEntry: new(0x06003abd, 0x326e70), ParseEntry: new(0x06003ac8, 0x3227d0),
            FinalizeMetadata: new(0x06003ade, 0x321530), ValidateChart: new(0x060015b8, 0xc6e50),
            ReadChartPath: new(0x06003afc, 0x327550), Add: new(0x06003375, 0x2c5c80),
            Remove: new(0x0600338d, 0x2c6650), RebuildViews: new(0x06003359, 0x2c58f0),
            SaveCache: new(0x060015aa, 0xc97b0), SerializeTables: new(0x06003366, 0x2c55f0),
            SerializeEntry: new(0x06003ac6, 0x326260), CacheHashToArray: new(0x060005e3, 0x20e0de0),
            MenuEnabled: new(0x06002d72, 0x2426a0), RefreshMenu: new(0x06002d6e, 0x243290),
            ApplySort: new(0x06003354, 0x2c3df0), LocalizationInstance: new(0x06001b6b, 0x133010),
            Localize: new(0x06001b6e, 0x132d70), Count: new(0x06003350, 0x2c76a0),
            ConstructMetadata: new(0x06001394, 0x57b0), ReadPersistentPath: new(0x060000fc, 0x2879280),
            LoadCache: new(0x060015b0, 0xc60b0), MenuDisabled: new(0x06002d62, 0x242560)),
    };

    internal static ImportBuildProfile Resolve(string executable, string gameAssembly, string metadata) =>
        (executable == ExecutableSha256
            ? Array.Find(Supported, profile => profile.GameAssemblySha256 == gameAssembly && profile.MetadataSha256 == metadata)
            : null) ?? throw new ImportRejection("UNRECOGNIZED_CLONE_HERO_BUILD");
}
