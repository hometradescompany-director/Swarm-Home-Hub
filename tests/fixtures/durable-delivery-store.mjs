import { openSync, closeSync, fsyncSync, readFileSync, writeFileSync, renameSync, unlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { InMemoryEventJournal } from "../../src/events/journal.ts";

// Synthetic single-host fixture. Not a production durability declaration.
// A stale writer lock is an explicit refusal, never automatically broken.
export async function openFixture(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = join(directory, "writer.lock");
  const statePath = join(directory, "state.json");
  const temp = join(directory, "state.next");
  const fd = openSync(lock, "wx", 0o600);
  let closed = false;
  let state;
  let pending = false;
  let poisoned = false;
  const guard = () => {
    if (closed || pending || poisoned) throw new Error("fixture closed or operation already in progress");
  };
  const release = () => {
    if (closed) return;
    closed = true;
    closeSync(fd);
    unlinkSync(lock);
  };
  const persist = (next) => {
    try {
    const out = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(out, JSON.stringify(next));
      fsyncSync(out);
    } finally {
      closeSync(out);
    }
    renameSync(temp, statePath);
    const dir = openSync(directory, "r");
    try { fsyncSync(dir); } finally { closeSync(dir); }
    state = next;
    } catch (error) {
      poisoned = true;
      throw error;
    }
  };
  const rebuild = async (events) => {
    const journal = new InMemoryEventJournal();
    for (const event of events) {
      if (!event || typeof event.id !== "string" || typeof event.residenceId !== "string" ||
          !Array.isArray(event.evidenceReceiptIds)) throw new Error("invalid persisted event");
      await journal.append(event);
    }
    return journal;
  };
  try {
    try {
      state = JSON.parse(readFileSync(statePath, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      persist({ version: 1, events: [], receipts: [], cursor: 0 });
    }
    if (state.version !== 1 || !Array.isArray(state.events) || !Array.isArray(state.receipts) ||
        !Number.isSafeInteger(state.cursor) || state.cursor < 0 || state.cursor > state.events.length) {
      throw new Error("invalid persisted delivery fixture");
    }
    await rebuild(state.events);
    for (const receipt of state.receipts) validateReceipt(receipt, state.events);
  } catch (error) {
    release();
    throw error;
  }
  function validateReceipt(receipt, events) {
    if (!receipt || !events.some(event => event.id === receipt.sourceEventId) ||
        !Number.isFinite(Date.parse(receipt.attemptedAt)) ||
        !["delivered", "failed"].includes(receipt.outcome) ||
        (receipt.outcome === "delivered" &&
          (typeof receipt.atlasRecordId !== "string" || !receipt.atlasRecordId.trim()))) {
      throw new Error("invalid persisted receipt");
    }
  }
  const copy = value => structuredClone(value);
  return {
    close() { if (pending) throw new Error("fixture operation in progress"); release(); },
    journal: {
      async append(event, expectation) {
        guard();
        pending = true;
        try {
          const journal = await rebuild(state.events);
          await journal.append(copy(event), expectation);
          persist({ ...state, events: await journal.allEvents() });
        } finally { pending = false; }
      },
      async eventsForResidence(id) { guard(); return copy(state.events.filter(e => e.residenceId === id)); },
      async allEvents() { guard(); return copy(state.events); }
    },
    ledger: {
      async readSweepCursor() { guard(); return state.cursor; },
      async writeSweepCursor(cursor) {
        guard();
        if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > state.events.length) {
          throw new Error("invalid fixture cursor");
        }
        persist({ ...state, cursor });
      },
      async append(receipt) {
        guard();
        validateReceipt(receipt, state.events);
        persist({ ...state, receipts: [...state.receipts, copy(receipt)] });
      },
      async receiptsFor(id) { guard(); return copy(state.receipts.filter(r => r.sourceEventId === id)); },
      async allReceipts() { guard(); return copy(state.receipts); }
    }
  };
}
