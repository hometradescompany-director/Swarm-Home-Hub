using System.Text;
using System.Text.Json;
using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;

namespace Swarm.Storage.Simulator;

public sealed class IsolatedStorageSimulator : IDisposable
{
    private const int MaximumManifestBytes = 65_536;
    private const string ArtifactName = "synthetic-geometry-v1.json";
    private const string StagingSuffix = ".writing";

    private readonly StoragePlanner _planner;
    private readonly string _workspace;
    private bool _disposed;

    public IsolatedStorageSimulator(StoragePlanner planner)
    {
        ArgumentNullException.ThrowIfNull(planner);
        _planner = planner;
        _workspace = Directory.CreateTempSubdirectory(
            "swarm-storage-simulator-").FullName;
    }

    public async Task<StorageSimulationManifest> WriteManifestAsync(
        StorageSnapshot syntheticSnapshot,
        StoragePolicy policy,
        DateTimeOffset evaluatedAt,
        bool interruptAfterHeader = false,
        CancellationToken cancellationToken = default)
    {
        ThrowIfDisposed();
        AssertSyntheticBoundary(syntheticSnapshot);
        StorageSimulationManifest manifest = CreateManifest(
            syntheticSnapshot,
            policy,
            evaluatedAt);
        byte[] bytes = Encoding.UTF8.GetBytes(
            StorageJson.CanonicalSerialize(manifest));
        if (bytes.Length is < 1 or > MaximumManifestBytes)
        {
            throw new StorageSimulationBoundaryException(
                "Synthetic manifest exceeds the bounded simulator artifact size.");
        }

        string stagingPath = StagingPath;
        await using FileStream stream = new(
            stagingPath,
            FileMode.CreateNew,
            FileAccess.Write,
            FileShare.None,
            bufferSize: 4096,
            FileOptions.Asynchronous | FileOptions.WriteThrough);
        int bytesToWrite = interruptAfterHeader
            ? Math.Min(32, bytes.Length)
            : bytes.Length;
        await stream.WriteAsync(
            bytes.AsMemory(0, bytesToWrite),
            cancellationToken).ConfigureAwait(false);
        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
        if (interruptAfterHeader)
        {
            throw new StorageSimulationInterruptedException(
                "Synthetic manifest write was interrupted before promotion.");
        }

        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
        await stream.DisposeAsync().ConfigureAwait(false);
        File.Move(stagingPath, ArtifactPath, overwrite: false);
        return manifest;
    }

    public async Task<StorageSimulationReplayResult> ReplayAsync(
        CancellationToken cancellationToken = default)
    {
        ThrowIfDisposed();
        if (!File.Exists(ArtifactPath))
        {
            return Refused(
                "simulator_artifact_missing",
                "No completed synthetic manifest is available for replay.");
        }

        FileInfo file = new(ArtifactPath);
        if (
            (file.Attributes & FileAttributes.ReparsePoint) != 0 ||
            file.Length is <= 0 or > MaximumManifestBytes)
        {
            return Refused(
                "simulator_artifact_invalid",
                "Synthetic manifest is not a bounded regular artifact.");
        }

        byte[] bytes;
        try
        {
            bytes = await ReadArtifactAsync(cancellationToken)
                .ConfigureAwait(false);
        }
        catch (StorageSimulationBoundaryException)
        {
            return Refused(
                "simulator_artifact_invalid",
                "Synthetic manifest changed during bounded replay.");
        }

        StorageSimulationManifest manifest;
        try
        {
            manifest = StorageJson.Deserialize<StorageSimulationManifest>(
                Encoding.UTF8.GetString(bytes));
        }
        catch (JsonException)
        {
            return Refused(
                "simulator_artifact_corrupt",
                "Synthetic manifest JSON failed strict validation.");
        }

        if (
            manifest.Snapshot is null ||
            manifest.Policy is null ||
            string.IsNullOrWhiteSpace(manifest.PayloadDigest))
        {
            return Refused(
                "simulator_artifact_corrupt",
                "Synthetic manifest is missing required fields.");
        }

        if (
            !StringComparer.Ordinal.Equals(
                manifest.Contract,
                StorageContractNames.SimulatorManifest))
        {
            return Refused(
                "simulator_contract_unsupported",
                "Synthetic manifest contract is not supported.");
        }

        string expectedDigest = PayloadDigest(
            manifest.Snapshot,
            manifest.Policy,
            manifest.EvaluatedAt);
        if (!StringComparer.Ordinal.Equals(
                manifest.PayloadDigest,
                expectedDigest))
        {
            return Refused(
                "simulator_artifact_digest_mismatch",
                "Synthetic manifest content does not match its integrity digest.");
        }

        try
        {
            AssertSyntheticBoundary(manifest.Snapshot);
        }
        catch (StorageSimulationBoundaryException)
        {
            return Refused(
                "simulator_boundary_rejected",
                "Manifest does not describe synthetic virtual geometry.");
        }

        StorageLayoutPlan plan = _planner.Plan(
            manifest.Snapshot,
            manifest.Policy,
            manifest.EvaluatedAt);
        return new(
            Accepted: true,
            manifest,
            plan,
            Refusal: null);
    }

    public async Task CorruptManifestAsync(
        CancellationToken cancellationToken = default)
    {
        ThrowIfDisposed();
        await using FileStream stream = new(
            ArtifactPath,
            FileMode.Open,
            FileAccess.ReadWrite,
            FileShare.None,
            bufferSize: 1,
            FileOptions.Asynchronous | FileOptions.WriteThrough);
        if (stream.Length == 0)
        {
            throw new StorageSimulationBoundaryException(
                "Cannot corrupt an empty simulator artifact.");
        }

        stream.Seek(0, SeekOrigin.Begin);
        int value = stream.ReadByte();
        stream.Seek(0, SeekOrigin.Begin);
        await stream.WriteAsync(
            new byte[] { (byte)(value ^ 0x01) },
            cancellationToken).ConfigureAwait(false);
        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    public bool HasCompletedArtifact =>
        !IsDisposed && File.Exists(ArtifactPath);

    public bool HasInterruptedArtifact =>
        !IsDisposed && File.Exists(StagingPath);

    private string ArtifactPath => Path.Combine(_workspace, ArtifactName);

    private string StagingPath =>
        ArtifactPath + StagingSuffix;

    private bool IsDisposed => _disposed;

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        Directory.Delete(_workspace, recursive: true);
        _disposed = true;
    }

    private static StorageSimulationManifest CreateManifest(
        StorageSnapshot snapshot,
        StoragePolicy policy,
        DateTimeOffset evaluatedAt)
    {
        DateTimeOffset evaluatedUtc = evaluatedAt.ToUniversalTime();
        return new(
            StorageContractNames.SimulatorManifest,
            snapshot,
            policy,
            evaluatedUtc,
            PayloadDigest(snapshot, policy, evaluatedUtc));
    }

    private static string PayloadDigest(
        StorageSnapshot snapshot,
        StoragePolicy policy,
        DateTimeOffset evaluatedAt) =>
        StorageDigest.Sha256(new
        {
            Snapshot = snapshot,
            Policy = policy,
            EvaluatedAt = evaluatedAt
        });

    private static void AssertSyntheticBoundary(StorageSnapshot snapshot)
    {
        if (snapshot is null)
        {
            throw new StorageSimulationBoundaryException(
                "Simulator input is required.");
        }

        if (
            snapshot.MediaKind != StorageMediaKind.Virtual ||
            !(string.Equals(
                snapshot.Source,
                "storage.fixture",
                StringComparison.Ordinal) ||
              string.Equals(
                snapshot.Source,
                "storage.mock",
                StringComparison.Ordinal)))
        {
            throw new StorageSimulationBoundaryException(
                "Simulator input must be explicit synthetic virtual geometry.");
        }

        IReadOnlyList<StorageRefusal> validation =
            StorageValidation.ValidateSnapshot(snapshot);
        if (validation.Count > 0)
        {
            throw new StorageSimulationBoundaryException(
                "Synthetic geometry failed baseline contract validation.");
        }
    }

    private static StorageSimulationReplayResult Refused(
        string code,
        string detail) =>
        new(
            Accepted: false,
            Manifest: null,
            Plan: null,
            new(code, detail));

    private async Task<byte[]> ReadArtifactAsync(
        CancellationToken cancellationToken)
    {
        await using FileStream stream = new(
            ArtifactPath,
            FileMode.Open,
            FileAccess.Read,
            FileShare.Read,
            bufferSize: 4096,
            FileOptions.Asynchronous | FileOptions.SequentialScan);
        if (stream.Length is <= 0 or > MaximumManifestBytes)
        {
            throw new StorageSimulationBoundaryException(
                "Synthetic artifact length changed outside the bounded size.");
        }

        byte[] bytes = new byte[checked((int)stream.Length)];
        int total = 0;
        while (total < bytes.Length)
        {
            int read = await stream.ReadAsync(
                bytes.AsMemory(total),
                cancellationToken).ConfigureAwait(false);
            if (read == 0)
            {
                break;
            }

            total = checked(total + read);
        }

        if (total != bytes.Length)
        {
            throw new StorageSimulationBoundaryException(
                "Synthetic artifact changed during bounded replay.");
        }

        return bytes;
    }

    private void ThrowIfDisposed() =>
        ObjectDisposedException.ThrowIf(_disposed, this);
}
