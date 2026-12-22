using Swarm.Storage.Contracts;
using Swarm.Storage.Observer;
using Swarm.Storage.Planner;
using Swarm.Storage.Simulator;
using Swarm.Storage.Windows;

if (args is [] or ["--help"] or ["help"])
{
    WriteUsage();
    return 0;
}

using CancellationTokenSource shutdown = new();
Console.CancelKeyPress += (_, eventArgs) =>
{
    eventArgs.Cancel = true;
    shutdown.Cancel();
};

try
{
    return args[0] switch
    {
        "status" => WriteStatus(args[1..]),
        "inventory" => await InventoryAsync(args[1..], shutdown.Token),
        "serve" => await ServeAsync(args[1..], shutdown.Token),
        "observe" => await ObserveAsync(args[1..], shutdown.Token),
        "simulate" => await SimulateAsync(args[1..], shutdown.Token),
        "receipt" => Receipt(args[1..]),
        _ => UsageError("Unknown command.")
    };
}
catch (OperationCanceledException) when (shutdown.IsCancellationRequested)
{
    Console.Error.WriteLine("Operation cancelled.");
    return 130;
}
catch (CliUsageException exception)
{
    return UsageError(exception.Message);
}

static int WriteStatus(string[] arguments)
{
    if (arguments.Length != 0)
    {
        throw new CliUsageException("status accepts no arguments.");
    }

    Console.WriteLine(StorageJson.Serialize(new
    {
        Contract = "SwarmHomeStorageStatus/v1",
        OperatingSystem = OperatingSystem.IsWindows()
            ? "windows"
            : OperatingSystem.IsLinux() ? "linux" : "other",
        PhysicalDiskWrites = false,
        AutomaticExecution = false,
        WorkerEnabled = false,
        SourceRevision = "0.1.0"
    }));
    return 0;
}

static async Task<int> InventoryAsync(
    string[] arguments,
    CancellationToken cancellationToken)
{
    IStorageInventoryAdapter adapter = AdapterFor(arguments);
    StorageInventoryResult result =
        await adapter.ReadAsync(cancellationToken);
    Console.WriteLine(StorageJson.Serialize(result));
    return result.Accepted ? 0 : 2;
}

static async Task<int> ServeAsync(
    string[] arguments,
    CancellationToken cancellationToken)
{
    IStorageInventoryAdapter adapter = AdapterFor(arguments);
    StoragePipeServer server = new(
        "swarm-home-storage-v1",
        adapter,
        new StoragePlanner(),
        TimeProvider.System,
        StoragePipeServer.DefaultOperationTimeout);
    Console.Error.WriteLine(
        "Serving swarm-home-storage-v1; same-user access only; worker disabled.");
    await server.RunAsync(cancellationToken);
    return 0;
}

static async Task<int> ObserveAsync(
    string[] arguments,
    CancellationToken cancellationToken)
{
    IStorageInventoryAdapter adapter = AdapterFor(arguments);
    PeriodicStorageObserver observer = new(
        adapter,
        new(
            Enabled: true,
            PollIntervalSeconds: 60,
            OperationTimeoutSeconds: 30,
            MaxBackoffSeconds: 300),
        (inventory, token) =>
        {
            token.ThrowIfCancellationRequested();
            Console.WriteLine(StorageJson.Serialize(inventory));
            return Task.CompletedTask;
        });
    Console.Error.WriteLine(
        "Periodic observer explicitly enabled; output remains local.");
    await observer.RunAsync(cancellationToken);
    return 0;
}

static async Task<int> SimulateAsync(
    string[] arguments,
    CancellationToken cancellationToken)
{
    if (arguments.Length != 0)
    {
        throw new CliUsageException(
            "simulate accepts no paths or external inventory arguments.");
    }

    using IsolatedStorageSimulator simulator = new(new StoragePlanner());
    StorageSnapshot snapshot = MockSnapshot() with
    {
        Source = "storage.fixture",
        ObservedAt = DateTimeOffset.UtcNow,
    };
    await simulator.WriteManifestAsync(
        snapshot,
        StoragePolicy.ProvisionalDefaults with
        {
            MinimumFreeBytes = 0
        },
        DateTimeOffset.UtcNow,
        cancellationToken: cancellationToken);
    StorageSimulationReplayResult result =
        await simulator.ReplayAsync(cancellationToken);
    Console.WriteLine(StorageJson.Serialize(result));
    return result.Accepted ? 0 : 2;
}

static int Receipt(string[] arguments)
{
    if (arguments.Length != 0)
    {
        throw new CliUsageException(
            "receipt accepts no external source or path.");
    }

    DateTimeOffset observedAt = DateTimeOffset.UtcNow;
    DateTimeOffset evaluatedAt = observedAt.AddMilliseconds(1);
    StorageSnapshot snapshot = MockSnapshot() with
    {
        Source = "storage.fixture",
        ObservedAt = observedAt,
    };
    StorageLayoutPlan plan = new StoragePlanner().Plan(
        snapshot,
        StoragePolicy.ProvisionalDefaults with
        {
            MinimumFreeBytes = 0
        },
        evaluatedAt);
    StorageContinuityReceipt receipt =
        StorageContinuityReceiptFactory.Create(
            "receipt:storage:simulation:cli",
            snapshot,
            plan,
            evaluatedAt);
    Console.WriteLine(StorageJson.Serialize(receipt));
    return 0;
}

static IStorageInventoryAdapter AdapterFor(string[] arguments)
{
    string? source = ArgumentValue(arguments, "--source");
    return source switch
    {
        "windows" => new WindowsStorageInventoryAdapter(),
        "mock" => new FixtureStorageInventoryAdapter([MockSnapshot()]),
        _ => throw new CliUsageException(
            "Command requires --source windows or --source mock.")
    };
}

static StorageSnapshot MockSnapshot() =>
    new(
        StorageContractNames.Snapshot,
        $"node:sha256:{new string('d', 64)}",
        $"disk:sha256:{new string('e', 64)}",
        137_438_953_472,
        4096,
        DateTimeOffset.UtcNow,
        "storage.mock",
        "0.1.0",
        StorageMediaKind.Virtual,
        new(
            IdentityKnown: true,
            Removable: false,
            System: false,
            Boot: false,
            Recovery: false,
            ReadOnly: false));

static string? ArgumentValue(string[] arguments, string name)
{
    if (arguments.Length == 0)
    {
        return null;
    }

    if (
        arguments.Length != 2 ||
        !StringComparer.Ordinal.Equals(arguments[0], name))
    {
        throw new CliUsageException($"Expected only {name} followed by a value.");
    }

    return arguments[1];
}

static int UsageError(string message)
{
    Console.Error.WriteLine(message);
    WriteUsage();
    return 64;
}

static void WriteUsage()
{
    Console.Error.WriteLine(
        "Usage: Swarm.Storage.Cli status | " +
        "<inventory|serve|observe> --source <windows|mock> | simulate | receipt");
}

sealed class CliUsageException(string message) : Exception(message);
