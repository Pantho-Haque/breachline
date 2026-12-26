import * as THREE from "three";
import { expect, it } from "vitest";
import { bodyOf, hitBody } from "./body";

/** A two-bone post, 2 m tall and 20 cm wide: "Hips" at the floor, "Head" from 1 m up. */
function post() {
  const g = new THREE.BoxGeometry(0.2, 2, 0.2, 1, 8, 1).translate(0, 1, 0), n = g.attributes.position!.count, si = [], sw = [];
  for (let i = 0; i < n; i++) { const y = g.attributes.position!.getY(i); si.push(y > 1 ? 1 : 0, 0, 0, 0); sw.push(1, 0, 0, 0); }
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
  const hips = new THREE.Bone(), head = new THREE.Bone(); hips.name = "Hips"; head.name = "Head"; head.position.y = 1; hips.add(head);
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()); mesh.add(hips); mesh.bind(new THREE.Skeleton([hips, head]));
  const root = new THREE.Group(); root.add(mesh); root.updateMatrixWorld(true);
  return { root, head, body: bodyOf(root) };
}
const at = (x: number, y: number) => ({ x, y, z: 5 }), d = { x: 0, y: 0, z: -1 };

it("meets the skin exactly at its edge, and names the part", () => {
  const { body } = post();
  expect(hitBody(body, at(0.099, 0.5), d, 50, 1)).toMatchObject({ part: 1 });
  expect(hitBody(body, at(0, 0.5), d, 50, 1)!.t).toBeCloseTo(4.9);
  expect(hitBody(body, at(0, 1.9), d, 50, 1)).toMatchObject({ part: 0 });
  expect(hitBody(body, at(0.101, 0.5), d, 50, 1)).toBeNull();
  expect(hitBody(body, at(0, 0.5), d, 4, 1)).toBeNull(); // a wall in front
});

it("follows the pose and the place of the next picture", () => {
  const { root, head, body } = post();
  hitBody(body, at(0, 1.9), d, 50, 1);
  head.rotation.z = -Math.PI / 2; root.position.x = 2; root.updateMatrixWorld(true); // the top half now points right
  expect(hitBody(body, at(2, 1.9), d, 50, 2)).toBeNull();
  expect(hitBody(body, at(2.8, 1), d, 50, 2)).toMatchObject({ part: 0 });
});
