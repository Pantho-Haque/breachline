"""Plant and defuse on the Charge, in Delivery Bhai's own hands: builds assets-src/charge/charge.blend.
  Blender -b -P tools/charge/animate.py
Every hand hold is a palm placed against a part of the Charge; the fingers close until they touch it (BVH), and the hold
then follows that part, so nothing slides. All of it is baked to plain bone and object keys, ready to export.
Times are the game's: plant 3.5 s, defuse 6 s with the half-way save at 3 s (TIMINGS in packages/game/src/data.ts)."""
import bmesh, bpy, glob, math, os, sys
import numpy as np
from bisect import bisect_right
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import model
from model import R, SRC, BAR_Z, GRIP_X, GRIP_Z, GRIP_DIR, KEYS, PANEL
FPS, PLANT, DEFUSE, OUT = 30, 3.5, 6.0, 0.7  # OUT: the hands leaving, after the rules are done
P = "mixamorig:"
FINGERS = ("Index", "Middle", "Ring", "Pinky")

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.name = "Charge"; sc.render.fps = FPS
model.build()
with bpy.data.libraries.load(os.path.join(SRC, "../cast/cast.blend")) as (src, got): got.collections = ["rider"]
hero = got.collections[0]; hero.name = "Rider"; sc.collection.children.link(hero)
rig = bpy.data.objects["rider_rig"]; bpy.context.view_layer.update()
if rig.animation_data: rig.animation_data_clear()
for b in rig.pose.bones: b.custom_shape = None; b.rotation_mode = "QUATERNION"
def new_thumbs(o):
    """Posing this body's arms straight had folded the skin over at the root of the thumb. The model it was made from (same points, same order) has a sound
    thumb: that hand is laid over this one, its thumb taken, and the thumb's bones moved to the new joints."""
    me = o.data; names = {g.index: g.name for g in o.vertex_groups}; now = np.array([v.co for v in me.vertices])
    with open(glob.glob(bpy.utils.user_resource("EXTENSIONS") + "/*/mpfb/data/3dobjs/base.obj")[0]) as f: was = np.array([[float(x) for x in l.split()[1:4]] for l in f if l.startswith("v ")])
    assert len(was) == len(now), "the base model has other points"
    w = [{names[g.group]: g.weight for g in v.groups} for v in me.vertices]; joints = {}
    near = [[] for _ in now]
    for e in me.edges: a, b = e.vertices; near[a].append(b); near[b].append(a)
    for side, c in (("Left", "l"), ("Right", "r")):
        skin = [i for i, g in enumerate(w) if "body" in g and any(side + "Hand" in n for n in g)]
        thumb = {i for i in skin if sum(x for n, x in w[i].items() if "Thumb" in n) > 0.01}
        for _ in range(3): thumb |= {k for i in thumb for k in near[i]}
        bones = lambda i: {n: x for n, x in w[i].items() if n.startswith(P)}
        palm = [i for i in skin if i not in thumb and max(bones(i), key=bones(i).get) == P + side + "Hand"]; assert len(palm) > 40, f"{side}: only {len(palm)} palm points"
        a, b = was[palm], now[palm]; ca, cb = a.mean(0), b.mean(0); u, d, vt = np.linalg.svd((b - cb).T @ (a - ca)); f = np.diag([1, 1, np.sign(np.linalg.det(u @ vt))])
        turn = u @ f @ vt; size = (d * np.diag(f)).sum() / ((a - ca) ** 2).sum(); fit = lambda x: (x - ca) @ turn.T * size + cb
        off = np.linalg.norm(fit(a) - b, axis=1).mean(); shift = {i: now[i] - fit(was[i]) for k in thumb for i in (k, *near[k]) if i not in thumb}
        mean = np.mean(list(shift.values()), 0); shift |= {i: mean for i in thumb}  # what the two hands differ by, spread smoothly across the thumb
        for _ in range(200): shift |= {i: np.mean([shift[k] for k in near[i]], 0) for i in thumb}
        for i in thumb: me.vertices[i].co = fit(was[i]) + shift[i]
        for n in range(1, 5): joints[side, n] = Vector(fit(was[[i for i, g in enumerate(w) if f"joint-{c}-finger-1-{n}" in g]]).mean(0) + mean)
        print(f"{side} thumb: {len(thumb)} points, the two palms {off * 1000:.1f} mm apart on average")
    bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")
    for (side, n), at in joints.items():
        if n < 4: b = rig.data.edit_bones[f"{P}{side}HandThumb{n}"]; b.use_connect = False; b.head = at; b.tail = joints[side, n + 1]
    bpy.ops.object.mode_set(mode="OBJECT")


def fine_arms(cut=0.37):
    """The forearms and hands from the full-detail body (clean quads, real nails) in place of the game's reduced skin, cut inside the sleeve."""
    o = bpy.data.objects["rider_body"]; o.name = "rider_arms"; o.hide_set(False); o.hide_viewport = o.hide_render = False; me = o.data; new_thumbs(o)
    real = o.vertex_groups["body"].index; bm = bmesh.new(); bm.from_mesh(me); layer = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if real not in v[layer] or abs(v.co.x) < cut], context="VERTS"); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    m, t, b = model.nodes("rider_fine_skin"); n, l = t.nodes, t.links; img = n.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(os.path.join(SRC, "../downloads/makehuman-system/data/skins/young_asian_male/young_lightskinned_male_diffuse3.png")); img.image.pack()
    mix = n.new("ShaderNodeMix"); mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"; mix.inputs[0].default_value = 1; l.new(img.outputs[0], mix.inputs[6]); mix.inputs[7].default_value = (0.50, 0.405, 0.35, 1); l.new(mix.outputs[2], b.inputs["Base Color"])
    co = n.new("ShaderNodeTexCoord"); pores = n.new("ShaderNodeTexVoronoi"); pores.inputs["Scale"].default_value = 620; l.new(co.outputs["Object"], pores.inputs["Vector"])
    fine = n.new("ShaderNodeBump"); fine.inputs["Strength"].default_value, fine.inputs["Distance"].default_value = 0.16, 0.0005; l.new(pores.outputs[0], fine.inputs["Height"])
    grey = n.new("ShaderNodeRGBToBW"); l.new(img.outputs[0], grey.inputs[0]); lines = n.new("ShaderNodeBump"); lines.inputs["Strength"].default_value, lines.inputs["Distance"].default_value = 0.5, 0.0012; l.new(grey.outputs[0], lines.inputs["Height"]); l.new(fine.outputs[0], lines.inputs["Normal"]); l.new(lines.outputs[0], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.52; b.inputs["Subsurface Weight"].default_value = 0.12; b.inputs["Subsurface Radius"].default_value = (0.008, 0.003, 0.0015)
    me.materials.clear(); me.materials.append(m)
    skin = bpy.data.objects["rider_skin"]; bm = bmesh.new(); bm.from_mesh(skin.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs(v.co.x) > cut + 0.02], context="VERTS"); bm.to_mesh(skin.data); bm.free()


def ease_weights(o, lo=0.735, hi=0.86, rounds=4):
    """Spreads the bones' pull evenly over the wrist and the root of the thumb (rest x from lo to hi), where the model's jumps from one bone to the next and folds a slit into the skin."""
    me = o.data; near = {v.index: [] for v in me.vertices}
    for e in me.edges: a, b = e.vertices; near[a].append(b); near[b].append(a)
    w = {v.index: {g.group: g.weight for g in v.groups} for v in me.vertices if abs(v.co.x) > lo - 0.05}
    area = [i for i in w if lo < abs(me.vertices[i].co.x) < hi]
    for _ in range(rounds):
        new = {}
        for i in area:
            q = [w[k] for k in near[i] if k in w]; sums = {}
            for one, share in [(w[i], 0.5), *[(x, 0.5 / len(q)) for x in q]]:
                for g, x in one.items(): sums[g] = sums.get(g, 0) + x * share
            new[i] = sums
        w.update(new)
    for i in area:
        top = sorted(w[i].items(), key=lambda x: -x[1])[:4]; total = sum(x for _, x in top)  # four bones a point, as the game has
        for g in o.vertex_groups: g.remove([i])
        for g, x in top: o.vertex_groups[g].add([i], x / total, "REPLACE")


fine_arms(); ease_weights(bpy.data.objects["rider_arms"])
for o in hero.all_objects:
    for m in o.modifiers:
        if m.type == "ARMATURE": m.use_deform_preserve_volume = True
    if o.type == "MESH" and o.name in ("rider_arms", "rider_skin", "rider_polo", "rider_jeans", "rider_watch"):  # smooth, dense skin and cloth
        m = o.modifiers.new("smooth", "SUBSURF"); m.levels = m.render_levels = 2
BODY = Vector((0.0, 0.51, 0.0)); rig.location = BODY  # the player is on +Y and faces -Y, as the model does

# --- forward kinematics on plain matrices (armature space), so holds and contacts can be solved before anything is keyed
rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
parent = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}
order = [b.name for b in rig.data.bones]  # parents first
head = lambda n: rest[P + n].translation.copy()
rel = {n: (rest[parent[n]].inverted() @ rest[n] if parent[n] else rest[n].copy()) for n in order}
turned = lambda q, n: q.to_matrix().to_4x4() @ rest[n].to_3x3().to_4x4()  # a bone turned by a world-space turn from its rest


def frame(d, pole):
    d = d.normalized(); y = (pole - d * pole.dot(d)).normalized(); return Matrix((d, y, d.cross(y))).transposed()


def limb(a, target, l1, l2, d1, d2, rest_pole, pole):
    """Two bones from a to target: their turns from rest, and how far short the target is."""
    v = target - a; dist = min(v.length, (l1 + l2) * 0.9985); d = v.normalized(); short = v.length - dist
    k = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist); h = math.sqrt(max(0, l1 * l1 - k * k)); side = (pole - d * pole.dot(d)).normalized()
    mid = a + d * k + side * h; end = a + d * dist
    q = lambda now, was: (frame(now, side) @ frame(was, rest_pole).transposed()).to_quaternion()
    return q(mid - a, d1), q(end - mid, d2), mid, short


class Hand:
    """One hand's rest shape: fingers point along f, the palm looks along p."""
    def __init__(s, side):
        s.side, s.s = side, 1 if side == "Left" else -1
        s.f = Vector((s.s, 0, 0)); s.wrist = head(side + "Hand")
        s.t = head(side + "HandIndex1") - head(side + "HandPinky1"); s.t = (s.t - s.f * s.t.dot(s.f)).normalized()  # the knuckle line: this rig's hands are rolled forward at rest
        s.p = s.t.cross(s.f) * s.s; s.p = s.p if s.p.z < 0 else -s.p
        s.chain = {n: [head(f"{side}Hand{n}{i}") for i in (1, 2, 3)] for n in (*FINGERS, "Thumb")}
        for n, c in s.chain.items():
            c.append(c[2] + (c[2] - c[1]).normalized() * (0.026 if n == "Thumb" else {"Index": 0.021, "Middle": 0.0225, "Ring": 0.0215, "Pinky": 0.018}[n]))
        s.rad = {"Index": 0.0083, "Middle": 0.0085, "Ring": 0.008, "Pinky": 0.007, "Thumb": 0.0098}
        td = (s.chain["Thumb"][2] - s.chain["Thumb"][1]).normalized(); s.bend = {n: s.f.cross(s.p) for n in FINGERS}; s.bend["Thumb"] = td.cross((s.p * 0.75 - s.t * 0.65).normalized()).normalized()

    def turn(s, f, p):
        """The turn that points the fingers along f with the palm looking along p (as near as square allows)."""
        f = Vector(f).normalized(); p = Vector(p); p = (p - f * p.dot(f)).normalized()
        return (Matrix((f, p, f.cross(p))).transposed() @ Matrix((s.f, s.p, s.f.cross(s.p)))).to_quaternion()

    def joints(s, n, ang):
        """Local turns (rest space) of one finger's three bones. ang: spread (thumb: across the palm), then three bends."""
        axis = s.bend[n]; spread = Quaternion(s.f if n == "Thumb" else s.p, ang[0] * s.s)
        return [spread @ Quaternion(axis, ang[1]), Quaternion(axis, ang[2]), Quaternion(axis, ang[3])]

    def points(s, n, ang, q, w):
        """The finger's joints and tip in the space the hand's turn q and wrist w are given in."""
        c = s.chain[n]; out = [w + q @ (c[0] - s.wrist)]; acc = q.copy()
        for i, j in enumerate(s.joints(n, ang)): acc = acc @ j; out.append(out[-1] + acc @ (c[i + 1] - c[i]))
        return out


HANDS = {"Right": Hand("Right"), "Left": Hand("Left")}
RELAX = {"Index": (0.04, 0.22, 0.30, 0.18), "Middle": (0, 0.30, 0.36, 0.22), "Ring": (-0.03, 0.36, 0.40, 0.25), "Pinky": (-0.08, 0.42, 0.42, 0.26), "Thumb": (0.35, 0.05, 0.15, 0.15)}
OPENED = {"Index": (0.09, 0.06, 0.16, 0.08), "Middle": (0.02, 0.08, 0.18, 0.1), "Ring": (-0.05, 0.12, 0.2, 0.1), "Pinky": (-0.14, 0.16, 0.2, 0.1), "Thumb": (0.15, -0.12, 0.0, 0.05)}
LIMIT = {"Thumb": (0.95, 0.9, 1.1)}


def bvh(names, base):
    """The named parts as one solid, in the space of `base`."""
    dg = bpy.context.evaluated_depsgraph_get(); vs, fs = [], []; inv = base.matrix_world.inverted()
    for n in names:
        o = bpy.data.objects[n].evaluated_get(dg); me = o.to_mesh(); m = inv @ o.matrix_world; k = len(vs)
        vs += [m @ v.co for v in me.vertices]; fs += [[k + i for i in p.vertices] for p in me.polygons]; o.to_mesh_clear()
    return BVHTree.FromPolygons(vs, fs)


def close(h, tree, q, w, start=OPENED, skip=(), thumb=0.35, gap=0.0):
    """Closes each finger joint by joint until its pad rests on the solid."""
    out = {}
    for n in (*FINGERS, "Thumb"):
        a = list(start[n]); 
        if n == "Thumb": a[0] = thumb
        if n in skip: out[n] = tuple(a); continue
        lim = LIMIT.get(n, (1.5, 1.8, 1.15)); rate = (1.0, 0.8, 0.8) if n == "Thumb" else (0.9, 1.0, 0.6); free = [True] * 3; touched = False; r = h.rad[n] + gap
        def hit():
            pts = h.points(n, a, q, w)
            for i in range(max([-1, *[j for j in range(3) if not free[j]]]) + 1 if touched else 0, 3):  # what already rests on it stays
                for k in range(1, 6):
                    x = pts[i].lerp(pts[i + 1], k / 5); rr = r * (0.92 if i == 2 and k == 5 else 1)
                    d = tree.find_nearest(x, 0.05)
                    if d[0] is not None and d[3] < rr: return i
            return None
        if n == "Thumb":  # start from the nearest spread that is clear of the part
            for d in (0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5, -0.7, 0.7):
                a[0] = thumb + d
                if hit() is None: break
        for _ in range(160):
            if not any(free): break
            old = list(a)
            for i in range(3):
                if free[i]: a[i + 1] += rate[i] * R(1.2)
                if a[i + 1] >= lim[i]: a[i + 1] = lim[i]; free[i] = False
            k = hit()
            if k is not None:
                a = old; touched = True
                for i in range(k + 1): free[i] = False
        out[n] = tuple(a)
    return out


class Hold:
    """A hand on a part: wrist and turn in that part's own space."""
    def __init__(s, part, w, q, fingers): s.part, s.w, s.q, s.fingers = part, Vector(w), q, fingers
    def world(s):
        m = bpy.data.objects[s.part].matrix_world if s.part else Matrix(); return m @ s.w, m.to_quaternion() @ s.q


def grip(side, part, solids, at, f, p, palm=(0.082, 0.0, 0.021), **k):
    """Lays the palm (a point `along the fingers, towards the thumb, off the bones`) on `at`, then closes the fingers."""
    h = HANDS[side]; q = h.turn(f, p); w = Vector(at) - q @ (h.f * palm[0] + h.t * palm[1] + h.p * palm[2])
    return Hold(part, w, q, close(h, bvh(solids, bpy.data.objects[part]), q, w, **k))


def smooth(x): x = max(0.0, min(1.0, x)); return x * x * x * (x * (6 * x - 15) + 10)
def ramp(t, a, b): return smooth((t - a) / (b - a))


def finger_press(side, tip_at, f, p, fingers):
    """The index fingertip's pad on `tip_at` (panel space); the wrist follows from it."""
    h = HANDS[side]; q = h.turn(f, p); tip = h.points("Index", fingers["Index"], q, Vector())[3] ; n = Vector((0, 1, 0))
    return Hold("panel", Vector(tip_at) + n * (h.rad["Index"] * 0.82) - tip, q, fingers)


# --- the holds
model.state(); bpy.context.view_layer.update()
SOL_GRIP, SOL_CROWN = ["c_grips", "c_grip_arms", "c_frame", "c_upper"], ["c_crown", "c_crown_grip", "c_crown_steel", "c_crown_light"]
side_grip = {}
for side, s in (("Right", -1), ("Left", 1)):  # palms facing each other, fingers forward and down round the bar
    f = Vector((s * -0.10, -0.866, -0.5)); inward = Vector((-s, 0, 0))
    side_grip[side] = grip(side, "charge", SOL_GRIP, Vector((s * GRIP_X, 0, GRIP_Z)) + Vector((s * 0.0142, 0.0, 0)), f, inward + Vector((0, -0.25, 0)), palm=(0.088, 0.004, 0.014), thumb=0.35)
TWIST0, TWIST1 = R(-20), R(26)  # the crown's lock and unlock angles; the bar starts across the player's view
def crown_grip(angle, yaw):
    """On the bar, fingers over the far side. yaw: how far the hand is turned inwards as it takes hold; the twist carries it on from there."""
    q = Matrix.Rotation(-angle, 3, "Z") @ Matrix.Rotation(yaw, 3, "Z")
    return grip("Right", "crown", SOL_CROWN, Vector((0, 0, BAR_Z + 0.0137)), q @ Vector((0, -0.91, -0.42)), q @ Vector((0, -0.42, -0.91)), palm=(0.090, 0.006, 0.0125), thumb=0.45)
CROWN_A = CROWN_B = crown_grip(TWIST0, R(-6))
POINT = {"Index": (0.0, 0.42, 0.30, 0.16), "Middle": (0.0, 1.15, 1.35, 0.7), "Ring": (0.0, 1.25, 1.45, 0.75), "Pinky": (-0.04, 1.3, 1.45, 0.75), "Thumb": (-0.75, 0.25, 0.35, 0.3)}
def key_hold(i, off=0.0):
    x, z = KEYS[i]; press = 0.0028 if off == 0 else -off
    return finger_press("Right", (x, 0.0102 + 0.0046 - press, z), Vector((0.18, -0.80, 0.42 - 0.2)), Vector((0.12, -0.9, -0.72)), POINT)
FREE = {}
def free(side, at, f, p, fingers=RELAX): return Hold(None, at, HANDS[side].turn(f, p), fingers)
AWAY = {"Right": free("Right", (-0.27, 0.36, 0.36), (0.25, -0.85, 0.1), (0.75, 0, -0.65)), "Left": free("Left", (0.27, 0.36, 0.34), (-0.25, -0.85, 0.1), (-0.75, 0, -0.65))}
LAP = {"Right": free("Right", (-0.24, 0.46, 0.40), (0.35, -0.8, -0.2), (0.6, 0.1, -0.75)), "Left": free("Left", (0.24, 0.46, 0.38), (-0.35, -0.8, -0.2), (-0.6, 0.1, -0.75))}


def tap(t0, i):
    """One key: over it, down, up. 0.26 s."""
    return [(t0, t0, key_hold(i, 0.016)), (t0 + 0.10, t0 + 0.145, key_hold(i)), (t0 + 0.24, t0 + 0.24, key_hold(i, 0.016))]
CODE, UNDO = [(2.10, 0), (2.38, 5), (2.66, 2), (2.95, 7)], [(0.62, 1), (0.93, 4), (1.24, 6), (1.60, 7)]
def pressed(t, code): return {i: smooth((t - t0 - 0.06) / 0.04) * (1 - smooth((t - t0 - 0.145) / 0.05)) for t0, i in code}
def count(t, code): return sum(ramp(t, t0 + 0.09, t0 + 0.12) for t0, _ in code)

# A hand's plan: (arrives, stays until, hold, lift of the way there)
PLAN = {
    "plant": {
        "Right": [(-1, 0.58, side_grip["Right"], 0), (1.10, 1.63, CROWN_A, 0.05), *[(a, b, h, 0.04 if n == 0 else 0.004) for n, (a, b, h) in enumerate(x for t, i in CODE for x in tap(t, i))], (PLANT + OUT - 0.1, 99, LAP["Right"], 0.03)],
        "Left": [(-1, PLANT - 0.1, side_grip["Left"], 0), (PLANT + OUT - 0.15, 99, LAP["Left"], 0.03)]},
    "defuse": {
        "Right": [(-1, 0.0, LAP["Right"], 0), *[(a, b, h, 0.004) for t, i in UNDO for a, b, h in tap(t, i)], (2.28, 6.12, CROWN_B, 0.05), (DEFUSE + OUT + 0.1, 99, CROWN_B, 0)],
        "Left": [(-1, 0.04, LAP["Left"], 0), (0.56, 6.15, side_grip["Left"], 0.03), (DEFUSE + OUT + 0.1, 99, side_grip["Left"], 0)]}}


def raised(t): return 0.016 * ramp(t, 2.62, 2.98) + 0.05 * ramp(t, 3.95, 4.55) + 0.15 * ramp(t, 4.6, 5.6)  # how far the core is out while defusing


def parts(kind, t):
    """Where the Charge's parts are at time t."""
    if kind == "plant":
        down = 1 - ramp(t, 0.0, 0.56); jolt = lambda t0, a: a * math.exp(-(t - t0) * 16) * math.sin((t - t0) * 60) if t > t0 else 0
        click = ramp(t, 1.60, 1.70)
        k = max(0, min(1, (t - 1.26) / 0.40)); fall = k * k * 1.0 if k < 1 else 1 - abs(jolt(1.66, 0.05))  # the legs fall and bounce once
        blink = 0.5 + 0.5 * math.cos(max(0, t - PLANT) * 14)
        return dict(drop=0.24 * down + max(0, jolt(0.56, 0.004)), tilt=R(-9) * down, crown_rot=TWIST0 + (TWIST1 - TWIST0) * ramp(t, 1.10, 1.44), crown_z=0.016 * (1 - ramp(t, 1.50, 1.62)) + jolt(1.62, 0.001),
            legs=fall, stakes=ramp(t, 1.60, 1.70), panel=ramp(t, 1.62, 1.90), keys=pressed(t, CODE), cells=count(t, CODE), glow=0.55 + 0.45 * click + 0.6 * math.exp(-abs(t - 1.64) * 12), heat=ramp(t, 3.06, 3.3)) | (dict(glow=0.45 + 0.9 * blink) if t > 3.3 else {})
    strain = math.sin(t * 47) * 0.0007 * ramp(t, 3.9, 4.2) * (1 - ramp(t, 5.0, 5.2)); half = ramp(t, 2.86, 3.0)
    beat = 0.45 + 0.9 * (0.5 + 0.5 * math.cos(t * 14))
    lift = raised(t)
    off = ramp(t, 5.72, 5.98)
    return dict(legs=1, stakes=1 - ramp(t, 5.5, 5.7), panel=1, crown_rot=TWIST1 + (TWIST0 - TWIST1) * (0.45 * ramp(t, 3.12, 3.42) + 0.55 * ramp(t, 3.5, 3.82)), crown_z=lift + strain,
        keys=pressed(t, UNDO), cells=4 - count(t, UNDO), glow=(beat * (1 - half) + 0.8 * half) * (1 - 0.93 * off), heat=1 + half * 0.0 + ramp(t, 5.55, 5.68), core=(1.0 + 0.5 * ramp(t, 4.6, 5.4)) * (1 - 0.95 * off))


def hand_at(kind, side, t):
    """World wrist, turn and finger bends of one hand."""
    plan = PLAN[kind][side]; i = max(0, bisect_right([p[0] for p in plan], t) - 1); a = plan[i]
    if t <= a[1] or i + 1 == len(plan): w, q = a[2].world(); return w, q, a[2].fingers
    b = plan[i + 1]; x = (t - a[1]) / (b[0] - a[1]); (w0, q0), (w1, q1) = a[2].world(), b[2].world()
    if q0.dot(q1) < 0: q1 = -q1
    if b[3] <= 0.01: k = smooth(x); return w0.lerp(w1, k), q0.slerp(q1, k), {n: tuple(u + (v - u) * k for u, v in zip(a[2].fingers[n], b[2].fingers[n])) for n in a[2].fingers}
    # from one hold to another: the fingers open, the palm backs off, the hand travels, comes down on the new hold and closes
    h = HANDS[side]; k = ramp(x, 0.17, 0.88); off = lambda q, m: (q @ -h.p) * 0.07 * m
    w = (w0 + off(q0, ramp(x, 0.06, 0.36) if a[2].part else 0)).lerp(w1 + off(q1, 1 - ramp(x, 0.62, 0.92) if b[2].part else 0), k) + Vector((0, 0.35, 1)) * b[3] * math.sin(math.pi * k); fingers = {}
    for n in a[2].fingers:
        late = {"Index": 0.0, "Middle": 0.015, "Ring": 0.03, "Pinky": 0.045, "Thumb": 0.0}[n]; go, take = ramp(x, 0, 0.22 if n == "Thumb" else 0.13 + late), ramp(x, 0.80 + late, 1.0)
        fingers[n] = tuple((u + (o - u) * go) * (1 - take) + v * take for u, v, o in zip(a[2].fingers[n], b[2].fingers[n], OPENED[n]))
    return w, q0.slerp(q1, ramp(x, 0.24, 0.82)), fingers


EYES = {"Right": Vector((-0.23, 0.45, 0.50)), "Left": Vector((0.23, 0.45, 0.50))}  # where the shoulders sit in the player's own view: low and close, so the arms rise into it


def pose(kind, t, fp=False):
    """All of the body at time t, as {bone: armature-space matrix}. The rig's bones that are not named keep their rest turn on their parent."""
    turn, move = {}, {}
    breath = math.sin(t * 2.3) * 0.004; X = Vector((1, 0, 0)); rx = lambda a: Quaternion(X, a)
    if kind == "plant": lean, look = 0.62 - 0.05 * ramp(t, 0.6, 1.0) + 0.05 * (1 - ramp(t, 0, 0.5)) * -1 - 0.10 * ramp(t, PLANT, PLANT + OUT), 0.0
    else: lean, look = 0.52 + 0.06 * ramp(t, 0, 0.5) - 0.05 * ramp(t, 4.0, 5.6), 0.0
    hips = Vector((0, 0.06, 0.43 + breath)); move["Hips"] = hips
    yaw = Quaternion((0, 0, 1), 0.05 * math.sin(t * 1.1))
    turn["Hips"] = rx(lean * 0.55); turn["Spine"] = yaw @ rx(lean * 0.85); turn["Spine1"] = yaw @ rx(lean * 1.1); turn["Spine2"] = yaw @ rx(lean * 1.3)
    turn["Neck"] = yaw @ rx(lean * 0.95 + 0.05); turn["Head"] = yaw @ rx(lean * 0.9 + 0.25)
    body = {}
    def absolute(n):
        """Armature-space matrix of bone n with what is decided so far."""
        if n in body: return body[n]
        s = n[len(P):]; m = (absolute(parent[n]) @ rel[n]) if parent[n] else rel[n].copy()
        if s in turn: m = Matrix.Translation(m.translation) @ turned(turn[s], n)
        if s in move: m.translation = move[s]
        body[n] = m; return m
    for s in ("Left", "Right"):  # kneeling: the right knee on the floor, the left foot planted wide of the Charge
        a = absolute(P + s + "UpLeg").translation; l1, l2 = (head(s + "Leg") - head(s + "UpLeg")), (head(s + "Foot") - head(s + "Leg"))
        foot = Vector((0.27, -0.13, 0.095)) if s == "Left" else Vector((-0.15, 0.42, 0.13)); pole = Vector((0.75, -0.6, 0.45)) if s == "Left" else Vector((-0.35, -0.9, -0.45))
        q1, q2, _, short = limb(a, foot, l1.length, l2.length, l1, l2, Vector((0, -1, 0)), pole); turn[s + "UpLeg"], turn[s + "Leg"] = q1, q2; del body[P + s + "UpLeg"]  # worked out above for its place only
        turn[s + "Foot"] = Quaternion((0, 0, 1), 0.35) if s == "Left" else rx(R(62)); 
        if s == "Right": turn["RightToeBase"] = rx(R(8))
    miss = 0
    for s, h in HANDS.items():
        w, q, fingers = hand_at(kind, s, t); w = w - BODY
        up, fo = head(s + "ForeArm") - head(s + "Arm"), head(s + "Hand") - head(s + "ForeArm")
        # the shoulder gives a little towards a far target
        n = P + s + "Shoulder"; sh = absolute(n); arm = sh @ rel[P + s + "Arm"]; v = w - arm.translation; need = max(0.0, min(1.0, (v.length - 0.36) / 0.18))
        if fp:  # only the arms show: the whole arm hangs from its own place under the view
            up_m = absolute(n); up_m.translation += EYES[s] - BODY + Vector((0, 0, breath)) + (Vector((0, -0.2, 0.35)) * raised(t) if kind == "defuse" and s == "Right" else Vector()) - arm.translation; body[n] = up_m; arm = up_m @ rel[P + s + "Arm"]; need = 0; v = w - arm.translation
        now = arm.translation - sh.translation; q0 = now.rotation_difference(now.normalized().lerp(v.normalized(), 0.34 * need)); 
        if not fp: del body[n]; turn[s + "Shoulder"] = q0 @ (sh.to_quaternion() @ rest[n].to_quaternion().inverted())
        a = (absolute(n) @ rel[P + s + "Arm"]).translation
        q1, q2, _, short = limb(a, w, up.length, fo.length, up, fo, Vector((0, 1, 0)), Vector((h.s * 0.95, 0.35, -0.15) if not fp else (h.s * 0.8, 0.5, -0.75))); miss = max(miss, short); MISS[s] = max(MISS.get(s, 0), short)
        # the forearm takes over half of the wrist's roll, as a real one does
        d = q2.inverted() @ q; ax = h.f; tw = Quaternion((d.w, *(ax * Vector((d.x, d.y, d.z)).dot(ax)))); tw.normalize()
        if tw.w < 0: tw.negate()
        turn[s + "Arm"], turn[s + "ForeArm"], turn[s + "Hand"] = q1, q2 @ Quaternion().slerp(tw, 0.62), q
        for f, ang in fingers.items():
            acc = q
            for i, j in enumerate(h.joints(f, ang)): acc = acc @ j; turn[f"{s}Hand{f}{i + 1}"] = acc
    return {n: absolute(n) for n in order}, miss


KEYED = [bpy.data.objects[n] for n in ["charge", "crown", "panel", *[f"{x}_{i}" for x in ("leg", "stake") for i in range(4)], *[f"key_{i}" for i in range(8)]]]
LIT = [o for o in bpy.data.collections["Charge"].objects if o.type == "MESH" and o.data.materials and o.data.materials[0].name in ("charge_core", "charge_led", "charge_ink")]


def bake(kind, start, length, fp=False):
    """Keys the clip at `start` (a frame of the timeline). Returns the worst arm's shortfall in metres."""
    worst = 0
    for f in range(int(round(length * FPS)) + 1):
        t, at = f / FPS, start + f; model.state(**parts(kind, t)); bpy.context.view_layer.update(); m, miss = pose(kind, t, fp); worst = max(worst, miss)
        for n in order:
            b = rig.pose.bones[n]; basis = (m[parent[n]] @ rel[n]).inverted() @ m[n] if parent[n] else rel[n].inverted() @ m[n]
            q = basis.to_quaternion(); 
            if n in last and last[n].dot(q) < 0: q.negate()
            last[n] = q; b.rotation_quaternion = q; b.keyframe_insert("rotation_quaternion", frame=at)
            if n == P + "Hips" or "Shoulder" in n: b.location = basis.translation; b.keyframe_insert("location", frame=at)
        for o in KEYED: o.keyframe_insert("location", frame=at); o.keyframe_insert("rotation_euler", frame=at)
        for o in LIT:
            for k in ("glow", "heat"): o.keyframe_insert(f'["{k}"]', frame=at)
        L = bpy.data.objects["core_light"].data; L.keyframe_insert("energy", frame=at); L.keyframe_insert("color", frame=at)
    e = m[P + "Head"]; print("head", [round(x, 3) for x in e.translation + BODY], "look", [round(x, 2) for x in (e.to_quaternion() @ rest[P + "Head"].to_quaternion().inverted()) @ Vector((0, -1, 0))])
    print(f"{kind}: {int(round(length * FPS)) + 1} frames, arms short by at most {worst * 1000:.1f} mm", {k: round(v, 3) for k, v in MISS.items()}); MISS.clear()


last, MISS = {}, {}


def stage():
    """A quiet floor, three lights, and three cameras: the player's eyes, the side, and close from the front."""
    w = bpy.data.worlds.new("stage"); sc.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (0.16, 0.17, 0.19, 1); b.inputs[1].default_value = 0.8
    col = bpy.data.collections.new("Stage"); sc.collection.children.link(col)
    me = bpy.data.meshes.new("floor"); me.from_pydata([(-8, -8, 0), (8, -8, 0), (8, 8, 0), (-8, 8, 0)], [], [(0, 1, 2, 3)]); me.materials.append(model.metal("floor", (0.17, 0.165, 0.155), 0.8, 0.0, bump=0.4)); col.objects.link(bpy.data.objects.new("floor", me))
    look = lambda a, b: (Vector(b) - Vector(a)).to_track_quat("-Z", "Y")
    for n, loc, e, size, c in (("key", (1.5, 0.9, 1.9), 60, 0.8, (1, 0.93, 0.84)), ("fill", (-1.6, 0.9, 1.3), 28, 0.9, (0.72, 0.83, 1)), ("rim", (0.5, -1.8, 1.4), 45, 0.6, (1, 0.82, 0.62))):
        l = bpy.data.lights.new(n, "AREA"); l.energy, l.size, l.color = e, size, c; o = bpy.data.objects.new(n, l); o.location = loc; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = look(loc, (0, 0, 0.25)); col.objects.link(o)
    def cam(n, loc, at, lens):
        c = bpy.data.cameras.new(n); c.lens = lens; c.clip_start = 0.02; o = bpy.data.objects.new(n, c); o.location = loc; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = look(loc, at); col.objects.link(o); return o
    return cam("eyes", (0, 0.47, 0.90), (0, 0.0, 0.29), 27), cam("side", (-1.55, -1.0, 1.0), (0, 0.24, 0.47), 40), cam("close", (0.66, -0.54, 0.92), (0, 0.04, 0.37), 37)


# one timeline: each clip from the player's eyes, then again from the side
eyes, side, near = stage(); at = 1; CLIPS = {}
for cam, tag in ((eyes, "eyes"), (side, "side"), (near, "close")):
    for kind, length in (("plant", PLANT + OUT), ("defuse", DEFUSE + OUT)):
        k = sc.timeline_markers.new(f"{kind} ({tag})", frame=at); k.camera = cam; CLIPS[f"{kind}-{tag}"] = (at, at + int(round(length * FPS)))
        bake(kind, at, length, tag == "eyes"); at += int(round(length * FPS)) + 1
# the player looks up a little as the core comes out
a = CLIPS["defuse-eyes"][0]; home = eyes.location.copy()
for f in range(1, CLIPS["defuse-eyes"][1] + 1):
    k = raised((f - a) / FPS) / 0.216 if f >= a else 0; eyes.location = home + Vector((0, 0.09, 0.06)) * k; eyes.rotation_quaternion = (Vector((0, 0, 0.29 + 0.16 * k)) - eyes.location).to_track_quat("-Z", "Y")
    eyes.keyframe_insert("location", frame=f); eyes.keyframe_insert("rotation_quaternion", frame=f)
sc.frame_start, sc.frame_end = 1, at - 1; sc.camera = eyes
# from the player's own eyes there are only the arms, as in the game
first = CLIPS["defuse-eyes"][1]
ARM = ("Arm", "ForeArm", "Hand")
for o in [o for o in hero.all_objects if o.type == "MESH"]:
    if o.name in ("rider_arms", "rider_polo"):
        every = {g.index for g in o.vertex_groups if g.name in rest}; ids = {g.index for g in o.vertex_groups if ("Arm" in g.name or "Hand" in g.name)}; g = o.vertex_groups.new(name="arms")
        g.add([v.index for v in o.data.vertices if sum(w.weight for w in v.groups if w.group in ids) > 0.45 * sum(w.weight for w in v.groups if w.group in every)], 1.0, "REPLACE")
        k = o.modifiers.new("only arms", "MASK"); k.vertex_group = "arms"; o.modifiers.move(len(o.modifiers) - 1, 0); path = 'modifiers["only arms"].'
        for f, on in ((1, True), (first + 1, False)):
            k.show_viewport = k.show_render = on; o.keyframe_insert(path + "show_viewport", frame=f); o.keyframe_insert(path + "show_render", frame=f)
    elif "watch" not in o.name:
        for f, hide in ((1, True), (first + 1, False)):
            o.hide_render = o.hide_viewport = hide; o.keyframe_insert("hide_render", frame=f); o.keyframe_insert("hide_viewport", frame=f)
sc.render.engine = "BLENDER_EEVEE"; sc.render.resolution_x, sc.render.resolution_y = 1280, 720; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
sc["clips"] = str(CLIPS); print("CLIPS", CLIPS)
sc.sync_mode = "FRAME_DROP"  # plays at real speed; the 3D view itself (camera, material preview) can only be set in an open Blender
for m in (m for o in hero.all_objects for m in o.modifiers if m.type == "SUBSURF"): m.levels = 1  # lighter on screen, full in renders
rig.hide_set(True); sc.frame_set(1); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SRC, "charge.blend"), compress=True)
