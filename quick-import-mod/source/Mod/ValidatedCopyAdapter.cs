namespace ChartsHub.QuickImport;

// Capability is opened only by Provider after all disposable-copy identity and
// isolation checks and an explicit validatedTestImport local setting.
internal sealed class ValidatedCopyAdapter : ISingleChartAdapter
{
    private readonly Func<NativeImportExperiment?> experiment;
    internal ValidatedCopyAdapter(string build, Func<NativeImportExperiment?> experiment)
    {
        Build = build;
        this.experiment = experiment;
    }
    public bool ImportValidated => experiment() is not null;
    public string Build { get; }
    public NativeOutcome Import(PreparedChart chart) => (experiment() ?? throw new ImportRejection("NATIVE_ADAPTER_NOT_READY")).ImportVerified(chart);
}
