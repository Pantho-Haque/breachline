import { expect, it } from "vitest";
import * as THREE from "three";
import { sober } from "./sober";

const compiled = (m: THREE.Material) => {
  const s = { vertexShader: "", fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} };
  m.onBeforeCompile(s as never, null as never);
  return s;
};

it("grades the colour in three's own shader, and keeps what the material already did", () => {
  const wind = new THREE.MeshStandardMaterial();
  wind.onBeforeCompile = (s) => { s.vertexShader = "wind"; };
  const s = compiled(sober(wind));
  expect(s.vertexShader).toBe("wind");
  expect(s.fragmentShader).toContain("loud = smoothstep"); // three renaming the chunk would drop the grade without a word
  expect(wind.customProgramCacheKey()).not.toBe(sober(new THREE.MeshStandardMaterial()).customProgramCacheKey());
});
