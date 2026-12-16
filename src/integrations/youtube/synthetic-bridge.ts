import { createProvenanceReceipt, type ProvenanceReceipt } from "../../provenance/receipt.js";
import { projectExternalObservation, type ExternalObservationProjection } from "../../observability/external-observation.js";
import { projectObservationFreshness, type ObservationFreshnessState } from "../../observability/observation-freshness.js";

// Fixture-only: no provider identifiers, transport, credentials or authority.
export interface SyntheticYouTubeGrant {
  readonly run: number;
  readonly channel: number;
  readonly grantedAt: string;
  readonly expiresAt: string;
}

type FixtureKind = "video.uploaded" | "video.metadata_changed";
interface Fixture {
  readonly event: number;
  readonly channel: number;
  readonly kind: FixtureKind;
  readonly occurredAt: string;
}
export type SyntheticDelivery =
  | { readonly mode: "synthetic"; readonly status: "duplicate" }
  | { readonly mode: "synthetic"; readonly status: "accepted";
      readonly receipt: ProvenanceReceipt; readonly observation: ExternalObservationProjection };

const MAX_FIXTURES = 64;
const MODE = "synthetic" as const;

function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
function time(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error("invalid_fixture_time");
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) throw new Error("invalid_fixture_time");
  return ms;
}
function parseFixture(input: unknown): Fixture {
  if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype ||
      Reflect.ownKeys(input).length !== 5) throw new Error("invalid_fixture");
  const descriptors = Object.getOwnPropertyDescriptors(input);
  const keys = ["mode", "channel", "event", "kind", "occurredAt"];
  if (!keys.every(key => Object.hasOwn(descriptors, key) && Object.hasOwn(descriptors[key]!, "value"))) {
    throw new Error("invalid_fixture");
  }
  const data = input as Record<string, unknown>;
  const { mode, channel, event, kind, occurredAt } = data;
  if (mode !== MODE || !positiveId(channel) || !positiveId(event) ||
      (kind !== "video.uploaded" && kind !== "video.metadata_changed") ||
      typeof occurredAt !== "string") throw new Error("invalid_fixture");
  time(occurredAt);
  return { channel, event, kind, occurredAt };
}

/**
 * A bounded in-memory simulator. The caller supplies fixture time and grant;
 * neither proves real authorization. No network or persistent journal is used.
 */
export class SyntheticYouTubeSpineBridge {
  readonly #grant: SyntheticYouTubeGrant;
  readonly #subject: string;
  readonly #seen = new Map<number, Fixture>();
  #lastObservation: ExternalObservationProjection | undefined;
  #lastClock: number;
  #closed = false;

  constructor(grant: SyntheticYouTubeGrant) {
    const { run, channel, grantedAt, expiresAt } = grant;
    const start = time(grantedAt);
    if (!positiveId(run) || !positiveId(channel) || time(expiresAt) <= start) {
      throw new Error("invalid_fixture_grant");
    }
    this.#grant = Object.freeze({ run, channel, grantedAt, expiresAt });
    this.#subject = `fixture:youtube:${run}:${channel}`;
    this.#lastClock = start;
  }

  revoke(): void {
    this.#closed = true;
    this.#seen.clear();
    this.#lastObservation = undefined;
  }

  #active(now: string): boolean {
    const ms = time(now);
    if (ms < this.#lastClock) throw new Error("clock_rollback");
    this.#lastClock = ms;
    if (ms >= time(this.#grant.expiresAt)) this.revoke();
    return !this.#closed;
  }

  ingest(input: unknown, receivedAt: string): SyntheticDelivery {
    if (!this.#active(receivedAt)) throw new Error("consent_denied");
    const fixture = parseFixture(input);
    if (fixture.channel !== this.#grant.channel) throw new Error("scope_denied");
    const occurred = time(fixture.occurredAt);
    if (occurred < time(this.#grant.grantedAt) || occurred > time(receivedAt)) {
      throw new Error("fixture_time_denied");
    }
    const previous = this.#seen.get(fixture.event);
    if (previous) {
      if (previous.kind !== fixture.kind || previous.occurredAt !== fixture.occurredAt) {
        throw new Error("fixture_conflict");
      }
      return Object.freeze({ mode: MODE, status: "duplicate" });
    }
    if (this.#seen.size >= MAX_FIXTURES) throw new Error("fixture_capacity");
    const receipt = createProvenanceReceipt({
      id: `${this.#subject}:${fixture.event}`,
      sourceRef: this.#subject,
      capturedAt: receivedAt,
      standing: "hypothesis",
    });
    const observation = projectExternalObservation({
      subjectRef: this.#subject,
      category: `synthetic.youtube.${fixture.kind}`,
      receipt,
    });
    this.#seen.set(fixture.event, fixture);
    this.#lastObservation = observation;
    return Object.freeze({ mode: MODE, status: "accepted", receipt, observation });
  }

  heartbeat(now: string, staleAfterMs: number): Readonly<{
    mode: "synthetic"; state: ObservationFreshnessState;
  }> {
    if (!Number.isSafeInteger(staleAfterMs) || staleAfterMs < 1 ||
        staleAfterMs > 86_400_000) throw new Error("invalid_freshness_window");
    if (!this.#active(now)) return Object.freeze({ mode: MODE, state: "unknown" });
    const state = projectObservationFreshness(this.#subject,
      this.#lastObservation ? [this.#lastObservation] : [], now, staleAfterMs).state;
    return Object.freeze({ mode: MODE, state });
  }
}
