// One offline match in the browser: the shared rules, bots for every other slot, this machine's input.
import { TAKE_REACH, nearestDrop,
  BotController, ECONOMY, HEROES, MAPS, MOVE, NET, TIMINGS, WEAPONS, buy, createMatch, currentWeapon, heroById, idleInput, placementOf, sell, sideOf, siteAt, step, zoomsOf,
  type AbilityKey, type AbilityKind, type Difficulty, type GameEvent, type InputCommand, type Match, type Player, type Side, type Team,
} from "@tokkor/game";
import { CALLS, MODES, dirFrom, hitPose, ORB_TIME, TAG_SLOW, eyeOf, foes, freeMode, hasCharge, los, practiceHero, requestGun, resetPractice, spreadOf, type Mode, type ReportLine, type Vec } from "@tokkor/game";
import { CommWheel, MapPing } from "./comms";
import { nowS, type OnlineLink } from "./online";
import { HELP, SLOW, drift, onTarget } from "./aim";
import { Film } from "./clip";
import { DUEL_SECONDS, duelScore, type Duel } from "../lib/duel"; // relative: the unit tests load this file without the @ alias
import { callsign, load, recordMatch, save, type Settings } from "@/lib/storage";
import { Tutorial, senseOf, type TutorialView } from "./tutorial";
import type { Assets } from "./assets";
import { Announcer, Sound } from "./audio";
import { Controls } from "./input";
import { Renderer } from "./render";
import { heldWeapon, reloadCues, reloadProgress, wasEmpty } from "./reload";
import { ORBIT, orbitEye, startYaw } from "./orbit";
import { statusOf, type Status } from "./status";
import { lineOf, resultRows, type ResultRow, type Tally } from "./results";
import { keyLabel, objectiveOf, type ObjectiveState } from "./objective";

const DT = 1 / 60;
/** Bot names: b1..b5 take botNames(you)[0..4] (b1, b2 are your teammates). */
export const NAMES = ["Rakib", "Shuvo", "Tanvir", "Nila", "Mitu", "Jamal", "Babu", "Sumi"];
/** The five bot names for a match, skipping one that matches your callsign (no "Rakib killed Rakib"). */
export const botNames = (you: string) => NAMES.filter((n) => n.toLowerCase() !== callsign(you).toLowerCase()).slice(0, 5);

export interface RoundResult { won: boolean; reason: string; atk: boolean }
export interface Mvp { name: string; hero: string; ally: boolean; kills: number; damage: number }
export interface KillLine { id: number; killer: string; victim: string; weapon: string; head: boolean; mine: boolean; killerTeam: Team; at: number; killerHero: string; victimHero: string; victimTeam: Team; died: boolean; fade?: number; }
export interface HudState {
  phase: Match["phase"]; phaseT: number; clock: number; round: number; us: number; them: number; side: Side;
  me: { hp: number; armor: number; shield: number; funds: number; alive: boolean; weapon: string; mag: number; magSize: number; reserve: number; reloading: boolean; slot: string; hasPrimary: boolean; color: string;
    /** An ultimate in your hands instead of the gun (Talon Fan blades, Solar Lance beams): what's left and for how long. */
    special?: { name: string; left: number; max: number; secs: number } | null };
  /** cd: E cooldown left, 0..1 (0 = ready). max: C/Q charges, 1 for E, ult cost for X. */
  abilities: { key: AbilityKey; kind: AbilityKind; name: string; desc: string; count: string; ready: boolean; price?: number; max: number; cd: number }[];
  /** charge: this one carries the Charge (only shown while your side attacks). */
  team: { name: string; hero: string; color: string; alive: boolean; hp: number; ult: number; ultCost: number; charge: boolean }[];
  enemies: { hero: string; color: string; alive: boolean }[];
  feed: KillLine[];
  banner: { text: string; tone: "good" | "bad" | "info" } | null;
  /** left: seconds to go. tick: a mark on the ring (defuse: the half-way save). saved: past it. */
  progress: { label: string; value: number; left: number; tick?: number; saved?: boolean } | null;
  /** Key labels from the player's bindings (keyLabel). */
  keys: { use: string; reload: string; primary: string; sidearm: string; knife: string; drop: string; reset: string; ult: string };
  hint: string | null;
  /** Something at your feet that the use key takes (a gun, a Cell). */
  take: boolean;
  /** ...and it is a Cell: hold. */
  cell?: boolean;
  /** The gun in reach: which, and which of yours it takes the place of. */
  pickup: { id: string; name: string; cls: string; swap: string | null } | null;
  /** Aiming a placement (Controls.aiming): its name and the key that cancels it; shown instead of `hint`. */
  aiming: { name: string; key: string; turn?: boolean } | null;
  buyOpen: boolean; boardOpen: boolean; paused: boolean; locked: boolean;
  /** weapon (primary name), armor and charge are only filled for your team: null / 0 / false for enemies. */
  board: { id: string; name: string; hero: string; color: string; team: Team; alive: boolean; kills: number; deaths: number; assists: number; funds: number; me: boolean; damage: number; ult: number; ultCost: number; weapon: string | null; armor: number; charge: boolean }[];
  /** The teammate you watch while dead; `me`'s health, armor and ammo are then theirs (funds and the rest stay yours). */
  spectating: { name: string; hero: string } | null;
  /** You and every teammate are down with the Charge planted: the camera circles it (mouse turns, wheel zooms). */
  chargeCam: boolean;
  over: null | { result: "win" | "loss" | "draw"; us: number; them: number; kills: number; deaths: number; assists: number; headshots: number; accuracy: number; seconds: number;
    rows: ResultRow[]; highlights: { firstBloods: number; multiKills: number; clutches: number }; history: RoundResult[];
    /** XP this match earned, and the account's XP before and after (lib/progress.ts) */
    xp?: ReturnType<typeof recordMatch>;
    /** A duel's final score. */
    duel?: number;
    /** A duel's film: its best kill becomes the video (client/clip.ts). */
    film?: Film };
  /** A duel: your score so far and the one to beat. */
  duel?: { score: number; rival?: { name: string; score: number } };
  /** Every finished round, oldest first. atk = your side in that round. */
  history: RoundResult[];
  bought: Record<string, number>; // item → price paid this buy phase
  lossBonus: number; // what you get if your team loses the next round
  /** The round you just finished: only during the end phase. */
  roundEnd: null | { round: number; won: boolean; reason: string; mvp: Mvp | null; earned: { round: number; kills: number; objective: number; total: number; objectiveFor: string }; nextLoss: number };
  dots: { x: number; z: number; ally: boolean; alive: boolean; me: boolean; yaw?: number }[];
  view: { x: number; z: number; yaw: number }; // whoever you're watching: you, or the teammate you spectate
  charge: { x: number; z: number; state: string };
  owned: { primary: string | null; sidearm: string; armor: number; charges: Record<"C" | "Q", number> };
  scope: number; // sniper scope zoom on screen (0 = none)
  /** Combat report: shown while you're dead and at round end. */
  report: null | { rows: (ReportLine & { name: string; hero: string; color: string; alive: boolean })[]; killedBy: { name: string; hero: string; color: string; weapon: string; hp: number } | null };
  pings: { x: number; z: number; enemy: boolean }[];
  orbs: { x: number; z: number }[];
  ghosts: { x: number; z: number; fade: number }[]; // last-known enemy positions, fading out
  hurt: { angle: number; fade: number }[]; // damage direction: radians clockwise from straight ahead
  mates: { name: string; hero: string; color: string; weapon: string | null; armor: number; funds: number }[];
  request: string | null; // the gun you asked your team for
  mode: Mode; mapName: string;
  wheel: { open: boolean; sel: number };
  /** The tactical map (hold M) and its cursor, in world metres: a click pings there. */
  tac: { open: boolean; x: number; z: number };
  calls: { id: number; name: string; color: string; text: string }[];
  /** fx: what abilities are doing to this target right now ("slowed", "blind", "revealed", "burning"). */
  practice: { id: string; label: string; dealt: number; hits: number; heads: number; last: number; alive: boolean; fx: string[] }[] | null;
  /** Practice range toggles and whether the agent panel (P) is open. */
  practiceOpts: { refill: boolean; ult: boolean; open: boolean } | null;
  hero: string;
  map: string;
  objective: ObjectiveState;
  /** Moment-to-moment payoff, each with an id that restarts its CSS animation: the kill badge (n = your kills this
   *  round, or this life in free modes; ace = you took the whole enemy team), a credits pop, the ultimate-ready toast
   *  and, last alive on your team, how many enemies are left. */
  flair: { kill: { id: number; n: number; head: boolean; ace: boolean } | null; gain: { id: number; amount: number } | null; ult: number | null; clutch: number | null };
  /** What's acting on the body you look through (status.ts): pills over your health. */
  status: Status[];
  /** The guided training's current step (practice with &tutorial=1), or null. */
  tutorial: TutorialView | null;
  /** Online: your round trip to the match server (ms), and whether the connection dropped. */
  /** online: the round trip, a lost connection, and whether this tab hosts the match */
  net?: { ping: number; lost: boolean; host: boolean };
}

/** Zoom a player's aim is at (1 = hip), from the rules (a reload or swap drops it), and whether it's a sniper scope. */
function aimOf(p: Player) {
  const w = currentWeapon(p), zoom = w && p.ads ? zoomsOf(w)[p.ads - 1] ?? 1 : 1;
  AIM.zoom = zoom; AIM.scoped = !!w?.scoped && zoom > 1;
  return AIM; // one reused object (called every frame): read it right away, don't keep it
}
const AIM = { zoom: 1, scoped: false };

export interface GameOptions {
  hero: string; difficulty: Difficulty; name: string; settings: Settings;
  /** A key of MAPS; unknown or missing = Kiln. */
  map?: string;
  /** Hero ids for the two bot teammates and the three enemies; missing, invalid or duplicate picks are filled at random. */
  allies?: string[]; enemies?: string[];
  mode?: Mode;
  /** Online: the match connection (online.ts). The host's tab runs the match; this client predicts you and draws the rest. */
  online?: OnlineLink;
  /** Practice only: the guided training (tutorial.ts) walks you through the basics. */
  tutorial?: boolean;
  /** Offline deathmatch only: a "beat me" duel (lib/duel.ts): 75 seconds from the first click, the link's seed, a score. */
  duel?: Duel;
  /** Played with thumbs (components/TouchControls.tsx). */
  touch?: boolean;
}

function pickHeroes(first: string, rnd: () => number, allies: string[] = [], enemies: string[] = []): [string[], string[]] {
  const ids = HEROES.map((h) => h.id);
  const shuffle = (xs: string[]) => xs.map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  // Wanted picks first, then random fill; no hero twice on one team.
  const team = (start: string[], wanted: string[]) => {
    const out = [...start];
    for (const id of [...wanted, ...shuffle(ids)]) if (out.length < 3 && ids.includes(id) && !out.includes(id)) out.push(id);
    return out;
  };
  return [team([heroById(first).id], allies), team([], enemies)];
}

export class LocalGame {
  /** Your player's id: "me" offline; online, the id the server seated you with. */
  private local = "me";
  readonly m: Match;
  private bots: BotController;
  controls: Controls;
  private renderer: Renderer;
  private sound: Sound;
  private raf = 0;
  private acc = 0;
  private last = 0;
  private hudAt = 0;
  private feed: KillLine[] = [];
  private feedId = 0;
  private banner: { text: string; tone: "good" | "bad" | "info"; until: number } | null = null;
  private buyOpen = false;
  private boardOpen = false;
  private paused = false;
  private begun = true; // a duel's clock waits for the first click
  private spectate = 0;
  private film: Film | null = null; // duels only
  private beepAt = 0;
  private recorded = false;
  private over: HudState["over"] = null;
  // Render interpolation: where each player was before the last rule step, so frames between steps are smooth.
  private prev = new Map<string, { x: number; y: number; z: number; yaw: number }>();
  private alpha = 1;
  private botInputs: Record<string, InputCommand> = {};
  private eyeH = 0; // eased eye height above the view target's feet
  private eyeFor = "";
  /** landing dip: a spring on the eye (m, m/s), kicked down on touchdown by the fall speed; `fall` the fastest fall since leaving the ground */
  private land = { y: 0, v: 0, air: false, fall: 0 };
  private perfOn = false;
  private perfAt = 0;
  private frames = 0;
  private worst = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    assets: Assets,
    private opts: GameOptions,
    private onHud: (s: HudState) => void,
    private dom: { blind: HTMLElement; stoke?: HTMLElement; crosshair: HTMLElement; perf: HTMLElement },
  ) {
    let seed = opts.duel?.seed ?? Date.now() % 100000;
    this.begun = !opts.duel;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const [ours, theirs] = pickHeroes(opts.hero, rnd, opts.allies, opts.enemies), bots = botNames(opts.name ?? "");
    const foe = opts.duel?.rival?.name ?? opts.duel?.foe; // the friend you play against: one enemy bot wears the name
    if (foe) bots[2] = foe;
    seed = opts.duel?.seed ?? seed; // a duel link plays the same whichever hero you bring
    if (opts.online) this.local = opts.online.core.self;
    this.announcer = new Announcer(this.local, (c) => this.sound.cue(c));
    this.m = opts.online ? opts.online.core.m : createMatch({
      seed, mode: opts.mode, clock: opts.duel && DUEL_SECONDS,
      map: opts.map && Object.hasOwn(MAPS, opts.map) ? (opts.map as keyof typeof MAPS) : undefined,
      players: [
        { id: this.local, name: callsign(opts.name), team: 0, hero: ours[0]!, bot: false },
        { id: "b1", name: bots[0]!, team: 0, hero: ours[1]!, bot: true },
        { id: "b2", name: bots[1]!, team: 0, hero: ours[2]!, bot: true },
        { id: "b3", name: bots[2]!, team: 1, hero: theirs[0]!, bot: true },
        { id: "b4", name: bots[3]!, team: 1, hero: theirs[1]!, bot: true },
        { id: "b5", name: bots[4]!, team: 1, hero: theirs[2]!, bot: true },
      ],
    });
    if (opts.duel) buy(this.m, this.local, "lancer"); // 75 seconds: no time to shop first (B still swaps the gun)
    this.bots = new BotController(opts.difficulty, seed);
    if (opts.tutorial && !opts.online && this.m.mode === "practice") this.tutorial = new Tutorial(this.me.hero);
    this.sound = new Sound(opts.settings.volume, opts.settings.voice);
    this.renderer = new Renderer(canvas, this.m.map, assets, this.local, opts.settings);
    this.renderer.drew = (weapon) => this.sound.draw(weapon);
    this.renderer.gunLanded = (at) => this.sound.gunFalls(this.ear, this.controls.yaw, at);
    if (!opts.online) this.m.seen = this.renderer.seen; // online the host decides, and it has no screen
    if (!hasCharge(this.m.mode) && this.m.mode !== "practice") this.renderer.sites.hide();
    if (opts.duel) this.film = new Film(canvas);
    this.controls = new Controls(canvas, opts.settings, {
      onBuy: () => this.toggleBuy(),
      onScoreboard: (open) => { this.boardOpen = open && !this.paused; this.pushHud(); }, // Tab on the pause menu moves focus only
      onLockChange: (locked) => {
        const was = this.paused;
        if (!locked && !this.buyOpen && !this.practiceOpen && !this.m.over) this.paused = true;
        if (locked) { this.paused = false; this.begun = true; }
        // the defuse hiss runs on the audio clock and only rule steps stop it: hush it over the pause, bring it back after
        const d = this.m.phase === "planted" && !!this.m.charge.defuser;
        if (this.paused && !was && d) this.sound.cue("defuseOff");
        else if (!this.paused && was && d) this.sound.cue("defuseOn");
        this.pushHud();
      },
      aimable: (k) => this.ready(k) && !!placementOf(this.m, this.me, k),
      turnable: (k) => heroById(this.me.hero).abilities[k].kind === "wall",
    }, opts.touch);
    const me = this.me;
    this.controls.yaw = me.yaw;
    this.controls.slot = me.slot;
    this.resize();
  }

  get me(): Player { return this.m.players.find((p) => p.id === this.local)!; }

  /** The press would cast (alive, a charge or the ult points): only then does a placement key aim first. */
  private ready(k: AbilityKey) {
    const me = this.me, a = heroById(me.hero).abilities[k];
    if (!me.alive || this.m.mode === "deathmatch") return false;
    return k === "X" ? me.ult >= (a.cost ?? 6) : me.charges[k] > 0;
  }

  /**
   * Resolves when the renderer has warmed up (textures, sky, shaders); start() after it. Also builds the sound (the
   * AudioContext and its noise buffer, ~350 ms the first time): left to the first shot or announcer cue, that froze
   * a rule step in handle(). Before a click the context starts suspended; the click to play resumes it.
   */
  warm() { this.sound.unlock(); this.sound.cast(this.m.players.map((p) => p.hero)); return this.renderer.warm(this.m); }

  // Audio can come back paused after the tab was hidden, restored from the back/forward cache or the Mac slept:
  // wake it whenever the page is shown again or the player clicks or presses a key.
  private wake = () => { if (document.visibilityState === "visible") this.sound.unlock(); };
  // Cmd+W / Ctrl+W or a stray reload while playing 3v3: let the browser ask "Leave site?" instead of losing the match.
  // Not with the menu open, and not in a 75-second duel: closing the tab there just closes it.
  private guard = (e: BeforeUnloadEvent) => { if (this.controls.locked && !this.m.over && this.m.mode !== "practice" && !this.opts.duel) { e.preventDefault(); e.returnValue = ""; } };
  private lifecycle(on: boolean) {
    const f = on ? "addEventListener" : "removeEventListener";
    for (const t of ["pageshow", "pointerdown", "keydown"] as const) window[f](t, this.wake, true);
    document[f]("visibilitychange", this.wake);
    window[f]("beforeunload", this.guard);
  }

  start() {
    this.lifecycle(true);
    this.wheel ??= new CommWheel(this.opts.settings.keys.comms, this.controls, () => this.pushHud(), (call) => { this.call = call; });
    // 780 = the tactical map's CSS width (Minimap: 260 × 3)
    this.tac ??= new MapPing(this.opts.settings.keys.tacmap, this.controls, this.m.map.size, 780, () => this.viewTarget().pos, () => this.pushHud(), (x, z) => { this.mark = { x, z }; });
    const loop = (t: number) => { this.raf = requestAnimationFrame(loop); this.frame(t); }; // the next frame first: an error in this one must not freeze the match
    this.raf = requestAnimationFrame((t) => { this.last = t; loop(t); });
  }

  stop() { this.opts.online?.close(); this.lifecycle(false); this.film?.close(); this.sound.dispose(); this.wheel?.dispose(); this.tac?.dispose(); cancelAnimationFrame(this.raf); this.controls.dispose(); this.renderer.dispose(); }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.renderer.resize(Math.max(1, r.width), Math.max(1, r.height));
  }

  lock() { this.sound.unlock(); this.controls.lock(); }
  unlock() { this.controls.unlock(); }

  /** Thumbs only (aim.ts): slower turning on an enemy in sight, and a light drift to the chest while aiming or firing. */
  private onIt = 0; // seconds the crosshair has been on an enemy (automatic fire)
  private buzz(ms: number | number[]) { if (this.controls.touch && this.opts.settings.touch.buzz) navigator.vibrate?.(ms); }
  private aimHelp(dt: number) {
    const m = this.m, me = this.me, c = this.controls, eye = eyeOf(me);
    const hit = !me.alive || me.slot === "knife" ? null : onTarget(c.yaw, c.pitch, eye,
      m.players.filter((p) => p.alive && foes(m, me, p)).map((p) => ({ x: p.pos.x, y: p.pos.y + (p.crouching ? 0.75 : 1.2), z: p.pos.z })),
      (t) => los(m, eye, t));
    const help = HELP[this.opts.settings.touch.help];
    c.grip = hit ? 1 - (1 - SLOW) * help : 1;
    // a beat on target first, like a person
    const d = dirFrom(c.yaw + me.recoilY, c.pitch + me.recoilP); // where a bullet would go
    this.onIt = hit && this.opts.settings.touch.autoFire && m.players.some((p) => p.alive && foes(m, me, p) && hitPose(p, eye, d, hit.dist + 1)) ? this.onIt + dt : 0;
    c.auto = this.onIt > 0.12;
    if (hit && c.engaged) { const { yaw, pitch } = c.swipe; c.yaw += drift(hit.dYaw, dt, help, yaw); c.pitch += drift(hit.dPitch, dt, help, pitch); }
  }
  /** After a lost WebGL context comes back: three.js rebuilds its state, but the static shadows were baked once. */
  gpuRestored() { this.renderer.renderer.shadowMap.needsUpdate = true; }

  toggleBuy(open = !this.buyOpen) {
    const was = this.buyOpen;
    // never over the pause menu (the sim is stopped: the buy timer would freeze) or the match summary
    this.buyOpen = open && !this.paused && !this.m.over && (this.m.phase === "buy" || freeMode(this.m)) && this.me.alive;
    if (this.buyOpen) { this.practiceOpen = false; this.controls.unlock(); } // B from the practice sheet: one or the other
    else if (was && !this.m.over) this.controls.lock(); // only closing the Armory takes the mouse back (B on a menu must not)
    this.pushHud();
  }

  // ---- practice range: the agent panel (P), agent swap, refill / ult toggles ----
  private practiceOpen = false;
  togglePractice(open = !this.practiceOpen) {
    if (this.m.mode !== "practice" || (open && this.paused)) return; // not over the pause menu
    this.practiceOpen = open;
    if (open) { this.buyOpen = false; this.controls.unlock(); } else this.controls.lock();
    this.pushHud();
  }
  practiceHero(hero: string) {
    if (!practiceHero(this.m, this.local, hero)) return;
    this.renderer.forgetAvatar(this.local); // the viewmodel follows on its own (keyed by hero)
    this.pushHud();
  }
  practiceToggle(k: "refill" | "ult") { const t = this.m.practice; if (t) { t[k] = !t[k]; this.pushHud(); } }
  practiceReset() { if (this.m.mode === "practice") { resetPractice(this.m, this.me); this.pushHud(); } }

  // online the server buys (its next snapshot shows it); offline the rules here do
  buy(item: string) { if (this.opts.online) return this.opts.online.send({ t: "buy", item }); buy(this.m, this.local, item); this.controls.slot = this.me.slot; this.pushHud(); }
  sell(item: string) { if (this.opts.online) return this.opts.online.send({ t: "sell", item }); sell(this.m, this.local, item); this.controls.slot = this.me.slot; this.pushHud(); }
  request(item: string) { if (this.opts.online) return this.opts.online.send({ t: "request", item }); requestGun(this.m, this.local, item); this.pushHud(); }

  /** Films this frame. Test mode films every other five seconds of the first 30 and compares the frame rates. */
  private filming(t: number, dt: number) {
    const film = this.film!;
    film.frame(t);
    if (!this.opts.duel!.test) return;
    if (this.m.clock < 45) { film.on = true; return; } // from here every kill is on film
    const s = film.stats[film.on ? "on" : "off"];
    s.frames++; s.secs += dt;
    film.on = this.m.clock % 10 > 5;
  }

  private say(text: string, tone: "good" | "bad" | "info", seconds = 2.5) { this.banner = { text, tone, until: performance.now() + seconds * 1000 }; }

  private frame(t: number) {
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    const m = this.m, me = this.me;
    if (this.controls.touch && !this.paused) this.aimHelp(dt);
    if (this.opts.online) this.netFrame(dt);
    else if (!this.paused && !m.over && this.begun) {
      this.acc += dt;
      while (this.acc >= DT) {
        for (const p of m.players) {
          const q = this.prev.get(p.id);
          if (q) { q.x = p.pos.x; q.y = p.pos.y; q.z = p.pos.z; q.yaw = p.yaw; } else this.prev.set(p.id, { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw });
        }
        // Bots think every step: thinking every 3rd step turned their heads (and the spectator camera) in 20 Hz jumps.
        // Path cost is driven by repath timers, not call rate, so this is cheap.
        this.botInputs = this.bots.think(m, DT);
        const inputs = { ...this.botInputs };
        const cmd = this.controls.sample(); // always drain: clicks/keys latched while dead must not fire next round
        if (me.alive) inputs[this.local] = this.withCall(cmd);
        else this.call = this.mark = null; // a call or map ping picked while dead (spectating) is dropped, not sent at next round's start
        step(m, DT, inputs);
        this.controls.sync(me);
        this.handle(m.events);
        this.renderer.onEvents(m, m.events, this.viewTarget().id);
        m.events = [];
        this.acc -= DT;
        if (m.phase !== "buy" && this.buyOpen && !freeMode(m)) this.toggleBuy(false);
      }
    }
    this.alpha = this.opts.online ? Math.min(1, this.acc / NET.tick) : this.paused || m.over ? 1 : Math.min(1, this.acc / DT);
    if (this.tutorial && !this.paused) this.coach(dt);
    if (!this.paused && !m.over && m.phase === "planted" && t > this.beepAt) { this.sound.beep(m.phaseT); this.beepAt = t + Math.max(150, m.phaseT * 33); }

    const target = this.viewTarget();
    const own = target.id === this.local;
    const at = this.pose(target), aim = aimOf(target);
    // Crouch/stand eases the camera over ~50 ms instead of popping 0.57 m in one frame (render only; rules stay instant).
    const eyeH = target.crouching || target.acting ? MOVE.crouchEye : MOVE.eye; // eyeOf() minus its per-frame object; kneeling (plant, defuse) dips too
    if (target.id !== this.eyeFor) { this.eyeFor = target.id; this.eyeH = eyeH; }
    this.eyeH += (eyeH - this.eyeH) * Math.min(1, dt * 20);
    // Landing: the view dips with the impact and springs back (~0.2 s); a jump's landing ≈ 5 cm, a hop next to nothing
    const ld = this.land;
    if (own && !target.onGround) { ld.air = true; ld.fall = Math.min(ld.fall, target.vel.y); }
    else if (ld.air) { ld.air = false; ld.v -= Math.min(Math.max(0, -ld.fall - 2) * 0.28, 2); ld.fall = 0; }
    for (let s = dt; s > 1e-4; s -= 1 / 120) { const h = Math.min(s, 1 / 120); ld.v += (-220 * ld.y - 22 * ld.v) * h; ld.y += ld.v * h; } // k 220, ζ ≈ 0.75
    const view = this.view; // reused every frame, like the poses: no per-frame garbage
    view.eye.x = at.x; view.eye.y = at.y + this.eyeH + ld.y; view.eye.z = at.z;
    view.yaw = own ? this.controls.yaw : at.yaw; view.pitch = own ? this.controls.pitch : target.pitch;
    view.target = target.id; view.scoped = aim.scoped; view.zoom = aim.zoom;
    const orbiting = this.chargeCam();
    if (orbiting) this.orbitView(dt); else this.orbit.on = false;
    // the placement ghost, from this frame's aim (what the click will send): the rules' own placementOf
    const ctl = this.controls; // death (sync), a lost mouse (Esc) and a phase change (handle) drop the aim
    this.renderer.preview(ctl.aiming && own ? placementOf(m, { ...me, yaw: ctl.yaw, pitch: ctl.pitch }, ctl.aiming, undefined, ctl.turn) : null);
    if (ctl.inspect) { ctl.inspect = false; if (own && !this.paused) this.renderer.inspect(); }
    this.renderer.render(m, view, dt, this.poseOf, !!orbiting);
    if (this.film && !this.paused && this.begun) this.filming(t, dt);
    // the scope overlay has its own reticle; show it the frame the scope goes up, not on the next HUD tick
    const hideCross = aim.scoped || orbiting ? "hidden" : "";
    if (this.dom.crosshair.style.visibility !== hideCross) { this.dom.crosshair.style.visibility = hideCross; this.pushHud(); }
    // aimed: the gun's own sight takes over from the crosshair lines (the hit markers stay)
    const sighted = !!this.renderer.sighted;
    if (sighted !== this.sighted) { this.sighted = sighted; this.dom.crosshair.classList.toggle("sighted", sighted); }
    this.measure(t, dt);

    const blind = Math.max(0, Math.min(1, (target.buffs.blind - m.time) / 0.8));
    const blindPct = Math.round((this.opts.settings.reducedFlash ? blind * 0.6 : blind) * 100);
    if (blindPct !== this.blindPct) { this.blindPct = blindPct; this.dom.blind.style.opacity = String(blindPct / 100); } // only on change: no string per frame
    // Stoke: ember edges while it burns, fading over its last second
    const stoke = Math.round(Math.max(0, Math.min(1, target.buffs.haste - m.time)) * 10) / 10;
    if (stoke !== this.stokeK && this.dom.stoke) { this.stokeK = stoke; this.dom.stoke.style.opacity = String(stoke); }
    const w = currentWeapon(target);
    // the gap is the real spread: a shot lands inside the ring its four lines touch
    const focal = this.canvas.clientHeight / 2 / Math.tan((this.renderer.camera.fov * Math.PI) / 360);
    const gapPx = Math.round(Math.min(120, Math.max(4, w ? spreadOf(m, target, w) * focal : 0)));
    if (gapPx !== this.gapPx) { this.gapPx = gapPx; this.dom.crosshair.style.setProperty("--gap", `${gapPx}px`); }

    if (m.over && !this.recorded) this.finish();
    if (t - this.hudAt > (this.tac?.open ? 15 : 100)) { this.hudAt = t; this.pushHud(); } // the map's cursor: every frame
  }

  /**
   * Online, every frame: the server's snapshots in (others' state, events, your reconciliation), your input out one
   * command per server tick (predicted at once, so moving and shooting feel local at any ping), everyone else placed
   * where they were a moment ago (net.ts). The server never pauses: a menu or a lost mouse sends idle commands.
   */
  private netFrame(dt: number) {
    const link = this.opts.online!, core = link.core, m = this.m, now = nowS();
    for (const { msg, at } of link.drain()) {
      const events = core.receive(msg, at);
      if (events.length) { this.handle(events); this.renderer.onEvents(m, events, this.viewTarget().id); }
    }
    this.acc += dt;
    while (this.acc >= NET.tick) {
      const me = this.me, q = this.prev.get(this.local);
      if (q) { q.x = me.pos.x; q.y = me.pos.y; q.z = me.pos.z; q.yaw = me.yaw; } else this.prev.set(this.local, { x: me.pos.x, y: me.pos.y, z: me.pos.z, yaw: me.yaw });
      const cmd = this.controls.sample(); // always drain: clicks latched while dead must not fire next round
      const inp = me.alive && !this.paused ? this.withCall(cmd) : idleInput(me.yaw, me.pitch, me.slot);
      if (!me.alive) this.call = this.mark = null;
      const { events } = core.command(inp, now);
      this.controls.sync(me);
      if (events.length) { this.handle(events); this.renderer.onEvents(m, events, this.viewTarget().id); }
      const b = core.bundle();
      if (b) link.send({ t: "cmds", cmds: b, got: core.got });
      this.acc -= NET.tick;
      if (m.phase !== "buy" && this.buyOpen && !freeMode(m)) this.toggleBuy(false);
    }
    core.render(now, dt);
    for (const p of m.players) { // others are placed per frame already: no blending between ticks for them
      if (p.id === this.local) continue;
      const q = this.prev.get(p.id);
      if (q) { q.x = p.pos.x; q.y = p.pos.y; q.z = p.pos.z; q.yaw = p.yaw; } else this.prev.set(p.id, { x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw });
    }
    if (link.closed && !m.over && !this.lost) { this.lost = true; this.controls.unlock(); this.say(link.closed, "bad", 6); this.pushHud(); }
  }
  private lost = false;

  /** Online: the round trip in ms (0 offline). */
  get ping() { return this.opts.online ? Math.round(this.opts.online.core.rtt * 1000) : 0; }

  /**
   * A player's position and facing between the last two rule steps (teleports snap). Returns that player's one
   * reused object (read it this frame, don't keep it): no allocation per player per frame.
   */
  private pose(p: Player) {
    let o = this.poses.get(p.id);
    if (!o) this.poses.set(p.id, (o = { x: 0, y: 0, z: 0, yaw: 0 }));
    const a = this.prev.get(p.id), k = this.alpha;
    if (!a || Math.hypot(p.pos.x - a.x, p.pos.z - a.z) > 3) { o.x = p.pos.x; o.y = p.pos.y; o.z = p.pos.z; o.yaw = p.yaw; return o; }
    const dyaw = Math.atan2(Math.sin(p.yaw - a.yaw), Math.cos(p.yaw - a.yaw));
    o.x = a.x + (p.pos.x - a.x) * k; o.y = a.y + (p.pos.y - a.y) * k; o.z = a.z + (p.pos.z - a.z) * k; o.yaw = a.yaw + dyaw * k;
    if (this.opts.online && p.id === this.local) { const e = this.opts.online.core.predictor.error; o.x += e.x; o.y += e.y; o.z += e.z; } // a server correction, fading out
    return o;
  }
  private poses = new Map<string, { x: number; y: number; z: number; yaw: number }>();
  private poseOf = (p: Player) => this.pose(p);
  private view = { eye: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, target: "", scoped: false, zoom: 1 };
  private blindPct = -1;
  private stokeK = -1;
  private hitAlt = false; // which of the two hit-marker classes is on
  private gapPx = -1;
  private sighted = false;

  /** ` (backquote) toggles a readout: fps, worst frame, draw calls, triangles. */
  togglePerf() { this.perfOn = !this.perfOn; this.dom.perf.hidden = !this.perfOn; }
  private measure(t: number, dt: number) {
    this.frames++;
    this.worst = Math.max(this.worst, dt * 1000);
    if (t - this.perfAt < 500) return;
    if (this.perfOn) {
      const info = this.renderer.renderer.info.render;
      const net = this.opts.online?.core;
      this.dom.perf.textContent = `${Math.round((this.frames * 1000) / (t - this.perfAt))} fps · worst ${this.worst.toFixed(1)} ms · ${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`
        + (net ? ` · ping ${Math.round(net.rtt * 1000)} ms · view −${Math.round(net.clock.delay * 1000)} ms · fix ${(net.lastError * 100).toFixed(1)} cm` : "");
    }
    this.perfAt = t; this.frames = 0; this.worst = 0;
  }

  private viewTarget(): Player {
    const me = this.me;
    if (me.alive || this.m.phase === "buy" || freeMode(this.m)) return me; // free modes: you respawn in seconds
    // counted, not filtered, and no closure: this runs several times a frame while spectating
    let n = 0;
    for (const p of this.m.players) if (p.team === me.team && p.alive && p.id !== this.local) n++;
    let i = n ? this.spectate % n : -1;
    for (const p of this.m.players) if (p.team === me.team && p.alive && p.id !== this.local && i-- === 0) return p;
    return me;
  }
  nextSpectate() { this.spectate++; }

  // ---- the Charge cam: you and every teammate down, the Charge planted (through the round-end pause) ----
  /** Defenders wiped while it's planted end the round, attackers wiped leave it ticking: both land here. */
  private chargeCam() {
    const m = this.m, me = this.me;
    if (me.alive || freeMode(m) || !m.charge.site) return false; // site: planted this round (startRound clears it)
    for (const p of m.players) if (p.alive && p.team === me.team) return false;
    return true;
  }
  private orbit = { on: false, yaw: 0, pitch: 0, dist: ORBIT.startDist, d: ORBIT.startDist, idle: 0, blend: 1, eye: { x: 0, y: 0, z: 0 }, from: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 } };
  /** Mouse look turns the orbit: controls.yaw/pitch are the camera's own angles (so sounds pan with it too); the wheel zooms. */
  private orbitView(dt: number) {
    const o = this.orbit, ctl = this.controls, view = this.view, c = this.m.charge.pos, boxes = this.m.map.boxes;
    if (!o.on) { // from wherever the camera last was (the teammate you watched, say): behind the Charge, looking into the site
      const cam = this.renderer.camera;
      o.on = true; o.blend = 0; o.idle = 0; o.dist = o.d = ORBIT.startDist; ctl.wheel = 0; ctl.ads = 0;
      o.from.x = cam.position.x; o.from.y = cam.position.y; o.from.z = cam.position.z; o.from.yaw = cam.rotation.y; o.from.pitch = cam.rotation.x;
      ctl.yaw = o.yaw = startYaw(c, this.m.map.spawns.atk[0] ?? c, boxes); ctl.pitch = o.pitch = -ORBIT.startDown;
    }
    if (ctl.yaw !== o.yaw || ctl.pitch !== o.pitch || ctl.wheel) o.idle = 0; else o.idle += dt;
    if (o.idle > ORBIT.idle) ctl.yaw += ORBIT.spin * dt;
    ctl.pitch = Math.max(-ORBIT.maxDown, Math.min(-ORBIT.minDown, ctl.pitch));
    o.dist = Math.max(ORBIT.minDist, Math.min(ORBIT.maxDist, o.dist * Math.exp(ctl.wheel * 0.0015)));
    ctl.wheel = 0;
    o.yaw = ctl.yaw; o.pitch = ctl.pitch;
    o.d += (o.dist - o.d) * Math.min(1, dt * 6); // zoom eases; a wall pulls in at once (orbitEye), then it eases back out
    o.d = orbitEye(c, o.yaw, -o.pitch, o.d, boxes, o.eye);
    o.blend = Math.min(1, o.blend + dt / 0.7);
    const k = o.blend * o.blend * (3 - 2 * o.blend), f = o.from;
    view.eye.x = f.x + (o.eye.x - f.x) * k; view.eye.y = f.y + (o.eye.y - f.y) * k; view.eye.z = f.z + (o.eye.z - f.z) * k;
    view.yaw = f.yaw + Math.atan2(Math.sin(o.yaw - f.yaw), Math.cos(o.yaw - f.yaw)) * k;
    view.pitch = f.pitch + (o.pitch - f.pitch) * k;
    view.target = ""; view.scoped = false; view.zoom = 1; // every body shown (yours too), no viewmodel
  }

  /** The guided training: what you did this frame goes in; the HUD redraws when a step moves on. */
  private tutorial: Tutorial | null = null;
  private casts: AbilityKey[] = []; // your abilities released since the last frame (handle)
  private refused: AbilityKey[] = []; // and those turned down for want of a target
  private coach(dt: number) {
    const t = this.tutorial!, was = t.done;
    t.hero = this.me.hero; // the range's agent swap
    const changed = t.update(senseOf(this.m, this.me, this.controls.yaw, this.controls.pitch, this.casts, this.refused), dt, this.m.time);
    this.casts = []; this.refused = [];
    if (t.done && !was) { save("profile", { ...load("profile"), trained: true }); this.sound.ultReady(); }
    if (changed) this.pushHud();
  }

  private ear = { x: 0, y: 0, z: 0 };
  private fired = new Set<string>();
  /** The heroes talk (audio.ts say): your start, low health, win and loss; everyone's kills and ultimates, from where they stand. */
  private spoke = { start: false, low: false };
  private heroTalk(e: GameEvent, ear: { x: number; y: number; z: number }) {
    const m = this.m, me = this.me, yaw = this.controls.yaw, hear = (p: Player) => (p.id === this.viewTarget().id ? null : p.pos);
    const by = (id: string | null) => { const p = m.players.find((q) => q.id === id); return p?.dummy ? undefined : p; };
    if (e.t === "ability" && e.key === "X") { const p = by(e.id); if (p) void this.sound.say(p.hero, "ult", 2, ear, yaw, hear(p)); }
    else if (e.t === "kill") {
      const p = by(e.killer), mine = p?.id === this.local;
      if (p && e.victim !== e.killer) void this.sound.say(p.hero, mine && this.flair.streak > 2 ? "multi" : "kill", 0.6, ear, yaw, hear(p));
    } else if (e.t === "hit" && e.id === this.local && me.alive && me.hp < 35 && !this.spoke.low) { this.spoke.low = true; void this.sound.say(me.hero, "low", 1); }
    else if (e.t === "respawn" && e.id === this.local || e.t === "phase" && e.phase === "buy") this.spoke.low = false;
    else if (e.t === "match" && this.opts.duel && e.winner !== "draw") void this.sound.say(me.hero, (m.mode === "deathmatch" ? e.top === this.local : e.winner === me.team) ? "win" : "loss", 3);
  }
  private handle(events: GameEvent[]) {
    const m = this.m, me = this.me, view = this.viewTarget(), ear = this.ear; // runs every step: reused, not eyeOf()
    ear.x = view.pos.x; ear.y = view.pos.y + (view.crouching ? MOVE.crouchEye : MOVE.eye); ear.z = view.pos.z;
    if (this.orbit.on) { ear.x = this.orbit.eye.x; ear.y = this.orbit.eye.y; ear.z = this.orbit.eye.z; } // the Charge cam hears from the camera
    const name = (id: string | null) => (id ? m.players.find((p) => p.id === id)?.name ?? "?" : "World");
    const fired = this.fired; // a shotgun blast is many pellet events in one step: one sound
    fired.clear();
    this.footsteps(ear);
    this.reloadSounds(ear);
    this.announcer.step(m, events);
    if (!this.spoke.start) { this.spoke.start = true; void this.sound.say(me.hero, "start", 2); }
    let hits = 0, head = false, killed = false; // a shotgun blast is up to 11 pellet hits in one step: one hit tone, a headshot if any pellet was
    for (const e of events) {
      if (e.t !== "kill") this.heroTalk(e, ear);
      if (e.t === "phase") this.controls.aiming = null; // a placement aimed in the buy phase doesn't carry into combat
      if (e.t === "cast" && e.id === this.local && e.stage === "release") this.casts.push(e.key);
      if (e.t === "refused" && e.id === this.local && e.why === "noTarget") this.refused.push(e.key);
      if (e.t === "hit" && e.by && e.by !== e.id && e.id === this.viewTarget().id) { // damage direction arc
        const from = m.players.find((p) => p.id === e.by)?.pos;
        if (e.id === this.local) this.buzz(35);
        if (from) this.hurt.set(e.by, { from: { ...from }, until: performance.now() + 1200 });
      }
      if (e.t === "shot") { if (!fired.has(e.id)) { fired.add(e.id); this.sound.shot(ear, this.controls.yaw, e.id === this.local ? null : e.from, e.weapon); } }
      else if (e.t === "hit" && e.by === this.local && e.id !== this.local) { hits++; head ||= e.head; }
      else if (e.t === "kill") {
        const killer = m.players.find((p) => p.id === e.killer), victim = m.players.find((p) => p.id === e.victim);
        const rs = this.rs; // highlights: first kill of the round, and a last-ally-standing clutch chance
        if (e.killer !== e.victim && rs.kills === 0) { this.count(e.killer, "fb"); if (e.killer === this.local) this.highlights.firstBloods++; }
        rs.kills++;
        if (victim?.team === me.team && me.alive && !m.players.some((p) => p.alive && p.team === me.team && p.id !== this.local)
          && m.players.some((p) => p.alive && p.team !== me.team)) rs.clutch = true;
        this.feed = [{ id: this.feedId++, killer: name(e.killer), victim: name(e.victim), weapon: WEAPONS[e.weapon]?.name ?? e.weapon, head: e.head, mine: e.killer === this.local, killerTeam: killer?.team ?? 0, at: m.time, killerHero: killer?.hero ?? "", victimHero: victim?.hero ?? "", victimTeam: victim?.team ?? 0, died: e.victim === this.local }, ...this.feed].slice(0, 5);
        const f = this.flair;
        if (e.victim === this.local) f.streak = 0;
        if (e.killer === this.local && victim && victim.team !== me.team) {
          f.streak++; killed = true;
          const foes = m.players.filter((p) => p.team !== me.team && !p.dummy);
          f.kill = { id: this.feedId++, n: f.streak, head: e.head, ace: !freeMode(m) && foes.length > 1 && f.streak >= foes.length && !foes.some((p) => p.alive), at: m.time };
        }
        if (e.killer === this.local && victim && e.victim !== this.local) this.film?.kill(victim.name, (victim.id === "b3" ? 10 : 0) + f.streak + (e.head ? 0.5 : 0)); // b3 wears the friend's name
        if (e.killer === this.local) this.sound.kill(f.streak, e.head);
        this.heroTalk(e, ear); // after the streak is counted
        if (e.victim === this.local && freeMode(m)) this.say(`Killed by ${name(e.killer)} · back in 2 s`, "bad"); // in rounds the "You are out" card says it (Hud.tsx)
      } else if (e.t === "plant") { this.say(`Charge planted at ${e.site}`, sideOf(m, me.team) === "atk" ? "good" : "bad"); this.sound.armed(ear, this.controls.yaw, m.charge.pos); this.objective(e.id, "plant"); }
      else if (e.t === "defuse") { this.say("Charge defused", sideOf(m, me.team) === "def" ? "good" : "bad"); this.objective(e.id, "defuse"); }
      else if (e.t === "explode") this.sound.boom(ear, this.controls.yaw, e.pos);
      else if (e.t === "ability") this.sound.ability(e.kind);
      else if (e.t === "land" || e.t === "burst" || e.t === "broken") this.sound.abilityAt(e.t, e.kind, ear, this.controls.yaw, e.pos, e.t === "burst" ? e.part : 0);
      else if (e.t === "ping" && e.team === me.team) this.sound.ping(e.kind === "enemy");
      else if (e.t === "nogift" && e.id === this.local) this.say(`No teammate can afford a ${WEAPONS[e.weapon]?.name ?? e.weapon}`, "bad");
      else if (e.t === "call" && e.team === me.team) {
        const who = m.players.find((p) => p.id === e.id);
        this.calls = [{ id: this.feedId++, name: who?.name ?? "?", color: heroById(who?.hero ?? "").color, text: CALLS[e.call] ?? "", until: performance.now() + 5000 }, ...this.calls].slice(0, 4);
        this.sound.ping(false);
      }
      else if (e.t === "gift" && e.to === this.local) this.say(`${name(e.id)} bought you a ${WEAPONS[e.weapon]?.name ?? e.weapon}`, "good");
      else if (e.t === "request" && e.id !== this.local && m.players.find((p) => p.id === e.id)?.team === me.team) this.say(`${name(e.id)} asks for a ${WEAPONS[e.weapon]?.name ?? e.weapon}`, "info");
      else if (e.t === "pickup" && e.id === this.local) {
        if (e.item === "orb") this.sound.pickup(); else setTimeout(() => this.sound.reload(ear, this.controls.yaw, null, "rack"), 200); // as the hand closes on it
      }
      else if (e.t === "round") this.endRound(e.winner === me.team, e.reason, e.round); // the round-end card, no banner
      else if (e.t === "phase" && e.phase === "buy" && e.round > 1) { // the Objective banner announces the round
        this.spectate = 0;
        // startRound set the spawn facing; without this the next sample() overwrites it with last round's view.
        this.controls.yaw = me.yaw; this.controls.pitch = 0; this.controls.ads = 0;
      } else if (e.t === "phase" && e.phase === "combat") {
        const rs = this.rs; // what you have going in: the round-end card's money line is the difference
        rs.funds = me.funds; rs.myKills = me.kills; rs.kills = 0; rs.clutch = false; rs.objective = "";
        if (!freeMode(m)) this.flair.streak = 0;
      }
      else if (e.t === "match" && m.mode === "deathmatch") this.say(e.top === this.local ? "Victory · most kills" : e.top ? `${name(e.top)} wins` : "Draw", e.top === this.local ? "good" : "bad", 10);
      else if (e.t === "match") this.say(e.winner === "draw" ? "Draw" : e.winner === me.team ? "Victory" : "Defeat", e.winner === me.team ? "good" : "bad", 10);
    }
    if (killed) this.buzz([18, 40, 45]); else if (hits) this.buzz(12);
    if (hits || killed) {
      if (hits) this.sound.hit(head);
      // restart the marker by swapping between two identical animations: reading offsetWidth here forced a layout.
      // Three tiers: a body hit (white), a headshot (gold), a kill (the red cross replaces the diamond).
      const cl = this.dom.crosshair.classList;
      this.hitAlt = !this.hitAlt;
      cl.remove("hit", "hit2", "kill", "kill2");
      if (head) cl.add("hs"); else cl.remove("hs");
      cl.add(killed ? (this.hitAlt ? "kill2" : "kill") : this.hitAlt ? "hit2" : "hit");
    }
  }

  // HUD flair (HudState.flair): times are match time, so a pause holds them
  private flair = { kill: null as null | { id: number; n: number; head: boolean; ace: boolean; at: number }, gain: null as null | { id: number; amount: number; at: number },
    ult: null as null | { id: number; at: number }, streak: 0, funds: -1, ultWas: false };
  private flairOf(m: Match, me: Player): HudState["flair"] {
    const f = this.flair, now = m.time, cost = heroById(me.hero).abilities.X.cost ?? 6;
    // credits earned (kills, round pay; not refunds in the buy phase): "+200" by the money
    if (f.funds >= 0 && me.funds > f.funds && m.phase !== "buy" && !freeMode(m)) f.gain = { id: this.feedId++, amount: me.funds - f.funds, at: now };
    f.funds = me.funds;
    const ultOn = me.ult >= cost && m.mode !== "deathmatch";
    if (ultOn && !f.ultWas && me.alive && m.mode !== "practice") { f.ult = { id: this.feedId++, at: now }; this.sound.ultReady(); }
    f.ultWas = ultOn;
    if (f.kill && now - f.kill.at > 1.8) f.kill = null;
    if (f.gain && now - f.gain.at > 1.6) f.gain = null;
    if (f.ult && now - f.ult.at > 2.6) f.ult = null;
    const left = m.players.filter((p) => p.alive && p.team !== me.team).length;
    const alone = !freeMode(m) && me.alive && (m.phase === "combat" || m.phase === "planted") && left > 0 && !m.players.some((p) => p.alive && p.team === me.team && p.id !== this.local);
    const { at: _k, ...kill } = f.kill ?? { at: 0 };
    return { kill: f.kill ? (kill as HudState["flair"]["kill"]) : null, gain: f.gain ? { id: f.gain.id, amount: f.gain.amount } : null, ult: f.ult?.id ?? null, clutch: alone ? left : null };
  }

  // This round so far (reset at combat start), the match's highlights, plants + defuses per player, the last round's card.
  private rs = { funds: 0, myKills: 0, kills: 0, clutch: false, objective: "" }; // objective: what paid it ("plant (team)")
  private highlights = { firstBloods: 0, multiKills: 0, clutches: 0 };
  private tally = new Map<string, Tally>(); // first kills, plants, defuses per player: the rules don't count them
  private count(id: string | null, what: keyof Tally) {
    if (!id) return;
    let t = this.tally.get(id);
    if (!t) this.tally.set(id, (t = { fb: 0, plants: 0, defuses: 0 }));
    t[what]++;
  }
  private roundEnd: HudState["roundEnd"] = null;
  private objective(id: string, what: "plant" | "defuse") {
    this.count(id, `${what}s`);
    if (this.m.players.find((p) => p.id === id)?.team === this.me.team) this.rs.objective = id === this.local ? what : `${what} (team)`;
  }
  private mvpOf(p: Player | undefined, damage: number, kills: number): Mvp | null {
    return p ? { name: p.name, hero: p.hero, ally: p.team === this.me.team, kills, damage: Math.round(damage) } : null;
  }
  /** Round event: the funds now include the round's pay, so the money line is the difference from combat start. */
  private endRound(won: boolean, reason: string, round: number) {
    const m = this.m, me = this.me, rs = this.rs;
    const mine = me.kills - rs.myKills;
    if (mine >= 2) this.highlights.multiKills++;
    if (won && rs.clutch) this.highlights.clutches++;
    let best: Player | undefined, dmg = 0, kills = 0; // nobody dealt damage (a quiet time-out): no MVP row
    for (const p of m.players) {
      let d = 0, k = 0;
      for (const id in p.report) { const r = p.report[id]!; d += r.dealt; if (r.killed) k++; }
      if (d > dmg) { best = p; dmg = d; kills = k; }
    }
    // at the credit cap the pay is clipped: round pay comes last, so it gives way first (no "Round −500")
    const total = me.funds - rs.funds, kill = Math.min(mine * ECONOMY.kill, total), objective = Math.min(rs.objective ? ECONOMY.objective : 0, total - kill);
    this.roundEnd = {
      round, won, reason, mvp: this.mvpOf(best, dmg, kills),
      earned: { round: total - kill - objective, kills: kill, objective, total, objectiveFor: rs.objective || "objective" }, nextLoss: ECONOMY.loss[Math.min(m.lossStreak[me.team], 2)]!,
    };
  }
  /** Round i (0-based) of m.rounds: did your team attack? */
  private history(): RoundResult[] {
    const m = this.m, team = this.me.team, swap = MODES[m.mode].swapAfter;
    return m.rounds.map((r, i) => ({ won: r.winner === team, reason: r.reason, atk: (i + 1 <= swap) === (team === 0) }));
  }

  /** Running players make footsteps every ~2 m; walking and crouching are silent. Called once per rule step. */
  private stride = new Map<string, number>();
  // round calls (Attack!, 30 seconds, …): made in the constructor, once `local` is the seat's id (online it isn't "me")
  private announcer!: Announcer;
  private wheel: CommWheel | null = null;
  private call: number | null = null; // picked on the comm wheel, rides along with the next input
  private tac: MapPing | null = null;
  private mark: { x: number; z: number } | null = null; // clicked on the tactical map, rides along like a call
  private calls: { id: number; name: string; color: string; text: string; until: number }[] = [];
  private withCall(inp: InputCommand) {
    if (this.call !== null) { inp.call = this.call; this.call = null; }
    if (this.mark) { inp.mark = this.mark; this.mark = null; }
    return inp;
  }
  private hurt = new Map<string, { from: Vec; until: number }>(); // shooter id → where the shot came from
  private seen = new Map<string, { x: number; z: number; t: number }>(); // enemy id → last spotted spot
  /** Reload handling sounds (mag out / in, the action racked), at the moments reload.ts shows them. */
  private reloadK = new Map<string, number>();
  private reloadSounds(ear: { x: number; y: number; z: number }) {
    const view = this.viewTarget(), now = this.m.time;
    for (const p of this.m.players) {
      const k = reloadProgress(p, now), k0 = this.reloadK.get(p.id) ?? -1;
      this.reloadK.set(p.id, k);
      if (k >= 0) for (const c of reloadCues(heldWeapon(p), k0 < 0 || k0 > k ? -1 : k0, k, wasEmpty(p, heldWeapon(p)))) this.sound.reload(ear, this.controls.yaw, p.id === view.id ? null : p.pos, c);
    }
  }
  private footsteps(ear: { x: number; y: number; z: number }) {
    if (["mirpur", "gulshan2", "uttara"].includes(this.m.map.id)) this.sound.street(ear, this.controls.yaw);
    const view = this.viewTarget();
    for (const p of this.m.players) {
      const speed = Math.hypot(p.vel.x, p.vel.z);
      if (!p.alive || !p.onGround || p.crouching || speed < 3.4) { this.stride.set(p.id, 1.4); continue; }
      const d = (this.stride.get(p.id) ?? 0) + speed * DT;
      this.stride.set(p.id, d >= 2.1 ? 0 : d);
      if (d >= 2.1) this.sound.footstep(ear, this.controls.yaw, p.id === view.id ? null : p.pos);
    }
  }

  private finish() {
    this.recorded = true;
    const m = this.m, me = this.me, them = (1 - me.team) as Team;
    const result = m.mode === "deathmatch" ? (m.result?.top === this.local ? "win" : m.result?.top ? "loss" : "draw")
      : m.result?.winner === "draw" ? "draw" : m.result?.winner === me.team ? "win" : "loss";
    this.over = {
      result, us: m.score[me.team], them: m.score[them], kills: me.kills, deaths: me.deaths, assists: me.assists,
      headshots: me.headshots, accuracy: me.shots ? Math.round((me.hits / me.shots) * 100) : 0, seconds: Math.round(m.time),
      rows: resultRows(m.players, this.tally, me, freeMode(m) ? 0 : m.rounds.length, m.mode === "deathmatch"), highlights: { ...this.highlights }, history: this.history(),
    };
    if (this.film) { this.over.film = this.film; void this.film.finish(); }
    if (this.opts.duel) this.over.duel = duelScore(me); // too short for XP or the match history
    else this.over.xp = recordMatch({ // online too: there's no server, this browser's history is the record
      at: Date.now(), result, score: [this.over.us, this.over.them], hero: me.hero, map: m.map.id, difficulty: this.opts.difficulty,
      kills: me.kills, deaths: me.deaths, assists: me.assists, headshots: me.headshots, seconds: this.over.seconds,
    }, me.shots, me.hits);
    if (!this.opts.duel) this.lineupReady = this.renderer.lineUp(lineOf(this.over.rows, m.mode === "deathmatch"), result);
    this.controls.unlock();
    this.pushHud();
  }
  lineupReady: Promise<void> = Promise.resolve();
  /** The line-up's talk: this hero says it. How long until they speak and for how long; undefined: no sound. */
  lineupSay(id: string, hero: string, line: "win" | "loss") {
    this.renderer.lineupTalk(id);
    return this.sound.say(hero, line, 8);
  }

  private pushHud() {
    const m = this.m, me = this.me, hero = heroById(me.hero), them = (1 - me.team) as Team;
    const target = this.viewTarget(), v = target; // vitals and ammo: whoever's view this is
    const w = currentWeapon(v), ammo = w ? v.ammo[w.id] : undefined;
    const c = m.charge;
    let hint: string | null = null; // Charge prompts and the objective line: `objective` (Objective.tsx)
    const keys = this.opts.settings.keys, atk = sideOf(m, me.team) === "atk";
    if (m.phase === "buy" && me.alive) hint = `${keyLabel(keys.buy)} to buy · test-fire freely, no ammo used · barriers drop at zero`;
    // a defuse let go keeps its half-way save in me.defuse: only show the ring while acting
    const progress = me.plant > 0 ? { label: "Planting", value: me.plant / TIMINGS.plant, left: TIMINGS.plant - me.plant }
      : me.acting && me.defuse > 0 ? { label: "Defusing", value: me.defuse / TIMINGS.defuse, left: TIMINGS.defuse - me.defuse, tick: TIMINGS.defuseHalf / TIMINGS.defuse, saved: me.defuse >= TIMINGS.defuseHalf } : null;
    const now = m.time;
    this.onHud({
      phase: m.phase, phaseT: Math.max(0, m.phaseT), clock: m.clock, round: m.round,
      us: m.score[me.team], them: m.score[them], side: sideOf(m, me.team),
      me: {
        hp: Math.ceil(v.hp), armor: Math.ceil(v.armor), shield: Math.ceil(v.buffs.overshield), funds: me.funds, alive: me.alive,
        weapon: w ? w.name : "Knife", mag: ammo?.mag ?? 0, magSize: w?.mag ?? 0, reserve: ammo?.reserve ?? 0, reloading: v.reloadUntil > now,
        slot: v.slot, hasPrimary: !!me.primary, color: hero.color,
        special: v.special ? { name: heroById(v.hero).abilities.X.name, left: v.special.left, max: v.special.kind === "talons" ? heroById(v.hero).abilities.X.amount ?? 5 : 3, secs: Math.ceil(Math.max(0, v.special.until - now)) } : null,
      },
      abilities: (["C", "Q", "E", "X"] as const).map((k) => {
        const a = hero.abilities[k];
        const base = { key: k, kind: a.kind, name: a.name, desc: a.desc, cd: 0 };
        if (k === "X") return { ...base, count: `${me.ult}/${a.cost}`, ready: me.ult >= (a.cost ?? 6), max: a.cost ?? 6 };
        if (k === "E") return { ...base, count: me.charges.E ? "1" : `${Math.ceil(Math.max(0, me.eReadyAt - now))}s`, ready: me.charges.E > 0, max: 1,
          cd: me.charges.E ? 0 : Math.min(1, Math.max(0, (me.eReadyAt - now) / (a.cooldown || 1))) };
        return { ...base, count: `${me.charges[k]}/${a.max}`, ready: me.charges[k] > 0, price: a.price, max: a.max ?? 1 };
      }),
      team: m.players.filter((p) => p.team === me.team).map((p) => ({ name: p.name, hero: p.hero, color: heroById(p.hero).color, alive: p.alive,
        hp: Math.max(0, Math.ceil(p.hp)), ult: p.ult, ultCost: heroById(p.hero).abilities.X.cost ?? 6, charge: atk && c.state === "carried" && c.carrier === p.id })),
      enemies: m.players.filter((p) => p.team !== me.team).map((p) => ({ hero: p.hero, color: heroById(p.hero).color, alive: p.alive })),
      // lines leave after 6 s of match time; fade = CSS animation-delay for the last 400 ms, fixed when first shown
      feed: (this.feed = this.feed.filter((k) => { k.fade ??= Math.max(0, 5.6 - (m.time - k.at)); return m.time - k.at < 6; })),
      banner: this.banner && performance.now() < this.banner.until ? { text: this.banner.text, tone: this.banner.tone } : null,
      progress, hint, take: false, pickup: null,
      aiming: this.controls.aiming ? { name: hero.abilities[this.controls.aiming].name, key: keyLabel(keys[`ability${this.controls.aiming}`]), turn: hero.abilities[this.controls.aiming].kind === "wall" } : null,
      keys: { use: keyLabel(keys.use), reload: keyLabel(keys.reload), primary: keyLabel(keys.primary), sidearm: keyLabel(keys.sidearm), knife: keyLabel(keys.knife), drop: keyLabel(keys.drop), reset: keyLabel(keys.reset), ult: keyLabel(keys.abilityX) },
      buyOpen: this.buyOpen, boardOpen: this.boardOpen || m.over, paused: this.paused, locked: this.controls.locked, flair: this.flairOf(m, me), status: statusOf(v, now),
      tutorial: this.tutorial?.view((a) => keyLabel(keys[a])) ?? null,
      net: this.opts.online ? { ping: this.ping, lost: this.lost, host: this.opts.online.host } : undefined,
      board: m.players.map((p) => {
        const ally = p.team === me.team;
        return { id: p.id, name: p.name, hero: p.hero, color: heroById(p.hero).color, team: p.team, alive: p.alive, kills: p.kills, deaths: p.deaths, assists: p.assists, funds: p.funds, me: p.id === this.local,
          damage: Math.round(p.damage), ult: p.ult, ultCost: heroById(p.hero).abilities.X.cost ?? 6,
          weapon: ally && p.primary ? WEAPONS[p.primary]?.name ?? p.primary : null, armor: ally ? Math.ceil(p.armor) : 0, charge: ally && atk && c.state === "carried" && c.carrier === p.id };
      }),
      spectating: target.id !== this.local ? { name: target.name, hero: target.hero } : null,
      chargeCam: this.chargeCam(),
      over: this.over,
      history: this.history(), bought: { ...me.bought }, lossBonus: ECONOMY.loss[Math.min(m.lossStreak[me.team], 2)]!,
      roundEnd: m.phase === "end" ? this.roundEnd : null,
      dots: m.players.filter((p) => p.team === me.team || p.buffs.revealed > now || (p.alive && this.visibleToTeam(p)))
        .map((p) => ({ x: p.pos.x, z: p.pos.z, ally: p.team === me.team, alive: p.alive, me: p.id === this.local, yaw: p.yaw })),
      view: { x: target.pos.x, z: target.pos.z, yaw: target.id === this.local ? this.controls.yaw : target.yaw },
      // hidden from defenders: no coordinates either (a 0,0 that nothing draws), or a DOM peek finds the carrier
      charge: (hasCharge(m.mode) && sideOf(m, me.team) === "atk") || c.state === "planted" ? { x: c.state === "carried" ? (m.players.find((p) => p.id === c.carrier)?.pos.x ?? c.pos.x) : c.pos.x, z: c.state === "carried" ? (m.players.find((p) => p.id === c.carrier)?.pos.z ?? c.pos.z) : c.pos.z, state: c.state } : { x: 0, z: 0, state: "hidden" },
      owned: { primary: me.primary, sidearm: me.sidearm, armor: me.armor, charges: { C: me.charges.C, Q: me.charges.Q } },
      scope: aimOf(target).scoped ? aimOf(target).zoom : 0,
      hero: me.hero,
      practiceOpts: m.practice ? { ...m.practice, open: this.practiceOpen } : null,
      map: m.map.id,
      tac: { open: !!this.tac?.open, x: this.tac?.x ?? 0, z: this.tac?.z ?? 0 },
      objective: objectiveOf(m, this.local, this.renderer.camera, this.opts.settings.keys.use),
      ...this.extras(),
    });
  }

  /** Enemies on the minimap: only those an ally can see right now. */
  private visibleToTeam(enemy: Player) {
    return enemy.spotted > this.m.time;
  }

  /** Combat report, minimap pings and Cells, plus pick-up hints and progress. */
  private extras(): Pick<HudState, "report" | "pings" | "orbs" | "ghosts" | "hurt" | "mates" | "request" | "mode" | "mapName" | "wheel" | "calls" | "practice">
    & Partial<Pick<HudState, "duel" | "hint" | "take" | "cell" | "pickup" | "progress" | "dots" | "us" | "them">> {
    const m = this.m, me = this.me, nowMs = performance.now(), key = (a: keyof Settings["keys"]) => keyLabel(this.opts.settings.keys[a]);
    const out: ReturnType<LocalGame["extras"]> = { report: null, pings: [], orbs: [], ghosts: [], hurt: [], mates: [], request: null, mode: m.mode, mapName: m.map.name, wheel: { open: !!this.wheel?.open, sel: this.wheel?.sel ?? -1 }, calls: [], practice: null };
    this.calls = this.calls.filter((c) => c.until > nowMs);
    out.calls = this.calls;
    if (m.mode === "practice") {
      out.practice = m.players.filter((p) => p.dummy).map((d) => {
        const r = me.report[d.id];
        const b = d.buffs, fx: string[] = [];
        if (d.alive) {
          if (b.slow > m.time + TAG_SLOW) fx.push("slowed"); // more than a bullet's tag
          if (b.blind > m.time) fx.push("blind");
          if (b.revealed > m.time) fx.push("revealed");
          if (b.detained > m.time) fx.push("detained");
          if (b.exposed > m.time) fx.push("exposed");
          if (b.concussed > m.time) fx.push("dazed");
          if (b.tethered > m.time) fx.push("pinned");
          if (b.mired > m.time || b.pulled > m.time) fx.push(b.pulled > m.time ? "dragged" : "slowed");
          if (m.effects.some((e) => e.kind === "fire" && Math.hypot(e.pos.x - d.pos.x, e.pos.z - d.pos.z) <= e.radius)) fx.push("burning");
        }
        return { id: d.id, label: d.name, dealt: Math.round(r?.dealt ?? 0), hits: r?.hitsDealt ?? 0, heads: r?.heads ?? 0, last: Math.round(r?.last ?? 0), alive: d.alive, fx };
      });
      if (me.alive) out.hint = `${key("buy")}: any gun, free · ${key("reset")} resets targets and cooldowns · P: agents and options`;
    }
    if (m.mode === "deathmatch") {
      out.dots = [{ x: me.pos.x, z: me.pos.z, ally: true, alive: me.alive, me: true }];
      out.us = me.kills;
      out.them = Math.max(0, ...m.players.filter((p) => p.id !== this.local).map((p) => p.kills)); // the best of the rest
      if (this.opts.duel) out.duel = { score: duelScore(me), rival: this.opts.duel.rival };
      if (me.alive) out.hint = this.opts.duel ? `${key("buy")}: swap your gun, free` : `${key("buy")}: any gun, free · first to ${MODES.deathmatch.winKills} kills`;
    }
    if (m.mode === "teamdm" && me.alive) out.hint = `${key("buy")}: any gun, free · first team to ${MODES.teamdm.winKills} kills`;
    const show = !freeMode(m) && (m.phase === "end" || m.phase === "over" || (!me.alive && m.phase !== "buy")); // free modes: no rounds to report
    if (show) {
      const by = me.killedBy && m.players.find((p) => p.id === me.killedBy!.id);
      out.report = {
        rows: m.players.filter((p) => p.team !== me.team).map((p) => ({
          ...(me.report[p.id] ?? { dealt: 0, hitsDealt: 0, taken: 0, hitsTaken: 0, killed: false, killedMe: false }),
          name: p.name, hero: p.hero, color: heroById(p.hero).color, alive: p.alive,
        })),
        killedBy: by ? { name: by.name, hero: by.hero, color: heroById(by.hero).color, weapon: WEAPONS[me.killedBy!.weapon]?.name ?? me.killedBy!.weapon, hp: me.killedBy!.hp } : null,
      };
    }
    out.pings = m.pings.filter((g) => g.team === me.team).map((g) => ({ x: g.pos.x, z: g.pos.z, enemy: g.kind === "enemy" }));
    out.orbs = m.orbs.filter((o) => !o.taken).map((o) => ({ x: o.pos.x, z: o.pos.z }));
    const GHOST = 4;
    for (const p of m.players) {
      if (p.team === me.team) continue;
      if (!p.alive) this.seen.delete(p.id);
      else if (p.spotted > m.time || p.buffs.revealed > m.time) this.seen.set(p.id, { x: p.pos.x, z: p.pos.z, t: m.time });
      else { const g = this.seen.get(p.id); if (g && m.time - g.t < GHOST) out.ghosts.push({ x: g.x, z: g.z, fade: 1 - (m.time - g.t) / GHOST }); }
    }
    const view = this.viewTarget(), yaw = view.id === this.local ? this.controls.yaw : view.yaw;
    for (const [id, h] of this.hurt) {
      if (nowMs > h.until) { this.hurt.delete(id); continue; }
      const dx = h.from.x - view.pos.x, dz = h.from.z - view.pos.z;
      const ahead = dx * -Math.sin(yaw) + dz * -Math.cos(yaw), right = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
      out.hurt.push({ angle: Math.atan2(right, ahead), fade: Math.min(1, (h.until - nowMs) / 600) });
    }
    out.mates = m.players.filter((p) => p.team === me.team && p.id !== this.local)
      .map((p) => ({ name: p.name, hero: p.hero, color: heroById(p.hero).color, weapon: p.primary ? WEAPONS[p.primary]?.name ?? p.primary : null, armor: Math.ceil(p.armor), funds: p.funds }));
    out.request = me.request?.weapon ?? null;
    if (!me.alive) return out;
    const close = (at: { x: number; z: number }, r: number) => Math.hypot(at.x - me.pos.x, at.z - me.pos.z) < r;
    const carrying = m.charge.state === "carried" && m.charge.carrier === this.local;
    const drop = m.phase === "over" ? null : nearestDrop(m, me, TAKE_REACH);
    if (drop) { const w = WEAPONS[drop.weapon]!, old = w.slot === "primary" ? me.primary : me.sidearm; out.pickup = { id: drop.weapon, name: w.name, cls: w.cls, swap: old && (WEAPONS[old]?.name ?? old) }; }
    if (me.orbT > 0) out.progress = { label: "Taking Cell", value: me.orbT / ORB_TIME, left: ORB_TIME - me.orbT };
    else if (!carrying && out.orbs.some((o) => close(o, 1.3)) && m.phase !== "buy") { out.take = out.cell = true; out.hint = null; }
    else if (drop) { out.take = true; out.hint = null; }
    else if (m.phase === "buy" && carrying) out.hint = `${key("buy")} to buy · ${key("drop")} drops the Charge for a teammate · test-fire freely`;
    else if (m.phase === "buy" && me.primary && me.slot === "primary") out.hint = `${key("buy")} to buy · ${key("drop")} drops your gun for a teammate · test-fire freely`;
    return out;
  }
}
