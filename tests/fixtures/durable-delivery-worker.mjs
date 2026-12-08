import { openFixture } from "./durable-delivery-store.mjs";
import { AtlasResidenceEventPublisher } from "../../src/integrations/atlas/event-delivery.ts";

const [directory, phase] = process.argv.slice(2);
const store = await openFixture(directory);
const timestamp = "2026-12-08T00:00:00.000Z";
const delivered = [];
const sink = {
  async deliver(event) {
    delivered.push(event.id);
    return { sourceEventId: event.id, atlasEventId: "fixture:" + event.id,
      atlasRecordId: "fixture-record:" + event.id, accepted: true, duplicate: false };
  }
};
const publisher = new AtlasResidenceEventPublisher(store.journal, sink, store.ledger, "fixture");
try {
  if (phase === "seed" || phase === "seed-only") {
    for (const id of ["one", "two"]) {
      await store.journal.append({ id, type: "swarm.residence.ready", occurredAt: timestamp,
        observedAt: timestamp, actorRef: "fixture:actor", residenceId: "fixture:" + id,
        agentIdentityRef: "fixture:agent", habitatId: "fixture:habitat",
        evidenceReceiptIds: [], previousEventId: null });
    }
  }
  if (phase === "seed-only") {
    console.log(JSON.stringify({ pid: process.pid }));
  } else if (phase === "crash") {
    // Commit the receipt, deliberately leave the cursor behind, then exit
    // without closing. Stale-lock recovery must remain an explicit action.
    await store.ledger.append({ sourceEventId: "one", attemptedAt: timestamp,
      outcome: "delivered", atlasEventId: "fixture:one", atlasRecordId: "fixture-record:one" });
    process.exit(75);
  }
  else if (phase === "production") {
    await new AtlasResidenceEventPublisher(store.journal, sink, store.ledger).deliverPending(timestamp);
  } else {
    const sweep = await publisher.deliverPending(timestamp, 1);
    console.log(JSON.stringify({ pid: process.pid, delivered, sweep,
      cursor: await store.ledger.readSweepCursor(), receipts: await store.ledger.allReceipts() }));
  }
} finally { store.close(); }
