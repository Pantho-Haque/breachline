// Signed tokens (HMAC-SHA256): the session cookie, and the short tickets a browser needs to open a
// WebSocket straight to this Worker (WebSockets don't go through Vercel, so the cookie can't come along).
const enc = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();
const key = (secret: string) => {
  let k = keys.get(secret);
  if (!k) { k = crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]); keys.set(secret, k); }
  return k;
};
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export async function sign(payload: Record<string, unknown>, secret: string): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(body)));
  return `${body}.${b64u(sig)}`;
}

export async function verify<T extends { exp?: number }>(token: string | undefined | null, secret: string): Promise<T | null> {
  if (!token) return null;
  const parts = token.split(".");
  const [body, sig] = parts;
  if (parts.length !== 2 || !body || !sig) return null;
  try {
    const mac = fromB64u(sig);
    if (b64u(mac) !== sig) return null; // one spelling per signature: the last character's padding bits are ignored by atob
    if (!(await crypto.subtle.verify("HMAC", await key(secret), mac, enc.encode(body)))) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64u(body))) as T;
    if (typeof payload?.exp !== "number" || payload.exp < Date.now()) return null; // every token we sign expires
    return payload;
  } catch {
    return null;
  }
}

export interface Session { pid: string; exp: number; }
export interface LobbyTicket { kind: "lobby"; code: string; pid: string; name: string; exp: number; }
export interface MatchTicket { kind: "match"; mid: string; pid: string; exp: number; }

export const randomId = (prefix: string, len = 12) => {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return prefix + Array.from(bytes, (b) => abc[b % abc.length]).join("");
};
export const lobbyCode = () => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => abc[b % abc.length]).join("");
};
