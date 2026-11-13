// Agent select: what the ability on show does, in plain words with the real numbers (data.ts), under the 3D demo.
import type { Ability, AbilityKey } from "@breachline/game";
import { AbilityIcon } from "./AbilityIcon";
import "./ability-preview.css";

const s = (n: number | undefined) => `${n ?? 0} s`;
const m = (n: number | undefined) => `${n ?? 0} m`;

/** One or two sentences: how you use it and what it does. Rule constants not in data.ts are noted from match.ts. */
export function explain(a: Ability): string {
  const thrown = a.range ? `Throw it up to ${m(a.range)}: ` : "";
  switch (a.kind) {
    case "smoke": return `Aim it up to ${m(a.range)} away (a ring shows where): a ${m(a.radius)} cloud blocks all sight through it for ${s(a.duration)}.`;
    case "flash": return `${thrown}it curves toward the side you strafe and pops a moment later, blinding anyone within ${m(a.radius)} who is looking at it for up to ${s(a.duration)}. Turn away to dodge it.`;
    case "slow": return `${thrown}a ${m(a.radius)} rain puddle for ${s(a.duration)}. Enemies in it move at half speed and can't jump: easy to hit, slow to escape.`;
    case "fire": return `${thrown}the floor within ${m(a.radius)} burns for ${s(a.duration)}, ${a.amount} damage per second to enemies inside. Burns their devices too.`;
    case "trap": return `A tripwire. Aim at a wall or crate side within ${m(a.range)} (a line shows the wire) and click: it runs across to the facing wall, up to ${m(a.radius)}. The first enemy to walk through it is pinned in place for ${s(a.duration)} (they can still shoot), it clanks, and your team sees where. Shoot a rivet head to break one.`;
    case "wall": return `Aim (a see-through wall shows where), right-click to turn it, click to raise a ${m(a.amount)} wide, 3 m high steel wall up to ${m(a.range)} ahead. It stands ${s(a.duration)} or until shot down (600 damage).`;
    case "reveal":
      if ((a.radius ?? 0) >= 999) return `Every enemy on the map shows through walls for ${s(a.duration)}.`;
      return `Fire a lamp-dart up to ${m(a.range)}: it sticks and pulses twice. Enemies within ${m(a.radius)} that it can see show through walls for 2 s. Enemies can shoot it out.`;
    case "haste": return `Burn hotter for ${s(a.duration)}: you run 20% faster and reload and swap weapons 30% faster. Your screen edges glow while it lasts.`;
    case "dash": return `Dash 7 m in 0.2 s the way you're moving (forward if standing). Two kills recharge it at once.`;
    case "heal": return `Heals the ally you aim at within ${m(a.range)} by ${a.amount} HP over ${s(a.duration)}, or yourself by half that.`;
    case "shield": return `Gives you, or the ally you aim at within ${m(a.range)}, a ${a.amount}-point shield on top of health for ${s(a.duration)}.`;
    case "furnace": return `For ${s(a.duration)} you fire faster, and every kill refills your health to 100, refills your magazine and adds 4 s.`;
    case "launch": return `Launch yourself straight up about 2.6 m: onto cover, or over a fight to shoot down into it.`;
    case "talons": return `Swap your gun for ${a.amount} throwing blades for ${s(a.duration)}. Each blade flies where you aim: ${150} to the head, 55 to the body, perfectly accurate standing still. A kill refills all of them.`;
    case "cluster": return `${thrown}it bounces once and bursts after 1.2 s: up to ${a.amount} damage within ${m(a.radius)} (a red ring shows the reach), then three bomblets pop around it for 25 more.`;
    case "pull": return `${thrown}a whirlpool forms after 0.8 s and drags enemies within ${m(a.radius)} toward its centre for ${s(a.duration)}.`;
    case "shift": return `Aim anywhere up to ${m(a.range)} (a marker shows where) and click: you sink for 2 s while a shade rises there for everyone to see, then come up at that spot.`;
    case "moth": return `${thrown}it crawls after the nearest enemy within 20 m. When it reaches them they take 25% more damage for ${s(a.duration)}. One bullet kills it.`;
    case "concuss": return `Aim at a spot behind cover up to ${m(a.range)} away (a ring shows where) and click. The blast goes through the first wall: after a 1 s glow it deals 15 damage and dazes everyone within ${m(a.radius)} for ${s(a.duration)} (wild aim, no scope, no jumping). Use it to flush someone holding a corner.`;
    case "lance": return `For 6 s your hand calls 3 beams. Each one shows its line for 0.6 s, then deals ${a.amount ?? 75} damage to everyone on the 60 m line, through every wall.`;
    case "turret": return `Aim (a ring shows where) and click to place a sentry within 5 m, facing where you look. It unfolds for 1.5 s (amber eye), then arms (red eye) and shoots enemies in front of it within ${m(a.range)}: ${a.amount} damage, 5 shots a second. It has 150 health: bullets, blasts, fire and beams destroy it.`;
    case "thorns": return `${thrown}brambles cover ${m(a.radius)} for ${s(a.duration)}. Enemies running through take 6 damage per metre, walking 2, crouching nothing.`;
    case "detain": return `${thrown}the anvil sounds an alarm for 4 s inside a red ${m(a.radius)} ring. If nobody destroys it, every enemy inside can't shoot, use abilities or plant for ${s(a.duration)}.`;
    case "revive": return `Aim at a fallen teammate within ${m(a.range)} and hold still for 1.5 s: they stand back up with ${a.amount ?? 60} HP and their guns. Once a round.`;
    default: return a.desc;
  }
}

/** How you get it: credits and charges, a free cooldown, or ultimate points. */
export function costOf(a: Ability): string {
  if (a.cost) return `Ultimate · ${a.cost} points`;
  if (a.cooldown) return `Free · recharges in ${a.cooldown} s`;
  return `${a.price ?? 0} credits${a.max ? ` · hold up to ${a.max}` : ""}`;
}

export function AbilityPreview({ ability, k }: { ability: Ability; k: AbilityKey }) {
  return (
    <div className="ap-caption" key={ability.name} aria-live="polite">
      <span className="ap-glyph"><AbilityIcon kind={ability.kind} size={26} /></span>
      <div>
        <div className="ap-head"><b>{ability.name}</b><kbd>{k}</kbd><small>{costOf(ability)}</small></div>
        <p>{explain(ability)}</p>
      </div>
    </div>
  );
}
