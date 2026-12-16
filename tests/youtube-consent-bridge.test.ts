import { describe, expect, it } from "vitest";
import { YouTubeConsentBridge, READ_ONLY_SCOPE, type YouTubeReadPort } from "../src/integrations/youtube/consent-bridge.js";
import { parseAtomHint } from "../src/integrations/youtube/atom-hint.js";

const channel = "UCabcdefghijklmnopqrstuv";
const video = "abcdefghijk";
const topic = "https://www.youtube.com/xml/feeds/videos.xml?channel_id=" + channel;
const endpoint = "https://example.invalid/youtube/callback";
const initial = Date.parse("2026-01-01T00:00:00Z");
const atom = (c = channel, v = video) => `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
<link rel="self" href="${topic}"/><title>Ignored &amp; discarded</title>
<entry><id>yt:video:${v}</id><yt:videoId>${v}</yt:videoId><yt:channelId>${c}</yt:channelId>
<title>not retained</title><author><name>not retained</name></author><published>2026-01-01T00:00:00Z</published>
<updated>2026-01-01T00:00:00Z</updated></entry></feed>`;

function setup() {
  let now = initial;
  let scopes: string[] = [READ_ONLY_SCOPE];
  let owned = channel;
  let remoteChannel = channel;
  let privacy = "public";
  let fail = false;
  let revoked = false;
  const calls: string[] = [];
  const port: YouTubeReadPort = {
    async authorization() { return { active: !revoked, scopes }; },
    async get(url) {
      calls.push(url);
      if (fail) throw new Error("sensitive upstream error");
      if (url.includes("/channels?")) return { items: [{id: owned}] };
      return { items: [{ id: video, snippet: { channelId: remoteChannel }, status: { privacyStatus: privacy }}] };
    },
  };
  const b = new YouTubeConsentBridge(port, () => now, 1);
  const grant = { consent: true, channelId: channel, expiresAt: initial + 30 * 60_000 };
  const prepare = () => b.prepare(grant);
  const challenge = (t = topic, lease = "1200") => new URLSearchParams({
    "hub.mode": "subscribe", "hub.topic": t, "hub.challenge": "challenge-fixture", "hub.lease_seconds": lease,
  });
  const activate = async () => {
    expect(await prepare()).toEqual({ status: "pending", topic });
    expect(b.challenge(challenge())).toEqual({ status: 200, body: "challenge-fixture" });
  };
  const post = (body = atom()) => b.delivery(body);
  return { b, port, calls, prepare, challenge, activate, post, grant,
    advance(ms: number) { now += ms; }, setScopes(v: string[]) { scopes = v; },
    setOwner(v: string) { owned = v; }, setRemoteChannel(v: string) { remoteChannel = v; },
    setPrivacy(v: string) { privacy = v; }, fail() { fail = true; }, revokeRemote() { revoked = true; } };
}
describe("consent-bound YouTube candidate", () => {
  it("requires explicit consent, exact readonly scope and verified channel", async () => {
    const s = setup();
    expect(await s.b.prepare({ ...s.grant, consent: false })).toEqual({status:"denied"});
    s.setScopes([READ_ONLY_SCOPE, "https://www.googleapis.com/auth/youtube"]);
    expect(await s.prepare()).toEqual({status:"denied"});
    const t = setup(); t.setOwner("UCxxxxxxxxxxxxxxxxxxxxxx");
    expect(await t.prepare()).toEqual({status:"denied"});
  });
  it("fails closed before subscription and rejects mismatched, duplicate or invalid challenges", async () => {
    const s = setup();
    expect(await s.post()).toEqual({status:"denied"});
    await s.prepare();
    expect(s.b.challenge(s.challenge(topic + "x")).status).toBe(403);
    expect(s.b.challenge(s.challenge(topic, "999999")).status).toBe(403);
    const duplicate = s.challenge(); duplicate.append("hub.topic", topic);
    expect(s.b.challenge(duplicate).status).toBe(403);
    expect(s.b.challenge(s.challenge()).status).toBe(200);
    expect(s.b.challenge(s.challenge()).status).toBe(403);
  });
  it("rejects expired pending challenge and expired subscription", async () => {
    const s = setup(); await s.prepare(); s.advance(120_001);
    expect(s.b.challenge(s.challenge()).status).toBe(403);
    const t = setup(); await t.prepare(); expect(t.b.challenge(t.challenge(topic,"1")).status).toBe(200);
    t.advance(1000); expect(await t.post()).toEqual({status:"denied"});
  });
  it("re-fetches only fixed official read-only endpoints and coalesces repeats", async () => {
    const s = setup(); await s.activate();
    expect(await s.post()).toEqual({status:"verified_hint"});
    expect(await s.post()).toEqual({status:"duplicate"});
    expect(s.calls).toHaveLength(3);
    expect(s.calls.every(u => new URL(u).origin === "https://www.googleapis.com")).toBe(true);
    expect(s.calls[2]).toContain("fields=");
    expect(s.calls[2]).not.toContain("title");
  });
  it("rejects cross-channel hints before provider calls", async () => {
    const s = setup(); await s.activate();
    expect(await s.post(atom("UCxxxxxxxxxxxxxxxxxxxxxx"))).toEqual({status:"denied"});
    expect(s.calls).toHaveLength(1);
  });
  it("does not claim a verified delivery for mismatched or nonpublic re-fetch", async () => {
    const s = setup(); await s.activate(); s.setRemoteChannel("UCxxxxxxxxxxxxxxxxxxxxxx");
    expect(await s.post()).toEqual({status:"unverified"});
    const t = setup(); await t.activate(); t.setPrivacy("private");
    expect(await t.post()).toEqual({status:"unverified"});
  });
  it("rechecks provider authorization before accepting; remote revoke disables the grant", async () => {
    const s = setup(); await s.activate(); s.revokeRemote();
    expect(await s.post()).toEqual({status:"denied"});
    expect(s.b.health().state).toBe("closed");
  });
  it("rate limits unverified hints and backs off on upstream failure without leaking errors", async () => {
    const s = setup(); await s.activate(); s.fail();
    expect(await s.post()).toEqual({status:"unavailable"});
    expect(await s.post()).toEqual({status:"backoff"});
    expect(JSON.stringify(s.b.health())).not.toContain("sensitive");
  });
  it("revoke purges state and prevents new preparation", async () => {
    const s = setup(); await s.activate(); await s.post(); s.b.revoke();
    expect(await s.post()).toEqual({status:"denied"});
    expect(await s.prepare()).toEqual({status:"denied"});
    expect(s.b.health().state).toBe("closed");
  });
  it("does not accept a delivery that races local revocation", async () => {
    const s = setup(); await s.activate();
    const original = s.port.get;
    s.port.get = async (url, signal) => {
      if (url.includes("/videos?")) s.b.revoke();
      return original(url, signal);
    };
    expect(await s.post()).toEqual({status:"denied"});
  });
  it("coalesces video identifiers only for the bounded retention period", async () => {
    const s = setup(); await s.activate(); await s.post();
    s.advance(15 * 60_000 + 1);
    expect(await s.post()).toEqual({status:"verified_hint"});
  });
  it("returns generic local health receipts, never event or provider data", async () => {
    const s = setup(); await s.activate(); await s.post();
    const result = s.b.healthReceipt();
    const json = JSON.stringify(result);
    expect(result.mode).toBe("unactivated");
    expect(result.receipt.standing).toBe("hypothesis");
    expect(result.receipt.authorityRef).toBeUndefined();
    expect(result.receipt.contentHash).toBeUndefined();
    expect(json).not.toContain(video);
    expect(json).not.toContain(channel);
    expect(json).not.toContain("not retained");
  });
  it("accepts only bounded Atom, rejects malicious structures and duplicate identities", () => {
    expect(parseAtomHint(atom())).toEqual({channelId: channel, videoId: video});
    for (const input of [atom().replace("<feed", "<!DOCTYPE feed [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><feed"),
      atom().replace("<title>", "<title>&unknown;"), atom().replace("</entry>", "<yt:videoId>abcdefghijk</yt:videoId></entry>"),
      atom().replace("http://www.youtube.com/xml/schemas/2015", "https://malicious.invalid"),
      atom().replace("</feed>", "</wrong>"), atom().replace("<entry>", "<entry><entry>"),
      atom().replace("<title>", "<title xmlns='urn:bad'>"), "x".repeat(65537)]) {
      expect(() => parseAtomHint(input)).toThrow("invalid_atom");
    }
  });
  it("handles an HTTPS callback request with strict path, MIME and byte bounds", async () => {
    const s = setup(); await s.prepare();
    expect((await s.b.handle(new Request(endpoint + "?" + s.challenge()), endpoint)).status).toBe(200);
    expect((await s.b.handle(new Request(endpoint, {method:"POST", body:atom(), headers:{"content-type":"text/plain"}}), endpoint)).status).toBe(415);
    expect((await s.b.handle(new Request(endpoint + "/wrong"), endpoint)).status).toBe(404);
    expect((await s.b.handle(new Request(endpoint, {method:"POST", body:"x".repeat(65537), headers:{"content-type":"application/atom+xml"}}), endpoint)).status).toBe(413);
    expect((await s.b.handle(new Request(endpoint, {method:"POST", body:atom(), headers:{"content-type":"application/atom+xml"}}), endpoint)).status).toBe(204);
  });
});

describe("additional lifecycle boundaries", () => {
  it("fails closed when the host clock rolls backwards", async () => {
    const s = setup(); await s.activate(); s.advance(-1);
    expect(() => s.b.health()).toThrow("invalid_clock");
    s.advance(1);
    expect(s.b.health().state).toBe("closed");
  });
  it("clamps the provider lease to the consent expiry", async () => {
    const s = setup(); await s.prepare();
    expect(s.b.challenge(s.challenge(topic, "432000")).status).toBe(200);
    s.advance(30 * 60_000);
    expect(s.b.health().state).toBe("closed");
    expect(await s.post()).toEqual({status:"denied"});
  });
  it("refuses parallel provider work", async () => {
    const s = setup(); await s.activate();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const original = s.port.get;
    s.port.get = async (url, signal) => { if (url.includes("/videos?")) await pending; return original(url, signal); };
    const first = s.post();
    expect(await s.post()).toEqual({status:"backoff"});
    release();
    expect(await first).toEqual({status:"verified_hint"});
  });
  it("rejects malformed numeric entities without expansion", () => {
    expect(() => parseAtomHint(atom().replace("Ignored", "&#0;"))).toThrow("invalid_atom");
    expect(() => parseAtomHint(atom().replace("Ignored", "&#xD800;"))).toThrow("invalid_atom");
  });
  it("denies malformed UTF-8 and encoded bodies", async () => {
    const s = setup(); await s.activate();
    const bytes = new Uint8Array([0xc3, 0x28]);
    expect((await s.b.handle(new Request(endpoint, {method:"POST", body:bytes, headers:{"content-type":"application/atom+xml"}}), endpoint)).status).toBe(400);
    expect((await s.b.handle(new Request(endpoint, {method:"POST", body:atom(), headers:{"content-type":"application/atom+xml","content-encoding":"gzip"}}), endpoint)).status).toBe(415);
  });
  it("clears local consent when an adapter dependency times out", async () => {
    const s = setup(); await s.activate();
    s.port.get = async () => new Promise(() => {});
    expect(await s.post()).toEqual({status:"unavailable"});
    expect(s.b.health().state).toBe("closed");
  }, 4000);
});

describe("retention and teardown", () => {
  it("caps pending provider identities without evicting earlier dedup keys", async () => {
    const s = setup(); await s.activate();
    const original = s.port.get;
    s.port.get = async (url, signal) => {
      if (!url.includes("/videos?")) return original(url, signal);
      return {items:[{id:new URL(url).searchParams.get("id"), snippet:{channelId:channel},status:{privacyStatus:"public"}}]};
    };
    for (let i=0; i<64; i++) {
      expect(await s.post(atom(channel,"v"+String(i).padStart(10,"0")))).toEqual({status:"verified_hint"});
      s.advance(1001);
    }
    expect(await s.post(atom(channel,"v0000000064"))).toEqual({status:"backoff"});
    expect(await s.post(atom(channel,"v0000000000"))).toEqual({status:"duplicate"});
  });
  it("denies locally before cleanup and preserves unknown remote outcomes", async () => {
    const s = setup(); await s.activate(); await s.post();
    let calls = 0;
    const cleanup = {
      async unsubscribe() { calls++; expect(s.b.health().state).toBe("closed"); return true; },
      async revokeOAuth() { calls++; throw new Error("provider error with private text"); },
      async deleteProviderData() { calls++; return true; },
    };
    const outcome = await s.b.disconnect(cleanup);
    expect(outcome).toEqual({unsubscribe:"confirmed", revokeOAuth:"unverified", deleteProviderData:"confirmed"});
    expect(await s.b.disconnect(cleanup)).toEqual(outcome);
    expect(calls).toBe(3);
    expect(await s.post()).toEqual({status:"denied"});
  });
  it("allows a host sweep to close expired grants when no deliveries arrive", async () => {
    const s = setup(); await s.activate(); s.advance(30*60_000);
    s.b.sweep();
    expect(s.b.health().state).toBe("closed");
  });
});
