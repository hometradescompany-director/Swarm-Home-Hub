const endpoint = process.env.SWARM_HANDOFF_URL;
const token = process.env.SWARM_ATLAS_INGRESS_TOKEN ?? process.env.SWARM_HANDOFF_TOKEN;

if (!endpoint) throw new Error("SWARM_HANDOFF_URL is required");
if (!token) throw new Error("set SWARM_ATLAS_INGRESS_TOKEN or SWARM_HANDOFF_TOKEN for verification");

const endpointUrl = new URL(endpoint);
if (!["https:", "http:"].includes(endpointUrl.protocol)) {
  throw new Error("ingress endpoint must use HTTPS or loopback HTTP");
}
const loopback = new Set(["127.0.0.1", "localhost", "::1"]);
if (endpointUrl.protocol !== "https:" && !loopback.has(endpointUrl.hostname)) {
  throw new Error("external ingress endpoints must use HTTPS");
}

const eventId = `atlas:verify:${crypto.randomUUID()}`;
const event = {
  contract: "atlas-event/v1",
  event_id: eventId,
  name: "atlas.work.requested",
  occurred_at: new Date().toISOString(),
  subject_ref: "atlas:subject:bounded-verification",
  source_sequence: null,
  handoff_contract: "atlas-swarm-handoff/v1",
  work_kind: "verification.bounded",
  parameters: { purpose: "bounded-ingress-verification", mutation: false }
};

function healthUrl(url) {
  const copy = new URL(url);
  copy.pathname = copy.pathname.replace(/\/swarm-home\/events\/?$/, "/swarm-home/health");
  copy.search = "";
  copy.hash = "";
  return copy;
}

async function jsonResponse(label, response) {
  const body = await response.json().catch(() => null);
  console.log(`${label}: HTTP ${response.status}${body?.error ? ` (${body.error})` : ""}`);
  return body;
}

const health = await fetch(healthUrl(endpointUrl));
await jsonResponse("health", health);
if (health.status !== 200) throw new Error("health verification failed");

const unauthenticated = await fetch(endpointUrl, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(event)
});
await jsonResponse("unauthenticated", unauthenticated);
if (unauthenticated.status !== 401) throw new Error("unauthenticated verification failed");

const malformed = await fetch(endpointUrl, {
  method: "POST",
  headers: {
    "authorization": "Bearer " + token,
    "content-type": "application/json"
  },
  body: "{"
});
await jsonResponse("malformed JSON", malformed);
if (malformed.status !== 400) throw new Error("malformed JSON verification failed");

const valid = await fetch(endpointUrl, {
  method: "POST",
  headers: {
    "authorization": "Bearer " + token,
    "content-type": "application/json"
  },
  body: JSON.stringify(event)
});
const validBody = await jsonResponse("bounded handoff", valid);
if (valid.status !== 202) throw new Error("bounded handoff verification failed");
if (validBody?.correlation_id !== eventId) {
  throw new Error("bounded handoff correlation verification failed");
}
if (typeof validBody?.accepted === "boolean" && validBody.accepted === false) {
  console.log(`typed refusal: ${validBody.refusal?.reason ?? "reason unavailable"}`);
}

console.log("redacted evidence: ingress checks passed; bearer token not displayed");
