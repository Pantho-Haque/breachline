// Keyboard + mouse, or thumbs (components/TouchControls.tsx) → InputCommand. Mouse look needs pointer lock (click the
// game); on a phone `locked` just means playing.
import { currentWeapon, zoomsOf, type AbilityKey, type InputCommand, type Player, type Slot, type Weapon } from "@tokkor/game";
import type { Action, Settings } from "@/lib/storage";
import { goFull } from "../lib/fullscreen";

export interface ControlHooks {
  onBuy(): void;
  onScoreboard(open: boolean): void;
  onLockChange(locked: boolean): void;
  /** This ability key aims first (a placement ghost) and goes on a left click, instead of casting at once. */
  aimable?(key: AbilityKey): boolean;
  /** While aiming this key, right click turns the ghost a quarter turn (Forge Wall) instead of cancelling. */
  turnable?(key: AbilityKey): boolean;
}

/** iPhones ask before a page may feel the phone move, and only after a tap. */
export const askMotion = () => { const D = globalThis.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined; void D?.requestPermission?.().catch(() => {}); };

export class Controls {
  yaw = 0;
  pitch = 0;
  slot: Slot = "sidearm";
  locked = false;
  frozen = false; // the comm wheel or the tactical map is open: the mouse picks instead of turning, and doesn't fire or aim
  ads = 0; // aim level asked for: 0 hip, 1 aim/scope, 2 second zoom
  inspect = false; // look over the gun: asked for, until the game takes it up
  wheel = 0; // scroll since the game last read it (deltaY sum)
  /** Aiming a placement (Forge Wall, Fog Bank…): left click casts it, Esc / the key again cancels; right click turns
   *  a Forge Wall, cancels the rest. */
  aiming: AbilityKey | null = null;
  /** Quarter turns asked for on this aim (right clicks); sent with the ability press. */
  turn = 0;
  private gun: Weapon | null = null;
  private hasPrimary = false;
  private wheelAt = 0;
  private down = new Set<Action>();
  private fireDown = false;
  private tapped = new Set<Action>(); // and so does a key or a button tapped and let go within one step
  private fireLatch = false; // a click shorter than one sim step still fires
  private ability: AbilityKey | null = null;
  private abilityLatch: AbilityKey | null = null;
  /** Key code → every action bound to it (Settings lets one key drive two actions; a Map<string, Action> kept only the last). */
  private byCode = new Map<string, Action[]>();
  private off: (() => void)[] = [];

  /** Thumb stick, -1..1 each way (z forwards). */
  private stick = { x: 0, z: 0 };
  private fingers = 0; // on the look half or the fire button
  /** Touch: how fast the look finger turns (aim help lowers it on a target, game.ts). */
  grip = 1;
  /** Touch: the crosshair is on an enemy and the player chose automatic fire (game.ts). */
  auto = false;
  private crouched = false; // touch: crouch is a tap, not a hold: the same thumb has to aim and shoot
  private pulse = 0;

  constructor(private canvas: HTMLCanvasElement, private settings: Settings, private hooks: ControlHooks, readonly touch = false) {
    for (const [action, code] of Object.entries(settings.keys)) {
      if (!code) continue; // unbound (""): some IME / virtual / media keys report code "" and must not trigger it
      const list = this.byCode.get(code);
      if (list) list.push(action as Action); else this.byCode.set(code, [action as Action]);
    }
    const on = <K extends keyof DocumentEventMap>(t: K, f: (e: DocumentEventMap[K]) => void) => {
      document.addEventListener(t, f as EventListener);
      this.off.push(() => document.removeEventListener(t, f as EventListener));
    };
    if (touch) {
      on("visibilitychange", () => { if (document.visibilityState === "hidden") this.unlock(); }); // a call, another app: pause
      const tilt = (e: DeviceMotionEvent) => this.tilt(e);
      globalThis.window?.addEventListener("devicemotion", tilt);
      this.off.push(() => globalThis.window?.removeEventListener("devicemotion", tilt));
    }
    else on("pointerlockchange", () => {
      this.locked = document.pointerLockElement === canvas;
      // a held scoreboard key whose keyup was lost (window blur, alt-tab) must not leave the board stuck open
      if (this.down.delete("scoreboard")) hooks.onScoreboard(false);
      if (!this.locked) this.release();
      hooks.onLockChange(this.locked);
    });
    on("mousemove", (e) => {
      if (!this.locked || this.frozen || touch) return; // browsers follow a tap with made-up mouse events
      // Some browsers emit a rare huge jump in movementX/Y; a real flick is never this big in one event.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      const k = (0.0022 * this.speed) / this.zoom;
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * k));
    });
    // the mouse's back / forward side buttons (3, 4) would leave the match with no confirm: Chrome cancels that
    // navigation when mouseup is prevented (Game.tsx guards the browser's own Back button)
    on("mousedown", (e) => {
      if (!this.locked || touch) return;
      if (e.button === 3 || e.button === 4) e.preventDefault();
      if (this.frozen) return; // a click on the map pings, it doesn't shoot
      if (this.aiming && (e.button === 0 || e.button === 2)) { // place it (the click doesn't shoot), turn it or cancel (no zoom)
        if (e.button === 2 && this.hooks.turnable?.(this.aiming)) { this.turn = (this.turn + 1) % 4; return; }
        if (e.button === 0) this.abilityLatch = this.aiming;
        this.aiming = null;
        return;
      }
      if (e.button === 0) { this.fireDown = true; this.fireLatch = true; }
      if (e.button === 2) this.aimPress();
      if (e.button === 1) { e.preventDefault(); this.press("ping"); }
    });
    on("mouseup", (e) => {
      if (touch) return;
      if (this.locked && (e.button === 3 || e.button === 4)) e.preventDefault();
      if (e.button === 0) this.fireDown = false;
      if (e.button === 1) this.down.delete("ping");
      if (e.button === 2 && !this.settings.aimToggle && !this.gun?.scoped) this.ads = 0;
    });
    // Mouse wheel walks the weapon stack (primary → sidearm → knife, wrapping). One switch per notch:
    // trackpads send bursts of wheel events.
    on("wheel", (e) => {
      if (this.locked) this.wheel += e.deltaY; // raw scroll, for the Charge cam's zoom (the game drains it)
      if (!this.locked || !e.deltaY || e.timeStamp - this.wheelAt < 120) return;
      this.wheelAt = e.timeStamp;
      const stack: Slot[] = this.hasPrimary ? ["primary", "sidearm", "knife"] : ["sidearm", "knife"];
      const i = Math.max(0, stack.indexOf(this.slot));
      this.select(stack[(i + (e.deltaY > 0 ? 1 : stack.length - 1)) % stack.length]!);
    });
    on("contextmenu", (e) => { if (this.locked) e.preventDefault(); });
    on("keydown", (e) => {
      // In full screen the game holds the Esc key (lib/fullscreen.ts), so the browser no longer frees the mouse on it
      if (e.code === "Escape" && this.locked && !e.defaultPrevented) { e.preventDefault(); this.unlock(); return; }
      const acts = this.byCode.get(e.code);
      if (!acts) return;
      for (const a of acts) {
        if (!this.locked && a !== "buy" && a !== "scoreboard") continue;
        // with the mouse free (menus), the scoreboard key (Tab) keeps moving keyboard focus: don't swallow it
        if (this.locked || a === "buy") e.preventDefault();
        if (e.repeat) continue;
        this.press(a);
        if (a === "primary" || a === "sidearm" || a === "knife") this.select(a);
        // touchpads: one finger aims, so scoping and shooting have keys too
        if (a === "aim" && !this.frozen) this.aim();
        if (a === "fire" && !this.frozen) this.fire(true);
        if (a === "inspect") this.inspect = true;
        if (a === "buy") hooks.onBuy();
        if (a === "scoreboard") hooks.onScoreboard(true);
        const key = ({ abilityC: "C", abilityQ: "Q", abilityE: "E", abilityX: "X" } as const)[a as "abilityC"];
        if (key) this.cast(key, true);
      }
    });
    on("keyup", (e) => {
      const acts = this.byCode.get(e.code);
      if (!acts) return;
      for (const a of acts) {
        this.down.delete(a);
        if (a === "scoreboard") hooks.onScoreboard(false);
        if (a === "fire") this.fireDown = false;
        if (a.startsWith("ability")) this.cast(null, false);
      }
    });
  }

  /** An ability key or button goes down (on) or up. */
  cast(key: AbilityKey | null, on: boolean) {
    if (!on || !key) this.ability = null;
    else if (this.aiming === key) this.aiming = null; // the key again cancels
    else if (this.hooks.aimable?.(key)) { this.aiming = key; this.turn = 0; }
    else { this.aiming = null; this.ability = key; this.abilityLatch = key; }
  }

  /** Playing or not, without a pointer lock (touch). */
  private play(on: boolean) {
    if (this.locked === on) return;
    this.locked = on;
    if (!on) this.release();
    this.hooks.onLockChange(on);
  }
  /** Gives the mouse back; on a phone, stops playing. The game pauses unless a panel is open. */
  unlock() { if (this.touch) this.play(false); else if (document.pointerLockElement) document.exitPointerLock(); }

  // ---- thumbs ----
  move(x: number, z: number) { this.stick = { x, z }; }
  look(dx: number, dy: number) {
    if (!this.locked || this.frozen) return;
    const k = (0.006 * this.speed * this.grip) / this.zoom, was = this.swipe;
    this.swiped = { yaw: was.yaw * 0.7 - dx, pitch: was.pitch * 0.7 - dy, at: performance.now() };
    this.yaw -= dx * k;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - dy * k));
  }
  private swiped = { yaw: 0, pitch: 0, at: 0 };
  /** Where the look finger is going (recent pixels, the newest count most); nothing once it has rested a moment. */
  get swipe() { return performance.now() - this.swiped.at < 150 ? this.swiped : { yaw: 0, pitch: 0 }; }
  /** The player's turn speed, hip or zoomed. */
  private get speed() { return this.settings.sensitivity * (this.zoom > 1 ? this.settings.aimSensitivity : 1); }
  /** Turning the phone turns the view (rates in degrees a second about the phone's own axes, whichever way up it is held). */
  tilt(e: Pick<DeviceMotionEvent, "rotationRate" | "interval">, angle = (globalThis.screen?.orientation?.angle ?? 90)) {
    const { gyro, gyroSpeed } = this.settings.touch, r = e.rotationRate;
    if (gyro === "off" || !r || !this.locked || this.frozen || (gyro === "aim" && !this.ads)) return;
    const a = (angle * Math.PI) / 180, x = r.alpha ?? 0, y = r.beta ?? 0;
    const yaw = x * Math.sin(a) + y * Math.cos(a), pitch = x * Math.cos(a) - y * Math.sin(a);
    if (Math.hypot(yaw, pitch) < 0.6) return; // a hand at rest, and the sensor's own drift
    const k = ((Math.PI / 180) * Math.min(0.05, (e.interval || 16) / (e.interval < 1 ? 1 : 1000)) * 2 * gyroSpeed) / this.zoom; // interval: milliseconds, but seconds on older iPhones
    this.yaw += yaw * k;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + pitch * k));
  }
  /** A finger on (or off) the look half or the fire button; `engaged`: aim help may drift. */
  finger(on: boolean) { this.fingers = Math.max(0, this.fingers + (on ? 1 : -1)); }
  get engaged() { return this.fingers > 0; }
  fire(on: boolean) {
    if (on && this.aiming) { this.abilityLatch = this.aiming; this.aiming = null; return; } // places it, like a click
    if (on) this.fireLatch = true;
    this.fireDown = on;
  }
  hold(a: "jump" | "reload" | "use" | "dropCharge", on: boolean) { if (a === "jump") this.crouched = false; if (on) this.press(a); else this.down.delete(a); }
  private press(a: Action) { this.down.add(a); this.tapped.add(a); }
  crouch() { this.crouched = !this.crouched; }
  get low() { return this.crouched; }
  /** Steps through the zoom levels and back to the hip. */
  aim() {
    if (this.aiming) { if (this.hooks.turnable?.(this.aiming)) this.turn = (this.turn + 1) % 4; else this.aiming = null; return; } // like a right click
    if (this.gun) this.ads = (this.ads + 1) % (zoomsOf(this.gun).length + 1);
  }
  swap() { this.select(this.slot === "primary" ? "sidearm" : this.hasPrimary ? "primary" : this.slot === "sidearm" ? "knife" : "sidearm"); }

  lock() {
    goFull();
    if (this.touch) {
      if (this.settings.touch.gyro !== "off") askMotion();
      this.play(true);
      return;
    }
    // Raw mouse input (no OS acceleration), so the same hand movement always turns the same amount.
    const lock = this.canvas.requestPointerLock as unknown as ((o?: { unadjustedMovement?: boolean }) => Promise<void> | void) | undefined;
    const r = lock?.call(this.canvas, { unadjustedMovement: true });
    // Refused (no user gesture: the Armory closing itself when the buy phase ends; or the browser's cooldown after
    // Esc): no pointerlockchange fires, so say it here, or the round would run on under "Click to play".
    const refused = () => { if (!this.locked) this.hooks.onLockChange(false); };
    if (r instanceof Promise) r.catch(() => { const r2 = this.canvas.requestPointerLock?.() as unknown; if (r2 instanceof Promise) r2.catch(refused); });
  }

  // latches too: a click or tap in the same step as Esc / alt-tab must not fire on resume
  private release() { this.stick = { x: 0, z: 0 }; this.fingers = 0; this.down.clear(); this.tapped.clear(); this.fireDown = this.fireLatch = this.crouched = this.inspect = false; this.ads = 0; this.ability = this.abilityLatch = this.aiming = null; }

  /** Zoom factor of the current aim (1 = hip); mouse turn scales by 1/zoom so aim feels the same zoomed. */
  get zoom() { return this.ads && this.gun ? zoomsOf(this.gun)[this.ads - 1] ?? 1 : 1; }

  private select(slot: Slot) { this.aiming = null; if (slot !== this.slot) { this.slot = slot; this.ads = 0; } } // a weapon key drops an aim

  // Snipers: each right click steps through the zoom levels and back out. Other guns: hold, or toggle in Settings.
  private aimPress() {
    if (!this.gun) return;
    if (this.gun.scoped || this.settings.aimToggle) this.ads = (this.ads + 1) % (zoomsOf(this.gun).length + 1);
    else this.ads = 1;
  }

  /** After each rule step: follow the slot the rules actually hold (buys, failed swaps); a reload or a death drops the aim. */
  sync(p: Player) {
    if (p.slot !== this.slot || p.reloadUntil || !p.alive) this.ads = 0; // dead: a toggled aim or a scope doesn't come back with the respawn
    if (!p.alive) { this.aiming = null; this.crouched = false; }
    this.slot = p.slot;
    this.hasPrimary = !!p.primary;
    this.gun = currentWeapon(p);
  }

  sample(): InputCommand {
    const now = new Set([...this.down, ...this.tapped]), d = (a: Action) => now.has(a);
    this.tapped.clear();
    let fire = !this.frozen && (this.fireDown || this.fireLatch || (this.auto && !this.aiming)); // held through opening the map: stop
    // thumbs hold, whatever the gun: a gun that fires once per click gets a click every 8 steps
    if (this.touch && fire && this.gun && !this.gun.auto) fire = this.fireLatch || this.pulse++ % 8 < 4; else this.pulse = 0;
    this.fireLatch = false;
    const ability = this.abilityLatch ?? this.ability;
    this.abilityLatch = null;
    return {
      mx: (d("right") ? 1 : 0) - (d("left") ? 1 : 0) || this.stick.x,
      mz: (d("forward") ? 1 : 0) - (d("back") ? 1 : 0) || this.stick.z,
      yaw: this.yaw, pitch: this.pitch,
      jump: d("jump"), crouch: d("crouch") || this.crouched, walk: d("walk"),
      fire, reload: d("reload"), use: d("use"), slot: this.slot, ability, ads: this.ads, ...(ability && this.turn ? { turn: this.turn } : {}),
      ping: d("ping"), drop: d("drop"), reset: d("reset"), dropCharge: d("dropCharge"),
    };
  }

  dispose() {
    this.off.forEach((f) => f());
    if (!this.touch) this.unlock();
  }
}
