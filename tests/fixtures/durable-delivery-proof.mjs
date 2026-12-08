import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("./durable-delivery-worker.mjs", import.meta.url));
const directory = mkdtempSync(join(tmpdir(), "swarm-b2-"));
const run = (dir, phase) => spawnSync(process.execPath,
  [...(process.versions.bun ? [] : ["--experimental-transform-types"]), worker, dir, phase],
  { encoding: "utf8", timeout: 15000 });
const success = (dir, phase) => {
  const result = run(dir, phase);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
try {
  const first = success(directory, "seed");
  const next = success(directory, "resume");
  const third = success(directory, "resume");
  assert.notEqual(first.pid, next.pid);
  assert.notEqual(next.pid, third.pid);
  assert.deepEqual(first.delivered, ["one"]);
  assert.equal(first.cursor, 1);
  assert.deepEqual(next.delivered, ["two"]);
  assert.equal(next.cursor, 2);
  assert.deepEqual(third.delivered, []);
  assert.equal(third.sweep.skippedAlreadyDelivered, 1);
  assert.equal(third.receipts.length, 2);
  console.log("PASS: separate processes resume cursor and retain receipts");

  const refusal = run(directory, "production");
  assert.notEqual(refusal.status, 0);
  assert.match(refusal.stderr, /production delivery requires durable/);
  console.log("PASS: persistent fixture cannot activate production delivery");

  const crashDir = join(directory, "crash");
  success(crashDir, "seed-only");
  assert.equal(run(crashDir, "crash").status, 75);
  const locked = run(crashDir, "resume");
  assert.notEqual(locked.status, 0);
  assert.match(locked.stderr, /EEXIST/);
  // Isolated synthetic fixture; the child is known to have exited.
  unlinkSync(join(crashDir, "writer.lock"));
  const resumed = success(crashDir, "resume");
  assert.deepEqual(resumed.delivered, []);
  assert.equal(resumed.sweep.skippedAlreadyDelivered, 1);
  assert.equal(resumed.cursor, 1);
  assert.equal(resumed.receipts.length, 1);
  const following = success(crashDir, "resume");
  assert.deepEqual(following.delivered, ["two"]);
  assert.equal(following.cursor, 2);
  console.log("PASS: abrupt exit retains state, refuses stale lock, resumes after explicit recovery");

  writeFileSync(join(directory, "state.json"), "{invalid");
  const corrupt = run(directory, "resume");
  assert.notEqual(corrupt.status, 0);
  assert.match(corrupt.stderr, /SyntaxError/);
  console.log("PASS: corrupt state refuses rather than resetting");
} finally { rmSync(directory, { recursive: true, force: true }); }
