using System.ComponentModel;
using System.Text.Json;
using Swarm.Storage.Contracts;

namespace Swarm.Storage.Windows;

public sealed class WindowsStorageInventoryAdapter : IStorageInventoryAdapter
{
    public static readonly TimeSpan DefaultTimeout = TimeSpan.FromSeconds(30);

    private readonly IWindowsStorageProbe _probe;
    private readonly TimeProvider _timeProvider;
    private readonly TimeSpan _timeout;
    private readonly string _nodeIdentity;
    private readonly bool _platformIsWindows;

    public WindowsStorageInventoryAdapter()
        : this(
            new WindowsPowerShellStorageProbe(),
            TimeProvider.System,
            DefaultTimeout,
            Environment.MachineName,
            OperatingSystem.IsWindows())
    {
    }

    public WindowsStorageInventoryAdapter(
        IWindowsStorageProbe probe,
        TimeProvider timeProvider,
        TimeSpan timeout,
        string nodeIdentity,
        bool platformIsWindows)
    {
        ArgumentNullException.ThrowIfNull(probe);
        ArgumentNullException.ThrowIfNull(timeProvider);
        if (timeout <= TimeSpan.Zero || timeout > TimeSpan.FromMinutes(2))
        {
            throw new ArgumentOutOfRangeException(
                nameof(timeout),
                "Windows inventory timeout must be greater than zero and at most two minutes.");
        }

        _probe = probe;
        _timeProvider = timeProvider;
        _timeout = timeout;
        _nodeIdentity = nodeIdentity;
        _platformIsWindows = platformIsWindows;
    }

    public async Task<StorageInventoryResult> ReadAsync(
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (!_platformIsWindows)
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_platform_required",
                "Windows inventory is unsupported on this operating system."));
        }

        WindowsStorageProbeResult probeResult;
        using CancellationTokenSource timeout =
            new(_timeout);
        using CancellationTokenSource linked =
            CancellationTokenSource.CreateLinkedTokenSource(
                cancellationToken,
                timeout.Token);
        try
        {
            probeResult = await _probe.ReadAsync(linked.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (
            timeout.IsCancellationRequested &&
            !cancellationToken.IsCancellationRequested)
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_inventory_timeout",
                "Read-only Windows inventory exceeded its bounded operation time."));
        }
        catch (Win32Exception)
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_probe_unavailable",
                "The fixed Windows Storage Management probe is unavailable."));
        }

        if (probeResult.ExitCode != 0)
        {
            string code = probeResult.StandardError.Contains(
                "Access is denied",
                StringComparison.OrdinalIgnoreCase)
                || probeResult.StandardError.Contains(
                    "UnauthorizedAccessException",
                    StringComparison.OrdinalIgnoreCase)
                ? "windows_inventory_permission_denied"
                : "windows_inventory_failed";
            return StorageInventoryResult.Refused(new StorageRefusal(
                code,
                "Windows Storage Management refused the read-only inventory."));
        }

        if (string.IsNullOrWhiteSpace(probeResult.StandardOutput))
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_inventory_empty_output",
                "Windows Storage Management returned no inventory frame."));
        }

        IReadOnlyList<WindowsDiskProbeRecord>? records;
        try
        {
            JsonElement element = JsonSerializer.Deserialize<JsonElement>(
                probeResult.StandardOutput);
            records = element.ValueKind == JsonValueKind.Array
                ? StorageJson.Deserialize<List<WindowsDiskProbeRecord>>(
                    probeResult.StandardOutput)
                : [StorageJson.Deserialize<WindowsDiskProbeRecord>(
                    probeResult.StandardOutput)];
        }
        catch (JsonException)
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_inventory_malformed",
                "Windows Storage Management returned an unsupported inventory shape."));
        }

        if (records is null || records.Count == 0)
        {
            return StorageInventoryResult.Refused(new StorageRefusal(
                "windows_media_not_found",
                "Windows Storage Management observed no media."));
        }

        string nodeRef = OpaqueRef("node", _nodeIdentity);
        DateTimeOffset observedAt = _timeProvider.GetUtcNow();
        HashSet<string> diskIdentities = new(StringComparer.Ordinal);
        List<StorageSnapshot> snapshots = [];
        foreach (WindowsDiskProbeRecord record in records)
        {
            if (!diskIdentities.Add(record.Identity))
            {
                return StorageInventoryResult.Refused(new StorageRefusal(
                    "windows_duplicate_disk_identity",
                    "Windows Storage Management returned an ambiguous duplicate disk identity."));
            }

            snapshots.Add(new(
                StorageContractNames.Snapshot,
                nodeRef,
                OpaqueRef("disk", nodeRef + "\n" + record.Identity),
                record.CapacityBytes,
                record.LogicalSectorBytes,
                observedAt,
                "windows-storage-management",
                "read-only-probe-v1",
                ClassifyMedia(record),
                new(
                    IdentityKnown: record.IdentityKnown,
                    Removable: record.IsRemovable,
                    System: record.IsSystem,
                    Boot: record.IsBoot,
                    Recovery: record.IsRecovery,
                    ReadOnly: record.IsReadOnly)));
        }

        return StorageInventoryResult.Success(snapshots);
    }

    private static string OpaqueRef(string kind, string identity)
    {
        string digest = StorageDigest.Sha256(identity);
        return kind + ":" + digest;
    }

    private static StorageMediaKind ClassifyMedia(
        WindowsDiskProbeRecord record)
    {
        if (!record.ClassificationKnown)
        {
            return StorageMediaKind.Unknown;
        }

        if (record.IsRemovable)
        {
            return StorageMediaKind.Removable;
        }

        return record.IsVirtual
            ? StorageMediaKind.Virtual
            : StorageMediaKind.Fixed;
    }
}

internal sealed record WindowsDiskProbeRecord(
    string Identity,
    ulong CapacityBytes,
    uint LogicalSectorBytes,
    bool IdentityKnown,
    bool ClassificationKnown,
    string BusType,
    bool IsRemovable,
    bool IsVirtual,
    bool IsSystem,
    bool IsBoot,
    bool IsRecovery,
    bool IsReadOnly
);
