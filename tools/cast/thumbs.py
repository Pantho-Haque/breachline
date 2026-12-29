"""Sound thumbs for one of the cast. Straightening the bodies' arms had swung the thumbs some 55 degrees out of place and folded the skin over at their
roots. The body they were all made from (MakeHuman's, in the MPFB add-on) has good hands: each point of ours finds its place there by its spot on the
skin's picture, that hand is laid over this one's palm, its thumb taken, and the thumb's bones moved to its joints. Saves the file; does nothing twice.
  Blender -b blender-final/source/<who>.blend -P tools/cast/thumbs.py"""
import bpy, glob
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
P = "mixamorig:"


def base():
    """The clean body's skin as triangles, flat on the picture and in space, and the points around each joint."""
    v, t, flat, space, joints, group = [], [], [], [], {}, ""
    with open(glob.glob(bpy.utils.user_resource("EXTENSIONS") + "/*/mpfb/data/3dobjs/base.obj")[0]) as f:
        for k in map(str.split, f):
            if not k: continue
            if k[0] == "v": v.append(Vector(map(float, k[1:4])))
            elif k[0] == "vt": t.append(Vector((float(k[1]), float(k[2]), 0)))
            elif k[0] == "g": group = k[1]
            elif k[0] == "f":
                c = [[int(x) - 1 for x in q.split("/")[:2]] for q in k[1:]]; joints.setdefault(group, set()).update(a for a, _ in c)
                if group == "body":
                    for i in range(1, len(c) - 1): flat.append([t[b] for _, b in (c[0], c[i], c[i + 1])]); space.append([v[a] for a, _ in (c[0], c[i], c[i + 1])])
    tree = BVHTree.FromPolygons([p for f in flat for p in f], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(flat))], all_triangles=True)
    def place(uv): p, _, i, d = tree.find_nearest(Vector((*uv, 0))); assert d < 0.004, f"a point {d} off the picture"; return np.array(barycentric_transform(p, *flat[i], *space[i]))
    return place, {n: np.array([v[i] for i in ids]).mean(0) for n, ids in joints.items() if n.startswith("joint-")}


def fix(o, rig):
    me = o.data; names = {g.index: g.name for g in o.vertex_groups}; place, joint = base(); inv = o.matrix_world.inverted()
    now = np.array([o.matrix_world @ v.co for v in me.vertices]); uv = {l.vertex_index: me.uv_layers["UVMap"].data[l.index].uv.copy() for l in me.loops}; near = [set() for _ in now]; bones = {}
    w = [{names[g.group][len(P):]: g.weight for g in v.groups if names[g.group].startswith(P)} for v in me.vertices]
    for e in me.edges: a, b = e.vertices; near[a].add(b); near[b].add(a)
    for side, c in (("Left", "l"), ("Right", "r")):
        was = {i: place(uv[i]) for i, g in enumerate(w) if g and i in uv and any(side + n in max(g, key=g.get) for n in ("Hand", "ForeArm"))}  # the forearm too: the change runs out smoothly over the wrist
        thumb = {i for i in was if sum(x for n, x in w[i].items() if "Thumb" in n) > 0.01}
        for _ in range(3): thumb |= {k for i in thumb for k in near[i] if k in was}
        palm = [i for i in was if i not in thumb and max(w[i], key=w[i].get) == side + "Hand"]; assert len(palm) > 25, f"{side}: only {len(palm)} palm points"
        a, b = np.array([was[i] for i in palm]), now[palm]; ca, cb = a.mean(0), b.mean(0); u, d, vt = np.linalg.svd((b - cb).T @ (a - ca)); f = np.diag([1, 1, np.sign(np.linalg.det(u @ vt))])
        turn = u @ f @ vt; size = (d * np.diag(f)).sum() / ((a - ca) ** 2).sum(); fit = lambda x: (x - ca) @ turn.T * size + cb
        off = {i: float(np.linalg.norm(now[i] - fit(was[i]))) for i in was}; wrist = fit(joint[f"joint-{c}-hand"]); arm = wrist - b.mean(0); arm /= np.linalg.norm(arm)
        cuff = {i for i in was if i not in thumb and -0.02 < (fit(was[i]) - wrist) @ arm < 0.06}; pinched = {i for i in cuff if off[i] > 0.012}  # skin drawn in under a sleeve (the news reader's blazer) leaves a stalk of a wrist at the cuff
        if len(pinched) > 0.65 * len(cuff): thumb |= {i for i in cuff if off[i] > 0.004}; print(f"THUMB {o.name} {side}: wrist filled out, {len(pinched)} of {len(cuff)} points")
        shift = {k: now[k] - fit(was[k]) for i in thumb for k in near[i] if k in was and k not in thumb and off[k] < 0.03}; mean = np.mean(list(shift.values()), 0); shift |= {i: mean for i in thumb}
        for _ in range(200): shift |= {i: np.mean([shift[k] for k in near[i] if k in shift], 0) for i in thumb}  # what the two hands differ by, spread smoothly across the thumb
        for i in thumb: me.vertices[i].co = inv @ Vector(fit(was[i]) + shift[i])
        for n in range(1, 5): bones[side, n] = rig.matrix_world.inverted() @ Vector(fit(joint[f"joint-{c}-finger-1-{n}"]) + mean)
        print(f"THUMB {o.name} {side}: {len(thumb)} points, palms {np.linalg.norm(fit(a) - b, axis=1).mean() * 1000:.1f} mm apart on average")
    for x in bpy.context.selected_objects: x.select_set(False)
    rig.hide_set(False); rig.hide_viewport = False; bpy.context.view_layer.objects.active = rig; rig.select_set(True); bpy.ops.object.mode_set(mode="EDIT"); eb = rig.data.edit_bones
    for (side, n), at in bones.items():
        if n == 4: continue
        b = eb[f"{P}{side}HandThumb{n}"]; b.use_connect = False; old = (b.tail - b.head).normalized(); z = b.z_axis.copy(); b.head = at; b.tail = bones[side, n + 1]; b.align_roll(old.rotation_difference((b.tail - b.head).normalized()) @ z)
        tip = eb.get(f"{P}{side}HandThumb4")
        if n == 3 and tip: d = tip.tail - tip.head; tip.use_connect = False; tip.head = b.tail; tip.tail = b.tail + (b.tail - b.head).normalized() * d.length
    bpy.ops.object.mode_set(mode="OBJECT"); rig["thumbs"] = 1


if __name__ == "__main__":
    skin = next(o for o in bpy.data.objects if o.name.endswith("_skin")); rig = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o.name[:4] == skin.name[:4])
    if rig.get("thumbs"): print("THUMB already sound", rig.name)
    else: fix(skin, rig); bpy.ops.wm.save_mainfile(compress=True)
