"""Measures the hands in a finished scene, through every clip:
  Blender -b assets-src/guns/hd/<id>.blend -P tools/guns/check.py
deep: how far (mm) a finger's or palm's skin goes inside the gun (skin gives a little: up to ~5 is a firm grip); gap: how far the closest skin
of each fingertip stays off the gun while the hand holds still; ends: frames where the cut end of an arm comes into the picture (must be 0).
  ... -- draw     only that clip, quicker"""
import bpy, collections, json, sys
import numpy as np
from bpy_extras.object_utils import world_to_camera_view as see
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sc = bpy.context.scene; clips = json.loads(sc["clips"]); arms = bpy.data.objects["rider_arms"]; fps = sc.render.fps; step = 5
if "--" in sys.argv: sc.frame_end = int(clips[sys.argv[-1]][1] * fps) + 1; step = 2
for m in arms.modifiers:
    if m.type == "SUBSURF": m.show_viewport = False
names = {g.index: g.name.replace("mixamorig:", "") for g in arms.vertex_groups if "mixamorig" in g.name}; groups = collections.defaultdict(list)
for v in arms.data.vertices:
    w = max(((g.weight, names[g.group]) for g in v.groups if g.group in names), default=(0, ""))[1]
    if "Hand" in w: groups[w].append(v.index)
tips = {k: v for k, v in groups.items() if k[-1] in "34" and k[-2] in "xeygb"}
pick = {k: v[::max(1, len(v) // 40)] for k, v in groups.items()}
edges = collections.Counter(tuple(sorted(e)) for p in arms.data.polygons for e in p.edge_keys); ends = sorted({v for e, c in edges.items() if c == 1 for v in e if not any("Hand" in names.get(g.group, "") and g.weight > 0.2 for g in arms.data.vertices[v].groups)})
def within(tree, p):
    """Odd crossings on most of three rays: inside, whichever way the faces look."""
    odd = 0
    for d in (Vector((0.31, 0.93, 0.19)), Vector((-0.83, 0.21, 0.52)), Vector((0.27, -0.35, -0.90))):
        q, n = Vector(p), 0
        while n < 40:
            hit = tree.ray_cast(q, d)[0]
            if hit is None: break
            n += 1; q = hit + d.normalized() * 1e-6
        odd += n % 2
    return odd >= 2
dg = bpy.context.evaluated_depsgraph_get(); parts = []
for o in sc.objects:
    if o.type != "MESH" or not o.name.startswith(sc.name.lower() + ".") or any(x in o.name for x in ("text", "lens", "glass", "reticle", "checker", "stud", "_dark", "screw", "round")): continue
    e = o.evaluated_get(dg); me = e.to_mesh()
    if len(me.polygons): vs = [v.co.copy() for v in me.vertices]; parts.append((o, BVHTree.FromPolygons(vs, [p.vertices[:] for p in me.polygons]), np.min(vs, 0), np.max(vs, 0)))
    e.to_mesh_clear()
jumps = []; was = {}
for f in range(sc.frame_start, sc.frame_end + 1):  # every frame: an elbow or shoulder that leaps
    sc.frame_set(f); rig = arms.find_armature()
    for side in ("Left", "Right"):
        for b in ("Arm", "ForeArm"):
            p = rig.matrix_world @ rig.pose.bones[f"mixamorig:{side}{b}"].head; d = (p - was.get((side, b), p)).length; was[side, b] = p
            if d > 0.05: jumps.append((round(d * 1000), side + b, round((f - 1) / fps, 2)))
print("JUMPS", sc.name, len(jumps), sorted(jumps, reverse=True)[:6])
worst, gaps, seen, through = {}, {}, [], {}; names_b = ["mixamorig:" + n for n in groups if n[-1] in "123"]
for f in range(sc.frame_start, sc.frame_end + 1, step):
    sc.frame_set(f); t = (f - 1) / fps; clip = next((c for c, (a, b) in clips.items() if a <= t <= b), None); dg = bpy.context.evaluated_depsgraph_get(); e = arms.evaluated_get(dg); me = e.to_mesh(); m = e.matrix_world
    P = {k: np.array([m @ me.vertices[i].co for i in v]) for k, v in pick.items()}
    if any(0 < q.x < 1 and 0 < q.y < 1 and q.z > 0.01 for q in (see(sc, sc.camera, m @ me.vertices[i].co) for i in ends[::3])): seen.append((clip, round(t, 2)))
    e.to_mesh_clear(); rig = arms.find_armature(); bones = [(b[10:], rig.matrix_world @ rig.pose.bones[b].head, rig.matrix_world @ rig.pose.bones[b].tail) for b in names_b]; near = {k: 99.0 for k in P}
    for o, tree, lo, hi in parts:
        mw = o.evaluated_get(dg).matrix_world
        if mw.to_scale().x < 0.5: continue
        M = np.array(mw.inverted()); mi = mw.inverted()
        for k, a, b in bones:
            a, b = mi @ a, mi @ b; d = b - a; d = d * min(1, 0.018 / max(d.length, 1e-6)) if k[-1] == "3" else d; b = a + d
            if d.length > 1e-5 and all(min(a[i], b[i]) <= hi[i] and max(a[i], b[i]) >= lo[i] for i in range(3)) and tree.ray_cast(a, d, d.length)[0] is not None: through.setdefault((clip, k), []).append((round(t, 2), o.name))
        for k, pts in P.items():
            q = pts @ M[:3, :3].T + M[:3, 3]
            if (q.min(0) > hi + 0.015).any() or (q.max(0) < lo - 0.015).any(): continue
            for i, p in enumerate(q):
                if (p > hi + 0.015).any() or (p < lo - 0.015).any(): continue
                loc, n, _, d = tree.find_nearest(p, 0.04)
                if loc is None: continue
                inside = d > 1e-4 and d < 0.03 and within(tree, p); near[k] = min(near[k], 0 if inside else d * 1000)
                if inside and d * 1000 > worst.get((clip, k), (0,))[0]: worst[clip, k] = (round(d * 1000, 1), round(t, 2), o.name)
    gaps[clip, f] = near
sc.frame_set(1); print("START", sc.name, "gun already in the picture:", sum(all(0 < v < 1 for v in see(sc, sc.camera, o.matrix_world @ c.co)[:2]) and see(sc, sc.camera, o.matrix_world @ c.co).z > 0 for o, *_ in parts if o.matrix_world.to_scale().x > 0.5 for c in list(o.data.vertices)[::7]))  # a draw starts out of sight: must be 0
print("CHECK", sc.name, "ends seen:", len(seen), seen[:4])
print("  through a wall:", {k: (len(v), v[0]) for k, v in through.items()})
bad = sorted(((v, k) for k, v in worst.items() if v[0] > 5), reverse=True); print("  deep >5mm:", len(bad))
for v, k in bad[:8]: print("   ", k, v)
for c in ("idle", "aim-fire"):
    fs = [n for (cc, f), n in gaps.items() if cc == c]
    if fs: print("  gap", c, {k.replace("Hand", ""): round(float(np.median([n[k] for n in fs])), 1) for k in sorted(P) if k[-1] == "3"})
