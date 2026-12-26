import { describe, expect, it } from "vitest";
import { BotController, HEROES, MODES, TIMINGS, createMatch, idleInput, step, type AbilityKind, type GameEvent, type PlayerSetup } from "@tokkor/game";
import { Announcer, FUSE_WHINE, Sound, blastHearing, setMuted, type Cue, type Sfx } from "./audio";

const six = (): PlayerSetup[] => ["me", "b1", "b2", "b3", "b4", "b5"].map((id, i) => ({ id, name: id, team: i < 3 ? 0 : 1, hero: ["rider", "mama", "helper", "news", "guard", "ammu"][i]!, bot: true }));

/** Plays a bots-only match ("me" is a bot too) and logs every cue with the round it fired in. */
function play(mode: "standard" | "fast" | "practice", seconds = 1000) {
  const m = createMatch({ players: six(), seed: 7, mode }), bots = new BotController("normal", 7);
  const log: { c: Cue | Sfx; round: number }[] = [], seen: GameEvent[] = [];
  const a = new Announcer("me", (c) => log.push({ c, round: m.round }));
  const dt = 1 / 30;
  while (!m.over && m.time < seconds) {
    step(m, dt, bots.think(m, dt));
    a.step(m, m.events);
    seen.push(...m.events);
    m.events.length = 0;
  }
  return { m, log, seen, count: (c: Cue | Sfx, round?: number) => log.filter((l) => l.c === c && (round === undefined || l.round === round)).length };
}

describe("round announcer", () => {
  it("calls each moment once in a full match", () => {
    for (const mode of ["standard", "fast"] as const) {
      const { m, seen, count } = play(mode);
      expect(m.over).toBe(true);
      const rounds = seen.filter((e) => e.t === "round").length;
      expect(count("roundWon") + count("roundLost")).toBe(rounds);
      expect(count("planted")).toBe(seen.filter((e) => e.t === "plant").length);
      expect(count("planted")).toBeGreaterThan(0);
      expect(count("defused")).toBe(seen.filter((e) => e.t === "defuse").length);
      const combats = seen.filter((e) => e.t === "phase" && e.phase === "combat").length;
      expect(count("attack") + count("defend")).toBe(combats);
      expect(count("swapped")).toBe(m.round > MODES[mode].swapAfter ? 1 : 0);
      for (let r = 1; r <= m.round; r++) {
        expect(count("thirty", r)).toBeLessThanOrEqual(1);
        expect(count("lastStanding", r)).toBeLessThanOrEqual(1);
        expect(count("attack", r) + count("defend", r)).toBeLessThanOrEqual(1);
        expect(count("matchPoint", r)).toBeLessThanOrEqual(1);
      }
      // match point is called on the buy phase after a team reaches winRounds - 1, never in round 1
      expect(count("matchPoint", 1)).toBe(0);
      if (Math.max(...m.score) === MODES[mode].winRounds && m.round > 1) expect(count("matchPoint")).toBeGreaterThan(0);
    }
  });

  it("calls 30 seconds once in a round nobody plays", () => {
    const m = createMatch({ players: six(), seed: 7, mode: "standard" }), log: (Cue | Sfx)[] = [];
    const a = new Announcer("me", (c) => log.push(c));
    while (m.round === 1 && !m.over) { step(m, 1 / 30, {}); a.step(m, m.events); m.events.length = 0; }
    expect(log.filter((c) => c !== "carrier").slice(0, 3)).toEqual(["attack", "thirty", "roundLost"]); // time ran out: the defenders win
  });

  it("stays quiet in the practice range", () => {
    expect(play("practice", 20).log).toEqual([]);
  });
});

// ---------- synthesized sounds, against a fake AudioContext that logs every node and parameter change ----------

let trace: string[] = [];
const param = (name: string) => ({
  set value(v: number) { trace.push(`${name}:${v}`); },
  setValueAtTime: (v: number) => trace.push(`${name}=${v}`),
  linearRampToValueAtTime: (v: number, t: number) => trace.push(`${name}~${v}@${t.toFixed(3)}`),
  exponentialRampToValueAtTime: (v: number, t: number) => trace.push(`${name}^${v}@${t.toFixed(3)}`),
  setTargetAtTime: (v: number, t: number) => trace.push(`${name}>${v}@${t.toFixed(3)}`),
  cancelScheduledValues: () => trace.push(`${name}!`),
});
const node = <T extends object>(extra: T) => ({ connect: (n: unknown) => n, disconnect: () => trace.push("unhook"), start: () => {}, stop: () => {}, ...extra });
class FakeContext {
  state = "running"; currentTime = 0; sampleRate = 8000; destination = {};
  resume() { return Promise.resolve(); }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createGain() { trace.push("gain"); return node({ gain: param("g") }); }
  createStereoPanner() { return node({ pan: param("pan") }); }
  createOscillator() {
    const o = node({ frequency: param("f"), _type: "sine" });
    Object.defineProperty(o, "type", { get: () => o._type, set: (t: string) => { o._type = t; trace.push(`osc:${t}`); } });
    return o;
  }
  createBufferSource() { trace.push("noise"); return node({ buffer: null, loop: false, playbackRate: { value: 1 } }); }
  createBiquadFilter() {
    const f = node({ frequency: param("bq"), _type: "" });
    Object.defineProperty(f, "type", { get: () => f._type, set: (t: string) => { f._type = t; trace.push(`filter:${t}`); } });
    return f;
  }
  createDynamicsCompressor() { trace.push("limiter"); return node({ threshold: param("th"), knee: param("kn"), ratio: param("ra"), attack: param("at"), release: param("re") }); }
  decodeAudioData() { return Promise.reject(new Error("no audio files in tests")); }
}

describe("synthesized sounds", () => {
  const g = globalThis as unknown as { AudioContext: unknown; fetch: unknown };
  g.AudioContext = FakeContext;
  g.fetch = () => Promise.reject(new Error("offline"));
  const sound = new Sound(1, false);
  sound.unlock();
  const record = (play: () => void) => { trace = []; play(); return trace.join(" "); };

  it("gives every ability kind its own voice, apart from the generic tone", () => {
    const plain = record(() => sound.ability());
    expect(plain).toContain("f:420");
    // Every AbilityKind, not only the ones on today's roster (the satisfies fails typecheck when a kind is added)
    const all = { smoke: 1, flash: 1, slow: 1, fire: 1, reveal: 1, trap: 1, wall: 1, haste: 1, dash: 1, heal: 1, shield: 1, furnace: 1, launch: 1, talons: 1, cluster: 1, pull: 1, shift: 1, moth: 1, concuss: 1, lance: 1, turret: 1, detain: 1, thorns: 1, revive: 1 } /* stub: rules contract, firstPerson replaces */ satisfies Record<AbilityKind, 1>;
    const kinds = Object.keys(all) as AbilityKind[];
    for (const h of HEROES) for (const a of Object.values(h.abilities)) expect(kinds).toContain(a.kind);
    for (const k of kinds) {
      const t = record(() => sound.ability(k));
      expect(t, k).not.toBe(plain);
      expect(t.length, k).toBeGreaterThan(0);
    }
    expect(record(() => sound.ability("smoke"))).not.toBe(record(() => sound.ability("flash")));
  });

  it("the street outside goes silent the moment somebody else can be heard walking, and only then", () => {
    const s = new Sound(1, false), ear = { x: 0, y: 0, z: 0 };
    s.unlock();
    expect(record(() => s.street(ear, 0))).toContain("noise");
    expect(record(() => s.street(ear, 0))).toBe(""); // one hum, not one a frame
    expect(record(() => s.footstep(ear, 0, null))).not.toContain("g!"); // my own steps
    expect(record(() => s.footstep(ear, 0, { x: 60, y: 0, z: 0 }))).toBe(""); // too far to hear
    expect(record(() => s.footstep(ear, 0, { x: 27, y: 0, z: 0 }))).toMatch(/g! g>0@0\.000 g>1@2\.500/);
  });

  it("leaving the match unhooks its output and nothing plays after", () => {
    const s = new Sound(1, false);
    s.unlock();
    expect(record(() => s.dispose())).toContain("unhook");
    expect(record(() => { s.cue("planted"); s.beep(5); s.shot({ x: 0, y: 0, z: 0 }, 0, null, "pip"); s.ping(true); })).toBe("");
  });

  it("announcer calls that land together play one after another, and a stale backlog is dropped", () => {
    const s = new Sound(1, true);
    s.unlock();
    const priv = s as unknown as { lines: Map<string, { duration: number }>; ctx: { currentTime: number; createBufferSource: () => unknown } };
    for (const c of ["roundWon", "matchPoint", "swapped", "attack", "planted"]) priv.lines.set(c, { duration: 0.9 });
    const starts: number[] = [];
    priv.ctx.createBufferSource = () => ({ buffer: null, connect: (n: unknown) => n, start: (t: number) => starts.push(t), stop: () => {} });
    priv.ctx.currentTime = 100;
    s.cue("roundWon"); s.cue("matchPoint"); s.cue("swapped");
    expect(starts).toHaveLength(3);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(0.9 + 0.2 - 1e-9); // no overlap, a gap
    s.cue("attack"); s.cue("planted"); // these would wait > 3 s: dropped
    expect(starts).toHaveLength(3);
    priv.ctx.currentTime = 110; // later the queue is empty again: plays at once
    s.cue("planted");
    expect(starts[3]).toBeCloseTo(110.05, 5);
  });

  it("heroes take turns with the announcer, keep kill lines apart, fade with distance, and hush with the voice switch", async () => {
    const s = new Sound(1, true);
    s.unlock();
    const priv = s as unknown as { lines: Map<string, { duration: number }>; heroLines: Map<string, Promise<{ duration: number }>>; ctx: { currentTime: number; createBufferSource: () => unknown } };
    priv.lines.set("roundWon", { duration: 0.9 });
    for (const k of ["mama/kill", "mama/ult", "mama/win"]) priv.heroLines.set(k, Promise.resolve({ duration: 2 }));
    const starts: number[] = [], here = { x: 0, y: 0, z: 0 };
    priv.ctx.createBufferSource = () => ({ buffer: null, connect: (n: unknown) => n, start: (t: number) => starts.push(t), stop: () => {} });
    priv.ctx.currentTime = 100;
    s.cue("roundWon");
    await s.say("mama", "kill"); // the announcer is talking: too late to matter
    expect(starts).toHaveLength(1);
    await s.say("mama", "win", 3); // worth waiting for
    expect(starts[1]).toBeGreaterThanOrEqual(starts[0]! + 0.9);
    priv.ctx.currentTime = 110;
    await s.say("mama", "kill");
    priv.ctx.currentTime = 114;
    await s.say("mama", "kill"); // too soon after the last one
    expect(starts).toHaveLength(3);
    priv.ctx.currentTime = 120;
    await s.say("mama", "ult", 1, here, 0, { x: 0, y: 0, z: 60 }); // out of earshot
    await s.say("nobody", "ult");
    s.voice = false;
    await s.say("mama", "ult");
    expect(starts).toHaveLength(3);
    s.voice = true;
    await s.say("mama", "ult", 1, here, 0, { x: 0, y: 0, z: 5 });
    expect(starts).toHaveLength(4);
    for (const c of ["roundWon", "matchPoint", "swapped"]) priv.lines.set(c, { duration: 0.9 });
    s.cue("roundWon"); s.cue("matchPoint"); s.cue("swapped"); // a hero talking delays the round calls, never drops them
    expect(starts).toHaveLength(7);
    expect(starts[4]).toBeGreaterThanOrEqual(starts[3]! + 2);
  });

  it("the master mute silences match sounds", () => {
    const s = new Sound(1, false);
    s.unlock();
    setMuted(true);
    expect(record(() => s.beep())).toContain("g:0");
    setMuted(false);
    expect(record(() => s.beep())).toContain("g:1");
  });

  it("the Charge beep turns into an alarm in the last 10 s", () => {
    expect(record(() => sound.beep(5))).not.toBe(record(() => sound.beep(20)));
    expect(record(() => sound.beep())).toBe(record(() => sound.beep(20)));
  });

  it("the last second of the fuse plays one rising whine instead of beeps; a defuse cuts it; the next plant re-arms it", () => {
    const s = new Sound(1, false);
    s.unlock();
    const whine = record(() => s.beep(FUSE_WHINE - 0.05));
    expect(whine).toContain("osc:sawtooth");
    expect(record(() => s.beep(0.6))).toBe(""); // no more beeps under the whine
    expect(record(() => s.cue("defused"))).toContain("unhook");
    expect(record(() => s.beep(30))).toContain("f:1400"); // a new plant beeps again...
    expect(record(() => s.beep(0.9))).toContain("osc:sawtooth"); // ...and whines again
  });

  it("the detonation: layered, limited, and duller, quieter and later far away", () => {
    delete (sound as unknown as { ctx: { createBufferSource?: unknown } }).ctx.createBufferSource; // the queue test above stubs it on the shared context
    const near = record(() => sound.boom({ x: 0, y: 0, z: 0 }, 0, { x: 3, y: 0, z: 0 }));
    expect(near).toContain("limiter");
    expect(near.match(/noise/g)!.length).toBeGreaterThan(15); // crack, body, rumble, hiss, debris rattle
    expect(near).toContain("osc:sine");
    const a = blastHearing(3), b = blastHearing(40), c = blastHearing(500);
    expect(a.gain).toBeGreaterThan(b.gain);
    expect(a.cutoff).toBeGreaterThan(b.cutoff);
    expect(b.delay).toBeCloseTo(40 / 343, 5);
    expect(c.gain).toBeGreaterThan(0.2); // never silent: it ends the round
    expect(c.cutoff).toBeLessThan(1000);
  });

  it("buy and deny blips differ", () => {
    expect(record(() => sound.uiBuy())).not.toBe(record(() => sound.uiDeny()));
    expect(record(() => sound.uiDeny())).toContain("f=120");
  });

  it("a plant and then a defuse past half: plant ticks, the defuse loop opens and closes, one checkpoint chime", () => {
    const m = createMatch({ players: six(), seed: 7, mode: "standard" }), log: (Cue | Sfx)[] = [];
    const a = new Announcer("me", (c) => log.push(c));
    const dt = 1 / 30, run = (s: number, inputs: Record<string, ReturnType<typeof idleInput>> = {}) => {
      for (let t = 0; t < s && !m.over; t += dt) { step(m, dt, inputs); a.step(m, m.events); m.events.length = 0; }
    };
    m.charge.carrier = "me";
    run(m.phaseT + 0.1); // the buy phase
    expect(m.phase).toBe("combat");
    const me = m.players.find((p) => p.id === "me")!, def = m.players.find((p) => p.id === "b3")!;
    const r = m.map.rows.findIndex((row) => row.includes("a")), col = m.map.rows[r]!.indexOf("a");
    me.pos = { x: (col + 0.5) * 2, y: 0, z: (r + 0.5) * 2 };
    const hold = (p: typeof me) => ({ [p.id]: { ...idleInput(p.yaw, p.pitch, p.slot), use: true } });
    run(TIMINGS.plant + 0.1, hold(me));
    expect(m.phase).toBe("planted");
    def.pos = { ...m.charge.pos };
    run(TIMINGS.defuseHalf + 0.5, hold(def)); // past half, then let go: the checkpoint stays on the Charge
    run(0.5);
    run(TIMINGS.defuse, hold(def));
    expect(m.charge.state).toBe("defused");
    const n = (c: Cue | Sfx) => log.filter((x) => x === c).length;
    expect(log.filter((c) => c.startsWith("plantTick"))).toEqual(["plantTick1", "plantTick2", "plantTick3"]);
    expect(n("carrier")).toBeGreaterThanOrEqual(1);
    expect(n("defuseOn")).toBe(2);
    expect(n("defuseOff")).toBe(2);
    expect(n("checkpoint")).toBe(1);
    expect(n("defuseTick")).toBeGreaterThan(15); // 4 Hz across ~6 s of defusing
    expect(log.lastIndexOf("defuseOff")).toBeGreaterThan(log.lastIndexOf("defuseTick"));
  });
});
