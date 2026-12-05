import { describe, expect, it } from "vitest";
import { createCommonsFixtureHarness } from "../src/integrations/commons/lifecycle.js";

describe("Commons fixture lifecycle", () => {
  it("fails closed with no host opt-in, consent or valid bounds", async () => {
    expect((await createCommonsFixtureHarness().enter(true, 1, 42)).status).toBe("unavailable");
    const harness = createCommonsFixtureHarness(true);
    expect((await harness.enter(false, 1, 42)).status).toBe("refused");
    expect((await harness.enter(true, 25, 42)).status).toBe("invalid");
  });
  it("allows only one fixture visit and verifies expiry", async () => {
    const harness = createCommonsFixtureHarness(true);
    const [first, second] = await Promise.all([harness.enter(true, 2, 42), harness.enter(true, 2, 42)]);
    expect(second.status).toBe("refused");
    if (first.status !== "entered-fixture") throw new Error("fixture unavailable");
    expect(first.visit.inspect().state).toBe("active");
    expect((await first.visit.recover()).state).toBe("active");
    expect(await first.visit.advance(2)).toEqual({ state: "ended", simulationOnly: true, auditVerified: true });
    expect((await first.visit.advance(1)).state).toBe("ended");
  });
  it("withdraws and denies subsequent activity", async () => {
    const entry = await createCommonsFixtureHarness(true).enter(true, 24, 42);
    if (entry.status !== "entered-fixture") throw new Error("fixture unavailable");
    const exit = await entry.visit.withdraw();
    expect(exit).toEqual({ state: "ended", simulationOnly: true, auditVerified: true });
    expect(await entry.visit.advance(1)).toEqual(exit);
    expect(await entry.visit.withdraw()).toEqual(exit);
  });
});
