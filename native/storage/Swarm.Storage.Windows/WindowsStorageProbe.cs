using System.Diagnostics;
using System.Text;

namespace Swarm.Storage.Windows;

public sealed record WindowsStorageProbeResult(
    int ExitCode,
    string StandardOutput,
    string StandardError
);

public interface IWindowsStorageProbe
{
    Task<WindowsStorageProbeResult> ReadAsync(
        CancellationToken cancellationToken);
}

public sealed class WindowsPowerShellStorageProbe : IWindowsStorageProbe
{
    internal const string InventoryScript = """
        $ErrorActionPreference = 'Stop'
        $records = foreach ($disk in @(Get-Disk | Sort-Object Number)) {
            $partitions = @(Get-Partition -DiskNumber $disk.Number)
            $hasRecovery = [bool](@($partitions | Where-Object {
                ([string]$_.Type -match 'Recovery') -or
                ([string]$_.GptType -in @(
                    '{de94bba4-06d1-4d40-a16a-bfd50179d6ac}',
                    '{e3c9e316-0b5c-4db8-817d-f92df00215ae}'
                ))
            }).Count)
            $identity = [string]$disk.UniqueId
            $bus = [string]$disk.BusType
            [pscustomobject]@{
                identity = $identity
                capacity_bytes = ([System.Convert]::ToString(
                    [System.UInt64]$disk.Size,
                    [System.Globalization.CultureInfo]::InvariantCulture))
                logical_sector_bytes = [System.UInt32]$disk.LogicalSectorSize
                identity_known = -not [string]::IsNullOrWhiteSpace($identity)
                classification_known = -not [string]::IsNullOrWhiteSpace($bus)
                bus_type = $bus
                is_removable = [bool]($bus -in @('USB', 'SD', 'MMC'))
                is_virtual = [bool]($bus -in @('File Backed Virtual', 'Virtual', 'VHD', 'VHDX'))
                is_system = [bool]$disk.IsSystem
                is_boot = [bool]$disk.IsBoot
                is_recovery = $hasRecovery
                is_read_only = [bool]($disk.IsReadOnly -or $disk.IsOffline)
            }
        }
        [Console]::Out.Write((ConvertTo-Json -InputObject @($records) -Depth 4 -Compress))
        """;

    public async Task<WindowsStorageProbeResult> ReadAsync(
        CancellationToken cancellationToken)
    {
        ProcessStartInfo start = new()
        {
            FileName = "powershell.exe",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        start.ArgumentList.Add("-NoLogo");
        start.ArgumentList.Add("-NoProfile");
        start.ArgumentList.Add("-NonInteractive");
        start.ArgumentList.Add("-Command");
        start.ArgumentList.Add(InventoryScript);

        using Process process = new() { StartInfo = start };
        process.Start();
        Task<string> output = process.StandardOutput.ReadToEndAsync(cancellationToken);
        Task<string> error = process.StandardError.ReadToEndAsync(cancellationToken);

        try
        {
            await process.WaitForExitAsync(cancellationToken).ConfigureAwait(false);
            await Task.WhenAll(output, error).ConfigureAwait(false);
            return new(
                process.ExitCode,
                await output.ConfigureAwait(false),
                await error.ConfigureAwait(false));
        }
        catch (OperationCanceledException)
        {
            TryTerminate(process);
            throw;
        }
    }

    private static void TryTerminate(Process process)
    {
        try
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
        catch (InvalidOperationException)
        {
            // The child exited between HasExited and Kill.
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // The child exited or access was removed while terminating only this probe.
        }
    }
}
