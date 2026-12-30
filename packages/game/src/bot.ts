// Bots produce the same InputCommand a human does, so they can't do anything a player couldn't.
import { ECONOMY, MOVE, TIMINGS, WEAPONS, heroById, type AbilityKey, type AbilityKind, type Team } from "./data";
import { CELL, cellAt, clearLine, findPath, nearestBox, rayBox, siteAt, walkable, type Box, type Vec } from "./map";
import {
  CALLS, MODES, aimedAlly, buy, buyFor, canTakeCharge, castPoint, chestOf, dirFrom, foes, freeMode, currentWeapon, eyeOf, headOf, idleInput, los, reviveBody,
  rivetAnchors, shiftTarget, sideOf, solids, type InputCommand, type Match, type Player,
} from "./match";

export type Difficulty = "easy" | "normal" | "hard";

// err: the aim error (rad) when it reacts, shrinking from then on. Before, it shrank from first sight, so the longer
// delays ate it: 0.09 / 0.05 / 0.025 came out as ≈ 0.025 / 0.024 / 0.016 at the first shot (easy aimed like normal).
// These keep normal and hard where they played and give easy the ~1.8× of normal the old table meant.
const SKILL: Record<Difficulty, { react: number; err: number; turn: number; head: number; cone: number; recoil: number; useAbility: number; stop: boolean }> = {
  easy: { react: 0.65, err: 0.045, turn: 4, head: 0.15, cone: 0.07, recoil: 0.4, useAbility: 0.15, stop: false },
  normal: { react: 0.38, err: 0.025, turn: 7, head: 0.35, cone: 0.04, recoil: 0.75, useAbility: 0.35, stop: true },
  hard: { react: 0.22, err: 0.015, turn: 11, head: 0.6, cone: 0.025, recoil: 0.95, useAbility: 0.55, stop: true },
};

interface Brain {
  path: Vec[]; shut?: boolean; wait?: number; stuck: number; goal: Vec | null; repathAt: number;
  lastPos: Vec; stuckCheck: number;
  target: string | null; reactAt: number; aimHead: boolean; errY: number; errP: number;
  lastSeen: { pos: Vec; t: number } | null;
  yaw: number; pitch: number; tap: boolean; tapAt: number;
  spot: Vec | null; spotRound: number; boughtRound: number; strafe: number;
  /** Post-plant: this round's hold cell (attackers) and the cell to run to from the blast. */
  hold: Vec | null; holdRound: number; escape: Vec | null; escapeRound: number;
  /** An ability queued by a rule: aim on this tick, press the key on the next, then hold the aim (and the strafe for
   *  Glint / the direction for Tailwind) until the cast releases. */
  cast: { key: AbilityKey; yaw: number; pitch: number; mx: number; mz: number; armed: boolean; pressed: boolean } | null;
  ruleAt: number; // next time the ability rules are looked at
  once: Record<string, number>; // per-round rule flags (round number when used)
  hop: { to: Vec; until: number } | null; // Updraft: keep moving onto the high cover
  call: number | null; // comm-wheel call to send with the next input
  hits: Record<string, number>; // per enemy: bullets taken from them this round (p.report) already reacted to
}

/** A team's buy for the round: pistol and force spend everything (the old behaviour); save keeps money for next round. */
export type BuyPlan = "pistol" | "force" | "save" | "full";
// Saving is announced with this call; CALLS lives in match.ts (rules), so fall back to the closest one until it's added.
const SAVE_CALL = (CALLS as readonly string[]).indexOf("Saving this round") >= 0 ? (CALLS as readonly string[]).indexOf("Saving this round") : 2;

const angleTo = (from: Vec, to: Vec) => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turn = (cur: number, want: number, max: number) => cur + Math.max(-max, Math.min(max, wrap(want - cur)));
const d2 = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
const center = (r: { x0: number; z0: number; x1: number; z1: number }): Vec => ({ x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 });
/**
 * Yaw/pitch that lands an ability with this range at `at`: aimPoint() is where the aim ray meets the floor (or 0.4 m
 * short of a box, or the range), so look straight at the spot; with a box in the way, a pitch up whose full-range
 * ray ends right above it (over a wall). Runs on a cast tick only.
 */
const lob = (m: Match, eye: Vec, at: Vec, range: number) => {
  const dx = at.x - eye.x, dz = at.z - eye.z, far = range - 0.4, d = Math.hypot(dx, dz), yaw = Math.atan2(-dx, -dz);
  if (range <= 0 || d >= far) return { yaw, pitch: 0 };
  const boxes = solids(m), down = Math.atan2(at.y - eye.y, d), len = Math.hypot(d, at.y - eye.y);
  if (nearestBox(eye, dirFrom(yaw, down), boxes, len).t >= len - 0.05) return { yaw, pitch: down };
  const up = Math.min(1.45, Math.acos(d / far));
  if (nearestBox(eye, dirFrom(yaw, up), boxes, range).t >= range) return { yaw, pitch: up };
  return null; // a wall in the way both ways: it would land at the bot's feet, so wait for a clear throw
};
/** A living teammate near the line of fire before maxT (2D distance to the target): their body box, padded for
 *  spread, recoil and a step of movement (more the farther they are). */
const mateBox: Box = { min: [0, 0, 0], max: [0, 0, 0], kind: "ability" };
function mateInLine(m: Match, p: Player, o: Vec, d: Vec, maxT: number, range = maxT): boolean {
  // a miss flies on past the target to the first wall: a mate standing behind the target is in the line too
  const reach = Math.max(maxT + 1, Math.min(range, nearestBox(o, d, m.map.boxes, range).t));
  for (const q of m.players) {
    if (q === p || !q.alive || foes(m, p, q)) continue;
    const dist = d2(p.pos, q.pos);
    if (dist > reach + 1) continue;
    const pad = 0.35 + 0.1 * dist, h = q.crouching ? MOVE.crouchHeight : MOVE.height;
    // where they are, and where they'll be by the end of a burst (a burst can't be stopped once it starts)
    for (const k of [0, LOOKAHEAD]) {
      const x = q.pos.x + q.vel.x * k, z = q.pos.z + q.vel.z * k;
      mateBox.min[0] = x - pad; mateBox.min[1] = q.pos.y - pad; mateBox.min[2] = z - pad;
      mateBox.max[0] = x + pad; mateBox.max[1] = q.pos.y + h + pad; mateBox.max[2] = z + pad;
      if (rayBox(o, d, mateBox) < reach) return true;
    }
  }
  return false;
}
const LOOKAHEAD = 0.35; // s: a 3-round burst plus a step

const COVER = new Set(["o", "m", "O", "#"]);
/** v, or the middle of the nearest floor cell when v is inside cover or a wall: a jittered hold spot could land in a
 *  crate, and a bot with its goal in a box walked into the box face for the rest of the round. */
function onFloor(m: Match, v: Vec): Vec {
  const r0 = Math.floor(v.z / CELL), c0 = Math.floor(v.x / CELL);
  if (walkable(m.map, r0, c0)) return v;
  let best = v, bd = Infinity;
  for (let r = r0 - 3; r <= r0 + 3; r++) for (let c = c0 - 3; c <= c0 + 3; c++) {
    const x = (c + 0.5) * CELL, z = (r + 0.5) * CELL, d = Math.hypot(x - v.x, z - v.z);
    if (d < bd && walkable(m.map, r, c)) { bd = d; best = { x, y: 0, z }; }
  }
  return best;
}
const MOTH_REACH = 6, TURRET_REACH = 5; // how far Moth and Sentry are placed (match.ts castPoint)
/** An enemy this bot's team knows about: seen by a teammate (spotted) or revealed. */
const known = (m: Match, q: Player) => q.spotted > m.time || q.buffs.revealed > m.time;
/** The middle of a high-cover cell right next to the bot (Updraft lands on it), or null. */
function ledgeNear(m: Match, p: Player): Vec | null {
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const x = (Math.floor(p.pos.x / CELL) + dc + 0.5) * CELL, z = (Math.floor(p.pos.z / CELL) + dr + 0.5) * CELL;
    if (cellAt(m.map, x, z) === "O" && Math.hypot(x - p.pos.x, z - p.pos.z) < 2.3) return { x, y: 2.5, z };
  }
  return null;
}

export class BotController {
  private brains = new Map<string, Brain>();
  private round = 0;
  private plan: Record<Team, "A" | "B"> = { 0: "A", 1: "B" };
  private hold = 0;
  private downSince = 0; // when the Charge was last in someone's hands
  private fetcher: string | null = null;
  /** This round's buy per team (read by tests and the HUD). */
  plans: Record<Team, BuyPlan> = { 0: "pistol", 1: "pistol" };
  private saveCalled = -1;
  /** seed: pass the match seed so plans differ between matches; the default keeps tests deterministic. */
  constructor(public difficulty: Difficulty = "normal", private seed = 12345) {}

  private rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }

  private brain(p: Player): Brain {
    let b = this.brains.get(p.id);
    if (!b) {
      b = { stuck: 0, path: [], goal: null, repathAt: 0, lastPos: { ...p.pos }, stuckCheck: 0, target: null, reactAt: 0, aimHead: false, errY: 0, errP: 0,
        lastSeen: null, yaw: p.yaw, pitch: 0, tap: false, tapAt: 0, spot: null, spotRound: 0, boughtRound: 0, strafe: 1,
        hold: null, holdRound: 0, escape: null, escapeRound: 0, cast: null, ruleAt: 0, once: {}, hop: null, call: null, hits: {} };
      this.brains.set(p.id, b);
    }
    return b;
  }

  /** One InputCommand per bot for this tick. */
  think(m: Match, dt: number): Record<string, InputCommand> {
    if (m.round !== this.round) this.newRound(m);
    const out: Record<string, InputCommand> = {};
    for (const p of m.players) if (p.bot) out[p.id] = this.thinkOne(m, p, dt);
    if (m.phase === "buy") this.answerRequests(m);
    return out;
  }

  private newRound(m: Match) {
    this.round = m.round;
    const sites = ["A", "B"] as const;
    this.plan = { 0: sites[Math.floor(this.rnd() * 2)]!, 1: sites[Math.floor(this.rnd() * 2)]! };
    this.hold = Math.floor(this.rnd() * 3);
    // Decided at the start of the buy phase, before anyone spends: the team average is what the round started with.
    for (const team of [0, 1] as const) this.plans[team] = this.teamPlan(m, team);
    for (const p of m.players) {
      if (!p.bot) continue;
      const b = this.brain(p);
      b.path = []; b.goal = null; b.target = null; b.lastSeen = null; b.yaw = p.yaw; b.pitch = 0;
      b.cast = null; b.hop = null; b.call = null; b.hits = {}; // p.report starts over each round
      this.assignSpot(m, p, b);
    }
  }

  /** This round's hold or attack spot. Also runs mid-round for a seat that just turned into a bot (online disconnect). */
  private assignSpot(m: Match, p: Player, b: Brain) {
    const holds: Vec[] = [center(m.map.sites.A), center(m.map.sites.B), { x: m.map.size.x / 2, y: 0, z: m.map.size.z * 0.35 }];
    const jitter = () => (this.rnd() - 0.5) * 6;
    b.spotRound = m.round;
    if (sideOf(m, p.team) === "def") { const h = holds[this.hold++ % 3]!; b.spot = onFloor(m, { x: h.x + jitter(), y: 0, z: h.z + jitter() }); }
    else { const s = center(m.map.sites[this.plan[p.team]]); b.spot = onFloor(m, { x: s.x + jitter(), y: 0, z: s.z + jitter() }); }
  }

  private teamPlan(m: Match, team: Team): BuyPlan {
    const mode = MODES[m.mode];
    if (m.round === 1 || m.round === mode.swapAfter + 1) return "pistol";
    const streak = m.lossStreak[team];
    if (m.score[(1 - team) as Team] === mode.winRounds - 1 || streak >= 2) return "force";
    let sum = 0, n = 0;
    for (const q of m.players) if (q.team === team) { sum += q.funds; n++; }
    const avg = n ? sum / n : 0;
    return avg < 3300 && avg + ECONOMY.loss[Math.min(streak, 2)]! >= 3900 ? "save" : "full";
  }

  private shop(m: Match, p: Player) {
    const b = this.brain(p);
    if (m.phase !== "buy" || b.boughtRound === m.round || m.phaseTotal - m.phaseT < 3) return; // wait 3 s: teammates may ask for a gun first
    b.boughtRound = m.round;
    const plan = this.plans[p.team];
    if (plan === "save") { // a sidearm at most, light armor if there's plenty, one C: next round is a full buy
      if (this.saveCalled !== m.round * 2 + p.team && m.players.some((q) => !q.bot && q.team === p.team)) { this.saveCalled = m.round * 2 + p.team; b.call = SAVE_CALL; }
      if (p.sidearm === "pip" && p.funds >= 2600) buy(m, p.id, "needle");
      if (p.funds >= 2000) buy(m, p.id, "light");
      if (p.charges.C === 0) buy(m, p.id, "C");
      return;
    }
    const keep = plan === "full" ? 300 : 0; // a full buy keeps a little for next round; pistol and force go all in
    if (!p.primary) { // a kept primary is never re-bought
      const f = p.funds - keep;
      const pick = f >= 5600 && this.rnd() < 0.15 ? "longbow" : f >= 4000 ? (this.rnd() < 0.5 ? "lancer" : "halberd") : f >= 2900 ? "lancer" : f >= 2500 ? "ranger" : f >= 1900 ? "wasp" : f >= 1300 ? "hornet" : null;
      if (pick) buy(m, p.id, pick);
      else if (f >= 600 && this.rnd() < 0.5) buy(m, p.id, "needle");
    }
    if (p.funds - keep >= 1000 + 400) buy(m, p.id, "heavy"); else if (p.funds - keep >= 400) buy(m, p.id, "light");
    for (const k of ["Q", "C", "C"] as const) if (p.funds - keep >= (heroById(p.hero).abilities[k].price ?? 0) + 200) buy(m, p.id, k);
  }

  private thinkOne(m: Match, p: Player, dt: number): InputCommand {
    const b = this.brain(p);
    const skill = SKILL[this.difficulty];
    if (!p.alive) return idleInput(p.yaw, p.pitch, p.slot);
    if (b.spotRound !== m.round) this.assignSpot(m, p, b);
    this.shop(m, p);
    const dm = freeMode(m) && m.mode !== "practice"; // deathmatch, alone or in teams
    const hunt = dm || (m.mode === "elim" && m.phase === "combat" && TIMINGS.combat - m.phaseT > 15); // last team standing: to a spot first, then go and find them
    if (dm && !p.primary) buy(m, p.id, this.rnd() < 0.5 ? "lancer" : "halberd"); // free, any time
    // Buy phase: stand still behind the barrier. Perception here locked on through the glass and fired at the drop;
    // pathing here pinned bots on the barrier, hopping every second.
    if (m.phase === "buy") {
      const idle = idleInput(b.yaw, b.pitch, p.primary ? "primary" : "sidearm");
      if (b.call !== null) { idle.call = b.call; b.call = null; }
      return idle;
    }
    const now = m.time;
    const X = heroById(p.hero).abilities.X;
    const inp = idleInput(b.yaw, b.pitch, p.primary ? "primary" : "sidearm");
    const side = sideOf(m, p.team);
    const eye = eyeOf(p);

    // perception
    let target: Player | null = null, best = Infinity;
    if (p.buffs.blind <= now) {
      for (const q of m.players) {
        if (!q.alive || !foes(m, p, q)) continue;
        const dist = d2(p.pos, q.pos);
        if (dist > 70) continue;
        const a = angleTo(eye, chestOf(q));
        const inView = Math.abs(wrap(a.yaw - b.yaw)) < 1.25 || dist < 4;
        if ((inView || q.buffs.revealed > now) && los(m, eye, chestOf(q), undefined, q.buffs.furnace > now)) { // Furnace glows through smoke
          if (dist < best) { best = dist; target = q; }
        } else if (q.buffs.revealed > now) b.lastSeen = { pos: { ...q.pos }, t: now };
      }
    }
    const fresh = !!target && target.id !== b.target && (!b.lastSeen || now - b.lastSeen.t > 3); // a new fight
    if (target && target.id !== b.target) {
      b.reactAt = now + skill.react * (0.8 + this.rnd() * 0.4);
      b.aimHead = this.rnd() < skill.head;
      b.errY = (this.rnd() - 0.5) * 2 * skill.err; b.errP = (this.rnd() - 0.5) * 2 * skill.err;
    }
    b.target = target?.id ?? null;
    if (target) b.lastSeen = { pos: { ...target.pos }, t: now };
    // Shot by someone it can't see (from behind, through smoke): look where the shots came from, at its own turn rate
    // (the lastSeen turn below), and react as to any new fight once they're in view. It never just took the bullets.
    for (const id in p.report) {
      const n = p.report[id]!.hitsTaken;
      if (n <= (b.hits[id] ?? 0)) continue;
      b.hits[id] = n;
      const q = m.players.find((o) => o.id === id);
      if (!target && q?.alive) b.lastSeen = { pos: { ...q.pos }, t: now };
    }

    const c = m.charge;
    let goal: Vec | null = b.spot;
    let use = false, defusing = false;
    if (side === "atk") {
      if (c.state !== "dropped") { this.fetcher = null; this.downSince = now; }
      if (c.state === "dropped") {
        // One bot fetches until it dies; re-picking the nearest every tick lets two bots swap forever round a wall.
        if (!m.players.some((q) => q.id === this.fetcher && q.alive && q.team === p.team)) this.fetcher = this.nearestOf(m, p.team, c.pos);
        // a person beside it comes first for 5 s: it may have been put down for them
        if (this.fetcher === p.id && !(now - this.downSince < 5 && m.players.some((q) => !q.bot && q.alive && q.team === p.team && d2(q.pos, c.pos) < 10))) {
          goal = c.pos;
          if (canTakeCharge(m, p)) use = !p.prevUse; // a press, not a hold
        }
      } else if (c.state === "carried" && c.carrier === p.id) { goal = b.spot; if (siteAt(m.map, p.pos.x, p.pos.z) && !target && m.phase === "combat") use = true; }
      else if (c.state === "planted") goal = this.holdCell(m, p, b);
    } else {
      if (c.state === "planted") {
        // Defuse only when it can finish: what's left after the checkpoint, plus the walk, before the blast.
        const dist = d2(p.pos, c.pos), left = TIMINGS.defuse - Math.max(p.defuse, c.saved);
        defusing = left + (dist < 1.2 ? 0 : dist / MOVE.run) <= m.phaseT - 0.2;
        if (defusing) { goal = c.pos; if (dist < 1.2 && !target) use = true; }
        else goal = this.escapeCell(m, p, b);
      } else if (b.lastSeen && now - b.lastSeen.t < 5 && d2(p.pos, b.lastSeen.pos) < 25 && this.difficulty !== "easy") goal = b.lastSeen.pos;
    }
    // The last 4 s: everyone near the Charge runs clear of the blast, unless they're about to defuse it.
    if (m.phase === "planted" && c.state === "planted" && m.phaseT < 4 && !defusing && d2(p.pos, c.pos) < 9) { goal = this.escapeCell(m, p, b); use = false; }
    // Cells: nobody to shoot, ult not full, a free Cell close by: detour and hold F on it
    if (m.phase === "combat" && !target && !use && goal !== c.pos && c.carrier !== p.id && p.ult < (X.cost ?? 6)) {
      for (const o of m.orbs) {
        if (o.taken || d2(p.pos, o.pos) > 12) continue;
        goal = o.pos;
        if (d2(p.pos, o.pos) < 1.2 && Math.abs(p.pos.y - o.pos.y) < 1) use = true;
        break;
      }
    }
    // Second Spring: walk to a fallen teammate's body when no enemy is known close by
    const body = X.kind === "revive" && p.ult >= (X.cost ?? 7) && !p.reviveUsed && !use && m.phase !== "end" ? this.nearBody(m, p) : null;
    if (body) goal = body.pos;
    if (b.hop && now < b.hop.until) goal = b.hop.to; else b.hop = null;
    // deathmatch: hunt the nearest enemy
    if (hunt && !target) {
      let near = Infinity;
      for (const q of m.players) if (q.alive && foes(m, p, q) && d2(p.pos, q.pos) < near) { near = d2(p.pos, q.pos); goal = q.pos; }
    }
    // no primary and nobody to shoot: grab a gun off the floor nearby (walking over it picks it up)
    if (!p.primary && !target && !use && goal !== c.pos) {
      const gun = m.drops.find((d) => WEAPONS[d.weapon]?.slot === "primary" && d.by !== p.id && d2(p.pos, d.pos) < 15);
      if (gun) goal = gun.pos;
    }

    // aim and shoot
    const w = currentWeapon(p);
    if (target) {
      const aimAt = b.aimHead ? headOf(target) : chestOf(target);
      const a = angleTo(eye, aimAt);
      // The aim error shrinks once it has reacted, not from first sight (see SKILL.err)
      if (now >= b.reactAt) { b.errY *= Math.exp(-2.5 * dt); b.errP *= Math.exp(-2.5 * dt); }
      const wantY = a.yaw + b.errY - p.recoilY * skill.recoil;
      const wantP = a.pitch + b.errP - p.recoilP * skill.recoil;
      b.yaw = turn(b.yaw, wantY, skill.turn * dt);
      b.pitch = turn(b.pitch, wantP, skill.turn * dt);
      const off = Math.hypot(wrap(wantY - b.yaw), wantP - b.pitch);
      // snipers scope in on a target; other guns aim down sights for long shots
      if (w && (w.scoped || best > 15)) inp.ads = 1;
      if (now >= b.reactAt && off < skill.cone + 0.4 / Math.max(4, best)) {
        if (now >= b.tapAt) { b.tap = !b.tap; b.tapAt = now + 0.05; } // semi-auto press/release at 10 Hz, whatever the think rate
        inp.fire = w?.auto ? true : b.tap;
      }
      if (best < 3 && !w) inp.fire = true;
      if (inp.fire && w && mateInLine(m, p, eye, dirFrom(b.yaw, b.pitch), best, w.range)) inp.fire = false; // never shoot through a teammate
    } else if (b.lastSeen && now - b.lastSeen.t < 3) {
      const a = angleTo(eye, { ...b.lastSeen.pos, y: eye.y });
      b.yaw = turn(b.yaw, a.yaw, skill.turn * 0.6 * dt);
      b.pitch = turn(b.pitch, 0, skill.turn * dt);
    }
    if (w && p.ammo[w.id] && p.ammo[w.id]!.mag === 0) inp.reload = true;
    if (w && !target && p.ammo[w.id] && p.ammo[w.id]!.mag < w.mag * 0.4) inp.reload = true;

    // move
    let moveDir: Vec | null = null;
    if (goal && !use) {
      if (!b.goal || d2(b.goal, goal) > 1.5 || now >= b.repathAt) {
        b.goal = { ...goal }; b.path = findPath(m.map, p.pos, goal, m.effects.flatMap((e) => (e.box ? [e.box] : []))); b.repathAt = now + 2.5;
        b.shut = b.path[0] === goal; // findPath hands the goal itself back when there is no way
      }
      while (b.path.length && d2(p.pos, b.path[0]!) < 0.7) b.path.shift();
      const next = b.path[0] ?? goal; // findPath gives [] for a goal in the bot's own cell
      if (next && d2(p.pos, goal) > 1.2) {
        const dx = next.x - p.pos.x, dz = next.z - p.pos.z, len = Math.hypot(dx, dz) || 1;
        moveDir = { x: dx / len, y: 0, z: dz / len };
        if (now < (b.wait ?? 0)) moveDir = null;
        // Bodies block (separateBodies): two bots walking into each other head-on pushed forever. Step right round a
        // teammate (or the human) just ahead and coming this way; it steps to its own right, so they pass. One standing
        // still just gets nudged along, as before (stepping right there can walk into cover beside it).
        if (moveDir) for (const q of m.players) {
          if (q === p || !q.alive || foes(m, p, q) || Math.abs(q.pos.y - p.pos.y) > 1.5) continue;
          const ox = q.pos.x - p.pos.x, oz = q.pos.z - p.pos.z, od = Math.hypot(ox, oz);
          if (od > 1.3 || od < 1e-6 || (ox * moveDir.x + oz * moveDir.z) / od < 0.5 || (q.vel.x * ox + q.vel.z * oz) / od > -1) continue;
          const sx = moveDir.x - moveDir.z, sz = moveDir.z + moveDir.x, sl = Math.hypot(sx, sz); // 45° to the right
          moveDir = { x: sx / sl, y: 0, z: sz / sl };
          break;
        }
        if (moveDir && !target && !(b.lastSeen && now - b.lastSeen.t < 3)) {
          const a = Math.atan2(-moveDir.x, -moveDir.z);
          b.yaw = turn(b.yaw, a, skill.turn * 0.8 * dt);
          b.pitch = turn(b.pitch, 0, skill.turn * dt);
        }
      } else if (!target && side === "atk" && c.state === "planted") {
        b.yaw = turn(b.yaw, angleTo(p.pos, c.pos).yaw, skill.turn * 0.3 * dt); // holding: watch the Charge
      } else if (!target && side === "def") {
        // holding: watch the way attackers come from
        const look = m.map.spawns.atk[0]!;
        b.yaw = turn(b.yaw, angleTo(p.pos, look).yaw, skill.turn * 0.3 * dt);
      }
    }
    if (target && skill.stop) {
      moveDir = null;
      if (this.difficulty === "hard") { if (this.rnd() < dt * 1.5) b.strafe = -b.strafe; inp.mx = b.strafe * 0.6; inp.walk = true; }
    }
    if (moveDir) {
      // world direction → view-relative strafe/forward
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
      inp.mz = moveDir.x * fx + moveDir.z * fz;
      inp.mx = moveDir.x * rx + moveDir.z * rz;
      if (target) inp.walk = true;
    }

    // unstick
    if (now >= b.stuckCheck) {
      if (moveDir && d2(p.pos, b.lastPos) < 0.3) {
        inp.jump = true; b.repathAt = 0;
        // no way round a Forge Wall that closes the street: stand back for a while instead of running into it
        if (++b.stuck > 1 && b.shut && m.effects.some((e) => e.box && rayBox({ ...p.pos, y: p.pos.y + 0.2 }, moveDir!, e.box) < 1)) b.wait = now + 2.5;
      } else b.stuck = 0;
      b.lastPos = { ...p.pos }; b.stuckCheck = now + 1;
    }

    inp.use = use;
    if (use) { inp.mx = 0; inp.mz = 0; }
    if (p.special?.kind === "lance" && !target) this.lanceAim(m, p, b, inp, eye, dt);
    if (!b.cast && !p.cast && now >= b.ruleAt && (m.phase === "combat" || m.phase === "planted") && m.mode !== "deathmatch") {
      b.ruleAt = now + 0.25;
      this.abilityRules(m, p, b, target, fresh, use, body);
    }
    if (b.cast) { // aim on this tick, press on the next, hold the aim until the cast releases
      const q = b.cast;
      b.yaw = q.yaw; b.pitch = q.pitch;
      if (q.mx || q.mz) { inp.mx = q.mx; inp.mz = q.mz; inp.walk = false; }
      if (!q.armed) q.armed = true;
      else if (!q.pressed) { inp.ability = q.key; q.pressed = true; }
      else if (!p.cast || p.cast.released) b.cast = null; // released (or the press didn't take): done
    }
    if (p.cast && !p.cast.released) { inp.fire = false; if (heroById(p.hero).abilities[p.cast.key].cast.root) { inp.mx = 0; inp.mz = 0; } }
    inp.yaw = b.yaw; inp.pitch = b.pitch;
    return inp;
  }

  /** Attackers after the plant: a cell 9-15 m from the Charge, next to cover, that sees it at eye height; nearest our spawn. Once per round. */
  private holdCell(m: Match, p: Player, b: Brain): Vec {
    if (b.holdRound === m.round && b.hold) return b.hold;
    b.holdRound = m.round; b.hold = null;
    const c = m.charge.pos, map = m.map, home = map.spawns[sideOf(m, p.team)][0]!;
    const boxes = solids(m), charge = { x: c.x, y: c.y + 0.3, z: c.z }, eye = { x: 0, y: MOVE.eye, z: 0 }, dir = { x: 0, y: 0, z: 0 };
    let best = Infinity;
    for (let r = 0; r < map.h; r++) for (let col = 0; col < map.w; col++) {
      if (!walkable(map, r, col)) continue;
      const x = (col + 0.5) * CELL, z = (r + 0.5) * CELL, dc = Math.hypot(x - c.x, z - c.z);
      if (dc < 9 || dc > 15) continue;
      if (!COVER.has(map.rows[r - 1]?.[col] ?? "#") && !COVER.has(map.rows[r + 1]?.[col] ?? "#") && !COVER.has(map.rows[r]![col - 1] ?? "#") && !COVER.has(map.rows[r]![col + 1] ?? "#")) continue;
      let score = Math.hypot(x - home.x, z - home.z);
      for (const q of m.players) { // spread out: not on a teammate's hold
        const o = q !== p && q.bot ? this.brains.get(q.id) : undefined;
        if (o?.hold && o.holdRound === m.round && Math.hypot(o.hold.x - x, o.hold.z - z) < 4) score += 30;
      }
      if (score >= best) continue;
      eye.x = x; eye.z = z;
      const len = Math.hypot(charge.x - x, charge.y - eye.y, charge.z - z);
      dir.x = (charge.x - x) / len; dir.y = (charge.y - eye.y) / len; dir.z = (charge.z - z) / len;
      if (nearestBox(eye, dir, boxes, len).t < len) continue;
      best = score; b.hold = { x, y: 0, z };
    }
    // No such cell: a few metres off the Charge, cached too (no object per tick)
    return (b.hold ??= onFloor(m, { x: c.x + (b.spot!.x % 5) - 2.5, y: 0, z: c.z + (b.spot!.z % 5) - 2.5 }));
  }

  /** The nearest open cell 11 m or more from the Charge, preferably in a straight walkable line. Once per round. */
  private escapeCell(m: Match, p: Player, b: Brain): Vec {
    if (b.escapeRound === m.round && b.escape) return b.escape;
    b.escapeRound = m.round;
    const c = m.charge.pos, map = m.map, at = { x: 0, y: 0, z: 0 };
    let best = Infinity, out: Vec = b.spot ?? p.pos;
    for (let r = 0; r < map.h; r++) for (let col = 0; col < map.w; col++) {
      if (!walkable(map, r, col)) continue;
      at.x = (col + 0.5) * CELL; at.z = (r + 0.5) * CELL;
      const raw = Math.hypot(at.x - p.pos.x, at.z - p.pos.z);
      if (raw >= best || raw > 25 || Math.hypot(at.x - c.x, at.z - c.z) < 11) continue;
      const d = clearLine(map, p.pos, at) ? raw : raw * 2.5;
      if (d < best) { best = d; out = { x: at.x, y: 0, z: at.z }; }
    }
    return (b.escape = out);
  }

  /** A second after someone asks for a gun, the richest bot teammate who can afford it buys it for them. */
  private answerRequests(m: Match) {
    for (const p of m.players) {
      const r = p.request;
      if (!r || m.time - r.at < 1) continue;
      const price = WEAPONS[r.weapon]?.price ?? Infinity;
      const giver = m.players.filter((q) => q.bot && q.alive && q.team === p.team && q !== p && q.funds >= price).sort((a, b) => b.funds - a.funds)[0];
      if (giver) buyFor(m, giver.id, p.id, r.weapon);
      else { p.request = null; m.events.push({ t: "nogift", id: p.id, weapon: r.weapon }); } // nobody can afford it
    }
  }

  /** Second Spring: the nearest teammate's body within 15 m, when no enemy is known within 15 m of it. */
  private nearBody(m: Match, p: Player): Player | null {
    let best: Player | null = null, bd = 15;
    for (const q of m.players) {
      if (q.alive || q === p || q.team !== p.team || q.dummy) continue;
      const d = d2(p.pos, q.pos);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) for (const q of m.players) if (q.alive && foes(m, p, q) && known(m, q) && d2(q.pos, best.pos) < 15) return null;
    return best;
  }

  /** Solar Lance with nobody in sight: beam the last-known enemy positions (it goes through walls). */
  private lanceAim(m: Match, p: Player, b: Brain, inp: InputCommand, eye: Vec, dt: number) {
    const now = m.time;
    let at: Vec | null = null, bd = 60;
    for (const q of m.players) if (q.alive && foes(m, p, q) && known(m, q) && d2(p.pos, q.pos) < bd) { bd = d2(p.pos, q.pos); at = chestOf(q); }
    if (!at && b.lastSeen && now - b.lastSeen.t < 6) at = { x: b.lastSeen.pos.x, y: b.lastSeen.pos.y + 1.2, z: b.lastSeen.pos.z };
    if (!at) return;
    const a = angleTo(eye, at), turnRate = SKILL[this.difficulty].turn * dt;
    b.yaw = turn(b.yaw, a.yaw, turnRate); b.pitch = turn(b.pitch, a.pitch, turnRate);
    if (Math.hypot(wrap(a.yaw - b.yaw), a.pitch - b.pitch) < 0.04) inp.fire = true;
  }

  private queue(b: Brain, key: AbilityKey, yaw: number, pitch: number, mx = 0, mz = 0): true {
    b.cast = { key, yaw, pitch, mx, mz, armed: false, pressed: false };
    return true;
  }

  /** Yaw/pitch that makes this kind land within tol of `at` (checked with the sim's own castPoint), or null. */
  private aimFor(m: Match, p: Player, kind: AbilityKind, range: number, at: Vec, tol: number): { yaw: number; pitch: number } | null {
    const eye = eyeOf(p), boxes = solids(m), flat = d2(eye, at);
    const reach = kind === "moth" ? MOTH_REACH : kind === "turret" ? TURRET_REACH : range;
    let a: { yaw: number; pitch: number } | null;
    if (kind === "reveal") a = angleTo(eye, at);
    else if (kind === "concuss") a = { yaw: Math.atan2(-(at.x - eye.x), -(at.z - eye.z)), pitch: -Math.acos(Math.min(1, flat / reach)) };
    else a = lob(m, eye, at, reach);
    if (!a) return null;
    const pt = castPoint(m, { ...p, yaw: a.yaw, pitch: a.pitch }, kind, range, boxes, 0).pos;
    return d2(pt, at) <= tol ? a : null;
  }

  /** One rule per ability (docs/abilities.md "Bot:" lines). Queues at most one cast; checks what the sim would refuse. */
  private abilityRules(m: Match, p: Player, b: Brain, target: Player | null, fresh: boolean, use: boolean, body: Player | null) {
    const now = m.time;
    if (p.acting || use || p.buffs.detained > now || p.buffs.dash > now || this.rnd() > SKILL[this.difficulty].useAbility) return;
    const h = heroById(p.hero), side = sideOf(m, p.team), c = m.charge, eye = eyeOf(p);
    const foesAlive = m.players.filter((q) => q.alive && foes(m, p, q));
    const seen = foesAlive.filter((q) => q === target || known(m, q));
    const near = (r: number, hidden = false) => { // nearest known enemy within r (hidden: not the one in sight)
      let best: Player | null = null, bd = r;
      for (const q of seen) { const d = d2(p.pos, q.pos); if (d <= bd && (!hidden || q !== target)) { bd = d; best = q; } }
      return best;
    };
    const defuseSpot = side === "atk" && c.state === "planted" && c.defuser ? c.pos : null; // a defender is on the Charge
    const once = (tag: string) => { if (b.once[tag] === m.round) return false; b.once[tag] = m.round; return true; };
    const throwAt = (key: AbilityKey, kind: AbilityKind, range: number, at: Vec | null | undefined, tol: number) => {
      if (!at) return false;
      const a = this.aimFor(m, p, kind, range, at, tol);
      return a ? this.queue(b, key, a.yaw, a.pitch) : false;
    };
    for (const key of ["X", "E", "Q", "C"] as const) {
      const ab = h.abilities[key], range = ab.range ?? 0;
      if (key === "X" ? p.ult < (ab.cost ?? 6) : key === "E" ? p.charges.E <= 0 : p.charges[key] <= 0) continue;
      let done = false;
      switch (ab.kind) {
        case "launch": { // onto high cover next to a fight; or out of the crosshair when losing one
          if (!p.onGround) break;
          const ledge = !target && near(20) ? ledgeNear(m, p) : null;
          if (ledge) { b.hop = { to: ledge, until: now + 1.2 }; done = this.queue(b, key, b.yaw, b.pitch); }
          else if (target && p.hp < 60 && p.onGround) done = this.queue(b, key, b.yaw, b.pitch);
          break;
        }
        case "flash": { // round a corner toward a known enemy: strafe toward its side so the shard bends there
          const q = near(20, true);
          if (q && d2(p.pos, q.pos) > 5) {
            const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
            done = this.queue(b, key, b.yaw, 0, (q.pos.x - p.pos.x) * rx + (q.pos.z - p.pos.z) * rz >= 0 ? 1 : -1);
          }
          break;
        }
        case "dash":
          if (target && p.hp < 40) done = this.queue(b, key, b.yaw, b.pitch, b.strafe, -1); // escape
          else if (!target && side === "atk" && m.phase === "combat" && b.path.length > 1 && near(30, true)) done = this.queue(b, key, b.yaw, b.pitch, 0, 1); // across a gap
          break;
        case "talons": case "lance": if (near(ab.kind === "talons" ? 25 : 60) || (ab.kind === "lance" && b.lastSeen && now - b.lastSeen.t < 4)) done = this.queue(b, key, b.yaw, b.pitch); break;
        case "furnace": if (target && foesAlive.length >= 2) done = this.queue(b, key, b.yaw, b.pitch); break;
        case "cluster": {
          const still = seen.find((q) => Math.hypot(q.vel.x, q.vel.z) < 1 && d2(p.pos, q.pos) <= range && d2(p.pos, q.pos) > 4);
          done = throwAt(key, ab.kind, range, defuseSpot ?? still?.pos, 2);
          break;
        }
        case "haste": {
          const entry = side === "atk" && m.phase === "combat" && d2(p.pos, center(m.map.sites[this.plan[p.team]])) < 20 && !siteAt(m.map, p.pos.x, p.pos.z);
          const retake = side === "def" && c.state === "planted" && d2(p.pos, c.pos) < 30 && d2(p.pos, c.pos) > 8;
          if ((entry || retake) && once("stoke")) done = this.queue(b, key, b.yaw, b.pitch);
          break;
        }
        case "fire": done = throwAt(key, ab.kind, range, defuseSpot ?? near(range, true)?.pos, 2); break;
        case "slow": done = throwAt(key, ab.kind, range, target && d2(p.pos, target.pos) > 5 && Math.hypot(target.vel.x, target.vel.z) > 2 ? target.pos : null, 2.5); break;
        case "pull": {
          let at: Vec | null = defuseSpot;
          for (const q of seen) {
            const mates = seen.filter((o) => d2(o.pos, q.pos) <= (ab.radius ?? 4.5));
            if (mates.length >= 2) { at = { x: mates.reduce((s, o) => s + o.pos.x, 0) / mates.length, y: 0, z: mates.reduce((s, o) => s + o.pos.z, 0) / mates.length }; break; }
          }
          done = throwAt(key, ab.kind, range, at, 2);
          break;
        }
        case "smoke": { const q = near(range); if (q && d2(p.pos, q.pos) > 12) done = throwAt(key, ab.kind, range, q.pos, 3); break; }
        case "shift": {
          const to = side === "def" && c.state === "planted" && d2(p.pos, c.pos) > 15 ? c.pos : null;
          if (!to) break;
          const a = lob(m, eye, to, range);
          const at = a && shiftTarget(m, { ...p, yaw: a.yaw, pitch: a.pitch }, range, solids(m));
          if (a && at && d2(at, to) < 4) done = this.queue(b, key, a.yaw, a.pitch);
          break;
        }
        case "moth": {
          const q = near(range, true);
          if (q && d2(p.pos, q.pos) > 4) {
            const yaw = Math.atan2(-(q.pos.x - p.pos.x), -(q.pos.z - p.pos.z));
            const pt = castPoint(m, { ...p, yaw, pitch: 0 }, ab.kind, range, solids(m), 0).pos;
            if (d2(pt, q.pos) <= range && d2(pt, p.pos) > 1) done = this.queue(b, key, yaw, 0);
          }
          break;
        }
        // a defuser, an enemy behind cover, or one in sight 6 m+ away (dazed before the duel)
        case "concuss": done = throwAt(key, ab.kind, range, defuseSpot ?? near(range, true)?.pos ?? (target && d2(eye, target.pos) > 6 && d2(eye, target.pos) <= range ? target.pos : undefined), ab.radius ?? 3); break;
        case "reveal": {
          const site = center(m.map.sites[this.plan[p.team]]), ds = d2(p.pos, site);
          if (side === "atk" && m.phase === "combat" && ds > 8 && ds < range && once("lantern")) {
            const a = angleTo(eye, site);
            done = this.queue(b, key, a.yaw, a.pitch);
          } else if (side === "def" && m.phase === "combat" && m.phaseTotal - m.phaseT < 15 && once("lantern")) {
            done = this.queue(b, key, angleTo(p.pos, m.map.spawns.atk[0]!).yaw, -0.05); // toward the way they come
          }
          break;
        }
        case "trap": { // a wire across the choke where it holds (defence), or behind it after the plant (attack)
          const holding = side === "def" ? m.phase === "combat" && !!b.spot && d2(p.pos, b.spot) < 4 : c.state === "planted" && !!b.hold && d2(p.pos, b.hold) < 3;
          if (!holding || !once(`rivet${p.charges.C}`)) break;
          for (let i = 0; i < 8 && !done; i++) {
            const yaw = b.yaw + (i * Math.PI) / 4, pitch = -0.25;
            if (rivetAnchors(m, { ...p, yaw, pitch }, range, ab.radius ?? 10, solids(m))) done = this.queue(b, key, yaw, pitch);
          }
          break;
        }
        case "turret": { // facing the way enemies come, from where it holds
          const holding = side === "def" ? m.phase === "combat" && !!b.spot && d2(p.pos, b.spot) < 4 : c.state === "planted" && !!b.hold && d2(p.pos, b.hold) < 3;
          if (!holding || !once("sentry")) break;
          const look = side === "def" ? m.map.spawns.atk[0]! : c.pos, yaw = angleTo(p.pos, look).yaw;
          const at = { x: p.pos.x - Math.sin(yaw) * 3, y: 0, z: p.pos.z - Math.cos(yaw) * 3 };
          const a = this.aimFor(m, p, ab.kind, range, at, 1.5);
          if (a) done = this.queue(b, key, yaw, a.pitch);
          break;
        }
        case "wall": { // cover between it and a known enemy: before a plant, or when hurt in a long fight
          const q = (c.carrier === p.id && siteAt(m.map, p.pos.x, p.pos.z) ? near(30) : null) ?? (target && p.hp < 60 && d2(p.pos, target.pos) > 12 ? target : null);
          if (!q) break;
          const yaw = angleTo(p.pos, q.pos).yaw, at = { x: p.pos.x - Math.sin(yaw) * 4, y: 0, z: p.pos.z - Math.cos(yaw) * 4 };
          done = throwAt(key, ab.kind, range, at, 1.5);
          break;
        }
        case "detain": {
          // a retake: onto the planted Charge (whoever guards it); else onto two or more enemies together
          let at: Vec | null = side === "def" && c.state === "planted" && d2(p.pos, c.pos) <= range && d2(p.pos, c.pos) > 6 ? c.pos : null;
          // attacking: onto the Charge when defenders come for it (Detained can't defuse), or onto one holding the site
          if (!at && side === "atk" && c.state === "planted" && d2(p.pos, c.pos) <= range && seen.some((q) => d2(q.pos, c.pos) < (ab.radius ?? 12))) at = c.pos;
          if (!at && side === "atk" && m.phase === "combat") {
            const site = center(m.map.sites[this.plan[p.team]]);
            at = seen.find((q) => d2(q.pos, site) < 10 && d2(p.pos, q.pos) <= range && d2(p.pos, q.pos) > 6)?.pos ?? null;
          }
          if (!at) for (const q of seen) {
            const group = seen.filter((o) => d2(o.pos, q.pos) <= 8);
            if (group.length >= 2 && d2(p.pos, q.pos) <= range) { at = q.pos; break; }
          }
          done = throwAt(key, ab.kind, range, at, 3);
          break;
        }
        case "thorns": { const q = near(range); if (q && d2(p.pos, q.pos) > 4) done = throwAt(key, ab.kind, range, q.pos, 2.5); break; }
        case "shield": case "heal": {
          const want = ab.kind === "shield" ? 70 : 60;
          let ally: Player | null = null;
          for (const q of m.players) {
            if (q === p || !q.alive || q.team !== p.team || q.hp >= want || d2(p.pos, q.pos) > range || (ab.kind === "shield" && q.buffs.overshield > 0)) continue;
            if ((!ally || q.hp < ally.hp) && los(m, eye, chestOf(q))) ally = q;
          }
          if (ally) {
            const a = angleTo(eye, chestOf(ally));
            if (aimedAlly(m, { ...p, yaw: a.yaw, pitch: a.pitch }, range, solids(m)) === ally) { done = this.queue(b, key, a.yaw, a.pitch); break; }
          }
          // on itself: Graft before a peek (a new fight), Salve when hurt and nobody is shooting; aimed up, clear of allies
          if (ab.kind === "shield" ? fresh && p.buffs.overshield <= 0 : p.hp < 60 && !target) done = this.queue(b, key, b.yaw, 1.4);
          break;
        }
        case "revive": {
          if (!body || d2(p.pos, body.pos) > 2.5) break;
          const yaw = angleTo(p.pos, body.pos).yaw;
          if (reviveBody(m, { ...p, yaw }, range) === body) done = this.queue(b, key, yaw, -0.6);
          break;
        }
      }
      if (done) return;
    }
  }

  private nearestOf(m: Match, team: Team, pos: Vec): string | null {
    let id: string | null = null, best = Infinity;
    // Bots only: a human nearest the Charge may never walk to it (they can still pick it up by walking over it).
    for (const q of m.players) if (q.bot && q.alive && q.team === team) { const d = d2(q.pos, pos); if (d < best) { best = d; id = q.id; } }
    return id;
  }
}

