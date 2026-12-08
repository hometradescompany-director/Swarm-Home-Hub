import assert from "node:assert/strict";
import { InMemoryEventJournal } from "../../src/events/journal.ts";
import { AtlasResidenceEventPublisher, InMemoryAtlasDeliveryLedger } from "../../src/integrations/atlas/event-delivery.ts";

const time = "2026-12-08T00:00:00.000Z";
const event = id => ({ id, type: "swarm.residence.ready", occurredAt: time,
  observedAt: time, actorRef: "fixture:actor", residenceId: "fixture:" + id,
  agentIdentityRef: "fixture:agent", habitatId: "fixture:habitat", evidenceReceiptIds: [],
  previousEventId: null });
const ack = e => ({ sourceEventId: e.id, atlasEventId: "fixture:" + e.id,
  atlasRecordId: "fixture-record:" + e.id, accepted: true, duplicate: false });

export async function proveDeliveryPages() {
  const journal = new InMemoryEventJournal();
  const ledger = new InMemoryAtlasDeliveryLedger();
  for (const id of ["one", "two", "three"]) await journal.append(event(id));
  journal.allEvents = async () => { throw Error("whole journal read forbidden"); };
  const delivered = [];
  const sink = { async deliver(e) { delivered.push(e.id); return ack(e); } };
  const publisher = new AtlasResidenceEventPublisher(journal, sink, ledger, "fixture");
  assert.equal((await publisher.deliverPending(time, 2)).delivered, 2);
  assert.equal((await publisher.deliverPending(time, 2)).delivered, 1);
  await journal.append(event("four"));
  assert.equal((await publisher.deliverPending(time, 2)).delivered, 1);
  assert.equal((await publisher.deliverPending(time, 2)).skippedAlreadyDelivered, 2);
  assert.deepEqual(delivered, ["one", "two", "three", "four"]);

  const shared = new InMemoryAtlasDeliveryLedger();
  let unblock, entered;
  const waiting = new Promise(resolve => { unblock = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const slow = { async deliver(e) { entered(); await waiting; return ack(e); } };
  const a = new AtlasResidenceEventPublisher(journal, slow, shared, "fixture");
  const b = new AtlasResidenceEventPublisher(journal, sink, shared, "fixture");
  const active = a.deliverPending(time, 1);
  await started;
  try { await assert.rejects(b.deliverPending(time, 1), /already owned/); }
  finally { unblock(); await active; }
  assert.equal((await b.deliverPending(time, 1)).delivered, 1);

  const broken = new InMemoryAtlasDeliveryLedger();
  let writes = 0;
  broken.append = async () => { writes++; throw Error("receipt storage unavailable"); };
  const c = new AtlasResidenceEventPublisher(journal, sink, broken, "fixture");
  await assert.rejects(c.deliverPending(time, 1), /receipt storage unavailable/);
  assert.equal(writes, 1);
  assert.equal(await broken.readSweepCursor(), 0);

  const malformed = new InMemoryEventJournal();
  malformed.readEventPage = async () => ({ start: 0, total: 2, events: [event("duplicate"), event("duplicate")] });
  const before = delivered.length;
  await assert.rejects(new AtlasResidenceEventPublisher(malformed, sink,
    new InMemoryAtlasDeliveryLedger(), "fixture").deliverPending(time, 2), /inconsistent delivery page/);
  assert.equal(delivered.length, before);

  // Declarations alone are insufficient: both production seams must exist.
  const declaredJournal = { durability: "durable", allEvents: async () => [event("unsafe")] };
  const declaredLedger = { durability: "durable" };
  await assert.rejects(new AtlasResidenceEventPublisher(declaredJournal, sink, declaredLedger)
    .deliverPending(time, 1), /paginated journal and exclusive sweep ownership/);
  assert.equal(delivered.length, before);
}
