import { createProvenanceReceipt } from "../../provenance/receipt.js";
import { projectExternalObservation } from "../../observability/external-observation.js";
import { MAX_ATOM_BYTES, parseAtomHint, validChannel } from "./atom-hint.js";

export const READ_ONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const API = "https://www.googleapis.com/youtube/v3/";
const TTL = 15 * 60_000;
const MAX_GRANT = 24 * 60 * 60_000;
const MAX_SEEN = 64;
const TIMEOUT = 2_000;

/**
 * Private host boundary: bind to a dedicated consenting account; attest active
 * read-only scope; perform authenticated GET only, disallow redirect and cap
 * response size. No token, account identity or secret crosses this interface.
 * No implementation is wired by this package.
 */
export interface YouTubeReadPort {
  authorization(signal: AbortSignal): Promise<unknown>;
  get(url: string, signal: AbortSignal): Promise<unknown>;
}

/** Dedicated credential/subscription teardown stays in the private host. */
export interface YouTubeTeardownPort {
  unsubscribe(signal: AbortSignal): Promise<boolean>;
  revokeOAuth(signal: AbortSignal): Promise<boolean>;
  deleteProviderData(signal: AbortSignal): Promise<boolean>;
}
type CleanupStatus = "confirmed" | "unverified";
export interface CleanupResult {
  readonly unsubscribe: CleanupStatus;
  readonly revokeOAuth: CleanupStatus;
  readonly deleteProviderData: CleanupStatus;
}

export interface ChannelConsent {
  readonly consent: boolean;
  readonly channelId: string;
  readonly expiresAt: number;
}
type Status = "denied" | "invalid" | "unverified" | "verified_hint" |
  "duplicate" | "backoff" | "unavailable";
type Delivery = Readonly<{status: Status}>;
type Phase = "idle" | "pending" | "ready" | "closed";
const result = (status: Status): Delivery => Object.freeze({status});

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}
function containsChannel(response: unknown, channel: string): boolean {
  const items = record(response)?.items;
  return Array.isArray(items) && items.length <= 50 &&
    items.some(item => record(item)?.id === channel);
}
function verifiedVideo(response: unknown, video: string, channel: string): boolean {
  const items = record(response)?.items;
  if (!Array.isArray(items) || items.length !== 1) return false;
  const item = record(items[0]);
  return item?.id === video && record(item.snippet)?.channelId === channel &&
    record(item.status)?.privacyStatus === "public";
}
function api(resource: "channels" | "videos", query: Record<string, string>): string {
  return API + resource + "?" + new URLSearchParams(query).toString();
}

/**
 * Dormant candidate: caller must supply a trusted private host port and clock.
 * All results refer to unactivated adapter checks, not proof of YouTube delivery.
 * One instance is one dedicated grant. No listener, scheduler or network client
 * is started here; a separate pilot approval is required to wire any live port.
 */
export class YouTubeConsentBridge {
  readonly #port: YouTubeReadPort;
  readonly #clock: () => number;
  readonly #ref: string;
  #phase: Phase = "idle";
  #channel: string | undefined;
  #grantUntil = 0;
  #pendingUntil = 0;
  #leaseUntil = 0;
  #lastClock = 0;
  #retryAt = 0;
  #busy = false;
  #reading = false;
  #cleanup: Promise<CleanupResult> | undefined;
  #sequence = 0;
  #inflight: AbortController | undefined;
  readonly #seen = new Map<string, number>();

  constructor(port: YouTubeReadPort, clock: () => number, instance: number) {
    if (!Number.isSafeInteger(instance) || instance < 1) throw new Error("invalid_instance");
    this.#port = port;
    this.#clock = clock;
    this.#ref = "youtube-adapter:unactivated:" + instance;
  }

  #now(): number {
    const now = this.#clock();
    if (!Number.isSafeInteger(now) || now < this.#lastClock || now > 8_640_000_000_000_000) {
      this.revoke();
      throw new Error("invalid_clock");
    }
    this.#lastClock = now;
    if ((this.#phase === "pending" && now >= this.#pendingUntil) ||
        (this.#phase === "ready" && now >= this.#leaseUntil) ||
        (this.#channel !== undefined && now >= this.#grantUntil)) this.revoke();
    for (const [key, expiry] of this.#seen) if (now >= expiry) this.#seen.delete(key);
    return now;
  }

  /** Immediate fail-closed local deletion; the private host owns remote teardown. */
  revoke(): void {
    this.#phase = "closed";
    this.#channel = undefined;
    this.#grantUntil = this.#leaseUntil = this.#pendingUntil = this.#retryAt = 0;
    this.#seen.clear();
    this.#inflight?.abort();
  }

  /** Explicit host-driven disconnect; local denial precedes remote cleanup.
   * A failed or timed-out cleanup is unknown, never reported as deleted.
   * The host may retry unconfirmed steps out of band, idempotently.
   */
  disconnect(port: YouTubeTeardownPort): Promise<CleanupResult> {
    this.revoke();
    if (this.#cleanup) return this.#cleanup;
    const attempt = async (op: (signal: AbortSignal) => Promise<boolean>): Promise<CleanupStatus> => {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const confirmed = await Promise.race([op(controller.signal), new Promise<false>(resolve => {
          timer = setTimeout(() => { controller.abort(); resolve(false); }, TIMEOUT);
        })]);
        return confirmed === true ? "confirmed" : "unverified";
      } catch { return "unverified"; }
      finally { if (timer !== undefined) clearTimeout(timer); }
    };
    this.#cleanup = (async () => Object.freeze({
      unsubscribe: await attempt(signal => port.unsubscribe(signal)),
      revokeOAuth: await attempt(signal => port.revokeOAuth(signal)),
      deleteProviderData: await attempt(signal => port.deleteProviderData(signal)),
    }))();
    return this.#cleanup;
  }

  /** The private host must call this periodically, including when idle. */
  sweep(): void { this.#now(); }

  async #bounded<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    this.#inflight = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => { controller.abort(); this.revoke(); reject(new Error("timeout")); }, TIMEOUT);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (this.#inflight === controller) this.#inflight = undefined;
    }
  }
  async #owns(channel: string): Promise<boolean> {
    const auth = record(await this.#bounded(signal => this.#port.authorization(signal)));
    this.#now();
    if (this.#channel !== channel) return false;
    const scopes = auth?.scopes;
    if (auth?.active !== true || !Array.isArray(scopes) || scopes.length !== 1 ||
        scopes[0] !== READ_ONLY_SCOPE) return false;
    const response = await this.#bounded(signal => this.#port.get(api("channels", {
      part: "id", mine: "true", fields: "items(id)", maxResults: "50",
    }), signal));
    this.#now();
    return this.#channel === channel && containsChannel(response, channel);
  }
  #topic(channel: string): string {
    return "https://www.youtube.com/xml/feeds/videos.xml?channel_id=" + channel;
  }

  // A: explicit local opt-in plus independently attested readonly account scope.
  async prepare(grant: ChannelConsent): Promise<Readonly<{
    status: "pending"; topic: string;
  }> | Readonly<{status:"denied" | "unavailable"}>> {
    const now = this.#now();
    if (this.#phase !== "idle" || this.#busy || grant.consent !== true ||
        !validChannel(grant.channelId) || !Number.isSafeInteger(grant.expiresAt) ||
        grant.expiresAt <= now || grant.expiresAt - now > MAX_GRANT) return {status:"denied"};
    const channel = grant.channelId;
    this.#channel = channel;
    this.#grantUntil = grant.expiresAt;
    this.#busy = true;
    try {
      if (!await this.#owns(channel)) { this.revoke(); return {status:"denied"}; }
      const checked = this.#now();
      if (this.#channel !== channel) return {status:"denied"};
      this.#pendingUntil = Math.min(checked + 120_000, this.#grantUntil);
      this.#phase = "pending";
      return Object.freeze({status:"pending", topic:this.#topic(channel)});
    } catch {
      this.revoke();
      return {status:"unavailable"};
    } finally { this.#busy = false; }
  }

  // B: verify only a pending, matching subscription challenge, never authenticate
  // a POST based on challenge success. A host must initiate the subscription.
  challenge(query: URLSearchParams): Readonly<{status: 200 | 403; body: string}> {
    const now = this.#now();
    const denied = {status:403, body:""} as const;
    if (this.#phase !== "pending" || !this.#channel) return denied;
    const keys = ["hub.mode", "hub.topic", "hub.challenge", "hub.lease_seconds"];
    if ([...query.keys()].length !== keys.length ||
        keys.some(k => query.getAll(k).length !== 1)) return denied;
    const challenge = query.get("hub.challenge") ?? "";
    const lease = query.get("hub.lease_seconds") ?? "";
    if (query.get("hub.mode") !== "subscribe" || query.get("hub.topic") !== this.#topic(this.#channel) ||
        !/^[A-Za-z0-9._~-]{1,256}$/.test(challenge) || !/^[1-9][0-9]{0,5}$/.test(lease) ||
        Number(lease) > 604_800) return denied;
    this.#leaseUntil = Math.min(now + Number(lease) * 1000, this.#grantUntil);
    this.#phase = "ready";
    return Object.freeze({status:200, body:challenge});
  }

  // C/D: an untrusted notification only triggers bounded, authenticated
  // re-fetch. No claim of upload/update authenticity; coalesce per video TTL.
  async delivery(raw: string): Promise<Delivery> {
    const now = this.#now();
    const channel = this.#channel;
    if (this.#phase !== "ready" || !channel) return result("denied");
    let hint: ReturnType<typeof parseAtomHint>;
    try { hint = parseAtomHint(raw); } catch { return result("invalid"); }
    if (hint.channelId !== channel) return result("denied");
    if (this.#seen.has(hint.videoId)) return result("duplicate");
    if (this.#busy || now < this.#retryAt || this.#seen.size >= MAX_SEEN) return result("backoff");
    this.#busy = true;
    this.#retryAt = now + 1_000;
    try {
      if (!await this.#owns(channel)) { this.revoke(); return result("denied"); }
      this.#now();
      if (this.#channel !== channel || this.#phase !== "ready") return result("denied");
      const response = await this.#bounded(signal => this.#port.get(api("videos", {
        part:"snippet,status", id:hint.videoId, fields:"items(id,snippet(channelId),status(privacyStatus))",
      }), signal));
      const checked = this.#now();
      if (this.#channel !== channel || this.#phase !== "ready") return result("denied");
      if (!verifiedVideo(response, hint.videoId, channel)) return result("unverified");
      this.#seen.set(hint.videoId, Math.min(checked + TTL, this.#leaseUntil, this.#grantUntil));
      return result("verified_hint");
    } catch {
      if (this.#phase === "ready") this.#retryAt = this.#now() + 30_000;
      return result("unavailable");
    } finally { this.#busy = false; }
  }

  /**
   * B: standard Web Request boundary, unmounted. Host supplies its exact HTTPS
   * endpoint, not a request-derived route. The response never reflects payloads.
   */
  async handle(request: Request, callback: string): Promise<Response> {
    const endpoint = new URL(callback);
    const url = new URL(request.url);
    const respond = (status: number, body: string | null = null) =>
      new Response(body, {status, headers:{"cache-control":"no-store", "content-type":"text/plain; charset=utf-8",
        "x-content-type-options":"nosniff"}});
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash || url.origin !== endpoint.origin ||
        url.pathname !== endpoint.pathname || url.href.length > 4096) return respond(404);
    try {
      if (request.method === "GET") {
        const c = this.challenge(url.searchParams);
        return respond(c.status, c.body);
      }
      if (request.method !== "POST") return respond(405);
      this.#now();
      if (this.#phase !== "ready") return respond(403);
      if (url.search || request.headers.has("content-encoding") ||
          request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/atom+xml") return respond(415);
      const declared = request.headers.get("content-length");
      if (declared !== null && (!/^\d{1,8}$/.test(declared) || Number(declared) > MAX_ATOM_BYTES)) return respond(413);
      if (this.#reading || this.#busy) return respond(429);
      this.#reading = true;
      const reader = request.body?.getReader();
      if (!reader) { this.#reading = false; return respond(400); }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const read = async () => {
        const decoder = new TextDecoder("utf-8", {fatal:true});
        let bytes = 0, text = "";
        while (true) {
          const next = await reader.read();
          if (next.done) return text + decoder.decode();
          bytes += next.value.byteLength;
          if (bytes > MAX_ATOM_BYTES) throw new Error("oversize");
          text += decoder.decode(next.value, {stream:true});
        }
      };
      try {
        const payload = await Promise.race([read(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("body_timeout")), TIMEOUT);
        })]);
        if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
        const delivery = await this.delivery(payload);
        const status = {denied:403, invalid:400, unverified:204, verified_hint:204,
          duplicate:204, backoff:429, unavailable:503}[delivery.status];
        return respond(status);
      } catch (e) {
        void reader.cancel().catch(() => undefined);
        return respond(e instanceof Error && e.message === "oversize" ? 413 : 400);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        this.#reading = false;
      }
    } catch { return respond(400); }
  }

  // E: explicit local control-plane probe, not a per-delivery receipt or
  // provider-derived metric. No provider data or grant authority is emitted.
  health(): Readonly<{mode:"unactivated"; state:Phase}> {
    this.#now();
    return Object.freeze({mode:"unactivated", state:this.#phase});
  }
  healthReceipt() {
    const state = this.health();
    const receipt = createProvenanceReceipt({
      id: this.#ref + ":" + ++this.#sequence,
      sourceRef: this.#ref, capturedAt:new Date(this.#lastClock).toISOString(), standing:"hypothesis",
    });
    return Object.freeze({mode:state.mode, state:state.state, receipt, observation:projectExternalObservation({
      subjectRef:this.#ref, category:"youtube.adapter.local_probe", receipt,
    })});
  }
}
