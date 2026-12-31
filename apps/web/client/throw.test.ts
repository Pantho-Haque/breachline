import * as THREE from "three";
import { expect, it } from "vitest";
import { startAt, stripRootMotion } from "./assets";

it("cuts the lead-in off a clip and starts on the pose it had there", () => {
  const turn = new THREE.QuaternionKeyframeTrack("a.quaternion", [0, 1, 3], [0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0]);
  const still = new THREE.VectorKeyframeTrack("Hips.position", [0], [1, 2, 3]); // no key after the cut
  const clip = new THREE.AnimationClip("throw", 3, [turn, still]);
  startAt(clip, 2);
  expect(clip.duration).toBe(1);
  expect([...turn.times]).toEqual([0, 1]);
  expect(turn.values[0]).toBeCloseTo(Math.SQRT1_2); // half way between the keys at 1 and 3 s
  expect([...turn.values.slice(4)]).toEqual([0, 1, 0, 0]);
  expect([...still.values]).toEqual([1, 2, 3]);
});

it("throws from where the hero stands, not from where the clip's lead-in walked to", () => {
  const hips = new THREE.VectorKeyframeTrack("Hips.position", [0, 1, 2], [0, 90, 0, 0, 80, 200, 0, 90, 240]);
  const clip = new THREE.AnimationClip("throw", 2, [hips]);
  stripRootMotion(clip); startAt(clip, 1);
  expect([...hips.values]).toEqual([0, 80, 0, 0, 90, 0]); // still dips, never travels
});
