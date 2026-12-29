# Cloth that goes with the legs. hide(): a leg inside a lungi or saree is thinned where the cloth hides it, so it does not come
# through when one leg swings back. hips(): skin, trousers and shirt share one rule for how much a point at the hip follows the leg,
# so there is no step at the hip and no layer comes through another. soles(): sandals bend with the toes. high.py calls all three.
# On a finished file:  Blender -b <hero>.blend -P tools/cast/drape.py -- <out.blend>
import bpy, sys
from mathutils import Vector
P = "mixamorig:"


def hide(skin, cloth, rig, thin=0.42):
    if skin.get("thin_legs"): return
    hem = min((cloth.matrix_world @ v.co).z for v in cloth.data.vertices); J = {s: [rig.matrix_world @ rig.data.bones[P + s + b].head_local for b in ("UpLeg", "Leg", "Foot")] for s in ("Left", "Right")}
    top = J["Left"][0].z - 0.12; inv = skin.matrix_world.inverted(); s_ = lambda x: (lambda x: x * x * (3 - 2 * x))(max(0.0, min(1.0, x))); n = 0
    legs = {g.index for g in skin.vertex_groups if "Leg" in g.name or "Foot" in g.name}
    for v in skin.data.vertices:
        p = skin.matrix_world @ v.co; k = s_((p.z - hem - 0.015) / 0.09) * s_((top - p.z) / 0.15)
        if k <= 0 or sum(g.weight for g in v.groups if g.group in legs) < 0.5: continue
        hip, knee, foot = J["Left" if p.x > 0 else "Right"]; a, b = (hip, knee) if p.z > knee.z else (knee, foot)
        axis = a.lerp(b, max(0, min(1.2, (a.z - p.z) / (a.z - b.z)))); f = 1 - k * (1 - thin)
        v.co = inv @ Vector((axis.x + (p.x - axis.x) * f, axis.y + (p.y - axis.y) * f, p.z)); n += 1
    L, R = (cloth.vertex_groups[P + b] for b in ("LeftLeg", "RightLeg")); wide = 1.45 * J["Left"][2].x  # below the knee the cloth stays with its own leg, so it overlaps like a real wrap
    for v in cloth.data.vertices:
        t = sum(g.weight for g in v.groups if g.group in (L.index, R.index)); l = s_(0.5 + (cloth.matrix_world @ v.co).x / wide)
        if t > 0.003: L.add([v.index], t * l, "REPLACE"); R.add([v.index], t * (1 - l), "REPLACE")
    skin["thin_legs"] = True; print("THIN", skin.name, n, "points, hem at", round(hem, 3)); assert n > 100


def under(layers, over, by=0.014):
    """What a jacket covers at the shoulders and armpits lies a little closer to the body, so it does not come through when the arm swings."""
    from mathutils.bvhtree import BVHTree
    w = over.matrix_world; tree = BVHTree.FromPolygons([w @ v.co for v in over.data.vertices], [p.vertices[:] for p in over.data.polygons])
    for o in layers:
        if o.get("under"): continue
        m = o.matrix_world; inv = m.inverted(); n = 0; new = []
        for v in o.data.vertices:
            p = m @ v.co; d = (m.to_3x3() @ v.normal).normalized(); k = max(0.0, min(1.0, max((abs(p.x) - 0.085) / 0.03, (p.y - 0.02) / 0.03)))  # and all of the back
            if k and tree.ray_cast(p - d * 0.004, d, 0.06)[0] is not None: new.append((v.index, inv @ (p - d * by * k)))
        for i, c in new: o.data.vertices[i].co = c
        o["under"] = True; print("UNDER", o.name, len(new), "points")


def hips(layers, rig):
    s_ = lambda x: (lambda x: x * x * (3 - 2 * x))(max(0.0, min(1.0, x))); B = lambda n: rig.data.bones[P + n]; hip, knee = (rig.matrix_world @ B(n).head_local for n in ("LeftUpLeg", "LeftLeg")); names = ("Hips", "LeftUpLeg", "RightUpLeg", "LeftUpLegTwist", "RightUpLegTwist")
    for o in layers:
        G = {n: o.vertex_groups.get(P + n) or o.vertex_groups.new(name=P + n) for n in names}; own = {g.index for g in G.values()}; arm = {g.index for g in o.vertex_groups if any(w in g.name for w in ("Arm", "Hand", "Shoulder"))}; low = {g.index for g in o.vertex_groups if g.name in [P + a + b for a in ("Left", "Right") for b in ("Leg", "Foot", "ToeBase")]}; n = 0
        for v in o.data.vertices:
            p = o.matrix_world @ v.co; k = s_((hip.z + 0.17 - p.z) / 0.09) * s_((p.z - knee.z - 0.08) / 0.06); w = {g.group: g.weight for g in v.groups if g.weight > 0}
            if k <= 0 or any(g in arm for g in w): continue
            shin = sum(x for g, x in w.items() if g in low); tot = sum(w.values()); a = (tot - shin) * k; leg = s_((hip.z + 0.07 - p.z - 0.35 * (hip.x - abs(p.x))) / 0.24); up = s_((p.z - hip.z + 0.14) / 0.1); l = s_(0.5 + p.x / (0.012 + 0.05 * up)); L, R = (sum(w.get(G[a + "UpLeg" + b].index, 0) for b in ("", "Twist")) for a in ("Left", "Right")); l = up * l + (1 - up) * L / (L + R) if L + R > 0.3 else l; t = 1 - s_(((hip.z - p.z) / (hip.z - knee.z) - 0.15) / 0.7)
            new = {"Hips": 1 - leg, "LeftUpLeg": leg * l * (1 - t), "RightUpLeg": leg * (1 - l) * (1 - t), "LeftUpLegTwist": leg * l * t, "RightUpLegTwist": leg * (1 - l) * t}
            for g, x in w.items():
                if g not in low: o.vertex_groups[g].add([v.index], x * (1 - k), "REPLACE")
            for m, x in new.items():
                if x * a > 1e-4: G[m].add([v.index], x * a + (w.get(G[m].index, 0) * (1 - k)), "REPLACE")
            n += 1
        print("HIPS", o.name, n, "points")


def soles(rig, objs):  # a sandal bends where the toes bend; as one stiff board its front went into the floor when kneeling
    for o in objs:
        side = "Left" if "Left" in o.name else "Right"; f, t = (rig.matrix_world @ rig.data.bones[P + side + b].head_local for b in ("Foot", "ToeBase")); G = {b: o.vertex_groups.get(P + side + b) or o.vertex_groups.new(name=P + side + b) for b in ("Foot", "ToeBase")}
        for v in o.data.vertices:
            x = max(0.0, min(1.0, (t.y - (o.matrix_world @ v.co).y) / 0.03 + 0.5)); x = x * x * (3 - 2 * x); G["Foot"].add([v.index], 1 - x, "REPLACE"); G["ToeBase"].add([v.index], x, "REPLACE")
        print("SOLE", o.name)


if __name__ == "__main__":
    for r in [o for o in bpy.data.objects if o.type == "ARMATURE" and o.name.endswith("_rig")]:
        h = r.name[:-4]; c = next((bpy.data.objects[f"{h}_{k}"] for k in ("skirt", "lungi") if f"{h}_{k}" in bpy.data.objects), None)
        if c: hide(bpy.data.objects[h + "_skin"], c, r)
        else: hips([bpy.data.objects[f"{h}_{k}"] for k in ("skin", "trousers", "jeans", "shirt", "polo", "belt") if f"{h}_{k}" in bpy.data.objects], r)
        if h + "_blazer" in bpy.data.objects: under([bpy.data.objects[f"{h}_{k}"] for k in ("blouse", "drape", "skin")], bpy.data.objects[h + "_blazer"])
        soles(r, [o for o in bpy.data.objects if o.name.startswith(h + "_sandal")])
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--") + 1], compress=True)
