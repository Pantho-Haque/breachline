"""Measures the baked clips: fingers and palms that go into the Charge, and hands that jump.
  Blender -b assets-src/charge/charge.blend -P tools/charge/check.py"""
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sc = bpy.context.scene; rig = bpy.data.objects["rider_rig"]; O = bpy.data.objects; dg = bpy.context.evaluated_depsgraph_get(); trees = {}
for o in bpy.data.collections["Charge"].objects:
    if o.type != "MESH" or any(x in o.name for x in ("glass", "name", "stripe", "digit", "cell", "light", "bar")) or not o.data.polygons: continue
    me = o.evaluated_get(dg).to_mesh(); trees[o.name] = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
bad, jumps, was = {}, [], {}
for tag, (a, b) in eval(sc["clips"]).items():
    if "eyes" not in tag: continue
    for f in range(a, b + 1):
        sc.frame_set(f); pts = {}
        for s in ("Left", "Right"):
            for n in ("Index", "Middle", "Ring", "Pinky", "Thumb"):
                for i in (1, 2, 3):
                    p = rig.pose.bones[f"mixamorig:{s}Hand{n}{i}"]; q = rig.matrix_world @ p.head; e = rig.matrix_world @ p.matrix @ Vector((0, p.length * (0.9 if i < 3 else 0.7), 0)); pts[s, n, i, 0] = q; pts[s, n, i, 1] = q.lerp(e, 0.55); 
            w = rig.matrix_world @ rig.pose.bones[f"mixamorig:{s}Hand"].head
            if f > a and (w - was[s]).length > 0.075: jumps.append((tag, f, s, round((w - was[s]).length * 1000)))
            was[s] = w
        for name, t in trees.items():
            inv = O[name].matrix_world.inverted()
            for k, x in pts.items():
                c, n, _, d = t.find_nearest(inv @ x, 0.03)
                if c is not None and (inv @ x - c).dot(n) < 0 and d > 0.001:
                    key = (tag, k[0], k[1], name); g = bad.setdefault(key, [f, f, 0]); g[1] = f; g[2] = max(g[2], round(d * 1000, 1))
for k, v in bad.items(): print("INSIDE", *k, f"frames {v[0]}-{v[1]}, {v[2]} mm deep at the bone")
for j in jumps: print("JUMP", *j, "mm in one frame")
print(f"CHECK: {len(bad)} contacts too deep, {len(jumps)} jumps")
