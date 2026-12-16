// Deliberately narrow Atom subset for YouTube's documented single-entry feed.
// It is not a general XML parser and never resolves entities or external URLs.
export const MAX_ATOM_BYTES = 65_536;
const ATOM = "http://www.w3.org/2005/Atom";
const YT = "http://www.youtube.com/xml/schemas/2015";
export const validChannel = (v: unknown): v is string =>
  typeof v === "string" && /^UC[A-Za-z0-9_-]{22}$/.test(v);
export const validVideo = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{11}$/.test(v);
const children: Record<string, readonly string[]> = {
  feed: ["link", "title", "updated", "entry", "id"],
  entry: ["id", "yt:videoId", "yt:channelId", "title", "link", "author", "published", "updated"],
  author: ["name", "uri"],
};
interface Frame { name: string; text: string; }
function invalid(): never { throw new Error("invalid_atom"); }
const safeText = (v: string) => !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v) &&
  !/&(?!(?:amp|lt|gt|quot|apos);|#[0-9]{1,7};|#x[0-9a-fA-F]{1,6};)/.test(v) &&
  [...v.matchAll(/&#(x[0-9a-fA-F]+|[0-9]+);/g)].every(m => {
    const encoded = m[1] ?? "";
    const n = encoded.startsWith("x") ? Number.parseInt(encoded.slice(1), 16) : Number(encoded);
    return n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);
  });

function parseAttrs(raw: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const token = /\s+([A-Za-z][A-Za-z0-9:._-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  let pos = 0;
  while (pos < raw.length) {
    if (/^\s*$/.test(raw.slice(pos))) break;
    token.lastIndex = pos;
    const m = token.exec(raw);
    if (!m || !m[1] || attrs.has(m[1])) invalid();
    const value = m[2] ?? m[3] ?? "";
    if (!safeText(value) || attrs.size >= 4) invalid();
    attrs.set(m[1], value);
    pos = token.lastIndex;
  }
  return attrs;
}

export function parseAtomHint(raw: string): Readonly<{channelId: string; videoId: string}> {
  if (typeof raw !== "string" || raw.length > MAX_ATOM_BYTES ||
      new TextEncoder().encode(raw).length > MAX_ATOM_BYTES) invalid();
  const xml = raw.replace(/^\uFEFF?<\?xml version=(?:"1\.0"|'1\.0')(?: encoding=(?:"UTF-8"|'UTF-8'))?\s*\?>/, "");
  if (/<[!?]/.test(xml) || !safeText(xml)) invalid();
  const stack: Frame[] = [];
  const ids = new Map<string, string>();
  let root = false, entries = 0, tags = 0, pos = 0;
  const tokens = /<\/?[A-Za-z][A-Za-z0-9:._-]*(?:[^"'><]|"[^"]*"|'[^']*')*>|[^<]+/y;
  while (pos < xml.length) {
    tokens.lastIndex = pos;
    const match = tokens.exec(xml);
    if (!match) invalid();
    const token = match[0];
    pos = tokens.lastIndex;
    if (!token.startsWith("<")) {
      const frame = stack.at(-1);
      if (!safeText(token) || token.includes("]]>")) invalid();
      if (!frame || Object.hasOwn(children, frame.name)) {
        if (token.trim()) invalid();
      } else {
        frame.text += token;
      }
      continue;
    }
    if (++tags > 128) invalid();
    if (token.startsWith("</")) {
      const frame = stack.pop();
      if (!frame || token !== "</" + frame.name + ">") invalid();
      if (stack.at(-1)?.name === "entry" && ["id", "yt:channelId", "yt:videoId"].includes(frame.name)) {
        if (ids.has(frame.name)) invalid();
        ids.set(frame.name, frame.text);
      }
      continue;
    }
    const selfClosing = token.endsWith("/>");
    const opening = /^<([A-Za-z][A-Za-z0-9:._-]*)([\s\S]*)$/.exec(token.slice(0, selfClosing ? -2 : -1));
    if (!opening || !opening[1]) invalid();
    const name = opening[1];
    const attrs = parseAttrs(opening[2] ?? "");
    const parent = stack.at(-1);
    if (!parent) {
      if (root || name !== "feed" || selfClosing || attrs.size !== 2 ||
          attrs.get("xmlns") !== ATOM || attrs.get("xmlns:yt") !== YT) invalid();
      root = true;
    } else {
      if (!Object.hasOwn(children, parent.name) || !children[parent.name]?.includes(name)) invalid();
      if (name === "entry" && ++entries !== 1) invalid();
      if (name === "link") {
        if (!selfClosing || !attrs.has("href") ||
            [...attrs.keys()].some(k => !["href", "rel", "type"].includes(k))) invalid();
      } else if (attrs.size || selfClosing) invalid();
    }
    if (!selfClosing) stack.push({name, text:""});
    if (stack.length > 4) invalid();
  }
  const channelId = ids.get("yt:channelId");
  const videoId = ids.get("yt:videoId");
  if (!root || stack.length || entries !== 1 || !validChannel(channelId) ||
      !validVideo(videoId) || ids.get("id") !== "yt:video:" + videoId) invalid();
  return Object.freeze({channelId, videoId});
}
