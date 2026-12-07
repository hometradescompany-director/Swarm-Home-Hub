using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;

namespace Swarm.Storage.Observer;

public sealed class StoragePipeServer
{
    public static readonly TimeSpan DefaultOperationTimeout =
        TimeSpan.FromSeconds(30);

    private readonly IStorageInventoryAdapter _inventory;
    private readonly StoragePlanner _planner;
    private readonly TimeProvider _timeProvider;
    private readonly TimeSpan _operationTimeout;
    private readonly string _pipeName;

    public StoragePipeServer(
        string pipeName,
        IStorageInventoryAdapter inventory,
        StoragePlanner planner,
        TimeProvider timeProvider,
        TimeSpan operationTimeout)
    {
        _pipeName = ValidatePipeName(pipeName);
        ArgumentNullException.ThrowIfNull(inventory);
        ArgumentNullException.ThrowIfNull(planner);
        ArgumentNullException.ThrowIfNull(timeProvider);
        if (
            operationTimeout < TimeSpan.FromSeconds(5) ||
            operationTimeout > TimeSpan.FromMinutes(2))
        {
            throw new ArgumentOutOfRangeException(
                nameof(operationTimeout),
                "Pipe operation timeout must be from five seconds through two minutes.");
        }

        _inventory = inventory;
        _planner = planner;
        _timeProvider = timeProvider;
        _operationTimeout = operationTimeout;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            await using NamedPipeServerStream pipe = new(
                _pipeName,
                PipeDirection.InOut,
                maxNumberOfServerInstances: 1,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
            await pipe.WaitForConnectionAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                await HandleConnectionAsync(pipe, cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (
                !cancellationToken.IsCancellationRequested)
            {
                // The per-connection operation timeout closes only this client.
            }
            catch (IOException) when (!cancellationToken.IsCancellationRequested)
            {
                // A disconnected local client cannot terminate later connections.
            }
        }
    }

    internal static string ValidatePipeName(string pipeName)
    {
        if (
            string.IsNullOrWhiteSpace(pipeName) ||
            pipeName.Length > 128 ||
            pipeName.Any(character =>
                !(char.IsAsciiLetterOrDigit(character) ||
                  character is '-' or '_' or '.')))
        {
            throw new ArgumentException(
                "Pipe name must be a bounded local identifier.",
                nameof(pipeName));
        }

        return pipeName;
    }

    private async Task HandleConnectionAsync(
        NamedPipeServerStream pipe,
        CancellationToken cancellationToken)
    {
        using CancellationTokenSource timeout =
            new(_operationTimeout);
        using CancellationTokenSource linked =
            CancellationTokenSource.CreateLinkedTokenSource(
                cancellationToken,
                timeout.Token);
        if (!AuthorizeCaller(pipe))
        {
            await WriteResponseAsync(
                pipe,
                Refusal("unknown", "unknown", "caller_not_authorized"),
                linked.Token).ConfigureAwait(false);
            return;
        }

        byte[] payload;
        try
        {
            payload = await PipeFrameCodec.ReadAsync(
                pipe,
                PipeFrameCodec.MaximumFrameBytes,
                linked.Token).ConfigureAwait(false);
        }
        catch (StoragePipeProtocolException exception)
        {
            await WriteResponseAsync(
                pipe,
                Refusal("unknown", "unknown", exception.Code),
                linked.Token).ConfigureAwait(false);
            return;
        }

        StoragePipeRequest? request;
        try
        {
            request = StorageJson.Deserialize<StoragePipeRequest>(
                Encoding.UTF8.GetString(payload));
        }
        catch (JsonException)
        {
            await WriteResponseAsync(
                pipe,
                Refusal("unknown", "unknown", "malformed_request"),
                linked.Token).ConfigureAwait(false);
            return;
        }

        StoragePipeResponse response = await DispatchAsync(
            request,
            linked.Token).ConfigureAwait(false);
        await WriteResponseAsync(pipe, response, linked.Token).ConfigureAwait(false);
    }

    private async Task<StoragePipeResponse> DispatchAsync(
        StoragePipeRequest request,
        CancellationToken cancellationToken)
    {
        if (!StringComparer.Ordinal.Equals(
                request.Contract,
                StorageContractNames.PipeRequest))
        {
            return Refusal(
                "unknown",
                request.Verb ?? "unknown",
                "unsupported_request_contract");
        }

        if (!StorageValidation.IsSafeOpaqueRef(request.CorrelationId))
        {
            return Refusal(
                "unknown",
                request.Verb ?? "unknown",
                "correlation_id_invalid");
        }

        if (request.RequestedAt.Offset != TimeSpan.Zero)
        {
            return Refusal(
                request.CorrelationId,
                request.Verb,
                "request_time_not_utc");
        }

        DateTimeOffset now = _timeProvider.GetUtcNow();
        if (request.RequestedAt < now - _operationTimeout)
        {
            return Refusal(request.CorrelationId, request.Verb, "request_stale");
        }

        if (request.RequestedAt > now + TimeSpan.FromSeconds(5))
        {
            return Refusal(request.CorrelationId, request.Verb, "request_in_future");
        }

        return request.Verb switch
        {
            "status" => request.Payload is null
                ? Success(
                    request,
                    simulated: false,
                    Status())
                : Refusal(
                    request.CorrelationId,
                    request.Verb,
                    "status_payload_not_allowed"),
            "inventory" => await InventoryAsync(
                request,
                cancellationToken).ConfigureAwait(false),
            "validate" => await PlanAsync(
                request,
                simulated: false,
                cancellationToken).ConfigureAwait(false),
            "simulate" => await PlanAsync(
                request,
                simulated: true,
                cancellationToken).ConfigureAwait(false),
            _ => Refusal(request.CorrelationId, request.Verb, "verb_not_allowed")
        };
    }

    private static StoragePipeStatus Status() =>
        new(
            "SwarmHomeStorageStatus/v1",
            PhysicalDiskWrites: false,
            AutomaticExecution: false,
            WorkerEnabled: false,
            M6Compatibility: "not_defined");

    private async Task<StoragePipeResponse> InventoryAsync(
        StoragePipeRequest request,
        CancellationToken cancellationToken)
    {
        if (request.Payload is not null)
        {
            return Refusal(
                request.CorrelationId,
                request.Verb,
                "inventory_payload_not_allowed");
        }

        StorageInventoryResult inventory =
            await _inventory.ReadAsync(cancellationToken).ConfigureAwait(false);
        return inventory.Accepted
            ? Success(request, simulated: false, inventory)
            : new(
                StorageContractNames.PipeResponse,
                request.CorrelationId,
                Ok: false,
                request.Verb,
                Simulated: false,
                Data: null,
                inventory.Refusals.FirstOrDefault() ??
                    new StorageRefusal(
                        "inventory_refused",
                        "Read-only inventory was refused."));
    }

    private Task<StoragePipeResponse> PlanAsync(
        StoragePipeRequest request,
        bool simulated,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (request.Payload is null)
        {
            return Task.FromResult(Refusal(
                request.CorrelationId,
                request.Verb,
                "plan_payload_required"));
        }

        StoragePipePlanRequest planRequest;
        try
        {
            planRequest = StorageJson.Deserialize<StoragePipePlanRequest>(
                request.Payload.Value.GetRawText());
        }
        catch (JsonException)
        {
            return Task.FromResult(Refusal(
                request.CorrelationId,
                request.Verb,
                "plan_payload_invalid"));
        }

        if (planRequest.Snapshot is null || planRequest.Policy is null)
        {
            return Task.FromResult(Refusal(
                request.CorrelationId,
                request.Verb,
                "plan_payload_invalid"));
        }

        string actualDigest = StorageDigest.Sha256(planRequest.Snapshot);
        if (!StringComparer.Ordinal.Equals(
                planRequest.SnapshotDigest,
                actualDigest))
        {
            return Task.FromResult(Refusal(
                request.CorrelationId,
                request.Verb,
                "snapshot_digest_mismatch"));
        }

        StorageLayoutPlan plan = _planner.Plan(
            planRequest.Snapshot,
            planRequest.Policy,
            _timeProvider.GetUtcNow());
        return Task.FromResult(Success(request, simulated, plan));
    }

    private static bool AuthorizeCaller(NamedPipeServerStream pipe)
    {
        if (!OperatingSystem.IsWindows())
        {
            return true;
        }

        string expected = OperatingSystem.IsWindows()
            ? Environment.UserDomainName + "\\" + Environment.UserName
            : string.Empty;
        string actual = pipe.GetImpersonationUserName();
        return StringComparer.OrdinalIgnoreCase.Equals(expected, actual);
    }

    private static StoragePipeResponse Success<T>(
        StoragePipeRequest request,
        bool simulated,
        T data) =>
        new(
            StorageContractNames.PipeResponse,
            request.CorrelationId,
            Ok: true,
            request.Verb,
            simulated,
            JsonSerializer.SerializeToElement(data, StorageJson.SerializerOptions),
            Refusal: null);

    private static StoragePipeResponse Refusal(
        string correlationId,
        string verb,
        string code) =>
        new(
            StorageContractNames.PipeResponse,
            correlationId,
            Ok: false,
            string.IsNullOrWhiteSpace(verb) ? "unknown" : verb,
            Simulated: false,
            Data: null,
            new(
                code,
                "Storage pipe request was refused without mutation."));

    private static async Task WriteResponseAsync(
        NamedPipeServerStream pipe,
        StoragePipeResponse response,
        CancellationToken cancellationToken)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(StorageJson.Serialize(response));
        if (bytes.Length > PipeFrameCodec.MaximumFrameBytes)
        {
            response = Refusal(
                response.CorrelationId,
                response.Verb,
                "response_too_large");
            bytes = Encoding.UTF8.GetBytes(StorageJson.Serialize(response));
        }

        await PipeFrameCodec.WriteAsync(
            pipe,
            bytes,
            PipeFrameCodec.MaximumFrameBytes,
            cancellationToken).ConfigureAwait(false);
    }
}
