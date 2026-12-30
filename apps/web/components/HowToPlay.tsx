"use client";
// How to Play: the rules, read from the game's own numbers, and your key bindings (remapped keys highlighted).
import { useEffect, useState } from "react";
import Link from "next/link";
import { ECONOMY, MAPS, MODES, ORB_TIME, TIMINGS, WEAPONS, type Mode } from "@tokkor/game";
import { keyLabel } from "@/client/objective";
import { isTouch } from "@/lib/touch";
import { DEFAULT_KEYS, DEFAULTS, load, type Action } from "@/lib/storage";
import { useLang } from "@/lib/lang";
import { SideGlyph } from "./AbilityIcon";
import { RulesBn, ThumbsBn } from "./HowToPlayBn";
import { MapPreview } from "./MapPreview";
import "./objective.css";
import "./onboarding.css";

const ACTIONS: [Action, string][] = [
  ["forward", "Move forward"], ["back", "Move back"], ["left", "Strafe left"], ["right", "Strafe right"], ["jump", "Jump"],
  ["crouch", "Crouch"], ["walk", "Walk (silent)"], ["reload", "Reload"], ["use", "Plant / defuse / pick up"], ["dropCharge", "Drop the Charge"], ["buy", "Buy menu"],
  ["scoreboard", "Scoreboard"], ["primary", "Primary"], ["sidearm", "Sidearm"], ["knife", "Knife"], ["abilityC", "Ability C"],
  ["abilityQ", "Ability Q"], ["abilityE", "Signature E"], ["abilityX", "Ultimate X"], ["ping", "Ping a spot"], ["drop", "Drop the Charge / your gun"], ["aim", "Scope in / out (touchpad)"], ["fire", "Shoot (touchpad)"], ["inspect", "Look over your gun"],
  ["comms", "Comm wheel (hold)"], ["tacmap", "Tactical map"], ["reset", "Reset targets (practice)"],
];

/** A phone plays with its thumbs: no keys. */
function Thumbs() {
  return (
    <div className="thumbs">
      <section>
        <h2>Your thumbs</h2>
        <dl>
          <dt>Left stick</dt><dd>Push it to walk. Let go and you keep walking, so the thumb is free to turn; tap the stick to stop</dd>
          <dt>Anywhere else</dt><dd>Slide to look around, with either thumb</dd>
          <dt>Red button</dt><dd>Hold to shoot, slide to aim</dd>
        </dl>
      </section>
      <section>
        <h2>The small buttons</h2>
        <dl>
          <dt>Circle and plus</dt><dd>Zoom in, tap again to zoom out</dd>
          <dt>Arrows up, down</dt><dd>Jump; crouch (tap again to stand)</dd>
          <dt>Round arrow</dt><dd>Reload</dd>
          <dt>Gun</dt><dd>Change weapon</dd>
          <dt>Eye</dt><dd>Look over your gun</dd>
        </dl>
        <p>In <b>Settings</b> you can move the buttons, shoot automatically, add a left fire button or aim by tilting the phone.</p>
      </section>
      <section>
        <h2>The duel</h2>
        <p>75 seconds, everyone against everyone. Everyone who glows is an enemy.</p>
        <p><b>+100</b> a kill · <b>+25</b> a headshot · <b>−25</b> when you die</p>
        <p>You can&apos;t be hurt for 3 seconds after you come back, until you shoot.</p>
      </section>
      <section>
        <h2>3v3 against bots</h2>
        <dl>
          <dt>Shop</dt><dd>Before each round: tap to buy, tap again to sell</dd>
          <dt>Top row</dt><dd>Your four abilities. If a shape shows, the red button places it; tap the ability again to cancel</dd>
          <dt>Yellow button</dt><dd>Hold it to plant, defuse or pick up. It shows when you can</dd>
        </dl>
        <p>Attackers plant the Charge at A or B. Defenders stop them, or defuse it.</p>
      </section>
      <section>
        <h2>Dare a friend</h2>
        <p>Your best kill becomes a funny video. Send it with your link: your friend gets the same map and the same enemies, and tries to beat your score.</p>
      </section>
    </div>
  );
}

export function HowToPlay() {
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(isTouch()), []);
  const [keys, setKeys] = useState(DEFAULTS.settings.keys);
  useEffect(() => setKeys(load("settings").keys), []);
  const k = (a: Action) => keyLabel(keys[a]);
  const std = MODES.standard, ranger = WEAPONS.ranger;
  const bn = useLang().lang === "bn";
  if (touch) return bn ? <ThumbsBn /> : <Thumbs />;
  return (
    <div className="htp-grid">
      {bn ? <RulesBn k={k} /> : <>
      <section className="htp-card htp-wide htp-first">
        <h2>Your first round</h2>
        <div className="htp-two">
          <div>
            <p><span className="atk"><SideGlyph side="atk" />Attacking</span></p>
            <ol>
              <li>Press <kbd>{k("buy")}</kbd> and buy a gun before the barriers drop.</li>
              <li>Go to site A or B with the Charge carrier (or carry it yourself).</li>
              <li>Inside the gold outline, hold <kbd>{k("use")}</kbd> for {TIMINGS.plant} s to plant, then guard it.</li>
            </ol>
          </div>
          <div>
            <p><span className="def"><SideGlyph side="def" />Defending</span></p>
            <ol>
              <li>Press <kbd>{k("buy")}</kbd> and buy a gun before the barriers drop.</li>
              <li>Hold a site: watch the doorways with the A/B signs.</li>
              <li>If they plant, go there and hold <kbd>{k("use")}</kbd> on the Charge for {TIMINGS.defuse} s.</li>
            </ol>
          </div>
        </div>
      </section>
      <section className="htp-card">
        <h2>The match</h2>
        <p>Two teams of three. The first team to win <b>{std.winRounds} rounds</b> wins the match. A hard <b>{std.clock / 60}:00</b> clock
          caps it: when it runs out the team with more rounds wins, and an equal score is a draw.</p>
        <p>You play {std.swapAfter} rounds on one side, then the teams swap sides (round {std.swapAfter + 1} is a fresh pistol round).</p>
      </section>
      <section className="htp-card">
        <h2>Attack and defend</h2>
        <p><span className="atk"><SideGlyph side="atk" />Attackers</span> carry the Charge (the bomb) to site <b>A</b> or <b>B</b> and plant it. They win when it detonates or every defender is down.</p>
        <p><span className="def"><SideGlyph side="def" />Defenders</span> stop the plant, run out the {TIMINGS.combat} s round clock, or defuse a planted Charge. Killing every attacker before a plant also wins.</p>
        <p>The HUD always shows your side, what the Charge is doing, and markers to the sites, the Charge and its carrier.</p>
      </section>
      <section className="htp-card">
        <h2>Reading the screen</h2>
        <ul>
          <li><b style={{ color: "var(--ally)" }}>Allies</b> glow azure and have an azure name tag with a chevron over their heads (faint through walls).</li>
          <li><b style={{ color: "var(--enemy)" }}>Enemies</b> glow in your enemy highlight (red, or amber in Settings) when you can see them.</li>
          <li><b style={{ color: "#ffcf5a" }}>Gold</b> is always the objective: the A/B sites, the <b style={{ color: "#ffcf5a" }}>◆</b> Charge, and the ◆ on its carrier&apos;s tag.</li>
          <li>Minimap (top left): your white arrow and view cone, ally and seen-enemy arrows, gold sites, YOUR SPAWN and ENEMY SPAWN,
            the Charge as <b style={{ color: "#ffcf5a" }}>◆</b> on the floor or a <b style={{ color: "#ffcf5a" }}>◯</b> ring round its carrier. Where you are is written under it; hold <kbd>{k("tacmap")}</kbd> for a big map: move the mouse over it and click to ping a spot for your team.</li>
          <li>The heading strip under the score shows north, east, south and west, and which way A, B, pings and a planted Charge lie.</li>
          <li>The white pill under it is your side: <span className="atk"><SideGlyph side="atk" size={12} />Attack</span> or <span className="def"><SideGlyph side="def" size={12} />Defend</span>.</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>The Charge</h2>
        <ul>
          <li>One attacker starts with it. If the carrier dies it drops (a gold beacon); any attacker takes it with <kbd>{k("use")}</kbd>.
            The carrier puts it down for a teammate with <kbd>{k("drop")}</kbd>.</li>
          <li>Hold <kbd>{k("use")}</kbd> for {TIMINGS.plant} s inside a site's glowing outline to plant. Big A/B letters and floor arrows mark every entrance.</li>
          <li>Once planted it detonates after {TIMINGS.planted} s; its lights beep faster as the fuse runs down.</li>
          <li>Defenders hold <kbd>{k("use")}</kbd> on it for {TIMINGS.defuse} s to defuse, one defender at a time. Once someone
            passes {TIMINGS.defuseHalf} s, that checkpoint stays on the Charge for the whole team.</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>Buy phase and money</h2>
        <ul>
          <li>Each round starts with {TIMINGS.buy} s behind your spawn barrier ({TIMINGS.buyPistol} s in a pistol round). Press <kbd>{k("buy")}</kbd> to buy guns, armor and abilities; test-firing is free.</li>
          <li>The {ranger.name} rifle fires {ranger.burst}-round bursts.</li>
          <li>You start with {ECONOMY.start.toLocaleString("en-US")}. A won round pays {ECONOMY.win.toLocaleString("en-US")}; a lost one {ECONOMY.loss.map((n) => n.toLocaleString("en-US")).join(" / ")} (rising with a losing streak).</li>
          <li>+{ECONOMY.kill} per kill, +{ECONOMY.objective} for a plant or defuse, up to {ECONOMY.cap.toLocaleString("en-US")}.</li>
          <li>Survivors keep their gear. Sell back this phase's buys in the menu, or ask a richer teammate to buy you a gun.</li>
        </ul>
      </section>
      <section className="htp-card">
        <h2>Abilities and Cells</h2>
        <div className="htp-ab">
          <kbd>{k("abilityC")}</kbd><span>bought each round in the buy menu</span>
          <kbd>{k("abilityQ")}</kbd><span>bought each round in the buy menu</span>
          <kbd>{k("abilityE")}</kbd><span>signature: free, recharges on a cooldown</span>
          <kbd>{k("abilityX")}</kbd><span>ultimate: ready when its points are full</span>
        </div>
        <p style={{ marginTop: 10 }}>Ultimate points: +1 per kill, death, plant and defuse, and +1 per <b>Cell</b>: two violet crystals on the map each round, hold <kbd>{k("use")}</kbd> for {ORB_TIME} s to take one.</p>
        <p>Placed abilities (a wall, a smoke, a turret, a tripwire, a teleport spot, an anvil) aim first: the key shows a ghost where it will go, <b>left click</b> places it, right click or the key again cancels.</p>
        <p>During the buy phase, abilities you cast stay inside your spawn, and ultimates wait until the barriers drop.</p>
        <p><Link href="/select" className="htp-link">Watch every agent&apos;s abilities in action ›</Link> In agent select (or the practice range&apos;s <kbd>P</kbd> sheet), click an ability to see what it does to an enemy.</p>
      </section>
      <section className="htp-card">
        <h2>Reading a map</h2>
        <div className="htp-map">
          <MapPreview map={MAPS.kiln} labels className="htp-mapimg" />
          <p>Every map has two sites, <b className="htp-gold">A</b> and <b className="htp-gold">B</b> (gold), and a spawn for each side. Attackers start at ATK START and carry the Charge to a site; defenders start at DEF START, nearer the sites. The minimap (top left in a match) shows the same picture, with you, your team and spotted enemies on it.</p>
        </div>
      </section>
      <section className="htp-card">
        <h2>Modes</h2>
        <ul>{(Object.keys(MODES) as Mode[]).map((m) => <li key={m}><b>{MODES[m].name}</b>: {MODES[m].blurb}</li>)}</ul>
      </section>
      </>}
      <section className="htp-card htp-wide">
        <h2>Keys</h2>
        <p className="muted" hidden={bn}>Change them in Settings on the menu. Highlighted keys are ones you changed. Mouse 1 fires, mouse 2 aims or scopes, the wheel switches weapons, <kbd>Esc</kbd> pauses.</p>
        <div className="htp-keys">
          {ACTIONS.map(([a, label]) => <div key={a}><span>{label}</span><kbd className={keys[a] !== DEFAULT_KEYS[a] ? "changed" : undefined}>{k(a)}</kbd></div>)}
        </div>
      </section>
    </div>
  );
}
