import { describe, expect, it } from "vitest";
import { createCommonsFixtureHarness } from "../src/integrations/commons/lifecycle.js";
import { terminalFixtureHash } from "../src/integrations/commons/evidence.js";

describe("Commons fixture exit evidence", () => {
  it("only projects evidence after verified exit, with no real readiness or authority", async () => {
    const entry = await createCommonsFixtureHarness(true).enter(true, 2, 42);
    if (entry.status !== "entered-fixture") throw new Error("fixture unavailable");
    const time = "2026-12-05T00:00:00.000Z";
    expect(entry.visit.exitEvidence(time)).toBeNull();
    await entry.visit.withdraw();
    const evidence = entry.visit.exitEvidence(time);
    expect(evidence?.simulationOnly).toBe(true);
    expect(evidence?.realReadiness).toBe("not-assessed");
    expect(evidence?.authority).toBe("none");
    expect(evidence?.receipt.authorityRef).toBeUndefined();
    expect(evidence?.receipt.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.isFrozen(evidence)).toBe(true);
    expect(() => entry.visit.exitEvidence("yesterday")).toThrow();
  });
  it("rejects missing or nonterminal hashes", () => {
    expect(terminalFixtureHash(null)).toBeNull();
    expect(terminalFixtureHash({simulationOnly:true, events:[{type:"session.started",hash:"a".repeat(64)}]})).toBeNull();
    expect(terminalFixtureHash({simulationOnly:true, events:[{type:"safe_reset.verified",hash:"bad"}]})).toBeNull();
  });
});
