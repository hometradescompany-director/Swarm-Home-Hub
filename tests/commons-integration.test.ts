import { describe, expect, it } from "vitest";
import { assertHabitatCapacity, COMMONS_ENVIRONMENT, createCommonsFixtureHarness, InMemoryHabitatRegistry, registerClosedCommons } from "../src/index.js";
import type { HabitatId } from "../src/index.js";

describe("Commons end-to-end fixture proof", () => {
  it("registers, refuses live admission, accepts voluntary fixture and verifies exit without opening habitat", async () => {
    const registry = new InMemoryHabitatRegistry();
    await registerClosedCommons(registry, 1000);
    const id = COMMONS_ENVIRONMENT.id as HabitatId;
    const habitat = await registry.get(id);
    expect(() => assertHabitatCapacity(habitat!, 0)).toThrow();
    const harness = createCommonsFixtureHarness(true);
    expect((await harness.enter(false, 2, 42)).status).toBe("refused");
    const entry = await harness.enter(true, 2, 42);
    if (entry.status !== "entered-fixture") throw new Error("Fixture unavailable");
    expect(entry.visit.exitEvidence("2026-12-05T00:00:00.000Z")).toBeNull();
    expect((await entry.visit.advance(2)).state).toBe("ended");
    const evidence = entry.visit.exitEvidence("2026-12-05T00:00:00.000Z");
    expect(evidence?.receipt.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(evidence?.authority).toBe("none");
    expect(evidence?.realReadiness).toBe("not-assessed");
    expect((await registry.get(id))?.status).toBe("closed");
  });
});
