# Each character's own build: how wide, deep and long every part of the body is (1 = as modelled), and soft bulges.
# pack.py runs it on the joined mesh, so skin, cloth and gear change together and nothing pokes through.
# The run, walk and aim clips only turn bones, so a longer or thicker bone keeps moving right.
#   part: (side to side, front to back, along the bone)
# Who they are drawn from (jobs, never a person):
#   rider   a delivery cyclist in his twenties: wide shoulders, flat stomach, strong thighs and calves
#   mama    a tea-stall owner of fifty: short, round belly, thick arms from the kettle, a short full neck
#   helper  a bus helper who hangs off the door all day: tall and wiry, long arms and legs, narrow hips, long neck
#   news    a presenter: upright, long neck, narrow shoulders and waist, long legs
#   guard   a retired night guard: tall, big-boned and gaunt, wide shoulders on a sunken chest, large hands, thin legs
#   ammu    a mother of fifty-odd: the shortest, soft and full round the hips and upper arms, small hands
import math
from mathutils import Matrix, Vector

BUILD = {
    "rider": {"ForeArm": (1, 1, 0.94), "Shoulder": (1, 1, 1.10), "Spine2": (1.08, 1.05, 1), "Spine": (0.93, 0.92, 1), "Hips": (0.96, 0.96, 1), "Arm": (1.1, 1.1, 1.12), "UpLeg": (1.08, 1.10, 1), "Leg": (1.08, 1.10, 1)},
    "mama": {"Hips": (1.12, 1.12, 1), "Spine": (1.14, 1.16, 0.96), "Spine1": (1.14, 1.12, 0.97), "Spine2": (1.08, 1.08, 1), "Neck": (1.18, 1.12, 0.75), "Shoulder": (1.05, 1.05, 1.02),
             "Arm": (1.2, 1.2, 1.128), "ForeArm": (1.14, 1.14, 0.968), "Hand": (1.06, 1.06, 1.0), "UpLeg": (1.10, 1.10, 0.90), "Leg": (1.08, 1.08, 0.90), "Head": (1.04, 1.04, 1.02)},
    "helper": {"Hips": (0.90, 0.90, 1), "Spine": (0.86, 0.82, 1.03), "Spine1": (0.88, 0.86, 1.03), "Spine2": (0.94, 0.90, 1), "Neck": (0.90, 0.92, 1.3), "Shoulder": (0.95, 0.95, 1.0),
               "Arm": (0.88, 0.88, 1.253), "ForeArm": (0.88, 0.88, 1.042), "UpLeg": (0.88, 0.86, 1.09), "Leg": (0.90, 0.88, 1.09), "Head": (0.95, 0.97, 1)},
    "news": {"Hips": (0.97, 0.95, 1), "Spine": (0.88, 0.90, 1.05), "Spine1": (0.90, 0.92, 1.03), "Spine2": (0.93, 0.96, 1), "Neck": (0.90, 0.90, 1.35), "Shoulder": (0.95, 0.95, 0.90),
             "Arm": (0.88, 0.88, 1.24), "ForeArm": (0.88, 0.88, 1.13), "UpLeg": (0.95, 0.95, 1.08), "Leg": (0.92, 0.92, 1.08), "Hand": (0.98, 0.98, 1.04), "Head": (0.96, 0.96, 0.97)},
    "guard": {"Hips": (0.94, 0.90, 1), "Spine": (0.92, 0.84, 1), "Spine1": (0.98, 0.86, 1), "Spine2": (1.10, 0.92, 1.02), "Neck": (0.88, 0.90, 1.1), "Shoulder": (1.05, 1.0, 1.14),
              "Arm": (0.95, 0.95, 1.186), "ForeArm": (0.98, 0.98, 1.061), "Hand": (1.12, 1.12, 1.08), "UpLeg": (0.88, 0.88, 1.04), "Leg": (0.88, 0.88, 1.04), "Head": (1.0, 1.02, 1.03)},
    "ammu": {"Hips": (1.16, 1.12, 1), "Spine": (1.10, 1.05, 0.98), "Spine1": (1.07, 1.05, 0.98), "Spine2": (1.02, 1.04, 0.98), "Neck": (1.08, 1.05, 0.85), "Shoulder": (1, 1, 0.94),
             "Arm": (1.18, 1.18, 1.206), "ForeArm": (1.06, 1.06, 1.128), "Hand": (1.0, 1.0, 1.04), "UpLeg": (1.12, 1.10, 0.95), "Leg": (1.05, 1.05, 0.95), "Head": (1.0, 1.0, 1.0)},
}
# (bone it sits at, metres from it (side, back, up), how far it reaches (side, back, up), push (side, back, up))
BULGE = {
    "mama": [("Spine1", (0, -0.12, -0.05), (0.17, 0.16, 0.13), (0, -0.075, -0.012))],
    "ammu": [("Hips", (0, 0.12, -0.04), (0.16, 0.12, 0.11), (0, 0.035, 0))],
    "guard": [("Spine1", (0, -0.12, 0.0), (0.12, 0.12, 0.10), (0, 0.018, 0))],
    "helper": [("Spine1", (0, -0.12, -0.03), (0.12, 0.12, 0.12), (0, 0.014, 0))],
}

TOPS = ("shirt", "polo", "blazer", "vest", "blouse", "front", "placket")
def seat(rig, o, part):
    """Cloth over the seat hangs from both legs: weighted to one leg each side, it split open at the back in a jump."""
    if part not in TOPS + ("trousers", "jeans", "skirt"): return
    crotch = (rig.matrix_world @ rig.pose.bones["mixamorig:LeftUpLeg"].bone.head_local).z - 0.10
    g = {k: o.vertex_groups.get("mixamorig:" + k) or o.vertex_groups.new(name="mixamorig:" + k) for k in ("LeftUpLeg", "RightUpLeg")}
    for v in o.data.vertices:
        w = {k: next((x.weight for x in v.groups if x.group == q.index), 0) for k, q in g.items()}
        legs, p = w["LeftUpLeg"] + w["RightUpLeg"], o.matrix_world @ v.co
        if legs < 0.01 or part not in TOPS and p.z < crotch: continue
        t = max(-1, min(1, p.x / 0.11)); left = 0.5 + 0.5 * math.sin(t * math.pi / 2)
        fade = 1 if part in TOPS else min(1, (p.z - crotch) / 0.05)  # trousers: eases into each leg
        left = left * fade + (w["LeftUpLeg"] / legs) * (1 - fade)
        g["LeftUpLeg"].add([v.index], legs * left, "REPLACE"); g["RightUpLeg"].add([v.index], legs * (1 - left), "REPLACE")

def arms(rig, body):
    """An elbow instead of a hose: cut rings round it, bend within 4 cm (the point of the elbow goes with the forearm, as the
    bone does), narrow the joint, swell the forearm below it, and keep a loose sleeve close there. T-pose: arms along x, front -y."""
    import bmesh
    to = body.matrix_world; back = to.inverted(); names = [g.name for g in body.vertex_groups]
    for side, sx in (("Left", 1), ("Right", -1)):
        up, fore, hand = (rig.matrix_world @ rig.pose.bones[f"mixamorig:{side}{b}"].bone.head_local for b in ("Arm", "ForeArm", "Hand"))
        if (fore - up).x * sx < 0: sx = -sx
        mine = {names.index(f"mixamorig:{side}{b}") for b in ("Arm", "ForeArm", "Hand")}
        bm = bmesh.new(); bm.from_mesh(body.data); dl = bm.verts.layers.deform.active
        on = lambda v: sum(w for g, w in v[dl].items() if g in mine) > 0.5
        for s in (-0.05, -0.025, 0, 0.025, 0.05, 0.085):
            f = [f for f in bm.faces if all(on(v) for v in f.verts)]
            bmesh.ops.bisect_plane(bm, geom=f + list({e for x in f for e in x.edges}) + list({v for x in f for v in x.verts}), dist=1e-4, plane_co=back @ (fore + Vector((s * sx, 0, 0))), plane_no=back.to_3x3() @ Vector((1, 0, 0)))
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.to_mesh(body.data); bm.free()
        ga, gf = (body.vertex_groups[f"mixamorig:{side}{b}"] for b in ("Arm", "ForeArm"))
        skin = next(i for i, m in enumerate(body.data.materials) if m and "skin" in m.name.lower())
        bare = {i for p in body.data.polygons if p.material_index == skin for i in p.vertices}
        rows = []
        for v in body.data.vertices:
            w = {g.group: g.weight for g in v.groups}
            if sum(w.get(g, 0) for g in mine) <= 0.5: continue
            p = to @ v.co; s = (p.x - fore.x) * sx
            if -0.14 < s < 0.16: rows.append((v, p, s, w.get(ga.index, 0) + w.get(gf.index, 0)))
        arm = [math.hypot(p.y - fore.y, p.z - fore.z) for v, p, s, w in rows if v.index in bare and abs(s) < 0.05]
        slim = (sorted(arm)[int(len(arm) * 0.8)] if len(arm) > 8 else 0.045) + 0.012  # a sleeve's radius at the elbow
        for v, p, s, w in rows:
            y, z = p.y - fore.y, p.z - fore.z; r = math.hypot(y, z) or 1e-6; behind = max(-1, min(1, y / r))
            t = max(0, min(1, (s + 0.016 * behind) / 0.044 + 0.5)); t = t * t * (3 - 2 * t)
            if w > 0 and abs(s) < 0.12: ga.add([v.index], w * (1 - t), "REPLACE"); gf.add([v.index], w * t, "REPLACE")
            k = 1 - 0.10 * math.exp(-(s / 0.035) ** 2) + 0.10 * math.exp(-((s - 0.075) / 0.04) ** 2)
            if v.index not in bare and s > -0.06 and r > slim: k *= (slim + (r - slim) * 0.3) / r
            q = Vector((p.x, fore.y + y * k, fore.z + z * k))
            if behind > 0: q.y += 0.009 * behind ** 2 * math.exp(-((s + 0.004) / 0.024) ** 2)
            v.co = back @ q

def build(bpy, rig, body, who):
    bone = lambda b: rig.pose.bones["mixamorig:" + b]
    lumps = [(rig.matrix_world @ bone(b).bone.head_local + Vector(at), r, Vector(push)) for b, at, r, push in BULGE.get(who, [])]
    if lumps:
        to, back = body.matrix_world, body.matrix_world.inverted()
        for v in body.data.vertices:
            p = to @ v.co; q = p.copy()
            for c, r, push in lumps: q += push * math.exp(-sum(((p[i] - c[i]) / r[i]) ** 2 for i in range(3)))
            v.co = back @ q
    for b in rig.pose.bones:
        name = b.name.split(":")[-1]; k = next((BUILD[who][n] for n in (name, name.replace("Left", "").replace("Right", "")) if n in BUILD[who]), None)
        parent = b.parent and b.parent.name.split(":")[-1].replace("Left", "").replace("Right", "")
        if k is None and "Hand" in name: k = BUILD[who].get("Hand")  # the fingers go with the hand
        b.bone.inherit_scale = "NONE"
        if k is None: continue
        m = rig.matrix_world.to_3x3() @ b.bone.matrix_local.to_3x3()
        side = 0 if abs(m.col[0].x) + 0.01 * abs(m.col[0].z) >= abs(m.col[2].x) + 0.01 * abs(m.col[2].z) else 2  # which of the bone's own axes runs side to side
        s = [1, k[2], 1]; s[side] = k[0]; s[2 - side] = k[1]; b.scale = s
    bpy.context.view_layer.update()
    vl = bpy.context.view_layer
    for o in vl.objects: o.select_set(o == body)
    vl.objects.active = body
    arm = next(m for m in body.modifiers if m.type == "ARMATURE"); bpy.ops.object.modifier_apply(modifier=arm.name)
    vl.objects.active = rig; bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")
    m = body.modifiers.new("Armature", "ARMATURE"); m.object = rig
    low = min((body.matrix_world @ v.co).z for v in body.data.vertices)
    rig.location.z -= low if body.parent == rig else 0
    print(who, "height", round(max((body.matrix_world @ v.co).z for v in body.data.vertices) - low, 3), flush=True)
