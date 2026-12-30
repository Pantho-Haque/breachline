// What the online match (the host's worker) sends each player every tick: only what the screen needs,
// with numbers rounded (2 decimals for positions, 3 for angles) to keep it small.
import type { Effect, GameEvent, Match, Player } from "./match";
import { predState } from "./net";
import type { Vec } from "./map";

/** 3: sent as diffs (net.ts), with the viewer's own player at full precision (`me`) for prediction. */
export const PROTOCOL = 8;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const o2 = (v: number | undefined) => (v === undefined ? undefined : r2(v));
const v2 = (v: Vec | undefined) => (v ? { x: r2(v.x), y: r2(v.y), z: r2(v.z) } : undefined);

/** One effect as the client draws it (undefined fields drop out of the JSON). The moth's nav path stays on the server. */
function effectOf(e: Effect) {
  return {
    id: e.id, kind: e.kind, team: e.team, owner: e.owner, x: r2(e.pos.x), y: r2(e.pos.y), z: r2(e.pos.z), radius: e.radius,
    start: r2(e.start), until: r2(e.until), amount: e.amount, box: e.box, hp: o2(e.hp), popAt: o2(e.popAt), armAt: o2(e.armAt),
    thrown: o2(e.thrown), from: v2(e.from), arc: e.arc, via: v2(e.via), bounce: e.bounce, to: v2(e.to), yaw: o2(e.yaw), target: e.target, done: e.done,
  };
}

/** What every client sees on every player: the cast (windup telegraph), the special and the statuses. */
function castOf(p: Player, now: number) {
  const c = p.cast, s = p.special, b = p.buffs;
  return {
    cast: c ? { key: c.key, kind: c.kind, start: r2(c.start), release: r2(c.release), end: r2(c.end), target: c.target } : null,
    special: s ? { kind: s.kind, until: r2(s.until), left: s.left } : null,
    status: {
      exposed: b.exposed > now, concussed: b.concussed > now, tethered: b.tethered > now, detained: b.detained > now, mired: b.mired > now,
      pulled: b.pulled > now, haste: b.haste > now, furnace: b.furnace > now, dash: b.dash > now, healing: b.healUntil > now, shield: Math.ceil(b.overshield),
    },
  };
}

export function snapshot(m: Match, viewer?: string) {
  const team = m.players.find((p) => p.id === viewer)?.team; // pings and sightings only reach that team
  const mine = (t: number) => team === undefined || t === team;
  return {
    v: PROTOCOL, mode: m.mode,
    time: r2(m.time), clock: r2(m.clock), round: m.round, phase: m.phase, phaseT: r2(m.phaseT), score: m.score,
    charge: { state: m.charge.state, carrier: m.charge.carrier, site: m.charge.site, saved: m.charge.saved, defuser: m.charge.defuser, x: r2(m.charge.pos.x), y: r2(m.charge.pos.y), z: r2(m.charge.pos.z) },
    effects: m.effects.map(effectOf),
    drops: m.drops.map((d) => ({ id: d.id, weapon: d.weapon, x: r2(d.pos.x), y: r2(d.pos.y), z: r2(d.pos.z) })),
    orbs: m.orbs.filter((o) => !o.taken).map((o) => ({ id: o.id, x: r2(o.pos.x), z: r2(o.pos.z) })),
    pings: m.pings.filter((g) => mine(g.team)).map((g) => ({ id: g.id, owner: g.owner, kind: g.kind, x: r2(g.pos.x), y: r2(g.pos.y), z: r2(g.pos.z), until: r2(g.until) })),
    players: m.players.map((p) => {
      const base = {
        id: p.id, name: p.name, team: p.team, hero: p.hero, bot: p.bot, alive: p.alive, crouching: p.crouching, slot: p.slot, primary: p.primary, sidearm: p.sidearm,
        x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z), vx: r2(p.vel.x), vz: r2(p.vel.z), yaw: r3(p.yaw), pitch: r3(p.pitch),
        hp: Math.ceil(p.hp), acting: p.acting, revealed: p.buffs.revealed > m.time, k: p.kills, d: p.deaths, a: p.assists,
        spotted: !mine(p.team) && p.spotted > m.time, ads: p.ads, ...castOf(p, m.time),
        // the scoreboard and MVPs (damage, ult), others' reload animation and sounds, the defuse checkpoint chime, and
        // their jumps (the jump clip; no footsteps in the air)
        dmg: Math.round(p.damage), ult: p.ult, rl: p.reloadUntil > m.time ? r2(p.reloadUntil) : 0, df: r2(p.defuse), air: !p.onGround,
      };
      if (p.id !== viewer) return base;
      // the viewer's own details: ammo, money, abilities, effects on them
      return { ...base, armor: Math.ceil(p.armor), funds: p.funds, ammo: p.ammo, charges: p.charges, ult: p.ult, recoilP: r3(p.recoilP), recoilY: r3(p.recoilY), blind: r2(p.buffs.blind), plant: r2(p.plant), defuse: r2(p.defuse), orbT: r2(p.orbT), report: p.report, killedBy: p.killedBy };
    }),
    events: visibleEvents(m, m.events, viewer),
    result: m.result,
    // the viewer's own player as the rules hold it (net.ts Predictor resets to this and replays)
    me: viewer && m.players.some((p) => p.id === viewer) ? predState(m.players.find((p) => p.id === viewer)!) : null,
  };
}
export type Snapshot = ReturnType<typeof snapshot>;

/** The events a viewer may see: team talk (pings, calls, gun requests and gifts) only reaches the sender's team. */
export function visibleEvents(m: Match, events: GameEvent[], viewer?: string): GameEvent[] {
  const team = m.players.find((p) => p.id === viewer)?.team;
  if (team === undefined) return events;
  const teamOf = (id: string) => m.players.find((p) => p.id === id)?.team;
  return events.filter((e) =>
    e.t === "ping" || e.t === "call" ? e.team === team
    : e.t === "request" || e.t === "gift" || e.t === "nogift" ? teamOf(e.id) === team
    : true);
}
