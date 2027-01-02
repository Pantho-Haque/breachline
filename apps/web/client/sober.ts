// The place stays behind the fight: everything of the map (walls, signs, goods, vehicles, passers-by) goes through one
// grade that takes the shout out of its colours, so the eye goes to the players. Heroes, guns, effects and the site
// marks don't go through it.
import type * as THREE from "three";

/** How much colour a dull and a loud surface keep (1: all of it), what is left of that for pink and purple, how much light a loud one keeps. */
const GRADE = { dull: 0.72, loud: 0.36, candy: 0.3, light: 0.8 };
/** The detailed maps are easier to read (real shade and depth part the players from the place), so they keep more. */
const FRESH = { dull: 0.9, loud: 0.5, candy: 0.34, light: 0.86 };
/** What the lost colour turns into: dust, not a cold grey (as bright as white is). */
const DUST = [1.08, 0.99, 0.86];

/** Grades what a material's texture and vertex colours come to, before the light falls on it. Last: after any other onBeforeCompile. */
export function sober<M extends THREE.Material>(m: M, fresh = false): M {
  const G = fresh ? FRESH : GRADE, dust = fresh ? [1.03, 1, 0.94] : DUST;
  const own = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    own.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        vec3 c = diffuseColor.rgb;
        float top = max(c.r, max(c.g, c.b)), loud = smoothstep(0.25, 0.9, (top - min(c.r, min(c.g, c.b))) / max(top, 1e-4)); // linear light: ordinary brick is about 0.7
        float candy = smoothstep(0.02, 0.3, (min(c.r, c.b) - c.g) / max(top, 1e-4));
        float keep = mix(${G.dull.toFixed(2)}, ${G.loud.toFixed(2)}, loud) * mix(1.0, ${G.candy.toFixed(2)}, candy);
        diffuseColor.rgb = mix(dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(${dust.map((x) => x.toFixed(2)).join()}), c, keep) * mix(1.0, ${G.light.toFixed(2)}, loud);
      }`);
  };
  m.customProgramCacheKey = () => `sober ${fresh} ${own.toString()}`; // three tells programs apart by onBeforeCompile's text, which is the same here for all
  return m;
}
