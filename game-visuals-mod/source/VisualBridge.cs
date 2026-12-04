using System.Collections.Concurrent;
using System.Text.Json;

namespace ChartsHub.CloneHero.Visuals;

internal sealed record QuickAction(string Id, string Action, string? Element = null, string? Property = null, object? Value = null);

internal sealed class VisualBridge : IDisposable
{
    private readonly string directory;
    private readonly DateTime processStartedAt = System.Diagnostics.Process.GetCurrentProcess().StartTime.ToUniversalTime();
    private readonly ConcurrentQueue<VisualCommand> commands = new();
    private readonly ConcurrentQueue<QuickAction> quickActions = new();
    private readonly CancellationTokenSource stopped = new();
    private readonly AutoResetEvent changed = new(false);
    private int urgent;
    private readonly Thread worker;
    private byte[]? status;
    private string lastCommand = "", lastAction = "";
    private string? error;
    internal string? Error => Volatile.Read(ref error);

    internal VisualBridge(string root)
    {
        directory = Path.Combine(root, "UserData", "ChartsHubGameVisuals");
        Directory.CreateDirectory(directory);
        if (new DirectoryInfo(directory).LinkTarget is not null) throw new InvalidDataException("transport_directory");
        worker = new Thread(Work) { IsBackground = true, Name = "ChartsHub visuals file transport" };
        worker.Start();
    }

    internal bool TryTake(out VisualCommand? command) => commands.TryDequeue(out command);
    internal bool TryTakeAction(out QuickAction? action) => quickActions.TryDequeue(out action);
    internal void Publish(object snapshot, bool immediately = false)
    {
        byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(snapshot);
        if (bytes.Length > VisualModel.MaxBytes) throw new InvalidDataException("status_size");
        Interlocked.Exchange(ref status, bytes);
        if (immediately) { Interlocked.Exchange(ref urgent, 1); changed.Set(); }
    }
    private void Work()
    {
        long lastWrite = 0;
        WaitHandle[] waits = { stopped.Token.WaitHandle, changed };
        while (!stopped.IsCancellationRequested)
        {
            try { ReadCommand(); ReadQuickAction(); }
            catch (Exception problem) { Volatile.Write(ref error, problem is InvalidDataException ? problem.Message : "command_unavailable"); }
            long now = Environment.TickCount64;
            if (Interlocked.Exchange(ref urgent, 0) != 0 || now - lastWrite >= 750)
            {
                var bytes = Volatile.Read(ref status);
                if (bytes is not null)
                {
                    try
                    {
                        WriteAtomic("state.json", bytes);
                        lastWrite = now;
                        if (Error == "status_write") Volatile.Write(ref error, null);
                    }
                    catch { Volatile.Write(ref error, "status_write"); }
                }
            }
            WaitHandle.WaitAny(waits, 200);
        }
        try { var bytes = Volatile.Read(ref status); if (bytes is not null) WriteAtomic("state.json", bytes); } catch { }
    }
    private void ReadCommand()
    {
        string filename = Path.Combine(directory, "command.json");
        if (File.GetLastWriteTimeUtc(filename) < processStartedAt) return;
        byte[]? bytes = Read(filename, VisualModel.MaxBytes);
        if (bytes is null) return;
        using var header = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 32 });
        if (!header.RootElement.TryGetProperty("requestId", out var id)) throw new InvalidDataException("command_id");
        string? value = id.GetString();
        if (value == lastCommand) return;
        var command = VisualModel.Parse(bytes);
        while (commands.Count >= 4) commands.TryDequeue(out _);
        commands.Enqueue(command); lastCommand = command.RequestId;
        Volatile.Write(ref error, null);
    }
    private void ReadQuickAction()
    {
        string filename = Path.Combine(directory, "ui-action.json");
        if (File.GetLastWriteTimeUtc(filename) < processStartedAt) return;
        byte[]? bytes = Read(filename, 4096);
        if (bytes is null) return;
        using var document = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 12 });
        var root = document.RootElement;
        if (!root.TryGetProperty("protocol", out var protocol) || protocol.GetInt32() != 1
            || !root.TryGetProperty("id", out var id) || !Guid.TryParseExact(id.GetString(), "D", out _)
            || !root.TryGetProperty("action", out var action)) throw new InvalidDataException("quick_action");
        string actionId = id.GetString()!, name = action.GetString() ?? "";
        if (actionId == lastAction) return;
        // Full editor commands are consumed directly by the running desktop
        // host, which validates their narrow theme-only command schema. The
        // native transport never executes them or turns them into game input.
        if (name == "command")
        {
            if (!root.TryGetProperty("value", out var envelope) || envelope.ValueKind != JsonValueKind.Object
                || !envelope.TryGetProperty("command", out var commandName) || commandName.ValueKind != JsonValueKind.String
                || commandName.GetString() is not { Length: > 11 and <= 80 } command || !command.StartsWith("gameEditor.", StringComparison.Ordinal))
                throw new InvalidDataException("quick_command");
            lastAction = actionId;
            Volatile.Write(ref error, null);
            return;
        }
        if (name is not ("panelReady" or "togglePanel" or "toggleEditor" or "undo" or "redo" or "apply" or "restoreOriginal" or "nextProfile" or "previousProfile" or "toggleEffects" or "edit"))
            throw new InvalidDataException("quick_action");
        string? element = null, property = null;
        object? selected = null;
        if (name == "edit")
        {
            element = root.TryGetProperty("element", out var group) ? group.GetString() : null;
            property = root.TryGetProperty("property", out var field) ? field.GetString() : null;
            if (element is null || !VisualModel.Categories.Contains(element) || !root.TryGetProperty("value", out var value)) throw new InvalidDataException("quick_edit");
            selected = property switch {
                "visible" when value.ValueKind is JsonValueKind.True or JsonValueKind.False => value.GetBoolean(),
                "opacity" when value.TryGetDouble(out var number) && double.IsFinite(number) && number is >= 0 and <= 1 => number,
                "scale" when value.TryGetDouble(out var number) && double.IsFinite(number) && number is >= .25 and <= 3 => number,
                _ => throw new InvalidDataException("quick_edit")
            };
        }
        while (quickActions.Count >= 8) quickActions.TryDequeue(out _);
        quickActions.Enqueue(new QuickAction(actionId, name, element, property, selected)); lastAction = actionId;
    }
    private static byte[]? Read(string path, int limit)
    {
        var before = new FileInfo(path);
        if (!before.Exists) return null;
        if (before.LinkTarget is not null || before.Length < 2 || before.Length > limit) throw new InvalidDataException("transport_file");
        using var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (input.Length > limit) throw new InvalidDataException("transport_size");
        byte[] bytes = new byte[input.Length];
        int total = 0;
        while (total < bytes.Length)
        {
            int amount = input.Read(bytes, total, bytes.Length - total);
            if (amount == 0) throw new InvalidDataException("transport_partial");
            total += amount;
        }
        return bytes;
    }
    private void WriteAtomic(string name, byte[] bytes)
    {
        string temporary = Path.Combine(directory, ".visuals-" + Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            { stream.Write(bytes); stream.Flush(true); }
            string destination = Path.Combine(directory, name);
            if (File.Exists(destination) && new FileInfo(destination).LinkTarget is not null) throw new InvalidDataException("transport_replaced");
            File.Move(temporary, destination, true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }
    public void Dispose()
    {
        stopped.Cancel();
        changed.Set();
        if (Thread.CurrentThread != worker) worker.Join(2500);
        changed.Dispose();
        stopped.Dispose();
    }
}
