import { PubSimulator } from "./vendor/simulator.js";
import { terminalFixtureHash, projectCommonsExitEvidence, type CommonsExitEvidence } from "./evidence.js";
export type CommonsFixtureState = "active" | "ended" | "failed";
export type CommonsFixtureView = Readonly<{ state: CommonsFixtureState; simulationOnly: true; auditVerified: boolean }>;
export interface CommonsFixtureVisit {
  inspect(): CommonsFixtureView;
  exitEvidence(capturedAt: string): CommonsExitEvidence | null;
  advance(ticks: number): Promise<CommonsFixtureView>;
  recover(): Promise<CommonsFixtureView>;
  withdraw(): Promise<CommonsFixtureView>;
}
export type CommonsFixtureEntry =
  | Readonly<{ status: "unavailable" | "refused" | "invalid" | "failed" }>
  | Readonly<{ status: "entered-fixture"; visit: CommonsFixtureVisit }>;

function snapshot(value: unknown): value is { sessionId: string; active: boolean; modulationLevel: number } {
  return !!value && typeof value === "object" && "sessionId" in value &&
    typeof value.sessionId === "string" && "active" in value && typeof value.active === "boolean" &&
    "modulationLevel" in value && typeof value.modulationLevel === "number";
}

/** One isolated synthetic visit per host harness. Not an admission or identity service. */
export function createCommonsFixtureHarness(enabled = false) {
  let used = false;
  return Object.freeze({
    async enter(consent: boolean, durationTicks: number, seed: number): Promise<CommonsFixtureEntry> {
      if (enabled !== true) return Object.freeze({ status: "unavailable" });
      if (consent !== true) return Object.freeze({ status: "refused" });
      if (!Number.isInteger(durationTicks) || durationTicks < 1 || durationTicks > 24 ||
          !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
        return Object.freeze({ status: "invalid" });
      if (used) return Object.freeze({ status: "refused" });
      used = true;
      const simulator = new PubSimulator();
      try {
        const start = await simulator.startSession({ participantId: "participant-1", observerId: "observer-1",
          consent: true, durationTicks, seed });
        if (!snapshot(start) || !start.active) return Object.freeze({ status: "failed" });
        const id = start.sessionId;
        let state: CommonsFixtureState = "active";
        let auditVerified = false;
        let exitHash: string | null = null;
        let revoked = false;
        let queue: Promise<unknown> = Promise.resolve();
        const inspect = (): CommonsFixtureView => Object.freeze({ state, simulationOnly: true, auditVerified });
        const apply = (operation: () => Promise<unknown>, exit = false): Promise<CommonsFixtureView> => {
          const next = queue.then(async () => {
            if (state !== "active" || (revoked && !exit)) return inspect();
            try {
              const result = await operation();
              if (!snapshot(result) || result.sessionId !== id) throw new Error("invalid snapshot");
              if (!result.active) {
                const receipt = simulator.getReceipt(id);
                auditVerified = result.modulationLevel === 0 && await simulator.verifyAudit(receipt);
                exitHash = auditVerified ? terminalFixtureHash(receipt) : null;
                auditVerified = exitHash !== null;
                state = auditVerified ? "ended" : "failed";
              }
            } catch {
              try { await simulator.cancel(id); } catch { /* no verified exit */ }
              state = "failed";
              auditVerified = false;
              exitHash = null;
            }
            return inspect();
          });
          queue = next;
          return next;
        };
        const visit: CommonsFixtureVisit = Object.freeze({
          inspect,
          exitEvidence(capturedAt: string) {
            return state === "ended" && auditVerified && exitHash ? projectCommonsExitEvidence(exitHash, capturedAt) : null;
          },
          advance(ticks: number) {
            if (!Number.isInteger(ticks) || ticks < 1 || ticks > 24) return Promise.resolve(inspect());
            return apply(() => simulator.advanceTicks(id, ticks));
          },
          recover: () => apply(() => simulator.recover(id)),
          withdraw() { revoked = true; return apply(() => simulator.cancel(id), true); }
        });
        return Object.freeze({ status: "entered-fixture", visit });
      } catch {
        return Object.freeze({ status: "failed" });
      }
    }
  });
}
