using System.IO.Pipes;
using System.Buffers.Binary;
using System.Text;
using System.Text.Json;
using Swarm.Storage.Contracts;
using Swarm.Storage.Observer;
using Swarm.Storage.Planner;
using Swarm.Storage.Windows;

namespace Swarm.Storage.Tests;

public static class ObserverTests
{
    private static readonly DateTimeOffset Now =
        new(2026, 12, 7, 21, 0, 0, TimeSpan.Zero);

    public static IEnumerable<(string Name, Action Test)> All()
    {
        yield return ("pipe: same-user round trip and reconnect", RoundTripsAndReconnects);
        yield return ("pipe: unknown verbs are refused", RefusesUnknownVerb);
        yield return ("pipe: malformed frames are bounded", RefusesMalformedFrames);
        yield return ("pipe: malformed client does not stop reconnect", SurvivesMalformedClient);
        yield return ("pipe: status payload is refused", RefusesStatusPayload);
        yield return ("pipe: null correlation is a typed refusal", RefusesNullCorrelation);
        yield return ("pipe: oversized responses are bounded", RefusesOversizedResponse);
        yield return ("pipe: mismatched snapshot digest is refused", RefusesSnapshotMismatch);
        yield return ("pipe: frames above 64 KiB are refused", RefusesOversizedFrame);
        yield return ("observer: disabled default performs no work", DisabledDefaultDoesNothing);
        yield return ("observer: single-flight rejects overlap", ObserverIsSingleFlight);
        yield return ("observer: caller cancellation propagates", ObserverCancellationPropagates);
    }

    private static void RoundTripsAndReconnects()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        StoragePipeServer server = Server(pipeName);
        Task serverTask = server.RunAsync(stop.Token);
        StoragePipeClient client = new(
            pipeName,
            TimeSpan.FromSeconds(5));

        try
        {
            StoragePipeResponse first = client.CallAsync(
                Request("first", "status")).GetAwaiter().GetResult();
            StoragePipeResponse second = client.CallAsync(
                Request("second", "inventory")).GetAwaiter().GetResult();

            Check.True(first.Ok, "First same-user request must succeed.");
            Check.True(second.Ok, "Server must accept a reconnect.");
            Check.Equal(
                "second",
                second.CorrelationId,
                "Reconnect must preserve correlation identity.");
            string status = first.Data?.GetRawText() ?? "";
            Check.True(
                status.Contains("\"m6_compatibility\":\"not_defined\"", StringComparison.Ordinal),
                "M6 compatibility must remain unresolved.");
            Check.True(
                status.Contains("\"physical_disk_writes\":false", StringComparison.Ordinal),
                "Status must expose the physical-write boundary.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesUnknownVerb()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            StoragePipeResponse response = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request("unknown", "format"))
                .GetAwaiter().GetResult();
            Check.False(response.Ok, "Mutation-like verbs must be denied.");
            Check.Equal(
                "verb_not_allowed",
                response.Refusal?.Code,
                "The unknown-verb refusal must be stable.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesMalformedFrames()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            using NamedPipeClientStream raw = new(
                ".",
                pipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous);
            raw.Connect(5_000);
            byte[] malformed = Encoding.UTF8.GetBytes("{not-json");
            PipeFrameCodec.WriteAsync(
                raw,
                malformed,
                PipeFrameCodec.MaximumFrameBytes,
                CancellationToken.None).GetAwaiter().GetResult();
            byte[] responseFrame = PipeFrameCodec.ReadAsync(
                raw,
                PipeFrameCodec.MaximumFrameBytes,
                CancellationToken.None).GetAwaiter().GetResult();
            StoragePipeResponse response =
                StorageJson.Deserialize<StoragePipeResponse>(
                    Encoding.UTF8.GetString(responseFrame));
            Check.Equal(
                "malformed_request",
                response.Refusal?.Code,
                "Malformed JSON must receive a typed refusal.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesSnapshotMismatch()
    {
        StorageSnapshot snapshot = Snapshot();
        StoragePipePlanRequest plan = new(
            snapshot,
            Policy(),
            "sha256:" + new string('0', 64));
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            StoragePipeResponse response = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request(
                    "mismatch",
                    "simulate",
                    JsonSerializer.SerializeToElement(
                        plan,
                        StorageJson.SerializerOptions)))
                .GetAwaiter().GetResult();
            Check.False(response.Ok, "Mismatched snapshots must fail closed.");
            Check.Equal(
                "snapshot_digest_mismatch",
                response.Refusal?.Code,
                "Snapshot mismatch refusal must be stable.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void SurvivesMalformedClient()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            using (NamedPipeClientStream malformed = new(
                ".",
                pipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous))
            {
                malformed.Connect(5_000);
                PipeFrameCodec.WriteAsync(
                    malformed,
                    Encoding.UTF8.GetBytes("{invalid"),
                    PipeFrameCodec.MaximumFrameBytes,
                    CancellationToken.None).GetAwaiter().GetResult();
                PipeFrameCodec.ReadAsync(
                    malformed,
                    PipeFrameCodec.MaximumFrameBytes,
                    CancellationToken.None).GetAwaiter().GetResult();
            }

            StoragePipeResponse after = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request("after-malformed", "status"))
                .GetAwaiter().GetResult();
            Check.True(after.Ok, "Server must remain available after malformed JSON.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesStatusPayload()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            StoragePipeResponse response = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request(
                    "status-payload",
                    "status",
                    JsonSerializer.SerializeToElement(new { command = "anything" })))
                .GetAwaiter().GetResult();
            Check.Equal(
                "status_payload_not_allowed",
                response.Refusal?.Code,
                "Status must accept no command-shaped payload.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesNullCorrelation()
    {
        string pipeName = NewPipeName();
        using CancellationTokenSource stop = new();
        Task serverTask = Server(pipeName).RunAsync(stop.Token);
        try
        {
            StoragePipeResponse response = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request("placeholder", "status") with
                {
                    CorrelationId = null!
                })
                .GetAwaiter().GetResult();
            Check.Equal(
                "correlation_id_invalid",
                response.Refusal?.Code,
                "Null untrusted correlation values must be refused, not crash.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesOversizedResponse()
    {
        string pipeName = NewPipeName();
        StorageSnapshot[] snapshots = Enumerable.Range(0, 600)
            .Select(index => Snapshot() with
            {
                DiskRef = $"disk:sha256:{index:X64}"
            })
            .ToArray();
        using CancellationTokenSource stop = new();
        Task serverTask = new StoragePipeServer(
            pipeName,
            new FixtureStorageInventoryAdapter(snapshots),
            new StoragePlanner(),
            new FixedTimeProvider(Now),
            TimeSpan.FromSeconds(5)).RunAsync(stop.Token);
        try
        {
            StoragePipeResponse response = new StoragePipeClient(
                pipeName,
                TimeSpan.FromSeconds(5))
                .CallAsync(Request("oversized-response", "inventory"))
                .GetAwaiter().GetResult();
            Check.Equal(
                "response_too_large",
                response.Refusal?.Code,
                "Pipe responses must stay within the 64 KiB cap.");
        }
        finally
        {
            StopServer(stop, serverTask);
        }
    }

    private static void RefusesOversizedFrame()
    {
        byte[] frame = new byte[sizeof(uint)];
        BinaryPrimitives.WriteUInt32BigEndian(
            frame,
            PipeFrameCodec.MaximumFrameBytes + 1);
        Check.Throws<StoragePipeProtocolException>(
            () => PipeFrameCodec.ReadAsync(
                new MemoryStream(frame),
                PipeFrameCodec.MaximumFrameBytes,
                CancellationToken.None).GetAwaiter().GetResult(),
            "Oversized frames must be rejected from their header.");
    }

    private static void DisabledDefaultDoesNothing()
    {
        CountingInventoryAdapter inventory = new();
        PeriodicStorageObserver observer = new(
            inventory,
            StorageWorkerPolicy.DisabledDefault,
            (_, _) => Task.CompletedTask);

        observer.RunAsync(CancellationToken.None)
            .GetAwaiter().GetResult();
        Check.Equal(0, inventory.Calls, "Default observer must remain disabled.");
    }

    private static void ObserverIsSingleFlight()
    {
        BlockingInventoryAdapter inventory = new();
        PeriodicStorageObserver observer = new(
            inventory,
            StorageWorkerPolicy.DisabledDefault,
            (_, _) => Task.CompletedTask);
        Task<StorageObservationResult> first =
            observer.ObserveOnceAsync();
        inventory.Started.Wait(TimeSpan.FromSeconds(5));
        StorageObservationResult overlapping =
            observer.ObserveOnceAsync().GetAwaiter().GetResult();

        Check.True(
            overlapping.SkippedOverlapping,
            "A second observation must not overlap the first.");
        inventory.Release();
        Check.True(
            first.GetAwaiter().GetResult().Accepted,
            "The in-flight observation must complete.");
    }

    private static void ObserverCancellationPropagates()
    {
        CancellationTokenSource cancellation = new();
        cancellation.Cancel();
        PeriodicStorageObserver observer = new(
            new CountingInventoryAdapter(),
            StorageWorkerPolicy.DisabledDefault,
            (_, _) => Task.CompletedTask);

        Check.Throws<OperationCanceledException>(
            () => observer.ObserveOnceAsync(cancellation.Token)
                .GetAwaiter().GetResult(),
            "Caller cancellation must remain observable.");
    }

    private static StoragePipeServer Server(string pipeName) =>
        new(
            pipeName,
            new FixtureStorageInventoryAdapter([Snapshot()]),
            new StoragePlanner(),
            new FixedTimeProvider(Now),
            TimeSpan.FromSeconds(5));

    private static StoragePipeRequest Request(
        string correlationId,
        string verb,
        JsonElement? payload = null) =>
        new(
            StorageContractNames.PipeRequest,
            correlationId,
            Now,
            verb,
            payload);

    private static StorageSnapshot Snapshot() =>
        new(
            StorageContractNames.Snapshot,
            "node:fixture",
            "disk:fixture",
            137_438_953_472,
            4096,
            Now,
            "storage.fixture",
            "test",
            StorageMediaKind.Virtual,
            new(true, false, false, false, false, false));

    private static StoragePolicy Policy() =>
        StoragePolicy.ProvisionalDefaults with { MinimumFreeBytes = 0 };

    private static string NewPipeName() =>
        "swarm-storage-" + Guid.NewGuid().ToString("N");

    private static void StopServer(
        CancellationTokenSource stop,
        Task serverTask)
    {
        stop.Cancel();
        Check.Throws<OperationCanceledException>(
            () => serverTask.GetAwaiter().GetResult(),
            "Server shutdown must use cancellation, not a success-shaped stop.");
    }

    private sealed class FixedTimeProvider(DateTimeOffset value) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => value;
    }

    private sealed class CountingInventoryAdapter : IStorageInventoryAdapter
    {
        public int Calls { get; private set; }

        public Task<StorageInventoryResult> ReadAsync(
            CancellationToken cancellationToken = default)
        {
            Calls++;
            return Task.FromResult(
                StorageInventoryResult.Success([Snapshot()]));
        }
    }

    private sealed class BlockingInventoryAdapter : IStorageInventoryAdapter
    {
        private readonly TaskCompletionSource release = new(
            TaskCreationOptions.RunContinuationsAsynchronously);

        public ManualResetEventSlim Started { get; } = new();

        public async Task<StorageInventoryResult> ReadAsync(
            CancellationToken cancellationToken = default)
        {
            Started.Set();
            await release.Task.WaitAsync(cancellationToken);
            return StorageInventoryResult.Success([Snapshot()]);
        }

        public void Release() => release.TrySetResult();
    }
}
