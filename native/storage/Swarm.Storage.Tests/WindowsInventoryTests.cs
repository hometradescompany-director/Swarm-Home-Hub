using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;
using Swarm.Storage.Windows;

namespace Swarm.Storage.Tests;

public static class WindowsInventoryTests
{
    private static readonly DateTimeOffset ObservedAt =
        new(2026, 12, 7, 20, 0, 0, TimeSpan.Zero);

    public static IEnumerable<(string Name, Action Test)> All()
    {
        yield return ("windows: read-only records become opaque snapshots", MapsOpaqueSnapshots);
        yield return ("windows: protected flags are planner refusals", PreservesProtectedFlags);
        yield return ("windows: unsupported platform refuses before probing", RefusesNonWindows);
        yield return ("windows: duplicate identity refuses whole inventory", RefusesDuplicates);
        yield return ("windows: malformed output refuses whole inventory", RefusesMalformedOutput);
        yield return ("windows: permission failure is a typed refusal", MapsPermissionFailure);
        yield return ("windows: bounded probe timeout is explicit", MapsTimeout);
        yield return ("windows: fixture adapter does not probe a host", FixtureIsPure);
    }

    private static void MapsOpaqueSnapshots()
    {
        StorageInventoryResult result = Adapter(
            new FixedProbe(GoodInventory())).ReadAsync().GetAwaiter().GetResult();

        Check.True(result.Accepted, "Supported Windows inventory must be accepted.");
        Check.Equal(1, result.Snapshots.Count, "One opaque snapshot was expected.");
        StorageSnapshot snapshot = result.Snapshots[0];
        Check.True(
            snapshot.NodeRef.StartsWith("node:sha256:", StringComparison.Ordinal),
            "Node identity must be hashed.");
        Check.True(
            snapshot.DiskRef.StartsWith("disk:sha256:", StringComparison.Ordinal),
            "Disk identity must be hashed.");
        string output = StorageJson.CanonicalSerialize(result);
        Check.False(output.Contains("private-drive-secret", StringComparison.Ordinal),
            "Raw disk identity must not cross the inventory boundary.");
        Check.False(output.Contains("PRIVATE-NODE", StringComparison.Ordinal),
            "Raw node identity must not cross the inventory boundary.");
    }

    private static void PreservesProtectedFlags()
    {
        string inventory = GoodInventory()
            .Replace("\"is_boot\":false", "\"is_boot\":true", StringComparison.Ordinal);
        StorageInventoryResult result = Adapter(
            new FixedProbe(inventory)).ReadAsync().GetAwaiter().GetResult();
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            result.Snapshots[0],
            Policy(),
            ObservedAt.AddMinutes(1));

        Check.False(plan.Accepted, "A boot disk must remain fail closed.");
        Check.True(
            plan.Refusals.Any(item => item.Code == "boot_device"),
            "Boot disk refusal must be typed.");
    }

    private static void RefusesNonWindows()
    {
        CountingProbe probe = new(new(0, GoodInventory(), ""));
        StorageInventoryResult result = Adapter(probe, platformIsWindows: false)
            .ReadAsync().GetAwaiter().GetResult();

        Check.False(result.Accepted, "Non-Windows inventory must be refused.");
        Check.Equal(0, probe.Calls, "Unsupported platforms must not start a probe.");
        Check.Equal(
            "windows_platform_required",
            result.Refusals[0].Code,
            "Unsupported platform refusal must be stable.");
    }

    private static void RefusesDuplicates()
    {
        string result = $"[{GoodInventory().Trim()}, {GoodInventory().Trim()}]";
        StorageInventoryResult inventory = Adapter(
            new FixedProbe(result)).ReadAsync().GetAwaiter().GetResult();

        Check.False(inventory.Accepted, "Duplicate disk identities must refuse inventory.");
        Check.Equal(
            "windows_duplicate_disk_identity",
            inventory.Refusals[0].Code,
            "Duplicate identity refusal must be stable.");
    }

    private static void RefusesMalformedOutput()
    {
        StorageInventoryResult result = Adapter(
            new FixedProbe("{\"not\":\"a disk\"}"))
            .ReadAsync().GetAwaiter().GetResult();

        Check.False(result.Accepted, "Malformed adapter output must be refused.");
        Check.Equal(
            "windows_inventory_malformed",
            result.Refusals[0].Code,
            "Malformed output refusal must be stable.");
    }

    private static void MapsPermissionFailure()
    {
        StorageInventoryResult result = Adapter(
            new FixedProbe(new WindowsStorageProbeResult(
                1,
                "",
                "UnauthorizedAccessException C:\\private\\path")))
            .ReadAsync().GetAwaiter().GetResult();

        Check.Equal(
            "windows_inventory_permission_denied",
            result.Refusals[0].Code,
            "Permission refusal must be stable.");
        Check.False(
            StorageJson.Serialize(result).Contains("C:\\private", StringComparison.Ordinal),
            "Probe error details must not be exported.");
    }

    private static void MapsTimeout()
    {
        TimeoutProbe probe = new();
        WindowsStorageInventoryAdapter adapter = new(
            probe,
            new FixedTimeProvider(ObservedAt),
            TimeSpan.FromMilliseconds(20),
            "PRIVATE-NODE",
            platformIsWindows: true);
        StorageInventoryResult result =
            adapter.ReadAsync().GetAwaiter().GetResult();

        Check.Equal(
            "windows_inventory_timeout",
            result.Refusals[0].Code,
            "Probe timeout must be explicit.");
    }

    private static void FixtureIsPure()
    {
        StorageSnapshot fixture = new(
            StorageContractNames.Snapshot,
            "node:fixture",
            "disk:fixture",
            1_073_741_824,
            512,
            ObservedAt,
            "storage.fixture",
            "test",
            StorageMediaKind.Virtual,
            new(true, false, false, false, false, false));

        StorageInventoryResult result = new FixtureStorageInventoryAdapter([fixture])
            .ReadAsync().GetAwaiter().GetResult();

        Check.True(result.Accepted, "Fixture inventory must be accepted.");
        Check.Equal(fixture, result.Snapshots[0], "Fixture must be unchanged.");
    }

    private static WindowsStorageInventoryAdapter Adapter(
        IWindowsStorageProbe probe,
        bool platformIsWindows = true) =>
        new(
            probe,
            new FixedTimeProvider(ObservedAt),
            TimeSpan.FromSeconds(1),
            "PRIVATE-NODE",
            platformIsWindows);

    private static StoragePolicy Policy() =>
        StoragePolicy.ProvisionalDefaults with { MinimumFreeBytes = 0 };

    private static string GoodInventory() => """
        {
          "identity":"private-drive-secret",
          "capacity_bytes":"1099511627776",
          "logical_sector_bytes":4096,
          "identity_known":true,
          "classification_known":true,
          "bus_type":"NVMe",
          "is_removable":false,
          "is_virtual":false,
          "is_system":false,
          "is_boot":false,
          "is_recovery":false,
          "is_read_only":false
        }
        """;

    private sealed class FixedProbe(string output) : IWindowsStorageProbe
    {
        private readonly WindowsStorageProbeResult _result = new(0, output, "");

        public FixedProbe(WindowsStorageProbeResult result)
            : this(result.StandardOutput) =>
            _result = result;

        public Task<WindowsStorageProbeResult> ReadAsync(
            CancellationToken cancellationToken) =>
            Task.FromResult(_result);
    }

    private sealed class CountingProbe(WindowsStorageProbeResult result)
        : IWindowsStorageProbe
    {
        public int Calls { get; private set; }

        public Task<WindowsStorageProbeResult> ReadAsync(
            CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(result);
        }
    }

    private sealed class TimeoutProbe : IWindowsStorageProbe
    {
        public async Task<WindowsStorageProbeResult> ReadAsync(
            CancellationToken cancellationToken)
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            throw new InvalidOperationException("Unreachable.");
        }
    }

    private sealed class FixedTimeProvider(DateTimeOffset value) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => value;
    }
}
