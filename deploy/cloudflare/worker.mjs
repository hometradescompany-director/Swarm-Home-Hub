// Preflight only. No work, tokens, tenant data or forwarding.
export class SwarmProbe {
  constructor(state) { this.storage = state.storage; }
  async fetch() {
    // Check the backing store without writing per request.
    await this.storage.get("preflight");
    return new Response(null, { status: 204 });
  }
}
function reply(status, body) {
  return Response.json(body, { status, headers: {
    "cache-control": "no-store", "x-content-type-options": "nosniff"
  } });
}
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === "/swarm-home/events" && req.method === "POST")
      return reply(503, { error: "admission_disabled" });
    if (path !== "/swarm-home/health" || req.method !== "GET")
      return reply(404, { error: "not_found" });
    try {
      const stub = env.PROBE.get(env.PROBE.idFromName("preflight-v1"));
      const result = await stub.fetch("https://internal.invalid/probe", {
        signal: AbortSignal.timeout(3000)
      });
      if (result.status === 204)
        return reply(200, { ok: true, mode: "preflight", acceptingWork: false });
    } catch { /* Never expose internal errors. */ }
    return reply(503, { ok: false, acceptingWork: false });
  }
};
