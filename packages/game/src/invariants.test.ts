// Rules fuzz: an invariant checker run after every step of seeded matches (every map × mode × difficulty, random and
// garbage human input), property tests for the economy (buy / sell / drop / pickup / gifts: nothing is ever free),
// physics fuzz against every box, and determinism. Fast tier runs in `pnpm test`; SOAK=1 (`pnpm test:soak`) runs many
// more seeds and longer.
import { describe, expect, it } from "vitest";
import {
  ARMOR, BotController, CALLS, ECONOMY, HEROES, MAPS, MODES, MOVE, TIMINGS, WEAPONS,
  buy, buyFor, createMatch, foes, heightOf, hitPlayers, idleInput, playerById, requestGun, sell, sideOf, siteAt, step,
  type AbilityKey, type Box, type Difficulty, type GameEvent, type InputCommand, type MapId, type Match, type Mode,
  type Phase, type Player, type PlayerSetup, type Slot,
} from "./index";

const SOAK = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SOAK;
const DT = 1 / 30;
const MAP_IDS = Object.keys(MAPS) as MapId[];
const ALL_MODES: Mode[] = ["standard", "fast", "deathmatch", "practice"];
const DIFFS: Difficulty[] = ["easy", "normal", "hard"];

/** mulberry32: the test's own seeded randomness (never Math.random). */
function rng(seed: number) {
  let s = seed | 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = ReturnType<typeof rng>;
const pick = <T,>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

const roster = (humans: number): PlayerSetup[] => {
  const heroes = HEROES.map((h) => h.id);
  return [0, 1, 2, 3, 4, 5].map((i) => ({ id: i < humans ? `h${i}` : `b${i}`, name: `P${i}`, team: (i < 3 ? 0 : 1) as 0 | 1, hero: heroes[i % heroes.length]!, bot: i >= humans }));
};

// ---------- the invariant checker ----------

const FLOOR = new Set([".", "a", "b", "T", "D"]);
const armorValue = (a: number) => (a === ARMOR.heavy.value ? ARMOR.heavy.price : a === ARMOR.light.value ? ARMOR.light.price : a * 16);
const price = (id: string | null | undefined) => (id ? WEAPONS[id]?.price ?? 0 : 0);
const abilityPrice = (p: Player, k: "C" | "Q") => HEROES.find((h) => h.id === p.hero)!.abilities[k].price ?? 0;

/** What a player owns in credits. A replaced item (kept) counts: selling a bought replacement brings it back, even
 *  after the replacement was dropped and another one bought. */
function worth(p: Player): number {
  return p.funds + price(p.primary) + price(p.sidearm) + armorValue(p.armor) + p.charges.C * abilityPrice(p, "C") + p.charges.Q * abilityPrice(p, "Q") +
    price(p.kept.primary) + price(p.kept.sidearm) + (p.kept.armor ? armorValue(p.kept.armor) : 0);
}
/** Everything the match holds in credits: funds, loadouts, guns on the floor. */
const economy = (m: Match) => m.players.reduce((s, p) => s + worth(p), 0) + m.drops.reduce((s, d) => s + price(d.weapon), 0);

function overlapsSolid(p: Player, boxes: Box[], eps = 1e-3): Box | null {
  const r = MOVE.radius - eps, h = p.alive ? heightOf(p) : MOVE.crouchHeight;
  for (const b of boxes) {
    if (p.pos.x + r > b.min[0] && p.pos.x - r < b.max[0] && p.pos.z + r > b.min[2] && p.pos.z - r < b.max[2] && p.pos.y + h > b.min[1] + eps && p.pos.y < b.max[1] - eps) return b;
  }
  return null;
}

function nonFinite(o: unknown, path: string, out: string[]) {
  if (typeof o === "number") { if (!Number.isFinite(o)) out.push(`${path}=${o}`); return; }
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) nonFinite(v, `${path}.${k}`, out);
}

const NEXT: Record<Phase, Phase[]> = {
  buy: ["buy", "combat", "over"], combat: ["combat", "planted", "end", "over"], planted: ["planted", "end", "over"],
  end: ["end", "buy", "over"], over: ["over"],
};
const IDS_OF = (e: GameEvent): string[] => {
  const x = e as Record<string, unknown>, out: string[] = [];
  for (const k of ["id", "by", "killer", "victim", "to", "target"] as const) if (typeof x[k] === "string") out.push(x[k] as string);
  return e.t === "shot" && e.weapon === "turret" ? out.filter((id) => !/^fx\d+$/.test(id)) : out; // a Sentry shoots as fx<effect id>
};

class Checker {
  v: string[] = [];
  private prev!: { time: number; phase: Phase; round: number; score: [number, number]; funds: Map<string, number>; worth: number; over: boolean };
  private kills = new Map<string, number>();
  private deaths = new Map<string, number>();
  private consumed = 0; // credits spent on C/Q charges that were then used up this buy phase
  readonly clock0: number;
  /** strict: credits may not vanish either (pure buy/sell). Otherwise only "nothing is free" is checked: a gun replaced
   *  by a buy can vanish after drops and pickups (its own test below). */
  constructor(private m: Match, private label: string, private strict = false) {
    this.clock0 = MODES[m.mode].clock;
    for (const p of m.players) { this.kills.set(p.id, p.kills); this.deaths.set(p.id, p.deaths); }
    this.snap();
    this.state(); // the fresh match must already be valid
  }
  private fail(msg: string) { if (this.v.length < 40) this.v.push(`${this.label} t=${this.m.time.toFixed(3)} r${this.m.round} ${this.m.phase}: ${msg}`); }
  private snap() {
    const m = this.m;
    this.prev = { time: m.time, phase: m.phase, round: m.round, score: [...m.score], funds: new Map(m.players.map((p) => [p.id, p.funds])), worth: economy(m), over: m.over };
    this.consumed = 0;
  }

  /** Buy-phase value check around a direct buy/sell/request/gift call. */
  op(what: string, f: () => boolean) {
    const before = economy(this.m);
    const ok = f();
    const after = economy(this.m);
    if (this.m.mode === "practice" || this.m.mode === "deathmatch") { this.state(); return ok; } // guns are free there
    if (after > before + 1e-9) this.fail(`${what} (${ok}) created ${after - before} credits`);
    if (this.strict && after < before - 1e-9) this.fail(`${what} destroyed ${before - after} credits`);
    this.prev.worth = after;
    this.state();
    return ok;
  }

  /** After each step(m, dt, …): m.events holds exactly this step's events. */
  after(dt: number) {
    const m = this.m, p0 = this.prev, ev = m.events;
    const roundStart = ev.some((e) => e.t === "phase" && e.phase === "buy");
    // time and clock
    if (p0.over) { if (m.time !== p0.time) this.fail("time moved after the match was over"); }
    else if (Math.abs(m.time - (p0.time + dt)) > 1e-9) this.fail(`time ${p0.time} + ${dt} → ${m.time}`);
    if (Number.isFinite(this.clock0) && Math.abs(m.clock - Math.max(0, this.clock0 - m.time)) > 1e-6) this.fail(`clock ${m.clock} vs ${this.clock0 - m.time}`);
    // phase machine
    if (!NEXT[p0.phase].includes(m.phase)) this.fail(`phase ${p0.phase} → ${m.phase}`);
    if (m.round !== p0.round && !(m.round === p0.round + 1 && p0.phase === "end" && m.phase === "buy")) this.fail(`round ${p0.round} → ${m.round} (${p0.phase} → ${m.phase})`);
    for (const t of [0, 1] as const) if (m.score[t] < p0.score[t]) this.fail(`score[${t}] went down`);
    // kill bookkeeping from this step's events
    for (const e of ev) {
      if (e.t === "kill") {
        this.deaths.set(e.victim, (this.deaths.get(e.victim) ?? 0) + 1);
        const k = playerById(m, e.killer), v = playerById(m, e.victim);
        if (k && v && foes(m, k, v)) this.kills.set(k.id, (this.kills.get(k.id) ?? 0) + 1);
        if (k && v && !foes(m, k, v) && k !== v) this.fail(`${k.id} killed teammate ${v.id}`);
      }
      if (e.t === "hit" && e.by) {
        const by = playerById(m, e.by), t = playerById(m, e.id);
        if (by && t && !foes(m, by, t)) this.fail(`${by.bot ? "bot " : ""}${by.id} hurt non-enemy ${t.id} (${e.dmg})`);
      }
      if (e.t === "shot" && playerById(m, e.id)?.bot && (p0.phase === "buy" && m.phase === "buy")) this.fail(`bot ${e.id} fired in the buy phase`);
      if (e.t === "ability" && (e.key === "C" || e.key === "Q") && m.phase === "buy") this.consumed += abilityPrice(playerById(m, e.id)!, e.key);
      for (const id of IDS_OF(e)) if (!playerById(m, id)) this.fail(`event ${e.t} names unknown player ${id}`);
    }
    for (const p of m.players) {
      if (p.kills !== (this.kills.get(p.id) ?? 0)) this.fail(`${p.id} kills ${p.kills} ≠ kill events ${this.kills.get(p.id)}`);
      if (p.deaths !== (this.deaths.get(p.id) ?? 0)) this.fail(`${p.id} deaths ${p.deaths} ≠ kill events ${this.deaths.get(p.id)}`);
    }
    // money: outside the buy phase it only goes up by what the events pay
    if (!roundStart && m.mode !== "practice" && m.mode !== "deathmatch") {
      const roundEv = ev.find((e) => e.t === "round") as Extract<GameEvent, { t: "round" }> | undefined;
      const plant = ev.find((e) => e.t === "plant"), defuse = ev.find((e) => e.t === "defuse");
      for (const p of m.players) {
        const was = p0.funds.get(p.id)!, d = p.funds - was;
        if (p0.phase === "buy") continue; // shopping (bots shop in think(), before the step): checked by the value test below
        if (d < 0) this.fail(`${p.id} lost ${-d} credits outside buying`);
        const kills = ev.filter((e) => e.t === "kill" && e.killer === p.id && playerById(m, e.victim) && foes(m, p, playerById(m, e.victim)!)).length;
        let max = kills * ECONOMY.kill;
        if (roundEv) max += p.team === roundEv.winner ? ECONOMY.win : Math.max(...ECONOMY.loss);
        if (plant && sideOf(m, p.team) === "atk") max += ECONOMY.objective;
        if (defuse && p.team === playerById(m, (defuse as { id: string }).id)?.team) max += ECONOMY.objective;
        if (d > max) this.fail(`${p.id} gained ${d} credits, events explain ${max}`);
      }
    }
    if (m.phase === "buy" && p0.phase === "buy" && !roundStart) {
      const w = economy(m) + this.consumed;
      if (w > p0.worth + 1e-9) this.fail(`buy phase created ${w - p0.worth} credits`);
      if (this.strict && w < p0.worth - 1e-9) this.fail(`buy phase destroyed ${p0.worth - w} credits`);
    }
    this.state();
    this.snap();
  }

  /** Everything that must hold in any reachable state. */
  state() {
    const m = this.m, mode = MODES[m.mode], free = m.mode === "practice" || m.mode === "deathmatch";
    const bad: string[] = [];
    m.players.forEach((p) => nonFinite(p, `player ${p.id}`, bad));
    nonFinite(m.charge, "charge", bad);
    m.effects.forEach((e) => nonFinite(e, `effect ${e.id}`, bad));
    m.drops.forEach((d) => nonFinite(d, `drop ${d.id}`, bad));
    nonFinite({ time: m.time, rng: m.rng, nextId: m.nextId, score: m.score }, "match", bad);
    if (!free) nonFinite({ phaseT: m.phaseT, phaseTotal: m.phaseTotal, clock: m.clock }, "match", bad);
    for (const b of bad.slice(0, 3)) this.fail(`non-finite ${b}`);
    if (bad.length) return; // the rest would only repeat it
    if (m.phaseT > m.phaseTotal + 1e-9) this.fail(`phaseT ${m.phaseT} > phaseTotal ${m.phaseTotal}`);

    for (const p of m.players) {
      const tag = p.id;
      if (p.pos.x < 0 || p.pos.z < 0 || p.pos.x > m.map.size.x || p.pos.z > m.map.size.z || p.pos.y < 0 || p.pos.y > 6) this.fail(`${tag} out of the map at ${fmt(p.pos)}`);
      const b = overlapsSolid(p, m.map.boxes);
      if (b) this.fail(`${tag} inside a ${b.kind} box ${JSON.stringify(b.min)}-${JSON.stringify(b.max)} at ${fmt(p.pos)}`);
      if (p.alive !== p.hp > 0) this.fail(`${tag} alive=${p.alive} hp=${p.hp}`);
      if (p.hp < 0 || p.hp > 100) this.fail(`${tag} hp ${p.hp}`);
      if (p.armor < 0 || p.armor > ARMOR.heavy.value) this.fail(`${tag} armor ${p.armor}`);
      if (p.buffs.overshield < 0 || p.buffs.overshield > 50) this.fail(`${tag} overshield ${p.buffs.overshield}`);
      if (p.alive && p.buffs.overshield > 0 && p.buffs.overshieldUntil < m.time - DT - 1e-9) this.fail(`${tag} overshield outlived its time`);
      if (p.funds < 0 || p.funds > ECONOMY.cap || !Number.isInteger(p.funds)) this.fail(`${tag} funds ${p.funds}`);
      if (p.primary !== null && WEAPONS[p.primary]?.slot !== "primary") this.fail(`${tag} primary ${p.primary}`);
      if (WEAPONS[p.sidearm]?.slot !== "sidearm") this.fail(`${tag} sidearm ${p.sidearm}`);
      if (p.slot === "primary" && !p.primary) this.fail(`${tag} holds an empty primary slot`);
      for (const id of [p.primary, p.sidearm]) if (id && !p.ammo[id]) this.fail(`${tag} has no ammo entry for ${id}`);
      for (const [id, a] of Object.entries(p.ammo)) {
        const w = WEAPONS[id];
        if (!w) { this.fail(`${tag} ammo for unknown ${id}`); continue; }
        if (a.mag < 0 || a.mag > w.mag || !Number.isInteger(a.mag)) this.fail(`${tag} ${id} mag ${a.mag}/${w.mag}`);
        if (a.reserve < 0 || a.reserve > w.reserve || !Number.isInteger(a.reserve)) this.fail(`${tag} ${id} reserve ${a.reserve}/${w.reserve}`);
      }
      const h = HEROES.find((x) => x.id === p.hero)!;
      if (p.charges.C < 0 || p.charges.C > (h.abilities.C.max ?? 1)) this.fail(`${tag} C charges ${p.charges.C}`);
      if (p.charges.Q < 0 || p.charges.Q > (h.abilities.Q.max ?? 1)) this.fail(`${tag} Q charges ${p.charges.Q}`);
      if (p.charges.E !== 0 && p.charges.E !== 1) this.fail(`${tag} E charges ${p.charges.E}`);
      if (p.ult < 0 || p.ult > (h.abilities.X.cost ?? 6) || !Number.isInteger(p.ult)) this.fail(`${tag} ult ${p.ult}`);
      // casts: press ≤ release ≤ end, gone once past the end, only on the living; specials end
      const c = p.cast;
      if (c) {
        if (!p.alive) this.fail(`${tag} dead with a cast`);
        if (!(c.start <= c.release && c.release <= c.end) || c.start > m.time + 1e-9) this.fail(`${tag} cast times ${c.start}/${c.release}/${c.end}`);
        if (m.time > c.end + 1e-9) this.fail(`${tag} cast ${c.kind} kept past its end`);
        if (c.released !== m.time >= c.release - 1e-6) this.fail(`${tag} cast ${c.kind} released=${c.released} at ${m.time} (release ${c.release})`); // released on the first tick past it
      }
      const s = p.special;
      if (s) {
        if (!p.alive) this.fail(`${tag} dead with a special`);
        if (s.left < 0 || s.left > 5 || !Number.isInteger(s.left)) this.fail(`${tag} special left ${s.left}`);
        if (m.time > s.until + 1e-9) this.fail(`${tag} special ${s.kind} kept past its time`);
      }
      if (m.phase === "buy" && p.alive && !free) {
        const z = m.map.spawnZone[sideOf(m, p.team)];
        if (p.pos.x < z.x0 - 1e-6 || p.pos.x > z.x1 + 1e-6 || p.pos.z < z.z0 - 1e-6 || p.pos.z > z.z1 + 1e-6) this.fail(`${tag} out of spawn in the buy phase at ${fmt(p.pos)}`);
      }
    }
    const kills = m.players.reduce((s, p) => s + p.kills, 0), deaths = m.players.reduce((s, p) => s + p.deaths, 0);
    if (kills > deaths) this.fail(`kills ${kills} > deaths ${deaths}`);

    // score and the end of the match
    for (const t of [0, 1] as const) if (m.score[t] > mode.winRounds) this.fail(`score ${m.score} past ${mode.winRounds}`);
    if (m.score[0] + m.score[1] !== m.rounds.length) this.fail(`score ${m.score} vs ${m.rounds.length} rounds`);
    if (m.rounds.filter((r) => r.winner === 0).length !== m.score[0]) this.fail("round history disagrees with the score");
    if (m.over !== (m.phase === "over") || m.over !== !!m.result) this.fail(`over=${m.over} phase=${m.phase} result=${!!m.result}`);
    if (Math.max(...m.score) >= mode.winRounds && m.phase !== "end" && !m.over) this.fail(`score ${m.score} but still playing (${m.phase})`);
    if (m.mode === "practice" && m.over) this.fail("practice ended");
    if (m.mode === "deathmatch" && !m.over && m.players.some((p) => p.kills >= mode.winKills)) this.fail("30 kills but deathmatch goes on");
    if (Number.isFinite(this.clock0) && !m.over && m.clock <= 0) this.fail("clock at 0 but not over");
    if (m.result) {
      const r = m.result, [a, b] = m.score;
      if (m.mode === "deathmatch") {
        const top = Math.max(...m.players.map((p) => p.kills)), leaders = m.players.filter((p) => p.kills === top);
        if (leaders.length > 1 ? r.winner !== "draw" || r.top : r.top !== leaders[0]!.id) this.fail(`deathmatch result ${JSON.stringify(r)} with kills ${m.players.map((p) => p.kills)}`);
        if (r.reason === "kills" && top < mode.winKills) this.fail("deathmatch over by kills under the limit");
      } else {
        const want = a === b ? "draw" : a > b ? 0 : 1;
        if (r.winner !== want) this.fail(`result ${JSON.stringify(r)} with score ${m.score}`);
        if (r.reason === "rounds" && Math.max(a, b) !== mode.winRounds) this.fail(`over by rounds at ${m.score}`);
        if (r.reason === "clock" && (Math.max(a, b) >= mode.winRounds || m.clock > 0)) this.fail(`over by clock at ${m.score}, clock ${m.clock}`);
      }
      if (m.time > this.clock0 + DT + 1e-6) this.fail(`over at ${m.time}, past the ${this.clock0} s clock`);
    }

    // the Charge
    const c = m.charge;
    if (free) { if (c.state !== "defused") this.fail(`free mode charge ${c.state}`); }
    else {
      const carrier = playerById(m, c.carrier);
      if ((c.state === "carried") !== !!c.carrier) this.fail(`charge ${c.state} with carrier ${c.carrier}`);
      if (c.state === "carried" && (!carrier || !carrier.alive || sideOf(m, carrier.team) !== "atk")) this.fail(`charge carried by ${c.carrier} (alive ${carrier?.alive}, side ${carrier && sideOf(m, carrier.team)})`);
      // A carried Charge is always with its carrier, from the pickup step on.
      if (c.state === "carried" && carrier && Math.hypot(c.pos.x - carrier.pos.x, c.pos.z - carrier.pos.z) > 1e-6) this.fail(`charge ${Math.hypot(c.pos.x - carrier.pos.x, c.pos.z - carrier.pos.z).toFixed(2)} m from its carrier`);
      if (c.state === "planted") {
        if (m.phase !== "planted" && m.phase !== "end" && m.phase !== "over") this.fail(`planted charge in ${m.phase}`);
        if (!c.site || siteAt(m.map, c.pos.x, c.pos.z) !== c.site) this.fail(`charge planted off site ${c.site} at ${fmt(c.pos)} (${siteAt(m.map, c.pos.x, c.pos.z)})`);
      }
      if (m.phase === "planted" && c.state !== "planted") this.fail(`phase planted, charge ${c.state}`);
      if ((c.state === "defused" || c.state === "exploded") && m.phase !== "end" && m.phase !== "over") this.fail(`charge ${c.state} in ${m.phase}`);
      if (c.defuser) {
        const d = playerById(m, c.defuser);
        if (!d || !d.alive || sideOf(m, d.team) !== "def" || m.phase !== "planted") this.fail(`defuser ${c.defuser} invalid`);
      }
      if (c.pos.y < -1e-9) this.fail(`charge under the floor ${c.pos.y}`);
      if ((m.phase === "combat") && m.players.every((p) => !p.alive || sideOf(m, p.team) !== "atk")) this.fail("combat goes on with no attacker alive");
      if ((m.phase === "combat" || m.phase === "planted") && m.players.every((p) => !p.alive || sideOf(m, p.team) !== "def")) this.fail("round goes on with no defender alive");
    }
    // effects expire and belong to someone
    for (const e of m.effects) {
      if (!(e.until > m.time)) this.fail(`effect ${e.id} ${e.kind} kept past its time`);
      // made at release (thrown) or at the press (shift / revive); a Forge Wall's box comes up 0.3 s after it is made
      const born = e.thrown ?? (e.kind === "wall" ? e.start - 0.3 : e.start);
      if (born > m.time + 1e-9 || e.start < born - 1e-9 || e.until < e.start - 1e-9 || e.until - born > 120 + 1e-6) this.fail(`effect ${e.id} ${e.kind} times ${born}/${e.start}..${e.until}`);
      if (e.kind === "lance" && !e.to) this.fail(`effect ${e.id} lance without an end`);
      if (!playerById(m, e.owner)) this.fail(`effect ${e.id} owner ${e.owner} unknown`);
      if (e.radius < 0) this.fail(`effect ${e.id} radius ${e.radius}`);
    }
    for (const d of m.drops) if (!WEAPONS[d.weapon] || d.mag < 0 || d.reserve < 0 || d.mag > WEAPONS[d.weapon]!.mag) this.fail(`drop ${JSON.stringify(d)}`);
  }
}
const fmt = (v: { x: number; y: number; z: number }) => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;

// ---------- random and garbage input ----------

const SLOTS: Slot[] = ["primary", "sidearm", "knife"];
const KEYS: AbilityKey[] = ["C", "Q", "E", "X"];

/** A held input that changes every 0.1–1 s, sometimes with values a sane client never sends (still finite). */
class Fuzzer {
  private cur: InputCommand = idleInput();
  private until = 0;
  constructor(private r: R, private garbage = true) {}
  next(m: Match, p: Player): InputCommand {
    const r = this.r;
    if (m.time >= this.until) {
      this.until = m.time + 0.1 + r() * 0.9;
      const g = this.garbage && r() < 0.08;
      this.cur = {
        mx: g ? pick(r, [5, -5, 1e6, 0.5]) : pick(r, [-1, 0, 0, 1]), mz: g ? pick(r, [7, -3, 1e9]) : pick(r, [-1, 0, 1, 1]),
        yaw: g ? pick(r, [1e4, -1e4, 1e7, -0, 1e-300]) : p.yaw + (r() - 0.5) * 2,
        pitch: g ? pick(r, [10, -10, 1.45, -1.45, 1e5]) : (r() - 0.5) * 1.5,
        jump: r() < 0.15, crouch: r() < 0.15, walk: r() < 0.2, fire: r() < 0.35, reload: r() < 0.05, use: r() < 0.3,
        slot: pick(r, SLOTS), ability: r() < 0.06 ? pick(r, KEYS) : null,
        ads: g ? pick(r, [7, -3, 0.6, 2.5]) : pick(r, [0, 0, 1, 2]),
        ping: r() < 0.03, drop: r() < 0.03, dropCharge: r() < 0.03, reset: r() < 0.01,
        ...(r() < 0.02 ? { call: pick(r, [0, 3, 5, -1, 99, 1.5, CALLS.length]) } : {}),
      };
    } else if (this.cur.call !== undefined) { const { call: _, ...rest } = this.cur; this.cur = rest; } // a call is sent once
    return this.cur;
  }
}

const BUYABLE = [...Object.keys(WEAPONS), "light", "heavy", "C", "Q", "nonsense", ""];
const NO_PIP = BUYABLE.filter((x) => x !== "pip"); // buying the Pip over a kept Needle loses it: its own test below, kept out of the fuzz so that one bug doesn't drown the rest

/** Random shopping between steps: buy, sell, ask for or gift a gun. */
function shop(m: Match, chk: Checker, r: R, humans: Player[], chance = 0.15, items = NO_PIP) {
  if (r() > chance) return;
  const p = pick(r, humans), item = pick(r, items), mate = pick(r, m.players);
  const op = r();
  if (op < 0.5) chk.op(`buy ${p.id} ${item}`, () => buy(m, p.id, item));
  else if (op < 0.85) chk.op(`sell ${p.id} ${item}`, () => sell(m, p.id, item));
  else if (op < 0.93) chk.op(`request ${p.id} ${item}`, () => requestGun(m, p.id, item));
  else chk.op(`gift ${p.id}→${mate.id} ${item}`, () => buyFor(m, p.id, mate.id, item));
}

interface RunOpts { map: MapId; mode: Mode; difficulty: Difficulty; seed: number; humans: number; seconds?: number; garbage?: boolean; hash?: boolean }

function runMatch(o: RunOpts) {
  const m = createMatch({ map: o.map, mode: o.mode, players: roster(o.humans), seed: o.seed });
  const bots = new BotController(o.difficulty, o.seed * 7 + 1);
  const r = rng(o.seed * 31 + 7);
  const chk = new Checker(m, `${o.map}/${o.mode}/${o.difficulty}/seed${o.seed}`);
  const fz = new Map<string, Fuzzer>();
  const humans = m.players.filter((p) => !p.bot && !p.dummy);
  for (const p of humans) fz.set(p.id, new Fuzzer(rng(o.seed * 101 + p.id.length + p.team), o.garbage ?? true));
  const limit = o.seconds ?? (Number.isFinite(MODES[o.mode].clock) ? MODES[o.mode].clock + 5 : 90);
  const hashes: number[] = [];
  m.events.length = 0;
  let steps = 0;
  while (!m.over && m.time < limit) {
    shop(m, chk, r, humans);
    if (r() < 0.004) { const p = pick(r, humans); p.ult = HEROES.find((h) => h.id === p.hero)!.abilities.X.cost ?? 6; } // ultimates and specials get fuzzed too
    const inputs: Record<string, InputCommand> = bots.think(m, DT);
    for (const p of humans) if (p.alive) inputs[p.id] = fz.get(p.id)!.next(m, p); // the client sends nothing while dead
    step(m, DT, inputs);
    chk.after(DT);
    m.events.length = 0;
    if (o.hash && ++steps % 150 === 0) hashes.push(hashOf(m));
    if (chk.v.length >= 40) break;
  }
  if (o.hash) hashes.push(hashOf(m));
  return { m, v: chk.v, hashes };
}

function hashOf(m: Match): number {
  const s = JSON.stringify({ ...m, map: m.map.id });
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

// ---------- tests ----------

describe("invariants: every map × mode × difficulty, seeded random and garbage human input", () => {
  const seeds = SOAK ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [3];
  for (const map of MAP_IDS) for (const mode of ALL_MODES) {
    it(`${map} · ${mode}`, () => {
      const problems: string[] = [];
      for (const difficulty of mode === "practice" ? (["normal"] as Difficulty[]) : DIFFS) for (const seed of seeds) {
        const humans = mode === "practice" ? 1 : 1 + ((seed + DIFFS.indexOf(difficulty)) % 3); // 1–3 humans, the rest bots
        const { m, v } = runMatch({ map, mode, difficulty, seed, humans, seconds: mode === "practice" ? (SOAK ? 300 : 60) : undefined });
        problems.push(...v.slice(0, 5));
        if (mode !== "practice") problems.push(...(m.over ? [] : [`${map}/${mode}/${difficulty}/seed${seed}: not over at t=${m.time.toFixed(1)} (score ${m.score})`]));
      }
      expect(problems).toEqual([]);
    }, SOAK ? 1_800_000 : 60_000);
  }
});

describe("determinism", () => {
  it("the same seed and the same inputs play the same match, bit for bit", () => {
    for (const [map, mode] of [["kiln", "standard"], ["saltworks", "deathmatch"], ["driftyard", "fast"]] as const) {
      const a = runMatch({ map, mode, difficulty: "hard", seed: 42, humans: 2, seconds: SOAK ? 600 : 120, hash: true });
      const b = runMatch({ map, mode, difficulty: "hard", seed: 42, humans: 2, seconds: SOAK ? 600 : 120, hash: true });
      expect(a.hashes.length).toBeGreaterThan(5);
      expect(b.hashes).toEqual(a.hashes);
      const c = runMatch({ map, mode, difficulty: "hard", seed: 43, humans: 2, seconds: 60, hash: true });
      expect(c.hashes.at(-1)).not.toBe(a.hashes[a.hashes.length - 1]); // the seed matters
    }
  }, 60_000);
});

describe("bots and teammates", () => {
  it("bots never fire through a teammate standing in their line of fire", () => {
    const through: string[] = [];
    let shots = 0, n = 0;
    for (const map of MAP_IDS) for (const difficulty of DIFFS) {
      const m = createMatch({ map, players: roster(0), seed: 5 });
      const bots = new BotController(difficulty, 9);
      while (!m.over) {
        step(m, DT, bots.think(m, DT));
        for (const e of m.events) {
          if (e.t !== "shot" || e.weapon === "knife" || e.weapon === "turret" || (m.phase !== "combat" && m.phase !== "planted")) continue; // a Sentry isn't a bot's trigger
          const s = playerById(m, e.id)!, len = Math.hypot(e.to.x - e.from.x, e.to.y - e.from.y, e.to.z - e.from.z);
          const d = { x: (e.to.x - e.from.x) / len, y: (e.to.y - e.from.y) / len, z: (e.to.z - e.from.z) / len };
          // the shooter's own team, as a foe would see them (the shooter itself left out)
          s.alive = false;
          const mate = hitPlayers(m, { ...s, team: (1 - s.team) as 0 | 1 }, e.from, d, len);
          s.alive = true;
          shots++;
          if (mate) n++;
          if (mate && through.length < 8) through.push(`${map}/${difficulty} t=${m.time.toFixed(1)} ${s.id} → through ${mate.target.id} at ${mate.t.toFixed(1)} m`);
        }
        m.events.length = 0;
      }
    }
    expect(shots).toBeGreaterThan(500);
    expect(through, `${n} of ${shots} bot shots went through a teammate`).toEqual([]);
  }, 60_000);
});

describe("bodies", () => {
  it("two living players never stand inside each other for more than a second", () => {
    const long: string[] = [];
    for (const map of MAP_IDS) {
      const m = createMatch({ map, players: roster(0), seed: 6 });
      const bots = new BotController("normal", 9);
      const run = new Map<string, number>();
      while (!m.over) {
        step(m, DT, bots.think(m, DT));
        m.events.length = 0;
        const a = m.players.filter((p) => p.alive);
        for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
          const p = a[i]!, q = a[j]!, k = p.id + q.id;
          if (Math.hypot(p.pos.x - q.pos.x, p.pos.z - q.pos.z) < 0.5 && Math.abs(p.pos.y - q.pos.y) < 1.5) {
            const n = (run.get(k) ?? 0) + 1;
            run.set(k, n);
            if (n === 30 && long.length < 6) long.push(`${map} ${m.phase} t=${m.time.toFixed(1)}: ${p.id} and ${q.id} inside each other at ${fmt(p.pos)}`);
          } else run.delete(k);
        }
      }
    }
    expect(long).toEqual([]);
  }, 60_000);
});

// ---------- economy properties ----------

describe("economy: credits are conserved and nothing is free", () => {
  /** A round-2 buy phase where everyone carries something over from round 1 (or nothing). */
  function carried(r: R) {
    const m = createMatch({ players: roster(6), seed: Math.floor(r() * 1e6) });
    m.round = 2; // not a pistol round
    for (const p of m.players) {
      p.funds = Math.floor(r() * 20) * 500;
      p.primary = r() < 0.4 ? pick(r, Object.values(WEAPONS).filter((w) => w.slot === "primary")).id : null;
      p.sidearm = r() < 0.3 ? "needle" : "pip";
      p.armor = pick(r, [0, 0, 25, 50]);
      for (const id of [p.primary, p.sidearm]) if (id) p.ammo[id] = { mag: WEAPONS[id]!.mag, reserve: WEAPONS[id]!.reserve };
      p.slot = p.primary ? "primary" : "sidearm";
      p.charges.C = Math.floor(r() * 2); p.charges.Q = 0;
      p.bought = {}; p.kept = {};
    }
    return m;
  }

  it("random buy / sell sequences: funds + loadout value is exact, and selling everything gives back the start", () => {
    for (let seed = 1; seed <= (SOAK ? 3000 : 400); seed++) {
      const r = rng(seed), m = carried(r);
      const chk = new Checker(m, `econ seed${seed}`, true);
      const start = m.players.map((p) => ({ funds: p.funds, primary: p.primary, sidearm: p.sidearm, armor: p.armor, C: p.charges.C, Q: p.charges.Q }));
      for (let i = 0; i < 40; i++) {
        const p = pick(r, m.players), item = pick(r, NO_PIP); // the Pip has its own test below
        if (r() < 0.6) chk.op(`buy ${p.id} ${item}`, () => buy(m, p.id, item)); else chk.op(`sell ${p.id} ${item}`, () => sell(m, p.id, item));
      }
      // sell everything back, heavy before light (the menu's order)
      for (const p of m.players) for (let k = 0; k < 6; k++) for (const item of [p.primary, p.sidearm, "heavy", "light", "C", "C", "Q"]) if (item) sell(m, p.id, item);
      expect(chk.v, `seed ${seed}`).toEqual([]);
      const now = m.players.map((p) => ({ funds: p.funds, primary: p.primary, sidearm: p.sidearm, armor: p.armor, C: p.charges.C, Q: p.charges.Q }));
      expect(now, `seed ${seed}`).toEqual(start);
    }
  }, SOAK ? 600_000 : 30_000);

  it("buying the free Pip over last round's Needle can be undone (the Needle isn't lost)", () => {
    const m = createMatch({ players: roster(6) });
    m.round = 2;
    const p = m.players[0]!;
    p.sidearm = "needle"; p.ammo.needle = { mag: 8, reserve: 24 }; p.bought = {}; p.kept = {};
    const ok = buy(m, p.id, "pip");
    if (ok) expect(sell(m, p.id, "pip"), "selling the Pip gives the Needle back").toBe(true);
    expect(p.sidearm).toBe("needle");
  });

  it("a gun replaced by a buy is never lost: after the new one is dropped and picked up again, the old one still exists", () => {
    const m = createMatch({ players: roster(1) });
    m.round = 2;
    const p = m.players[0]!;
    p.funds = 9000; p.primary = "wasp"; p.ammo.wasp = { mag: 30, reserve: 90 }; p.slot = "primary"; p.bought = {}; p.kept = {};
    expect(buy(m, p.id, "lancer")).toBe(true); // over last round's Wasp: selling the Lancer would give it back
    step(m, DT, { [p.id]: { ...idleInput(0, 0, "primary"), drop: true } }); // G: the Lancer goes on the floor
    step(m, DT, { [p.id]: idleInput(0, 0, "sidearm") });
    step(m, DT, { [p.id]: { ...idleInput(0, 0, "sidearm"), use: true } }); // F: and back into the hands
    expect(p.primary).toBe("lancer");
    expect(buy(m, p.id, "hornet")).toBe(true);
    expect(sell(m, p.id, "hornet")).toBe(true);
    const wasp = p.primary === "wasp" || p.kept.primary === "wasp" || m.drops.some((d) => d.weapon === "wasp");
    expect(wasp, `the Wasp is gone (primary ${p.primary}, kept ${p.kept.primary}, floor ${m.drops.map((d) => d.weapon)})`).toBe(true);
  });

  it("a sidearm swapped for one on the floor can't be sold back (no credits from thin air)", () => {
    const m = createMatch({ players: roster(1) });
    m.round = 2;
    const p = m.players[0]!;
    p.funds = 5000;
    expect(buy(m, p.id, "needle")).toBe(true);
    m.drops.push({ id: 999, weapon: "pip", pos: { ...p.pos }, mag: 12, reserve: 36, by: "nobody" });
    step(m, DT, { [p.id]: { ...idleInput(0, 0, "sidearm"), use: true } }); // F: the Needle goes on the floor, the Pip into the hands
    expect(p.sidearm).toBe("pip");
    expect(m.drops.some((d) => d.weapon === "needle")).toBe(true);
    const funds = p.funds;
    expect(sell(m, p.id, "needle"), "selling a Needle that lies on the floor").toBe(false);
    expect(p.funds).toBe(funds);
  });

  it("drops, pickups, gifts and requests in the buy phase (bots shopping too) never create credits", () => {
    const seeds = SOAK ? 60 : 12;
    const problems: string[] = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const r = rng(seed * 977);
      const m = carried(r);
      // stand everyone on one spot so drops land under someone and get picked up or swapped
      const bots = new BotController("normal", seed);
      for (const p of m.players.slice(3)) p.bot = true;
      const chk = new Checker(m, `gifts seed${seed}`);
      const humans = m.players.filter((p) => !p.bot);
      const fz = humans.map((p) => new Fuzzer(rng(seed + p.id.length * 13), false));
      while (m.phase === "buy") {
        shop(m, chk, r, humans, 0.4);
        const inputs: Record<string, InputCommand> = bots.think(m, DT);
        humans.forEach((p, i) => { const inp = { ...fz[i]!.next(m, p), ability: null, fire: false }; inputs[p.id] = inp; });
        step(m, DT, inputs);
        chk.after(DT);
        m.events.length = 0;
      }
      problems.push(...chk.v.slice(0, 3));
    }
    expect(problems).toEqual([]);
  }, SOAK ? 600_000 : 30_000);

  it("nothing is bought outside the buy phase, by the dead, or for the dead", () => {
    const m = createMatch({ players: roster(1) });
    for (let t = 0; t < TIMINGS.buyPistol + 0.1; t += DT) step(m, DT, {});
    const p = m.players[0]!;
    p.funds = 9000;
    for (const item of BUYABLE) expect(buy(m, p.id, item), `combat buy ${item}`).toBe(false);
    expect(buyFor(m, p.id, m.players[1]!.id, "lancer")).toBe(false);
    expect(p.funds).toBe(9000);
    const m2 = createMatch({ players: roster(1) });
    const dead = m2.players[1]!;
    dead.alive = false; dead.hp = 0;
    m2.players[0]!.funds = 9000;
    expect(buy(m2, dead.id, "lancer")).toBe(false);
    expect(buyFor(m2, "h0", dead.id, "lancer")).toBe(false);
    expect(buyFor(m2, "h0", "b3", "lancer"), "an enemy").toBe(false);
    expect(buyFor(m2, "h0", "h0", "lancer"), "yourself").toBe(false);
    expect(m2.players[0]!.funds).toBe(9000);
  });
});

// ---------- physics fuzz ----------

describe("physics: random moves, jumps and crouches against every box", () => {
  function lone(map: MapId) {
    const m = createMatch({ map, mode: "practice", players: [{ id: "p", name: "P", team: 0, hero: "mama", bot: false }] });
    m.players = m.players.filter((p) => !p.dummy);
    return { m, p: m.players[0]! };
  }
  /** Open floor spots a body can stand on, next to box b. */
  function besideSpots(m: Match, b: Box) {
    const out: { x: number; z: number; yaw: number }[] = [];
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const cands = [
      { x: b.min[0] - 0.9, z: cz, yaw: -Math.PI / 2, dx: -1, dz: 0 }, { x: b.max[0] + 0.9, z: cz, yaw: Math.PI / 2, dx: 1, dz: 0 },
      { x: cx, z: b.min[2] - 0.9, yaw: Math.PI, dx: 0, dz: -1 }, { x: cx, z: b.max[2] + 0.9, yaw: 0, dx: 0, dz: 1 },
    ];
    for (const c of cands) {
      const back = { x: c.x + c.dx * 2, z: c.z + c.dz * 2 };
      const cell = (x: number, z: number) => m.map.rows[Math.floor(z / 2)]?.[Math.floor(x / 2)] ?? "#";
      if (!FLOOR.has(cell(c.x, c.z)) || !FLOOR.has(cell(back.x, back.z))) continue;
      const probe = { pos: { x: c.x, y: 0, z: c.z }, alive: true, crouching: false } as Player;
      if (overlapsSolid(probe, m.map.boxes)) continue;
      out.push({ x: c.x, z: c.z, yaw: c.yaw });
    }
    return out;
  }
  /** Did the body pass right through box b in one step (fully one side before, fully the other side after)? */
  function tunnelled(a: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, b: Box, h: number) {
    const r = MOVE.radius;
    const below = Math.min(a.y, c.y) < b.max[1] - 1e-3 && Math.max(a.y, c.y) + h > b.min[1];
    if (!below) return false;
    const spanZ = (p: { z: number }) => p.z + r > b.min[2] && p.z - r < b.max[2];
    const spanX = (p: { x: number }) => p.x + r > b.min[0] && p.x - r < b.max[0];
    const crossX = (a.x + r <= b.min[0] && c.x - r >= b.max[0]) || (a.x - r >= b.max[0] && c.x + r <= b.min[0]);
    const crossZ = (a.z + r <= b.min[2] && c.z - r >= b.max[2]) || (a.z - r >= b.max[2] && c.z + r <= b.min[2]);
    return (crossX && spanZ(a) && spanZ(c)) || (crossZ && spanX(a) && spanX(c));
  }

  it("never inside or through a box (map boxes and thin ability walls, running, dashing, falling), never stuck", () => {
    const problems: string[] = [];
    let trialsRun = 0, stepsRun = 0;
    for (const map of MAP_IDS) {
      const { m, p } = lone(map);
      const r = rng(map.length * 1009);
      let trial = 0;
      for (const box of m.map.boxes) {
        for (const spot of besideSpots(m, box)) for (const dt of [1 / 30, 1 / 60]) {
          trial++; trialsRun++;
          p.pos = { x: spot.x, y: 0, z: spot.z }; p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true; p.alive = true; p.hp = 100;
          m.effects = [];
          // sometimes a thin ability wall across the way (never on top of the body)
          if (r() < 0.4) {
            const d = 1 + r() * 1.5, fx = -Math.sin(spot.yaw), fz = -Math.cos(spot.yaw), wx = spot.x - fx * d, wz = spot.z - fz * d;
            const alongZ = Math.abs(fx) > Math.abs(fz), half = 3, th = 0.2, hh = r() < 0.5 ? 1.1 : 3;
            m.effects.push({ id: 9999, kind: "wall", owner: "p", team: 0, pos: { x: wx, y: 0, z: wz }, radius: 0, start: m.time, until: m.time + 60, amount: 6, hp: 600,
              box: { min: [wx - (alongZ ? th : half), 0, wz - (alongZ ? half : th)], max: [wx + (alongZ ? th : half), hh, wz + (alongZ ? half : th)], kind: "ability" } });
          }
          const fz2 = new Fuzzer(rng(trial + map.length), false);
          const inside0 = m.effects.filter((e) => e.box && overlapsSolid(p, [e.box])).map((e) => e.box!);
          for (let t = 0; t < (SOAK ? 12 : 3); t += dt) {
            const before = { ...p.pos };
            const inp = { ...fz2.next(m, p), fire: false, ability: null, use: false, drop: false, ping: false, reset: false, yaw: r() < 0.5 ? spot.yaw + (r() - 0.5) * 0.6 : p.yaw + (r() - 0.5) * 0.4 };
            if (r() < 0.02) { const a = r() * Math.PI * 2; p.buffs.dash = m.time + 0.2; p.buffs.dashX = Math.sin(a); p.buffs.dashZ = Math.cos(a); } // 35 m/s Tailwind bursts
            step(m, dt, { p: inp }); stepsRun++;
            const solid = m.map.boxes.concat(m.effects.filter((e) => e.box && !inside0.includes(e.box)).map((e) => e.box!));
            const b = overlapsSolid(p, solid);
            if (b) { problems.push(`${map} ${dt === 1 / 30 ? 30 : 60}Hz: inside ${b.kind} ${JSON.stringify(b.min)}-${JSON.stringify(b.max)} at ${fmt(p.pos)} from ${fmt(before)}`); break; }
            const through = solid.find((x) => tunnelled(before, p.pos, x, heightOf(p)));
            if (through) { problems.push(`${map}: tunnelled through ${through.kind} ${JSON.stringify(through.min)} ${fmt(before)} → ${fmt(p.pos)}`); break; }
            if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) { problems.push(`${map}: non-finite position`); break; }
          }
          // not stuck: from wherever it ended, running some way gets it somewhere
          m.effects = [];
          const home = { ...p.pos };
          let moved = 0;
          for (let k = 0; k < 8; k++) {
            p.pos = { ...home }; p.vel = { x: 0, y: 0, z: 0 };
            for (let t = 0; t < 0.4; t += dt) step(m, dt, { p: { ...idleInput((k * Math.PI) / 4), mz: 1 } });
            if (Math.hypot(p.pos.x - home.x, p.pos.z - home.z) > 0.5) moved++;
          }
          if (moved < 3) problems.push(`${map}: stuck at ${fmt(home)} (moved in ${moved}/8 directions)`);
          if (problems.length > 10) break;
        }
      }
    }
    expect(trialsRun).toBeGreaterThan(400);
    expect(stepsRun).toBeGreaterThan(50_000);
    expect(problems).toEqual([]);
  }, 60_000);

  it("every low box on every map can be jumped onto and stood on; no high box can", () => {
    const problems: string[] = [];
    const tested: Record<string, number> = { low: 0, high: 0, wall: 0, ability: 0 };
    for (const map of MAP_IDS) {
      const { m, p } = lone(map);
      for (const box of m.map.boxes) {
        if (box.kind === "wall") continue;
        const spots = besideSpots(m, box);
        if (!spots.length) continue;
        for (const spot of spots) for (const dt of [1 / 30, 1 / 60]) {
          p.pos = { x: spot.x, y: 0, z: spot.z }; p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true;
          let top = 0, landed = false;
          for (let t = 0; t < 2 && !landed; t += dt) {
            step(m, dt, { p: { ...idleInput(spot.yaw), mz: 1, jump: true } });
            top = Math.max(top, p.pos.y);
            landed = p.onGround && p.pos.y > 1;
          }
          for (let t = 0; t < 0.6; t += dt) step(m, dt, { p: idleInput(spot.yaw) });
          const on = p.onGround && Math.abs(p.pos.y - box.max[1]) < 1e-6;
          tested[box.kind]++;
          if (box.kind === "low" && !on) problems.push(`${map}: couldn't stand on low box ${JSON.stringify(box.min)} from ${fmt({ ...spot, y: 0 })} (${dt === 1 / 30 ? 30 : 60} Hz, y=${p.pos.y.toFixed(2)})`);
          if (box.kind === "high" && top > 1.3) problems.push(`${map}: got onto high box ${JSON.stringify(box.min)} (y ${top})`);
        }
      }
    }
    expect(tested.low).toBeGreaterThan(20);
    expect(tested.high).toBeGreaterThan(20);
    expect(problems).toEqual([]);
  }, 60_000);
});

describe("climbing", () => {
  /** Run from on top of `from` towards `to`, jumping on frame k; true if the body ends up standing on `to`. */
  function reaches(map: MapId, from: Box, to: Box, extra: Box[] = []) {
    const m = createMatch({ map, mode: "practice", players: [{ id: "p", name: "P", team: 0, hero: "guard", bot: false }] });
    m.players = m.players.filter((q) => !q.dummy);
    const p = m.players[0]!;
    for (const box of extra) m.effects.push({ id: 9000 + m.effects.length, kind: "wall", owner: "p", team: 0, pos: { x: 0, y: 0, z: 0 }, radius: 0, start: 0, until: 1e9, amount: 2, hp: 300, box });
    const fx = (from.min[0] + from.max[0]) / 2, fz = (from.min[2] + from.max[2]) / 2, tx = (to.min[0] + to.max[0]) / 2, tz = (to.min[2] + to.max[2]) / 2;
    const len = Math.hypot(tx - fx, tz - fz), yaw = Math.atan2(-(tx - fx), -(tz - fz));
    for (const dt of [1 / 30, 1 / 60]) for (let k = 0; k < 30; k++) {
      p.pos = { x: fx - ((tx - fx) / len) * 0.6, y: from.max[1], z: fz - ((tz - fz) / len) * 0.6 }; p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true;
      for (let f = 0; f < 90; f++) {
        step(m, dt, { p: { ...idleInput(yaw), mz: 1, jump: f === k } });
        if (p.onGround && Math.abs(p.pos.y - to.max[1]) < 1e-6) return true;
      }
    }
    return false;
  }

  it("high cover (2.5 m) can't be reached by jumping off low cover, a vehicle (1.7 m) or a Bulwark (1.1 m)", () => {
    const climbs: string[] = [];
    for (const map of MAP_IDS) {
      const boxes = MAPS[map].boxes, highs = boxes.filter((b) => b.kind === "high" && b.max[1] > 2);
      for (const low of boxes.filter((b) => b.max[1] < 2)) for (const high of highs) {
        const gap = Math.max(high.min[0] - low.max[0], low.min[0] - high.max[0], high.min[2] - low.max[2], low.min[2] - high.max[2]);
        if (gap < 3.5 && reaches(map, low, high)) climbs.push(`${map}: low ${JSON.stringify(low.min)} → high ${JSON.stringify(high.min)}`);
      }
      // a Bulwark (Darwan Chacha's Q: 1.1 m, stood on like low cover) put down 1 m in front of each high box's west face
      for (const high of highs) {
        const cz = (high.min[2] + high.max[2]) / 2, x1 = high.min[0] - 1;
        const bulwark: Box = { min: [x1 - 0.4, 0, cz - 1], max: [x1, 1.1, cz + 1], kind: "ability" };
        if (FLOOR.has(MAPS[map].rows[Math.floor(cz / 2)]?.[Math.floor((x1 - 1) / 2)] ?? "#") && reaches(map, bulwark, high, [bulwark])) climbs.push(`${map}: Bulwark → high ${JSON.stringify(high.min)}`);
      }
    }
    expect(climbs).toEqual([]);
  }, 60_000);
});

describe("area abilities and walls", () => {
  it("a firepot or slow thrown at a 5 m wall doesn't reach a player on the other side of it", () => {
    // Kiln: row 2 is open floor, row 4 a one-cell (2 m) wall, row 5 the A site. Cha-er Mama (atk) throws at the wall; the
    // defender stands in A, 2.8 m from where the pot lands but behind 5 m of wall.
    const leaks: string[] = [];
    for (const [hero, key] of [["mama", "E"], ["helper", "C"], ["ammu", "C"]] as const) {
      const m = createMatch({ map: "kiln", seed: 1, players: [
        { id: "a", name: "A", team: 0, hero, bot: false }, { id: "d", name: "D", team: 1, hero: "guard", bot: false },
      ] });
      for (let t = 0; t < TIMINGS.buyPistol + 0.1; t += DT) step(m, DT, {});
      const a = playerById(m, "a")!, d = playerById(m, "d")!;
      a.charges.C = 2;
      expect(MAPS.kiln.rows[2]![11]).toBe(".");
      expect(MAPS.kiln.rows[4]![11]).toBe("#");
      expect(MAPS.kiln.rows[5]![11]).toBe("a");
      a.pos = { x: 23, y: 0, z: 5 }; d.pos = { x: 23, y: 0, z: 10.45 };
      const hp = d.hp;
      step(m, DT, { a: { ...idleInput(Math.PI, 0), ability: key } });
      for (let t = 0; t < 1.2; t += DT) step(m, DT, { a: idleInput(Math.PI, 0) }); // windup and flight
      const fx = m.effects.find((e) => e.owner === "a" && e.start <= m.time);
      expect(fx, `${hero} ${key} landed`).toBeTruthy();
      expect(Math.hypot(fx!.pos.x - d.pos.x, fx!.pos.z - d.pos.z), "lands within reach but for the wall").toBeLessThan(fx!.radius);
      for (let t = 0; t < 1.5; t += DT) {
        step(m, DT, { a: idleInput(Math.PI, 0), d: { ...idleInput(0, 0), mx: 1 } });
        if (d.buffs.mired > m.time) { leaks.push(`${hero} ${key} (${fx!.kind}) slows through the wall`); break; }
      }
      if (d.hp < hp) leaks.push(`${hero} ${key} (${fx!.kind}) burned ${hp - d.hp} hp through the wall`);
    }
    expect(leaks).toEqual([]);
  });

  it("a firepot still burns around low cover (a crate is no wall): crouched behind one, you burn", () => {
    const m = createMatch({ map: "kiln", seed: 1, players: [
      { id: "a", name: "A", team: 0, hero: "mama", bot: false }, { id: "d", name: "D", team: 1, hero: "guard", bot: false },
    ] });
    for (let t = 0; t < TIMINGS.buyPistol + 0.1; t += DT) step(m, DT, {});
    expect(MAPS.kiln.rows[6]![10]).toBe("o"); // low cover at x 20–22, z 12–14
    const d = playerById(m, "d")!;
    d.pos = { x: 22.8, y: 0, z: 13 };
    m.effects.push({ id: 900, kind: "fire", owner: "a", team: 0, pos: { x: 19.2, y: 0, z: 13 }, radius: 4, start: m.time, until: m.time + 3, amount: 30 });
    const hp = d.hp;
    for (let t = 0; t < 0.5; t += DT) step(m, DT, { d: { ...idleInput(0, 0), crouch: true } });
    expect(d.hp).toBeLessThan(hp);
  });
});

// ---------- the rules guard themselves against bad numbers ----------

describe("rules robustness", () => {
  it("a dead Cha-er Mama's firepot kill during her Furnace doesn't bring her body back to 100 hp", () => {
    const m = createMatch({ map: "kiln", seed: 1, players: [
      { id: "a", name: "A", team: 0, hero: "mama", bot: false }, { id: "a2", name: "A2", team: 0, hero: "guard", bot: false },
      { id: "d", name: "D", team: 1, hero: "guard", bot: false }, { id: "d2", name: "D2", team: 1, hero: "guard", bot: false },
    ] });
    for (let t = 0; t < TIMINGS.buyPistol + 0.1; t += DT) step(m, DT, {});
    const a = playerById(m, "a")!, d = playerById(m, "d")!;
    a.buffs.furnace = m.time + 8;
    a.alive = false; a.hp = 0;
    d.hp = 1;
    m.effects.push({ id: 900, kind: "fire", owner: "a", team: 0, pos: { ...d.pos }, radius: 4, start: m.time, until: m.time + 3, amount: 60 });
    step(m, DT, {});
    expect(d.alive).toBe(false);
    expect(a.alive).toBe(false);
    expect(a.hp).toBe(0);
  });

  it("a non-finite input value (NaN / Infinity yaw, pitch or stick) never poisons the match", () => {
    for (const bad of [{ yaw: NaN }, { pitch: NaN }, { mx: NaN }, { mz: Infinity }, { yaw: Infinity }, { ads: NaN }]) {
      const m = createMatch({ players: roster(1), mode: "deathmatch" });
      const bots = new BotController("normal");
      const chk = new Checker(m, `bad ${JSON.stringify(bad)}`);
      m.events.length = 0;
      for (let t = 0; t < 3; t += DT) {
        step(m, DT, { ...bots.think(m, DT), h0: { ...idleInput(), mz: 1, fire: true, ...bad } });
        chk.after(DT);
        m.events.length = 0;
      }
      expect(chk.v.slice(0, 3), JSON.stringify(bad)).toEqual([]);
    }
  });
});
