import type { SwarmResidenceEvent } from "../../events/event.js";
import type { EventJournal } from "../../events/journal.js";
import type { AtlasEventDeliveryResult, AtlasEventSink } from "./event-sink.js";

export type AtlasDeliveryOutcome = "delivered" | "failed";

export interface AtlasDeliveryReceipt {
  readonly sourceEventId: string;
  readonly attemptedAt: string;
  readonly outcome: AtlasDeliveryOutcome;
  readonly atlasEventId?: string;
  readonly atlasRecordId?: string;
  readonly duplicate?: boolean;
  readonly error?: string;
}

export interface AtlasDeliveryLedger {
  readonly durability?: "durable" | "in-memory";
  /** Cursor belongs to this ledger's single, append-only source journal. */
  readSweepCursor(): Promise<number>;
  writeSweepCursor(next: number): Promise<void>;
  append(receipt: AtlasDeliveryReceipt): Promise<void>;
  receiptsFor(sourceEventId: string): Promise<readonly AtlasDeliveryReceipt[]>;
  allReceipts?(): Promise<readonly AtlasDeliveryReceipt[]>;
}

export class InMemoryAtlasDeliveryLedger implements AtlasDeliveryLedger {
  #receipts: AtlasDeliveryReceipt[] = [];
  readonly durability = "in-memory" as const;
  #cursor = 0;

  async readSweepCursor(): Promise<number> { return this.#cursor; }
  async writeSweepCursor(next: number): Promise<void> {
    if (!Number.isSafeInteger(next) || next < 0) throw new Error("invalid delivery cursor");
    this.#cursor = next;
  }

  async append(receipt: AtlasDeliveryReceipt): Promise<void> {
    if (!Number.isFinite(Date.parse(receipt.attemptedAt))) {
      throw new Error("delivery receipt attemptedAt must be a valid ISO-8601 value");
    }
    this.#receipts.push(Object.freeze({ ...receipt }));
  }

  async receiptsFor(sourceEventId: string): Promise<readonly AtlasDeliveryReceipt[]> {
    return this.#receipts.filter(receipt => receipt.sourceEventId === sourceEventId);
  }

  async allReceipts(): Promise<readonly AtlasDeliveryReceipt[]> {
    return [...this.#receipts];
  }
}

export interface AtlasDeliverySweep {
  readonly inspected: number;
  readonly delivered: number;
  readonly failed: number;
  readonly skippedAlreadyDelivered: number;
}

export class AtlasResidenceEventPublisher {
  constructor(
    private readonly journal: EventJournal,
    private readonly sink: AtlasEventSink,
    private readonly ledger: AtlasDeliveryLedger,
    private readonly mode: "fixture" | "production" = "production"
  ) {}

  /**
   * The event journal itself is the outbox source of truth.
   *
   * There is no second enqueue write that can be lost after a residence state
   * transition. Missing delivery receipt means "still pending". If Atlas
   * accepted an event but Swarm crashed before recording the receipt, the next
   * sweep safely replays the same deterministic Atlas event UUID and Atlas
   * returns its idempotent duplicate result.
   */
  async deliverPending(attemptedAt: string, limit = 100): Promise<AtlasDeliverySweep> {
    if (!Number.isFinite(Date.parse(attemptedAt))) {
      throw new Error("delivery sweep attemptedAt must be a valid ISO-8601 value");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("delivery sweep limit must be an integer from 1 to 1000");
    }
    if (this.mode !== "fixture" &&
        (this.journal.durability !== "durable" || this.ledger.durability !== "durable")) {
      throw new Error("production delivery requires durable journal and ledger adapters");
    }
    if (!this.journal.allEvents) {
      throw new Error("event journal must expose bounded inspection for Atlas delivery");
    }

    const events = await this.journal.allEvents();
    const cursor = await this.ledger.readSweepCursor();
    if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > events.length) {
      throw new Error("delivery cursor does not match the source journal");
    }
    if (events.length === 0) return { inspected: 0, delivered: 0, failed: 0, skippedAlreadyDelivered: 0 };
    const start = cursor % events.length;
    let inspected = 0;
    let delivered = 0;
    let failed = 0;
    let skippedAlreadyDelivered = 0;

    for (let offset = 0; offset < Math.min(limit, events.length); offset++) {
      const index = (start + offset) % events.length;
      const event = events[index]!;
      const next = index + 1;
      inspected += 1;

      const receipts = await this.ledger.receiptsFor(event.id);
      if (receipts.some(receipt => receipt.outcome === "delivered")) {
        skippedAlreadyDelivered += 1;
        await this.ledger.writeSweepCursor(next);
        continue;
      }

      try {
        const result = await this.sink.deliver(event);
        await this.ledger.append(successReceipt(event, result, attemptedAt));
        delivered += 1;
      } catch (error) {
        await this.ledger.append({
          sourceEventId: event.id,
          attemptedAt,
          outcome: "failed",
          error: error instanceof Error ? error.message : String(error)
        });
        failed += 1;
      }
      // Advance only after the receipt is persisted. A failed cursor write
      // aborts the sweep; replay remains safe by stable event identity.
      await this.ledger.writeSweepCursor(next);
    }

    return { inspected, delivered, failed, skippedAlreadyDelivered };
  }
}

function successReceipt(
  event: SwarmResidenceEvent,
  result: AtlasEventDeliveryResult,
  attemptedAt: string
): AtlasDeliveryReceipt {
  if (result.sourceEventId !== event.id) {
    throw new Error("Atlas delivery result source identity mismatch");
  }
  if (result.accepted !== true && result.duplicate !== true) {
    throw new Error("Atlas delivery result was not acknowledged");
  }
  if (typeof result.atlasRecordId !== "string" || !result.atlasRecordId.trim()) {
    throw new Error("Atlas delivery acknowledgement has no record identity");
  }
  return {
    sourceEventId: event.id,
    attemptedAt,
    outcome: "delivered",
    atlasEventId: result.atlasEventId,
    atlasRecordId: result.atlasRecordId,
    duplicate: result.duplicate
  };
}
