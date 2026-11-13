// What an ability's hand holds and what flies: small procedural models, one shared geometry and material per part
// (built on first use), so a new copy per throw costs no upload and no shader. Every material is a plain
// MeshStandardMaterial (lit, emissive, no maps): tinted copies share one program. Sizes are world metres.
import * as THREE from "three";
import type { AbilityKind, Prop } from "@breachline/game";

/** Prop looks: the cast props plus the Lantern's dart (the wrist bow fires it). */
export type PropLook = Prop | "lantern" | "blade";

/** What flies (and, for devices, stays) per thrown kind. */
export const FLIGHT_PROP: Partial<Record<AbilityKind, PropLook>> = {
  flash: "shard", cluster: "ironBall", fire: "clayPot", slow: "capsule", pull: "orb", moth: "moth",
  reveal: "lantern", turret: "turret", detain: "anvil", thorns: "seeds",
};

const geos = new Map<string, THREE.BufferGeometry>();
const mats = new Map<string, THREE.MeshStandardMaterial>();
const geo = (k: string, make: () => THREE.BufferGeometry) => { let g = geos.get(k); if (!g) geos.set(k, (g = make())); return g; };
const mat = (k: string, color: string, emissive = "#000000", ei = 0, rough = 0.6, metal = 0, opacity = 1) => {
  let m = mats.get(k);
  if (!m) mats.set(k, (m = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: rough, metalness: metal, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 })));
  return m;
};
const part = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, name = "") => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.name = name;
  return o;
};

/** A new copy of `look`, origin at its centre (devices: at their foot). */
export function propMesh(look: PropLook): THREE.Group {
  const g = new THREE.Group();
  g.name = look;
  switch (look) {
    case "shard": { // a sliver of glass, lit from inside
      const s = part(geo("shard", () => new THREE.OctahedronGeometry(0.05, 0).scale(0.55, 1.7, 0.55)), mat("shard", "#e9fff8", "#7dffe0", 1.6, 0.1, 0.2, 0.85));
      s.rotation.z = 0.3;
      g.add(s);
      break;
    }
    case "ironBall": { // dark iron, glowing seams, a fuse light that blinks
      g.add(part(geo("ball", () => new THREE.SphereGeometry(0.07, 18, 12)), mat("iron", "#2a2522", "#000000", 0, 0.55, 0.7)));
      const seam = geo("seam", () => new THREE.TorusGeometry(0.071, 0.008, 6, 28)), hot = mat("seam", "#ff8a3d", "#ff6a1a", 2.4);
      const a = part(seam, hot), b = part(seam, hot);
      b.rotation.y = Math.PI / 2;
      g.add(a, b, part(geo("fuse", () => new THREE.SphereGeometry(0.018, 8, 6)), mat("fuse", "#ff2a1a", "#ff2a1a", 3), 0, 0.075, 0, "light"));
      break;
    }
    case "clayPot": { // terracotta pot, flame in the mouth
      const pts = [[0, -0.07], [0.05, -0.068], [0.075, -0.035], [0.078, 0.01], [0.06, 0.05], [0.035, 0.065], [0.04, 0.08]].map(([x, y]) => new THREE.Vector2(x, y));
      g.add(part(geo("pot", () => new THREE.LatheGeometry(pts, 14)), mat("clay", "#9a4f2c", "#3a1206", 0.4, 0.9)));
      g.add(part(geo("flame", () => new THREE.SphereGeometry(0.03, 10, 8).scale(1, 1.6, 1)), mat("flame", "#ffd27a", "#ff7a1a", 3), 0, 0.09, 0, "light"));
      break;
    }
    case "capsule": // a rain capsule: violet glass with water inside
      g.add(part(geo("capsule", () => new THREE.CapsuleGeometry(0.035, 0.08, 4, 10)), mat("capsule", "#b9b6ff", "#5b56ff", 1.2, 0.15, 0.1, 0.9)));
      g.children[0]!.rotation.z = Math.PI / 2;
      break;
    case "orb": { // a whirlpool in a ball: violet core, a spinning ring round it
      g.add(part(geo("orb", () => new THREE.SphereGeometry(0.055, 16, 12)), mat("orb", "#d3d1ff", "#7a74ff", 2.2)));
      const r = part(geo("orbRing", () => new THREE.TorusGeometry(0.085, 0.007, 6, 32)), mat("orbRing", "#8f8cff", "#8f8cff", 2), 0, 0, 0, "spin");
      r.rotation.x = 1.2;
      g.add(r);
      break;
    }
    case "moth": { // a moth of light: body and two wings that flap (animateProp)
      g.add(part(geo("mothBody", () => new THREE.CapsuleGeometry(0.012, 0.05, 3, 6).rotateX(Math.PI / 2)), mat("mothBody", "#fff3b0", "#ffe14a", 2.5)));
      const wing = geo("wing", () => {
        const s = new THREE.Shape();
        s.moveTo(0, 0); s.bezierCurveTo(0.03, 0.03, 0.09, 0.05, 0.1, 0.0); s.bezierCurveTo(0.09, -0.04, 0.04, -0.05, 0, 0);
        return new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2);
      });
      const wm = mat("wingMat", "#fff6c4", "#ffd84a", 1.8, 0.5, 0, 0.8);
      wm.side = THREE.DoubleSide;
      const l = part(wing, wm, 0, 0, 0, "wingR"), r = part(wing, wm, 0, 0, 0, "wingL");
      r.scale.x = -1;
      g.add(l, r);
      break;
    }
    case "lantern": { // a lamp-dart: brass cage, bright core, a spike to stick with
      g.add(part(geo("lampCore", () => new THREE.SphereGeometry(0.035, 12, 8)), mat("lampCore", "#fff7c8", "#ffe14a", 3.2), 0, 0.06, 0, "light"));
      const cage = geo("lampCage", () => new THREE.CylinderGeometry(0.045, 0.045, 0.08, 6, 1, true)), brass = mat("brass", "#b08a3a", "#000000", 0, 0.4, 0.8);
      brass.side = THREE.DoubleSide;
      g.add(part(cage, brass, 0, 0.06, 0), part(geo("lampCap", () => new THREE.ConeGeometry(0.05, 0.03, 6)), brass, 0, 0.115, 0),
        part(geo("spike", () => new THREE.ConeGeometry(0.012, 0.05, 6).rotateX(Math.PI)), brass, 0, 0.0, 0));
      break;
    }
    case "turret": { // a forged sentry: weighted base, three braced legs, a mast and yoke, an armoured head with twin
      // barrels, a shield plate, an ammo drum and a sensor eye (amber while it unfolds, red once armed: "armed")
      const steel = mat("steel", "#8d969f", "#000000", 0, 0.45, 0.7), dark = mat("steelDark", "#3b4148", "#000000", 0, 0.5, 0.6);
      const plate = mat("turretPlate", "#5f6a52", "#000000", 0, 0.55, 0.5), hazard = mat("hazard", "#e0a020", "#3a2600", 0.4, 0.6, 0.2);
      g.add(part(geo("tBase", () => new THREE.CylinderGeometry(0.17, 0.2, 0.06, 6)), dark, 0, 0.03, 0),
        part(geo("tBaseRim", () => new THREE.CylinderGeometry(0.205, 0.205, 0.02, 6)), hazard, 0, 0.065, 0));
      const leg = geo("tLeg", () => new THREE.BoxGeometry(0.035, 0.03, 0.3).translate(0, 0, 0.15)), foot = geo("tFoot", () => new THREE.BoxGeometry(0.08, 0.02, 0.06));
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + Math.PI / 6, arm = new THREE.Group();
        arm.rotation.y = a; arm.position.y = 0.05;
        const l = part(leg, steel); l.rotation.x = -0.22; arm.add(l, part(foot, dark, 0, -0.06, 0.3));
        g.add(arm);
      }
      g.add(part(geo("tMast", () => new THREE.CylinderGeometry(0.04, 0.05, 0.24, 10)), steel, 0, 0.19, 0),
        part(geo("tCollar", () => new THREE.TorusGeometry(0.055, 0.012, 6, 16).rotateX(Math.PI / 2)), dark, 0, 0.3, 0));
      const head = new THREE.Group();
      head.name = "head";
      head.position.y = 0.38;
      const yoke = geo("tYoke", () => new THREE.BoxGeometry(0.025, 0.14, 0.12));
      head.add(part(yoke, dark, -0.13, 0, 0), part(yoke, dark, 0.13, 0, 0),
        part(geo("tHead", () => new THREE.BoxGeometry(0.22, 0.15, 0.26)), plate),
        part(geo("tBrow", () => new THREE.BoxGeometry(0.24, 0.03, 0.2)), dark, 0, 0.085, 0.02));
      const shield = part(geo("tShield", () => new THREE.BoxGeometry(0.3, 0.2, 0.025)), plate, 0, -0.005, 0.15);
      shield.rotation.x = -0.18;
      const barrel = geo("tBarrel", () => new THREE.CylinderGeometry(0.016, 0.02, 0.3, 8).rotateX(Math.PI / 2)), brake = geo("tBrake", () => new THREE.CylinderGeometry(0.026, 0.026, 0.05, 8).rotateX(Math.PI / 2));
      head.add(shield, part(barrel, dark, -0.045, -0.02, 0.25), part(barrel, dark, 0.045, -0.02, 0.25), part(brake, steel, -0.045, -0.02, 0.4), part(brake, steel, 0.045, -0.02, 0.4),
        part(geo("tDrum", () => new THREE.CylinderGeometry(0.06, 0.06, 0.07, 12).rotateZ(Math.PI / 2)), dark, 0.16, -0.03, -0.04),
        part(geo("tLensRing", () => new THREE.TorusGeometry(0.032, 0.008, 6, 16)), steel, 0, 0.045, 0.165),
        part(geo("eye", () => new THREE.SphereGeometry(0.026, 10, 8)), mat("eye", "#ff2a2a", "#ff1a1a", 3), 0, 0.045, 0.165, "light"),
        part(geo("eye", () => new THREE.SphereGeometry(0.026, 10, 8)), mat("eyeAmber", "#ffb020", "#ff9a00", 3), 0, 0.045, 0.165, "arming"));
      g.add(head);
      break;
    }
    case "anvil": { // a small smith's anvil with a red rune that hums
      const iron = mat("anvil", "#4a5058", "#000000", 0, 0.5, 0.8);
      g.add(part(geo("anvBase", () => new THREE.BoxGeometry(0.26, 0.08, 0.18)), iron, 0, 0.04, 0), part(geo("anvWaist", () => new THREE.BoxGeometry(0.14, 0.1, 0.1)), iron, 0, 0.13, 0),
        part(geo("anvTop", () => new THREE.BoxGeometry(0.3, 0.07, 0.14)), iron, 0.02, 0.215, 0), part(geo("anvHorn", () => new THREE.ConeGeometry(0.05, 0.14, 8).rotateZ(Math.PI / 2)), iron, 0.24, 0.215, 0),
        part(geo("rune", () => new THREE.BoxGeometry(0.2, 0.012, 0.145)), mat("rune", "#ff3b3b", "#ff1a1a", 2.6), 0.02, 0.252, 0, "light"));
      break;
    }
    case "seeds": { // a pinch of glowing seeds
      const s = geo("seed", () => new THREE.SphereGeometry(0.014, 8, 6).scale(1, 1.5, 1)), m = mat("seed", "#b6ff8a", "#5fd14a", 1.6);
      for (let i = 0; i < 7; i++) { const a = i * 2.4, r = 0.02 + (i % 3) * 0.012; g.add(part(s, m, Math.cos(a) * r, (i % 2) * 0.015, Math.sin(a) * r)); }
      break;
    }
    case "vial": { // Salve: a stoppered bottle of green light
      g.add(part(geo("vial", () => new THREE.CylinderGeometry(0.03, 0.035, 0.09, 12)), mat("vialGlass", "#d9ffd0", "#7be36b", 1.8, 0.1, 0, 0.85)),
        part(geo("cork", () => new THREE.CylinderGeometry(0.014, 0.016, 0.03, 8)), mat("cork", "#8a6a44"), 0, 0.06, 0));
      break;
    }
    case "blades": { // Talon Fan: five throwing knives fanned from the grip (setBlades shows n)
      for (let i = 0; i < 5; i++) { const o = kunai(); o.name = `blade${i}`; o.rotation.z = (i - 2) * 0.3; g.add(o); }
      break;
    }
    case "blade": { // one Talon Fan knife in flight, tip forward (+z)
      const o = kunai();
      o.rotation.x = Math.PI / 2;
      g.add(o);
      break;
    }
    case "wristBow": { // Lantern launcher: a folding bow over the wrist
      const brass = mat("brass", "#b08a3a", "#000000", 0, 0.4, 0.8);
      g.add(part(geo("bowStock", () => new THREE.BoxGeometry(0.04, 0.03, 0.16)), brass), part(geo("bowArm", () => new THREE.TorusGeometry(0.07, 0.006, 4, 16, Math.PI)), brass, 0, 0.02, 0.06),
        part(geo("lampCore", () => new THREE.SphereGeometry(0.035, 12, 8)), mat("lampCore", "#fff7c8", "#ffe14a", 3.2), 0, 0.04, 0.02, "light"));
      g.children[1]!.rotation.x = Math.PI / 2;
      g.children[2]!.scale.setScalar(0.5);
      break;
    }
    case "rivetGun": {
      const dark = mat("steelDark", "#3b4148", "#000000", 0, 0.5, 0.6);
      g.add(part(geo("rgBody", () => new THREE.BoxGeometry(0.06, 0.08, 0.2)), mat("steel", "#8d969f", "#000000", 0, 0.45, 0.7)), part(geo("rgGrip", () => new THREE.BoxGeometry(0.04, 0.1, 0.05)), dark, 0, -0.08, -0.05),
        part(geo("rgNose", () => new THREE.CylinderGeometry(0.015, 0.02, 0.06, 8).rotateX(Math.PI / 2)), dark, 0, 0.01, 0.13));
      break;
    }
  }
  return g;
}

/** A Talon Fan throwing knife, origin at the grip, blade up (+y): a leaf blade of bright steel with a green edge glow,
 *  a cord-wrapped grip and a ring pommel. ~19 cm long. */
function kunai(): THREE.Group {
  const k = new THREE.Group();
  const blade = geo("kunaiBlade", () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(0.016, 0.018); sh.lineTo(0.013, 0.07); sh.lineTo(0, 0.125); sh.lineTo(-0.013, 0.07); sh.lineTo(-0.016, 0.018); sh.lineTo(0, 0);
    return new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.002, bevelSegments: 1 }).translate(0, 0, -0.0015);
  });
  const edge = geo("kunaiEdge", () => new THREE.BoxGeometry(0.0025, 0.1, 0.0065).translate(0, 0.065, 0));
  k.add(part(blade, mat("kunaiSteel", "#d8e6e2", "#1f7a5c", 0.5, 0.18, 0.95), 0, 0.01, 0),
    part(edge, mat("kunaiEdge", "#c8fff0", "#3be0aa", 2.2), 0, 0.01, 0),
    part(geo("kunaiGrip", () => new THREE.CylinderGeometry(0.0065, 0.0075, 0.05, 8).translate(0, -0.015, 0)), mat("kunaiGrip", "#20262b", "#000000", 0, 0.9)),
    part(geo("kunaiRing", () => new THREE.TorusGeometry(0.011, 0.0028, 6, 16)), mat("steel", "#8d969f", "#000000", 0, 0.45, 0.7), 0, -0.052, 0));
  return k;
}

/** Shows `n` of the five Talon Fan blades. */
export function setBlades(o: THREE.Object3D, n: number) {
  for (let i = 0; i < 5; i++) { const b = o.getObjectByName(`blade${i}`); if (b) b.visible = i < n; }
}

/** Per-frame life on a prop: wings flap, rings spin, lights blink (`blink` 0..1 = how urgent: the fuse running out). */
export function animateProp(o: THREE.Object3D, t: number, blink = 0) {
  switch (o.name) {
    case "moth": {
      const f = Math.sin(t * 38) * 0.9;
      const r = o.getObjectByName("wingR"), l = o.getObjectByName("wingL");
      if (r) r.rotation.z = f;
      if (l) l.rotation.z = -f;
      break;
    }
    case "orb": { const s = o.getObjectByName("spin"); if (s) s.rotation.z = t * 9; break; }
    case "ironBall": case "anvil": case "turret": {
      const l = o.getObjectByName("light");
      if (l) l.visible = blink <= 0 || Math.sin(t * (8 + blink * 40)) > 0;
      break;
    }
    case "clayPot": { const l = o.getObjectByName("light"); if (l) l.scale.set(1, 1 + Math.sin(t * 23) * 0.25, 1); break; }
    case "lantern": { const l = o.getObjectByName("light"); if (l) l.scale.setScalar(1 + Math.sin(t * 9) * 0.15); break; }
  }
}

/** One of every prop, for a warm-up compile (the scene's renderer compiles and uploads them before play). */
export function propWarmGroup(): THREE.Group {
  const g = new THREE.Group();
  for (const k of ["shard", "ironBall", "clayPot", "capsule", "orb", "moth", "lantern", "turret", "anvil", "seeds", "vial", "blades", "blade", "wristBow", "rivetGun"] as PropLook[]) g.add(propMesh(k));
  return g;
}
