// Test sockets speak protocol 3 (packages/game net.ts) for the tests: "input" messages go out as numbered command
// bundles, and snapshot diffs ("s") come back rebuilt into whole snapshots ("snap", with the ack), as the browser does.
import { patchSnapshot } from "@breachline/game";

type Msg = Record<string, unknown>;
const mirrors = new WeakMap<Msg[], Msg>();
let seq = 0;

/** A received message, as the tests read it. */
export function netIn(msgs: Msg[], m: Msg) {
  if (m.t === "welcome") mirrors.set(msgs, {});
  if (m.t !== "s") { msgs.push(m); return; }
  let mirror = mirrors.get(msgs);
  if (!mirror) mirrors.set(msgs, (mirror = {}));
  patchSnapshot(mirror, m.d as Msg);
  msgs.push({ ...JSON.parse(JSON.stringify(mirror)), t: "snap", ack: m.a });
}

/** An outgoing message: { t: "input", cmd } becomes a one-command bundle (junk stays junk). */
export function netOut(o: unknown): unknown {
  const m = o as { t?: unknown; cmd?: unknown } | null;
  if (!m || m.t !== "input") return o;
  const cmd = m.cmd && typeof m.cmd === "object" ? { ...(m.cmd as object), seq: ++seq } : m.cmd;
  return { t: "cmds", cmds: [cmd] };
}
