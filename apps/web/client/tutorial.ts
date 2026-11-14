// Guided training in the practice range (/play?mode=practice&tutorial=1): one step at a time, each done by doing it
// (looking, moving, jumping, buying, shooting targets, aiming, reloading, swapping, abilities). The game feeds it what
// your player did each frame; the HUD shows the current step (TutorialCard).
import { heroById, type AbilityKey, type Match, type Player } from "@breachline/game";
import type { Action } from "@/lib/storage";

/** What the player is doing this frame (game.ts builds it from the match). */
export interface Sense {
  yaw: number; pitch: number; x: number; z: number; onGround: boolean; vy: number; crouching: boolean;
  ads: number; reloading: boolean; slot: string; hasPrimary: boolean; hits: number; heads: number; ult: number;
  /** Abilities released this frame. */
  cast: AbilityKey[];
  /** Abilities pressed this frame that the rules turned down for want of a target (a revive with no one down). */
  refused: AbilityKey[];
}
/** What `me` is doing in `m` this frame: your view's yaw and pitch (the controls'), the abilities you released. */
export function senseOf(m: Match, me: Player, yaw: number, pitch: number, cast: AbilityKey[], refused: AbilityKey[] = []): Sense {
  let hits = 0, heads = 0; // on the range's targets (your combat report on each)
  for (const p of m.players) if (p.dummy) { const r = me.report[p.id]; hits += r?.hitsDealt ?? 0; heads += r?.heads ?? 0; }
  return {
    yaw, pitch, x: me.pos.x, z: me.pos.z, onGround: me.onGround, vy: me.vel.y, crouching: me.crouching, ads: me.ads,
    reloading: me.reloadUntil > m.time, slot: me.slot, hasPrimary: !!me.primary, hits, heads, ult: me.ult, cast, refused,
  };
}
type Keys = (a: Action) => string;
interface Step {
  id: string; title: string; text: (k: Keys, hero: string) => string;
  /** what this frame adds to the step's counter; done at `goal` */
  goal: number; count: (s: Sense, prev: Sense, dt: number) => number;
  unit?: string;
}

const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export const STEPS: Step[] = [
  { id: "look", title: "Look around", text: () => "Move the mouse to look around.", goal: 3, count: (s, p) => turn(s.yaw, p.yaw) + Math.abs(s.pitch - p.pitch) },
  { id: "move", title: "Move", text: (k) => `Walk with ${k("forward")} ${k("left")} ${k("back")} ${k("right")}.`, goal: 8, unit: "m", count: (s, p) => Math.min(1, Math.hypot(s.x - p.x, s.z - p.z)) },
  { id: "jump", title: "Jump", text: (k) => `Press ${k("jump")} to jump.`, goal: 1, count: (s, p) => (p.onGround && !s.onGround && s.vy > 0 ? 1 : 0) },
  { id: "crouch", title: "Crouch", text: (k) => `Hold ${k("crouch")} to crouch: a smaller target with a steadier aim.`, goal: 0.4, count: (s, _p, dt) => (s.crouching ? dt : 0) },
  { id: "buy", title: "Buy a gun", text: (k) => `Press ${k("buy")} and pick any primary gun (a rifle is a good start). Guns are free on the range; in a match you buy them with credits each round.`, goal: 1, count: (s) => (s.hasPrimary ? 1 : 0) },
  { id: "shoot", title: "Shoot the targets", text: () => "Click to fire at the targets ahead. Stop moving before you shoot: running spoils your aim.", goal: 5, unit: "hits", count: (s, p) => Math.max(0, s.hits - p.hits) },
  { id: "head", title: "Go for the head", text: () => "Aim at a target's head: a headshot does several times the damage.", goal: 1, count: (s, p) => Math.max(0, s.heads - p.heads) },
  { id: "aim", title: "Aim down sights", text: () => "Hold right mouse to aim down the sights, and land 2 hits while aimed.", goal: 2, unit: "hits", count: (s, p) => (s.ads > 0 ? Math.max(0, s.hits - p.hits) : 0) },
  { id: "reload", title: "Reload", text: (k) => `Press ${k("reload")} to reload. Reload in cover, not mid-fight.`, goal: 1, count: (s) => (s.reloading ? 1 : 0) },
  { id: "swap", title: "Switch weapons", text: (k) => `${k("sidearm")} takes out your sidearm, ${k("knife")} the knife (you run faster with it), ${k("primary")} back to your primary.`, goal: 1, count: (s, p) => (s.slot === "primary" && p.slot !== "primary" ? 1 : 0) }, // back to the rifle: you left it first
  { id: "ability", title: "Use an ability", text: (k) => `Press ${k("abilityC")}, ${k("abilityQ")} or ${k("abilityE")}. Some fire at once; others show where they'll land: click to throw.`, goal: 1, count: (s) => (s.cast.some((c) => c !== "X") ? 1 : 0) },
  { id: "ult", title: "Your ultimate", goal: 1, count: (s, p) => (s.cast.includes("X") || s.refused.includes("X") || s.ult < p.ult ? 1 : 0),
    text: (k, hero) => {
      const x = heroById(hero).abilities.X;
      return x.kind === "revive" // Second Spring needs a fallen teammate: the range has none, so trying it is the lesson
        ? `Press ${k("abilityX")}: ${x.name} brings a fallen teammate back. There's nobody down on the range, so it won't go off here. In a match it charges from kills, deaths and Cells.`
        : `Press ${k("abilityX")}: ${x.name}. In a match it charges from kills, deaths and Cells; here it's always ready.`;
    } },
];

export interface TutorialView { n: number; total: number; id: string; title: string; text: string; progress: number; count: string | null; done: boolean }

export class Tutorial {
  /** `hero`: whose abilities the cards name (the range's agent swap changes it). */
  constructor(public hero = "kestrel") {}
  step = 0;
  private n = 0;
  private prev: Sense | null = null;
  private doneAt = 0; // a finished step lingers ticked for a moment before the next shows
  get done() { return this.step >= STEPS.length; }

  /** Feeds one frame; true when what the card shows changed (a step finished or its counter moved). */
  update(s: Sense, dt: number, now: number): boolean {
    const prev = this.prev ?? s;
    this.prev = { ...s, cast: [], refused: [] };
    if (this.done) return false;
    if (this.doneAt) {
      if (now - this.doneAt < 0.8) return false;
      this.doneAt = 0; this.step++; this.n = 0;
      return true;
    }
    const st = STEPS[this.step]!, before = this.shown();
    this.n += st.count(s, prev, dt);
    if (this.n >= st.goal) { this.n = st.goal; this.doneAt = now; return true; }
    return this.shown() !== before;
  }

  /** The step's counter as the card shows it (whole units: the card redraws only when this changes). */
  private shown() { const st = STEPS[this.step]; return st?.unit ? Math.floor(this.n) : Math.floor((this.n / (st?.goal ?? 1)) * 10); }

  view(keys: Keys): TutorialView {
    const total = STEPS.length;
    if (this.done) return { n: total, total, id: "done", title: "Training complete", text: "You know the basics. Next: a match against bots, where you buy guns each round and plant or defuse the Charge.", progress: 1, count: null, done: true };
    const st = STEPS[this.step]!;
    return {
      n: this.step + 1, total, id: st.id, title: st.title, text: st.text(keys, this.hero), progress: this.n / st.goal,
      count: st.unit ? `${Math.floor(this.n)} / ${st.goal} ${st.unit}` : null, done: !!this.doneAt,
    };
  }
}
