// Local host observations only; never Atlas admission, federation, or residence state.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, readFileSync, writeFileSync, openSync, closeSync, fsyncSync, writeSync, constants } from "node:fs";
import { join, isAbsolute } from "node:path";
const args = process.argv.slice(2);
const mode = args[0];
const directory = args[1];
const port = Number(args[2] ?? "8787");
if (!["init","once","run","inspect"].includes(mode) || !directory || !isAbsolute(directory) ||
    !Number.isInteger(port) || port < 1 || port > 65535 || args.length > 3) {
  console.error("Usage: bun scripts/edge-node-observer.mjs init|once|run|inspect ABSOLUTE_PRIVATE_DIRECTORY [PORT]");
  process.exit(2);
}
if (process.platform === "linux" && process.getuid?.() === 0) {
  console.error("Refusing root execution"); process.exit(2);
}
process.umask(0o077);
const maxBytes = 8 * 1024 * 1024;
const maxLine = 4096;
const keyPath = join(directory, "observer-key.pem");
const journalPath = join(directory, "observations.jsonl");
function assertPrivate(path, directoryExpected = false) {
  const st = lstatSync(path);
  if ((directoryExpected ? !st.isDirectory() : !st.isFile()) || st.isSymbolicLink() ||
      (!directoryExpected && st.nlink !== 1) ||
      (process.platform !== "win32" && ((st.mode & 0o077) !== 0 || st.uid !== process.getuid?.()))) {
    throw new Error("unsafe local state permissions or file type");
  }
  return st;
}
function createExclusive(path, content) {
  const fd = openSync(path, "wx", 0o600);
  try { writeFileSync(fd, content); fsyncSync(fd); } finally { closeSync(fd); }
}
function initialize() {
  mkdirSync(directory, { mode: 0o700, recursive: true });
  assertPrivate(directory, true);
  const { privateKey } = generateKeyPairSync("ed25519");
  createExclusive(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }));
  createExclusive(journalPath, "");
}
function identity() {
  if (assertPrivate(keyPath).size > 4096) throw new Error("key too large");
  const privateKey = createPrivateKey(readFileSync(keyPath));
  if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("unexpected key type");
  const publicKey = createPublicKey(privateKey);
  const der = publicKey.export({ type: "spki", format: "der" });
  const nodeId = "swarm:observer:" + createHash("sha256").update(der).digest("hex");
  return { privateKey, publicKey, nodeId };
}
const hash = s => createHash("sha256").update(s).digest("hex");
function inspectJournal(id) {
  const st = assertPrivate(journalPath);
  if (st.size > maxBytes) throw new Error("journal capacity exceeded");
  const raw = readFileSync(journalPath, "utf8");
  if (raw && !raw.endsWith("\n")) throw new Error("incomplete journal tail");
  let sequence = 0, previous = null, latest = null;
  for (const line of raw.split("\n").filter(Boolean)) {
    if (Buffer.byteLength(line) > maxLine) throw new Error("oversized journal entry");
    const row = JSON.parse(line), body = row.body;
    if (!body || body.schema !== "SwarmEdgeObservation/v1" || body.nodeId !== id.nodeId ||
        body.sequence !== sequence + 1 || body.previous !== previous ||
        typeof row.signature !== "string" ||
        !verify(null, Buffer.from(JSON.stringify(body)), id.publicKey, Buffer.from(row.signature, "base64"))) {
      throw new Error("journal signature or continuity failure");
    }
    sequence = body.sequence; previous = hash(line); latest = body;
  }
  return { sequence, previous, latest, bytes: st.size };
}
async function observe() {
  // Only a literal loopback origin; redirects and proxies are not accepted.
  try {
    const r = await fetch("http://127.0.0.1:" + port + "/play/health", {
      redirect: "error", signal: AbortSignal.timeout(3000), proxy: ""
    });
    if (!r.ok || !r.body) return "unhealthy";
    const reader = r.body.getReader();
    let bytes = 0, chunks = [];
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        bytes += value.byteLength;
        if (bytes > 8192) { await reader.cancel(); return "invalid"; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const h = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return h.ok === true && h.runtime === "bun" && h.executable === "swarm-home-bun" &&
      h.atlasAuthority === "synthetic-demo-adapter" && h.persistence === "in-memory" ? "demo_healthy" : "invalid";
  } catch { return "unreachable"; }
}
async function main() {
  if (mode === "init") initialize();
  assertPrivate(directory, true);
  const id = identity();
  if (mode === "init" || mode === "inspect") {
    const state = inspectJournal(id);
    console.log(JSON.stringify({ schema: "SwarmEdgeObserverStatus/v1", nodeId: id.nodeId,
      sequence: state.sequence, latest: state.latest, journalBytes: state.bytes, federation: "disabled",
      identityStanding: "local-self-signed-not-enrolled" }));
    return;
  }
  const lock = join(directory, "writer.lock");
  // Crash leaves an explicit lock; never automatically steal ownership.
  createExclusive(lock, randomUUID());
  const { unlinkSync } = await import("node:fs");
  let stopping = false;
  process.on("SIGTERM", () => { stopping = true; });
  process.on("SIGINT", () => { stopping = true; });
  try {
    let state = inspectJournal(id);
    do {
      const health = await observe();
      const body = { schema: "SwarmEdgeObservation/v1", nodeId: id.nodeId, sequence: state.sequence + 1,
        previous: state.previous, observedAt: new Date().toISOString(), health,
        authority: "none", federation: "disabled", residencePersistence: "not_observed" };
      const row = JSON.stringify({ body, signature: sign(null, Buffer.from(JSON.stringify(body)), id.privateKey).toString("base64") });
      const bytes = Buffer.from(row + "\n");
      if (bytes.length > maxLine || state.bytes + bytes.length > maxBytes) throw new Error("journal full; operator archive required");
      assertPrivate(journalPath);
      const fd = openSync(journalPath, constants.O_WRONLY | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0));
      try {
        if (writeSync(fd, bytes) !== bytes.length) throw new Error("short journal write");
        fsyncSync(fd);
      } finally { closeSync(fd); }
      state = { sequence: body.sequence, previous: hash(row), latest: body, bytes: state.bytes + bytes.length };
      console.log(JSON.stringify(body));
      if (mode === "once" || stopping) break;
      for (let i = 0; i < 30 && !stopping; i++) await Bun.sleep(1000);
    } while (!stopping);
  } finally { unlinkSync(lock); }
}
try { await main(); } catch { console.error("Observer stopped: state, capacity, or identity verification failed; inspect private records before retry."); process.exitCode = 1; }
