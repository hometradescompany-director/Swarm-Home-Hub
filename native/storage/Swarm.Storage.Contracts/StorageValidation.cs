using System.Text.RegularExpressions;

namespace Swarm.Storage.Contracts;

public static partial class StorageValidation
{
    public static IReadOnlyList<StorageRefusal> ValidateSnapshot(
        StorageSnapshot snapshot)
    {
        List<StorageRefusal> refusals = [];
        if (
            !StringComparer.Ordinal.Equals(
                snapshot.Contract,
                StorageContractNames.Snapshot))
        {
            refusals.Add(Refuse("unsupported_snapshot_contract", "Snapshot contract is not supported."));
        }

        if (!IsSafeOpaqueRef(snapshot.NodeRef))
        {
            refusals.Add(Refuse("node_ref_invalid", "Node identity must be a bounded opaque reference."));
        }

        if (!IsSafeOpaqueRef(snapshot.DiskRef))
        {
            refusals.Add(Refuse("disk_ref_invalid", "Disk identity must be a bounded opaque reference."));
        }

        if (snapshot.CapacityBytes == 0)
        {
            refusals.Add(Refuse("empty_capacity", "Observed usable capacity is empty."));
        }

        if (snapshot.LogicalSectorBytes is not (512 or 4096))
        {
            refusals.Add(Refuse(
                "unsupported_logical_sector",
                "Logical sector must be exactly 512 or 4096 bytes."));
        }

        if (!IsPortableToken(snapshot.Source, 80))
        {
            refusals.Add(Refuse("source_invalid", "Snapshot source is missing or invalid."));
        }

        if (!IsPortableToken(snapshot.SourceRevision, 128))
        {
            refusals.Add(Refuse(
                "source_revision_invalid",
                "Snapshot source revision is missing or invalid."));
        }

        if (snapshot.ObservedAt.Offset != TimeSpan.Zero)
        {
            refusals.Add(Refuse(
                "observation_time_not_utc",
                "Snapshot observation time must be UTC."));
        }

        if (snapshot.Capabilities is null)
        {
            refusals.Add(Refuse(
                "device_capabilities_missing",
                "Device capability classification is required."));
        }
        else
        {
            if (!snapshot.Capabilities.IdentityKnown)
            {
                refusals.Add(Refuse(
                    "device_identity_unknown",
                    "Device identity could not be established without ambiguity."));
            }

            if (snapshot.Capabilities.Removable ||
                snapshot.MediaKind == StorageMediaKind.Removable)
            {
                refusals.Add(Refuse("removable_media", "Removable media is out of scope."));
            }

            if (snapshot.Capabilities.System)
            {
                refusals.Add(Refuse("system_device", "System media is protected."));
            }

            if (snapshot.Capabilities.Boot)
            {
                refusals.Add(Refuse("boot_device", "Boot media is protected."));
            }

            if (snapshot.Capabilities.Recovery)
            {
                refusals.Add(Refuse("recovery_device", "Recovery media is protected."));
            }

            if (snapshot.Capabilities.ReadOnly)
            {
                refusals.Add(Refuse("read_only_device", "Read-only media is unavailable for planning."));
            }
        }

        if (snapshot.MediaKind == StorageMediaKind.Unknown)
        {
            refusals.Add(Refuse(
                "device_class_unknown",
                "Device classification is unknown."));
        }

        return refusals;
    }

    public static IReadOnlyList<StorageRefusal> ValidatePolicy(StoragePolicy policy)
    {
        List<StorageRefusal> refusals = [];
        if (!StringComparer.Ordinal.Equals(policy.Contract, StorageContractNames.Policy))
        {
            refusals.Add(Refuse("unsupported_policy_contract", "Policy contract is not supported."));
        }

        if (policy.SchemaVersion != 1)
        {
            refusals.Add(Refuse("unsupported_schema_version", "Only schema version 1 is supported."));
        }

        if (policy.PolicyVersion < 1)
        {
            refusals.Add(Refuse("policy_version_invalid", "Policy version must be positive."));
        }

        if (policy.AlignmentBytes == 0)
        {
            refusals.Add(Refuse("alignment_invalid", "Alignment must be positive."));
        }

        if (policy.HeadroomPercent is < 10 or > 30)
        {
            refusals.Add(Refuse(
                "headroom_percent_invalid",
                "Headroom percent must be from 10 through 30."));
        }

        if (policy.CacheQuotaPercent is < 0 or > 50)
        {
            refusals.Add(Refuse(
                "cache_quota_invalid",
                "Cache quota percent must be from 0 through 50."));
        }

        if (policy.EvidenceQuotaPercent is < 5 or > 60)
        {
            refusals.Add(Refuse(
                "evidence_quota_invalid",
                "Evidence quota percent must be from 5 through 60."));
        }

        if (
            policy.CacheQuotaPercent > 100 - policy.EvidenceQuotaPercent)
        {
            refusals.Add(Refuse(
                "quota_sum_invalid",
                "Evidence and cache quotas cannot exceed 100 percent."));
        }

        if (policy.MaxSnapshotAgeSeconds is < 1 or > 86400)
        {
            refusals.Add(Refuse(
                "snapshot_age_policy_invalid",
                "Maximum snapshot age must be from 1 through 86400 seconds."));
        }

        return refusals;
    }

    public static bool IsSafeOpaqueRef(string? value) =>
        value is not null &&
        value.Length is >= 1 and <= 256 &&
        SafeOpaqueRef().IsMatch(value);

    public static bool IsOpaqueHashedDiskRef(string? value)
    {
        const string prefix = "disk:";
        return value is not null &&
            value.StartsWith(prefix, StringComparison.Ordinal) &&
            StorageDigest.IsSha256(value[prefix.Length..]);
    }

    public static bool IsPortableToken(string? value, int maximumLength)
    {
        if (
            value is null ||
            value.Length is < 1 ||
            value.Length > maximumLength ||
            !char.IsAsciiLetterOrDigit(value[0]))
        {
            return false;
        }

        return value.All(character =>
            char.IsAsciiLetterOrDigit(character) ||
            character is '.' or '_' or '-');
    }

    private static StorageRefusal Refuse(string code, string detail) =>
        new(code, detail);

    [GeneratedRegex(
        "^[A-Za-z0-9][A-Za-z0-9:._-]{0,255}$",
        RegexOptions.CultureInvariant)]
    private static partial Regex SafeOpaqueRef();
}
