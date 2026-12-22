namespace Swarm.Storage.Tests;

public sealed class TestFailure(string message) : Exception(message);

public static class Check
{
    public static void True(bool condition, string message)
    {
        if (!condition)
        {
            throw new TestFailure(message);
        }
    }

    public static void False(bool condition, string message) =>
        True(!condition, message);

    public static void Equal<T>(T expected, T actual, string message)
    {
        if (!EqualityComparer<T>.Default.Equals(expected, actual))
        {
            throw new TestFailure(
                $"{message} Expected: {expected}; actual: {actual}.");
        }
    }

    public static void Throws<TException>(Action action, string message)
        where TException : Exception
    {
        try
        {
            action();
        }
        catch (TException)
        {
            return;
        }
        catch (Exception exception)
        {
            throw new TestFailure(
                $"{message} Expected {typeof(TException).Name}; caught {exception.GetType().Name}.");
        }

        throw new TestFailure(
            $"{message} Expected {typeof(TException).Name}; no exception was thrown.");
    }
}
