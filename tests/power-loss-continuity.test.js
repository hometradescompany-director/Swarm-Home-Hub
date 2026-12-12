import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectProviderHeartbeat } from "../src/observability/provider-heartbeat.js";
import { projectRecoveryCandidates } from "../src/observability/recovery-candidate.js";
import { createRecoveryIntent } from "../src/observability/recovery-intent.js";
import {
  AtlasWorkResultReporter,
  buildAtlasWorkResultEvent,
} from "../src/integrations/atlas/work-result.js";

// One synthetic work item, two disposable actors, one simulated independent
// checkpoint/receiver. This is deliberately NOT a production lease service,
// scheduler, durable journal implementation, or an Atlas authority decision.
const request = Object.freeze({
  contract: "atlas-event/v1",
  eventId: "2f1d0a3b-4c5e-4f60-8a91-0b2c3d4e5f60",
  name: "atlas.work.requested",
  occurredAt: "2026-12-12T00:00:00.000Z",
  subjectRef: "agent:synthetic",
  sourceSequence: null,
  handoffContract: "atlas-swarm-handoff/v1",
  workKind: "residence.prepare",
  parameters: {},
});
const at = (ms) => new Date(Date.parse(request.occurredAt) + ms).toISOString();
const initial = Object.freeze({ owner: "local", generation: 1, issued: 0, expires: 10_000 });
const alternateGrant = Object.freeze({
  workId: request.eventId, fromGeneration: 1, owner: "alternate",
  independentlyFenced: true,
});

function store(directory) {
  // JSON on a test-owned temporary filesystem models state independent of an
  // actor. Atomic rename prevents partial reads in this sequential fixture;
  // it is not proof of fsync, independent hardware, or concurrent CAS.
  function read(name) {
    return JSON.parse(readFileSync(join(directory, name), "utf8"));
  }
  function write(name, value) {
    const path = join(directory, name);
    writeFileSync(path + ".next", JSON.stringify(value), { mode: 0o600 });
    renameSync(path + ".next", path);
  }
  return { read, write };
}

function fixture(directory) {
  const disk = store(directory);
  const checkpoint = () => disk.read("checkpoint.json");
  const receiver = () => disk.read("receiver.json");

  function heartbeat(now) {
    const state = checkpoint();
    return projectProviderHeartbeat({
      providerRef: state.lease.owner,
      observedResults: state.lastHeartbeat === null ? 0 : 1,
      counts: {
        refused_by_authority: 0, refused_by_boundary: 0, accepted: 0,
        completed: 0, failed: 0, refused: 0, cancelled: 0, timed_out: 0,
      },
      latestObservedAt: state.lastHeartbeat === null ? null : at(state.lastHeartbeat),
      latestRequestId: null,
      latestStatus: null,
    }, at(now), 5_000);
  }

  function assertLease(token, now) {
    const { lease } = checkpoint();
    if (token.owner !== lease.owner || token.generation !== lease.generation ||
        now >= lease.expires) throw new Error("fenced or expired");
  }

  function recover(now, grant) {
    const state = checkpoint();
    // Staleness only suggests reobservation. A separate synthetic fence/grant
    // is required even after expiry; never derive authority from heartbeat.
    if (heartbeat(now).state !== "stale" || now < state.lease.expires ||
        grant?.independentlyFenced !== true ||
        grant.workId !== state.request.eventId ||
        grant.fromGeneration !== state.lease.generation ||
        typeof grant.owner !== "string" || !grant.owner.trim() ||
        grant.owner === state.lease.owner) throw new Error("recovery not eligible");
    const lease = { owner: grant.owner, generation: state.lease.generation + 1, issued: now, expires: now + 10_000 };
    disk.write("checkpoint.json", {
      ...state, lease, lastHeartbeat: null,
      recovery: { priorGeneration: state.lease.generation, lastValidHeartbeatAt: at(state.lastHeartbeat), reason: "synthetic-expiry-and-fence" },
    });
    return lease;
  }

  function observe(token, observedAt, receivedAt) {
    assertLease(token, receivedAt);
    const state = checkpoint();
    if (observedAt > receivedAt || observedAt < state.lease.issued ||
        (state.lastHeartbeat !== null && observedAt <= state.lastHeartbeat)) return false;
    disk.write("checkpoint.json", { ...state, lastHeartbeat: observedAt });
    return true;
  }

  async function report(token, now, outcome = "completed") {
    // Check again at the simulated receiving boundary, not just at dispatch.
    // The actual reporter constructs the deterministic Atlas event identity.
    return new AtlasWorkResultReporter({
      baseUrl: "https://atlas.invalid",
      token: "synthetic-only",
      now: () => new Date(at(now)),
      fetcher: async (_url, init) => {
        assertLease(token, now);
        const event = JSON.parse(String(init.body));
        const effects = receiver();
        const prior = effects.find((effect) => effect.event_id === event.event_id);
        if (prior && (prior.subject_ref !== event.subject_ref ||
            prior.name !== event.name || JSON.stringify(prior.payload) !== JSON.stringify(event.payload))) {
          return new Response(JSON.stringify({ ok: false, refusal: { reason: "conflicting replay" } }), { status: 409 });
        }
        if (!prior) disk.write("receiver.json", [...effects, event]);
        return new Response(JSON.stringify({
          ok: true, data: {
            event_id: event.event_id, atlas_event_id: "synthetic-receipt:" + event.event_id,
            accepted: true, duplicate: Boolean(prior),
          },
        }));
      },
    }).report(checkpoint().request, outcome);
  }

  return {
    initialize() {
      disk.write("checkpoint.json", { request, lease: initial, lastHeartbeat: 0, delivery: null, recovery: null });
      disk.write("receiver.json", []);
      return initial; // acknowledgement follows the checkpoint write
    },
    checkpoint, receiver, heartbeat, recover, observe, report,
    record(token, now, delivery) {
      assertLease(token, now);
      const state = checkpoint();
      if (delivery.correlationEventId !== state.request.eventId ||
          !delivery.accepted || delivery.atlasRecordId !== "synthetic-receipt:" + delivery.resultEventId ||
          !receiver().some((event) => event.event_id === delivery.resultEventId &&
            event.payload.correlation_event_id === state.request.eventId)) {
        throw new Error("delivery does not match checkpoint");
      }
      disk.write("checkpoint.json", { ...state, delivery });
    },
    reconcile() {
      // Returning actor receives evidence only; no lease, work or authority.
      const state = checkpoint();
      return { lease: state.lease, delivery: state.delivery, authorityImplication: "none" };
    },
  };
}

describe("synthetic power-loss continuity (#544)", () => {
  let directory;
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "swarm-power-loss-")); });
  afterEach(() => { rmSync(directory, { recursive: true, force: true }); });

  it("surfaces a stale heartbeat as reobservation, not takeover, including after lease expiry", () => {
    const node = fixture(directory);
    node.initialize();
    expect(node.heartbeat(5000).state).toBe("current");
    const stale = node.heartbeat(5001);
    expect(stale.state).toBe("stale");
    const candidates = projectRecoveryCandidates({ freshness: [], contradictions: [], providerHeartbeats: [stale] });
    expect(candidates).toHaveLength(1);
    const intent = createRecoveryIntent(candidates[0], "synthetic:observe", at(5001));
    expect(intent).toMatchObject({ kind: "reobserve_provider", authorityImplication: "none", remoteMutationRequested: false });
    expect(() => node.recover(9000, alternateGrant)).toThrow("not eligible");
    expect(() => node.recover(11000)).toThrow("not eligible");
    expect(() => node.recover(11000, { ...alternateGrant, independentlyFenced: false })).toThrow("not eligible");
    expect(() => node.recover(11000, { ...alternateGrant, workId: "wrong" })).toThrow("not eligible");
    expect(node.checkpoint().lease).toEqual(initial);
    expect(node.observe(initial, 6000, 9000)).toBe(true); // transient network outage
    expect(node.heartbeat(9000).state).toBe("current");
    expect(node.observe(initial, 3000, 9500)).toBe(false); // delayed older heartbeat
    expect(node.checkpoint().lastHeartbeat).toBe(6000);
    expect(() => node.recover(10000, alternateGrant)).toThrow("not eligible"); // fresh evidence despite expiry
  });

  it("reopens an acknowledged checkpoint after abrupt actor loss and fences the old generation", async () => {
    const local = fixture(directory);
    expect(() => local.recover(11000, alternateGrant)).toThrow(); // no acknowledged checkpoint
    const token = local.initialize();
    const recovering = fixture(directory); // discard actor state, retain independent fixture store
    expect(recovering.checkpoint().request).toEqual(request);
    expect(recovering.receiver()).toEqual([]);
    expect(() => recovering.recover(11000, { ...alternateGrant, fromGeneration: 0 })).toThrow("not eligible");
    const replacement = recovering.recover(11000, alternateGrant);
    expect(replacement.generation).toBe(2);
    expect(recovering.heartbeat(11000).state).toBe("unknown");
    await expect(local.report(token, 11001)).rejects.toThrow("fenced or expired");
    expect(() => recovering.observe(token, 1000, 11001)).toThrow("fenced or expired");
    expect(() => recovering.recover(11001, alternateGrant)).toThrow("not eligible");
    const delivered = await recovering.report(replacement, 11002);
    recovering.record(replacement, 11003, delivered);
    expect(delivered).toMatchObject({ accepted: true, duplicate: false, correlationEventId: request.eventId });
    expect(recovering.receiver()).toHaveLength(1);
    expect(() => recovering.record(replacement, 11004, { ...delivered, atlasRecordId: "wrong" })).toThrow("does not match");
  });

  it("replays a lost acknowledgement without a second observed effect and reconciles a returning actor", async () => {
    const local = fixture(directory);
    const firstToken = local.initialize();
    const firstDelivery = await local.report(firstToken, 1000);
    // Receiver accepted, but the actor vanished before recording its receipt.
    const alternate = fixture(directory);
    expect(alternate.checkpoint().delivery).toBeNull();
    expect(alternate.receiver()).toHaveLength(1);
    const token = alternate.recover(11000, alternateGrant);
    const replay = await alternate.report(token, 11001);
    expect(replay).toMatchObject({ accepted: true, duplicate: true, resultEventId: firstDelivery.resultEventId });
    expect(alternate.receiver()).toHaveLength(1);
    await expect(alternate.report(token, 11002, "failed")).rejects.toThrow("conflicting replay");
    expect(alternate.receiver()).toHaveLength(1);
    expect(() => local.record(firstToken, 11003, firstDelivery)).toThrow("fenced or expired");
    alternate.record(token, 11003, replay);

    const returned = fixture(directory);
    const reconciliation = returned.reconcile();
    expect(reconciliation).toMatchObject({ lease: token, delivery: replay, authorityImplication: "none" });
    await expect(returned.report(firstToken, 11004)).rejects.toThrow("fenced or expired");
    const proof = JSON.parse(JSON.stringify({
      checkpointId: returned.checkpoint().request.eventId,
      recovery: returned.checkpoint().recovery,
      activeGeneration: reconciliation.lease.generation,
      delivery: reconciliation.delivery,
      authorityImplication: reconciliation.authorityImplication,
      observedEffects: returned.receiver().length,
    }));
    const expectedEvent = await buildAtlasWorkResultEvent(request, "completed", at(11001));
    expect(proof).toEqual({
      checkpointId: request.eventId,
      recovery: { priorGeneration: 1, lastValidHeartbeatAt: at(0), reason: "synthetic-expiry-and-fence" },
      activeGeneration: 2,
      delivery: { ...replay, resultEventId: expectedEvent.event_id },
      authorityImplication: "none",
      observedEffects: 1,
    });
  });
});
