// A party lobby without the transport: up to 6 players, 3 a side, everyone ready before the host (the first to join)
// starts hero select; then no two teammates on one hero, and Lock In fixes yours. A peer-to-peer host runs it in its
// tab; guests only see `view()`.
import { HEROES } from "./data";
import type { Seat } from "./room";

/** away: their connection is gone and the seat is kept for them · loaded: they stand in the match, everything downloaded */
export interface Member extends Seat { ready: boolean; joined: number; locked: boolean; away: boolean; loaded: boolean; }
export type PartyView = (Member & { host: boolean })[];

export class PartyCore {
  /** in join order: members[0] is the host */
  members: Member[] = [];

  /** A player arrives (or comes back under the same id). Returns why not, or null. */
  join(pid: string, name: string, now: number): string | null {
    if (this.find(pid)) return null;
    if (this.members.length >= 6) return "This party is full.";
    const team: 0 | 1 = this.on(0).length < 3 ? 0 : 1;
    this.members.push({ pid, name: name.trim().slice(0, 16) || "Player", team, hero: this.freeHero(team, pid), ready: false, joined: now, locked: false, away: false, loaded: false });
    return null;
  }

  leave(pid: string) { this.members = this.members.filter((m) => m.pid !== pid); }

  /**
   * A guest's (or the host's) change. `selecting`: hero select is on (hero and lock count; team and ready don't).
   * Anything else, or a rule it breaks, changes nothing.
   */
  apply(pid: string, msg: unknown, selecting = false) {
    const me = this.find(pid);
    if (!me || !msg || typeof msg !== "object") return;
    const o = msg as { t?: unknown; hero?: unknown; team?: unknown; ready?: unknown };
    const mates = (team: number) => this.members.filter((m) => m.team === team && m.pid !== pid);
    if (selecting) {
      if (me.locked) return;
      // a teammate's locked hero is theirs; one they only hover is still yours to take (they move on)
      if (o.t === "hero" && HEROES.some((h) => h.id === o.hero) && !mates(me.team).some((m) => m.locked && m.hero === o.hero)) me.hero = o.hero as string;
      if (o.t === "lock" && !mates(me.team).some((m) => m.locked && m.hero === me.hero)) me.locked = true;
      return;
    }
    if (o.t === "team" && (o.team === 0 || o.team === 1) && mates(o.team).length < 3) {
      me.team = o.team;
      if (mates(me.team).some((m) => m.hero === me.hero)) me.hero = this.freeHero(me.team, pid);
    }
    if (o.t === "ready") me.ready = o.ready === true;
  }

  /** Why `pid` can't start now, or null. */
  cantStart(pid: string): string | null {
    if (this.members[0]?.pid !== pid) return "Only the host can start.";
    if (!this.members.every((m) => m.ready)) return "Everyone has to be ready.";
    return null;
  }

  /** Hero select starts: nobody is locked; a hover a teammate also holds moves to a free hero. */
  beginSelect() {
    for (const m of this.members) m.locked = false;
    for (const m of this.members) if (this.members.some((o) => o !== m && o.team === m.team && o.hero === m.hero && o.joined < m.joined)) m.hero = this.freeHero(m.team, m.pid);
  }

  /** Everyone who is here locked in (select can end early). */
  get allLocked() { return this.members.every((m) => m.locked || m.away); }

  /** Time's up: everyone locks what they hover; a clash with a locked teammate takes a free hero. */
  lockAll() {
    for (const m of [...this.members].sort((a, b) => Number(b.locked) - Number(a.locked))) {
      if (m.locked) continue;
      if (this.members.some((o) => o !== m && o.team === m.team && o.locked && o.hero === m.hero)) m.hero = this.freeHero(m.team, m.pid, true);
      m.locked = true;
    }
  }

  /** The seats for the match; everyone has to ready up (and lock in) again for the next one. */
  seat(): Seat[] {
    const seats = this.members.map(({ pid, name, hero, team }) => ({ pid, name, hero, team }));
    for (const m of this.members) { m.ready = false; m.locked = false; m.loaded = false; }
    return seats;
  }

  view(): PartyView { return this.members.map((m, i) => ({ ...m, host: i === 0 })); }

  private find(pid: string) { return this.members.find((m) => m.pid === pid); }
  private on(team: number) { return this.members.filter((m) => m.team === team); }
  private freeHero(team: number, pid: string, lockedOnly = false) {
    const taken = new Set(this.members.filter((m) => m.team === team && m.pid !== pid && (!lockedOnly || m.locked)).map((m) => m.hero));
    return HEROES.find((h) => !taken.has(h.id))!.id;
  }
}
