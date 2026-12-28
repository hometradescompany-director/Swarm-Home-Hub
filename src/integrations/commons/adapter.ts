import { COMMONS_ENVIRONMENT } from "./environment.js";
import { PubSimulator } from "./vendor/simulator.js";

export type CommonsProbeResult =
  | { readonly status: "unavailable" }
  | { readonly status: "verified-fixture"; readonly sourceRevision: string }
  | { readonly status: "failed" };

/** Explicit host-only smoke probe. No real identity, admission, or runtime permission. */
export async function probeCommonsFixture(enabled: boolean): Promise<CommonsProbeResult> {
  if (enabled !== true) return Object.freeze({ status: "unavailable" });
  try {
    const simulator = new PubSimulator();
    const started = await simulator.startSession({
      participantId: "participant-1", observerId: "observer-1",
      consent: true, durationTicks: 1, seed: 42
    });
    if (!started || typeof started !== "object" || !("sessionId" in started) ||
        typeof started.sessionId !== "string" || !("active" in started) || started.active !== true)
      return Object.freeze({ status: "failed" });
    const ended = await simulator.cancel(started.sessionId);
    if (!ended || typeof ended !== "object" || !("active" in ended) || ended.active !== false ||
        !("modulationLevel" in ended) || ended.modulationLevel !== 0 ||
        !await simulator.verifyAudit(simulator.getReceipt(started.sessionId)))
      return Object.freeze({ status: "failed" });
    return Object.freeze({ status: "verified-fixture", sourceRevision: COMMONS_ENVIRONMENT.sourceRevision });
  } catch {
    return Object.freeze({ status: "failed" });
  }
}
