import { describe, expect, it } from "vitest";
import { COMMONS_ENVIRONMENT, discoverCommonsEnvironment, registerClosedCommons } from "../src/integrations/commons/environment.js";

import { InMemoryHabitatRegistry } from "../src/registry/habitat-registry.js";
import { assertHabitatCapacity } from "../src/domain/habitat.js";
import type { HabitatId } from "../src/domain/residence.js";

describe("Commons environment discovery", () => {
  it("returns the pinned, immutable, unavailable descriptor", () => {
    expect(discoverCommonsEnvironment("SwarmCommonsEnvironment/v1")).toBe(COMMONS_ENVIRONMENT);
    expect(Object.isFrozen(COMMONS_ENVIRONMENT)).toBe(true);
    expect(COMMONS_ENVIRONMENT.availability).toBe("unavailable");
    expect(COMMONS_ENVIRONMENT.authority).toBe("none");
    expect(COMMONS_ENVIRONMENT.participation).toBe("opt-in");
    expect(COMMONS_ENVIRONMENT.sourceRevision).toMatch(/^[a-f0-9]{40}$/);
  });
  it("rejects unknown versions and non-string schemas", () => {
    for (const schema of ["SwarmCommonsEnvironment/v2", "", null, undefined, {}, 1])
      expect(discoverCommonsEnvironment(schema)).toBeNull();
  });
});

describe("closed Commons registration", () => {
  const id = COMMONS_ENVIRONMENT.id as HabitatId;
  it("registers closed and denies admission", async () => {
    const registry = new InMemoryHabitatRegistry();
    expect(await registerClosedCommons(registry, 1000)).toBe("registered");
    const habitat = await registry.get(id);
    expect(habitat?.status).toBe("closed");
    expect(() => assertHabitatCapacity(habitat!, 0)).toThrow();
    expect(await registry.list()).toHaveLength(1);
  });
  it("preserves an existing habitat and handles concurrent insertions", async () => {
    const registry = new InMemoryHabitatRegistry();
    const results = await Promise.all([registerClosedCommons(registry, 1000), registerClosedCommons(registry, 2000)]);
    expect(results.sort()).toEqual(["already-exists", "registered"]);
    expect((await registry.get(id))?.heartbeatStaleAfterMs).toBe(1000);
    expect(await registerClosedCommons(registry, 3000)).toBe("already-exists");
    expect((await registry.get(id))?.heartbeatStaleAfterMs).toBe(1000);
  });
  it("rejects invalid heartbeat policy before mutation", async () => {
    const registry = new InMemoryHabitatRegistry();
    for (const value of [-1, NaN, Infinity])
      await expect(registerClosedCommons(registry, value)).rejects.toThrow();
    expect(await registry.list()).toHaveLength(0);
  });
});
