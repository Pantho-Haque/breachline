// Who did what in a finished match: every player in one list, both teams together, best first (the end screens).
import type { Player, Team } from "@tokkor/game";

/** What the rules don't count, heard from the events. A player who rejoined online has only what came after. */
export interface Tally { fb: number; plants: number; defuses: number }
export interface ResultRow extends Tally {
  id: string; name: string; hero: string; team: Team; ally: boolean; me: boolean; weapon: string;
  rank: number; score: number; kills: number; deaths: number; assists: number; damage: number;
  mvp: "match" | "team" | null;
}
/** Points: a kill 150, each point of damage 1, a plant or defuse 100, an assist 25. */
const points = (p: Player, t: Tally) => p.kills * 150 + p.damage + 100 * (t.plants + t.defuses) + 25 * p.assists;

/** `rounds`: the score shown is per round (0: a mode without rounds, the whole match). `ffa`: kills decide the order, as they do the match. */
export function resultRows(players: Player[], tally: Map<string, Tally>, me: Player, rounds: number, ffa: boolean): ResultRow[] {
  const all = players.filter((p) => !p.dummy).map((p) => { const t = tally.get(p.id) ?? { fb: 0, plants: 0, defuses: 0 }; return { p, t, pts: points(p, t) }; });
  all.sort((a, b) => (ffa ? b.p.kills - a.p.kills : 0) || b.pts - a.pts); // a tie keeps the roster's order
  const best = new Set<Team>();
  return all.map(({ p, t, pts }, i) => {
    const first = !best.has(p.team);
    best.add(p.team);
    return {
      id: p.id, name: p.name, hero: p.hero, team: p.team, ally: ffa ? p === me : p.team === me.team, me: p === me, weapon: p.primary ?? p.sidearm, ...t,
      rank: i + 1, score: Math.round(pts / (rounds || 1)), kills: p.kills, deaths: p.deaths, assists: p.assists, damage: Math.round(p.damage),
      mvp: pts <= 0 ? null : i === 0 ? "match" : first && !ffa ? "team" : null, // nobody scored (all time-outs): none
    };
  });
}

/** Who stands in the line-up, left to right, the best in the middle: your own team, or the first three when everyone plays alone. */
export function lineOf(rows: ResultRow[], ffa: boolean): ResultRow[] {
  const [a, b, c] = ffa ? rows : rows.filter((r) => r.ally);
  return [b, a, c].filter((r) => !!r);
}
