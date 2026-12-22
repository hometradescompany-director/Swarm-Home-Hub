// Synthetic Linux runner proof only. No cloud credentials or public bindings.
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const executable = resolve("dist/swarm-home-bun");
const scratch = await mkdtemp(join(tmpdir(), "swarm-linux-proof-"));
const records = [];
const fixtureToken = "synthetic-ci-atlas-token";
const portReservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
const port = portReservation.port;
portReservation.stop(true);
const origin = "http://127.0.0.1:" + port;
const baseEnv = { PATH: "/usr/bin:/bin", HOME: scratch, HOST: "127.0.0.1", PORT: String(port),
  SWARM_BROWSER_ARTIFACT_DIR: join(scratch, "artifacts") };
let child;
const check = (condition) => { if (!condition) throw new Error("assertion failed"); };
async function record(name, fn) {
  try { await fn(); records.push({ name, status: "passed" }); }
  catch { records.push({ name, status: "failed" }); throw new Error(name + " failed"); }
}
async function stop() {
  if (!child) return;
  if (child.exitCode === null) child.kill("SIGTERM");
  const exited = await Promise.race([child.exited.then(() => true), Bun.sleep(3000).then(() => false)]);
  if (!exited) { child.kill("SIGKILL"); await child.exited; }
  child = undefined;
  check(exited);
}
async function request(path, options = {}) {
  return fetch(origin + path, { ...options, redirect: "error", signal: AbortSignal.timeout(2500) });
}
async function start(extra = {}) {
  child = Bun.spawn([executable], { cwd: scratch, env: { ...baseEnv, ...extra }, stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error("early exit");
    try { const r = await request("/play/health"); if (r.ok && child.exitCode === null) return await r.json(); } catch {}
    await Bun.sleep(100);
  }
  throw new Error("startup timeout");
}
const event = { contract: "atlas-event/v1", event_id: "atlas:event:fixture", name: "atlas.work.requested",
  occurred_at: "2026-01-01T00:00:00Z", subject_ref: "atlas:subject:fixture", source_sequence: null,
  handoff_contract: "atlas-swarm-handoff/v1", work_kind: "fixture.not-admitted", parameters: {} };
const post = (body, token) => request("/swarm-home/events", {
  method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
  body: JSON.stringify(body)
});
let failure = false;
try {
  let health;
  await record("compiled-loopback-start", async () => { health = await start(); check(health.ok === true && health.runtime === "bun"); });
  await record("explicit-authority-and-persistence-nonclaims", async () => {
    const m = await (await request("/play/manifest")).json();
    check(health.atlasAuthority === "synthetic-demo-adapter" && health.persistence === "in-memory");
    check(m.schema === "PlayableBunManifest/v1" && m.ownership.residenceLifecycle === "swarm-home" &&
      m.nonClaims.includes("not live cross-repository federation") && m.nonClaims.includes("not durable persistence"));
  });
  await record("unauthenticated-mutation-refused", async () => {
    check((await request("/play/reset", { method: "POST" })).status === 403);
    check((await request("/swarm-home/tools/swarm.home.request", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status === 403);
  });
  await record("unconfigured-atlas-ingress-fails-closed", async () => { check((await post(event, fixtureToken)).status === 503); });
  await record("clean-process-stop", stop);
  await record("restart-with-synthetic-fixture-only", async () => { await start({ SWARM_ATLAS_INGRESS_TOKEN: fixtureToken }); });
  await record("missing-or-wrong-federation-auth-refused", async () => {
    check((await post(event)).status === 401); check((await post(event, "wrong")).status === 401);
  });
  await record("malformed-federation-refused", async () => {
    for (const body of [{}, { ...event, occurred_at: "2026-02-30T00:00:00Z" }, { ...event, handoff_contract: "wrong" }]) {
      const r = await post(body, fixtureToken); check(r.status === 400 && (await r.json()).error === "invalid_request");
    }
  });
  await record("authenticated-unknown-work-refused", async () => {
    const r = await post(event, fixtureToken), body = await r.json();
    check(r.status === 202 && body.accepted === false && body.correlation_id === event.event_id);
  });
  await record("clean-restarted-process-stop", stop);
  await record("non-loopback-bind-refused", async () => {
    // A documentation-only nonlocal address, not an actual public listener.
    const invalid = Bun.spawn([executable], { cwd: scratch, env: { ...baseEnv, HOST: "192.0.2.1" }, stdout: "ignore", stderr: "pipe" });
    try {
      const completed = await Promise.race([invalid.exited.then(() => true), Bun.sleep(3000).then(() => false)]);
      check(completed && invalid.exitCode !== 0);
      check((await new Response(invalid.stderr).text()).includes("refuses non-loopback binding"));
    } finally { if (invalid.exitCode === null) { invalid.kill("SIGKILL"); await invalid.exited; } }
  });
} catch (error) { failure = true; console.error(error.message); }
finally {
  try { await stop(); } catch { failure = true; records.push({ name: "cleanup", status: "failed" }); }
  await rm(scratch, { recursive: true, force: true });
  await mkdir("proof", { recursive: true });
  await writeFile("proof/probes.json", JSON.stringify({ schema: "SwarmCompiledBoundaryProof/v1", environment: "linux-runner-not-physical-device", probes: records, allPassed: !failure, reboot: "not_tested", persistence: "in-memory-demo", liveFederation: "not_tested" }, null, 2) + "\n");
}
if (failure) process.exitCode = 1;
