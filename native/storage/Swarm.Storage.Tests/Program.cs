using System.Diagnostics;
using Swarm.Storage.Tests;

List<(string Name, Action Test)> tests =
    [
        .. PlannerTests.All(),
        .. WindowsInventoryTests.All(),
        .. ObserverTests.All(),
        .. SimulatorTests.All(),
        .. ContinuityTests.All()
    ];
int failed = 0;
Stopwatch timer = Stopwatch.StartNew();
foreach ((string name, Action test) in tests)
{
    try
    {
        test();
        Console.WriteLine($"PASS {name}");
    }
    catch (Exception exception)
    {
        failed++;
        Console.Error.WriteLine($"FAIL {name}");
        Console.Error.WriteLine(exception.Message);
    }
}

timer.Stop();
Console.WriteLine(
    $"{tests.Count - failed}/{tests.Count} tests passed in {timer.Elapsed.TotalMilliseconds:F0} ms.");
return failed == 0 ? 0 : 1;
