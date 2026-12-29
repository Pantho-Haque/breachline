# The high-poly character, for looking at and for baking: real folds from a cloth simulation, smooth skin, arms and legs that
# twist along their length instead of at the joint.   One character per run:
#   Blender -b blender-final/old/first-cast.blend -P tools/cast/high.py -- rider out.blend
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Matrix, Vector, kdtree
n, out = sys.argv[sys.argv.index("--") + 1:][:2]; t0 = time.time()
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(HERE + "/../.."); sys.dont_write_bytecode = True; sys.path.insert(0, HERE)
from build import arms, build, seat
P = "mixamorig:"; sc, vl = bpy.context.scene, bpy.context.view_layer
for i in bpy.data.images:  # the file was moved once: its pictures are found from the project folder
    if i.source == "FILE" and "breachline/" in i.filepath: i.filepath = ROOT + "/" + i.filepath.split("breachline/")[1]; i.reload()
rig = bpy.data.objects[n + "_rig"]; whole = bpy.data.objects[n + "_body"]
objs = [o for o in bpy.data.collections[n].objects if o.type == "MESH" and o != whole and o.name not in ("news_papers", "helper_cash")]
for o in [o for o in bpy.data.objects if o not in objs and o not in (rig, whole)]: bpy.data.objects.remove(o)
for o in (rig, whole, *objs): o.hide_set(False); o.hide_viewport = o.hide_render = False
rig.location.x = 0; relaxed = {b.name: b.matrix_basis.copy() for b in rig.pose.bones}
for b in rig.pose.bones: b.matrix_basis.identity()
part = lambda o: o.name[len(n) + 1:]
def only(*sel):
    for o in vl.objects: o.select_set(o in sel)
    vl.objects.active = sel[0]
def apply(o, m):
    only(o)
    while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)
def finer(o, k):
    m = o.modifiers.new("fine", "SUBSURF"); m.levels = m.render_levels = k; m.boundary_smooth = "PRESERVE_CORNERS"; apply(o, m)

def links(me):
    e = np.empty(len(me.edges) * 2, int); me.edges.foreach_get("vertices", e); return e.reshape(-1, 2)
def blur(v, e, rounds, w=None):
    for _ in range(rounds):
        a = np.zeros_like(v); c = np.zeros(len(v)); np.add.at(a, e[:, 0], v[e[:, 1]]); np.add.at(a, e[:, 1], v[e[:, 0]]); np.add.at(c, e.ravel(), 1)
        m = a / np.maximum(c, 1).reshape(-1, *[1] * (v.ndim - 1)); v = m if w is None else v + (m - v) * w.reshape(-1, *[1] * (v.ndim - 1))
    return v
def round_shoulders(o):
    """The shoulder's turn is spread over the whole joint: weighted to one line, it stood up as a corner with the arm down."""
    names_ = [g.name for g in o.vertex_groups]; use = [i for i, x in enumerate(names_) if x.startswith(P)]; col_ = {g: i for i, g in enumerate(use)}
    W = np.zeros((len(o.data.vertices), len(use)))
    for v in o.data.vertices:
        for g in v.groups:
            if g.group in col_: W[v.index, col_[g.group]] = g.weight
    at = np.array([o.matrix_world @ v.co for v in o.data.vertices]); k = np.zeros(len(at))
    for side in ("Left", "Right"):
        c = np.array(rig.matrix_world @ rig.data.bones[f"{P}{side}Arm"].head_local); d = np.linalg.norm((at - c) * (1, 0.8, 1), axis=1); k = np.maximum(k, np.clip((0.17 - d) / 0.07, 0, 1))
    e = links(o.data); B_ = blur(W, e, 14, k)
    for v in np.nonzero(k > 0)[0]:
        t = B_[v].sum()
        if t <= 0: continue
        for i, g in enumerate(use):
            w = B_[v, i] / t
            if w > 0.004: o.vertex_groups[g].add([int(v)], float(w), "REPLACE")
            elif W[v, i] > 0: o.vertex_groups[g].remove([int(v)])

SIM = {"polo", "shirt", "vest", "blazer", "trousers", "jeans", "lungi", "skirt"}  # what hangs; the rest is stitched, worn or hard
HARD = {"helmet", "peak", "cap"}
only(whole); g = whole.vertex_groups["body"].index  # MakeHuman's helper shapes go: only the person stays, for the cloth to rest on
bm = bmesh.new(); bm.from_mesh(whole.data); dl = bm.verts.layers.deform.active
bmesh.ops.delete(bm, geom=[v for v in bm.verts if g not in v[dl]], context="VERTS"); bm.to_mesh(whole.data); bm.free()
for m in [m for m in whole.modifiers if m.type != "ARMATURE"]: whole.modifiers.remove(m)
flesh = bpy.data.materials.new("under_skin"); whole.data.materials.clear(); whole.data.materials.append(flesh)
for o in objs:
    seat(rig, o, part(o))
    for m in list(o.modifiers):
        if m.type == "SOLIDIFY":
            if part(o) in HARD: apply(o, m)
            else: o.modifiers.remove(m)
        elif m.type == "MASK": o.modifiers.remove(m)
    if part(o) in SIM:
        while len(o.data.polygons) < 9000: finer(o, 1)
everyone = [whole, *objs]; names = [o.name for o in everyone]; mats = [[s.material for s in o.material_slots] for o in everyone]
for i, o in enumerate(everyone):
    a = o.data.attributes.new("part", "INT", "FACE"); a.data.foreach_set("value", [i] * len(o.data.polygons))
# one mesh while the body gets its own build, so that skin, cloth and gear change together; then back to parts
only(*everyone); bpy.ops.object.join(); one = whole
arms(rig, one); build(bpy, rig, one, n); round_shoulders(one)
parts = {}
for i, name in enumerate(names):
    me = one.data.copy(); bm = bmesh.new(); bm.from_mesh(me); l = bm.faces.layers.int["part"]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[l] != i], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]; bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(me); bm.free(); me.attributes.remove(me.attributes["part"])
    o = one.copy(); o.data = me; o.name = "~" + name; bpy.data.collections[n].objects.link(o); parts[name[len(n) + 1:]] = o
    used = sorted({p.material_index for p in me.polygons}); keep = [me.materials[k] for k in used]; old = [p.material_index for p in me.polygons]
    me.materials.clear(); [me.materials.append(m) for m in keep]; me.polygons.foreach_set("material_index", [used.index(k) for k in old])
    held = {g.group for v in me.vertices for g in v.groups}
    for g in [g for g in o.vertex_groups if not g.name.startswith(P) and g.name != "body"]: pass
bpy.data.objects.remove(one)
for k, o in parts.items(): o.name = o.data.name = f"{n}_{k}"
whole = parts.pop("body"); print(n, "parts", {k: len(o.data.polygons) for k, o in parts.items()}, round(time.time() - t0), "s", flush=True)

# ---------- cloth: hung in the relaxed pose, then turned back to the rest pose ----------
for b in rig.pose.bones:
    if b.name in relaxed: b.matrix_basis = relaxed[b.name]
vl.update(); rig.data.pose_position = "POSE"
def posed(o):
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); a = np.empty(len(e.data.vertices) * 3); e.data.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def skin_mats(o):
    """Each vertex's own bone mix, as the armature applies it."""
    inv = o.matrix_world.inverted() @ rig.matrix_world; M = {g.index: np.array(inv @ rig.pose.bones[g.name].matrix @ rig.pose.bones[g.name].bone.matrix_local.inverted() @ inv.inverted()) for g in o.vertex_groups if g.name in rig.pose.bones and rig.pose.bones[g.name].bone.use_deform}
    res = np.zeros((len(o.data.vertices), 4, 4))
    for v in o.data.vertices:
        s = 0
        for g in v.groups:
            if g.group in M and g.weight > 0: res[v.index] += g.weight * M[g.group]; s += g.weight
        res[v.index] = res[v.index] / s if s > 0 else np.eye(4)
    return res
def frozen(o, name):  # a still copy in the relaxed pose
    c = o.copy(); c.data = o.data.copy(); c.name = name; sc.collection.objects.link(c); c.modifiers.clear(); c.data.vertices.foreach_set("co", posed(o).ravel()); c.data.update(); return c
under = frozen(whole, "under"); under.modifiers.new("Collision", "COLLISION"); under.collision.thickness_outer = 0.003; under.collision.cloth_friction = 12
def near(gear):
    pts = [o.matrix_world @ Vector(p) for o in gear for p in posed(o)]
    if not pts: return None
    t = kdtree.KDTree(len(pts)); [t.insert(p, i) for i, p in enumerate(pts)]; t.balance(); return t
def hems(me, at, before):
    """A sewn hem is stiff: near the open edges the cloth keeps the big folds and loses the small crumples."""
    e = links(me); n_ = np.zeros(len(me.edges), int); np.add.at(n_, [l.edge_index for l in me.loops], 1)
    edge = np.zeros(len(at)); edge[e[n_ == 1].ravel()] = 1; rim = edge > 0; near_ = edge
    for _ in range(5): near_ = np.maximum(near_, blur(near_, e, 1) * 1.6).clip(0, 1)
    d = at - before; return before + np.where(near_[:, None] > 0.02, blur(d, e, 14, near_ * 0.9), d)
SOFTGEAR = {"straps", "placket", "drape", "gamcha", "towel", "collar", "front", "lapels", "tail", "inner", "belt", "blouse", "badge", "whistle"}
def lay_on(top, cloths, gap, deep=0.018):
    """Straps, pockets and scarves lie on the cloth as it hangs now: whatever sank in is lifted out, its neighbours with it."""
    from mathutils.bvhtree import BVHTree
    at = posed(top); e = links(top.data); lift = np.zeros_like(at)
    for c in cloths:
        me = c.data; t = BVHTree.FromPolygons([v.co for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
        for i, p in enumerate(at):
            q, no, _, d = t.find_nearest(Vector(p), 0.05)
            if q is None: continue
            s_ = (Vector(p) - q).dot(no)
            if s_ < gap and d < deep: l = np.array(no) * (gap - s_); lift[i] = l if np.linalg.norm(l) > np.linalg.norm(lift[i]) else lift[i]
    if not lift.any(): return 0
    soft = blur(lift, e, 3); k = np.linalg.norm(soft, axis=1) < np.linalg.norm(lift, axis=1); soft[k] = lift[k]
    rest = np.einsum("nij,nj->ni", np.linalg.inv(skin_mats(top)), np.c_[at + soft, np.ones(len(at))])[:, :3]
    top.data.vertices.foreach_set("co", rest.ravel()); top.data.update(); return float(np.linalg.norm(lift, axis=1).max())
moved = {}
layers = [k for k in ("jeans", "trousers", "lungi", "skirt", "polo", "shirt", "blazer") if k in parts]  # a vest is tight: no folds
BELOW = {"blouse", "drape", "inner", "press"} if n in ("news", "helper") else set()  # worn under the jacket or the open shirt
for k in layers:
    o = parts[k]; c = frozen(o, "cloth_" + k); me = c.data; co = np.array([v.co[:] for v in me.vertices]); up = co[:, 2]; hi, lo = up.max(), up.min()
    tree = near([x for q, x in parts.items() if q not in SIM and q not in ("skin", "eyes", "lashes", "brows", "hair", "shoe_Left", "shoe_Right", "shoes", "sandal_Left", "sandal_Right", *BELOW)])
    if k in ("shirt", "blazer"):
        for u in BELOW & set(parts): x = frozen(parts[u], "layer_" + u); x.modifiers.new("Collision", "COLLISION"); x.collision.thickness_outer = 0.003
    pin = c.vertex_groups.new(name="pin"); below = k in ("jeans", "trousers", "lungi", "skirt")
    for v in me.vertices:
        w = max(0, min(1, (v.co.z - (hi - 0.10)) / 0.05)) if below else max(0, min(1, (v.co.z - (hi - 0.09)) / 0.05)) * (abs(v.co.x) < 0.16)
        if tree: d = tree.find(c.matrix_world @ v.co)[2]; w = max(w, max(0, min(1, (0.03 - d) / 0.02)))
        if w > 0: pin.add([v.index], w, "REPLACE")
    cl = c.modifiers.new("Cloth", "CLOTH"); s = cl.settings; s.quality = 7; s.mass = 0.35; s.air_damping = 2; s.vertex_group_mass = "pin"; s.pin_stiffness = 5
    s.tension_stiffness = s.compression_stiffness = 22; s.shear_stiffness = 8; s.bending_stiffness = 0.35 if k != "jeans" else 1.2; s.bending_damping = 0.5
    s.shrink_min = {"jeans": -0.035, "trousers": -0.04, "polo": -0.045, "shirt": -0.032, "vest": -0.02, "blazer": -0.02}.get(k, -0.02)  # cut a little roomy: that is where folds come from
    q = cl.collision_settings; q.collision_quality = 3; q.distance_min = 0.004; q.use_self_collision = True; q.self_distance_min = 0.003
    if k in ("skirt", "lungi"): s.shrink_min = 0.0; s.bending_stiffness = 0.8
    q.use_self_collision = not below and k != "blazer"
    END = 32; cl.point_cache.frame_start, cl.point_cache.frame_end = 1, END; sc.frame_start, sc.frame_end = 1, END
    keep_ = f"{ROOT}/assets-src/cast/hung"; os.makedirs(keep_, exist_ok=True); keep_ += f"/{n}_{k}.npz"; old = np.load(keep_) if os.path.exists(keep_) else None
    if old is not None and old["co"].shape == co.shape and np.abs(old["co"] - co).max() < 1e-4: hung = old["hung"]  # hung before, nothing changed (delete the file to hang it again)
    else:
        for f in range(1, END + 1): sc.frame_set(f)
        hung = posed(c); np.savez_compressed(keep_, co=co, hung=hung)
    sc.frame_set(1); bad = ~np.isfinite(hung).all(1) | (np.linalg.norm(hung - co, axis=1) > 0.12); hung[bad] = co[bad]
    hung = hems(me, hung, co)
    M = np.linalg.inv(skin_mats(o)); rest = np.einsum("nij,nj->ni", M, np.c_[hung, np.ones(len(hung))])[:, :3]
    o.data.vertices.foreach_set("co", rest.ravel()); o.data.update()
    c.modifiers.remove(cl); me.vertices.foreach_set("co", hung.ravel()); me.update()
    c.modifiers.new("Collision", "COLLISION"); c.collision.thickness_outer = 0.002  # the next layer rests on this one
    print(n, k, len(me.vertices), "points, moved", round(float(np.linalg.norm(hung - co, axis=1).mean()) * 1000, 1), "mm, stray", int(bad.sum()), round(time.time() - t0), "s", flush=True)
hung_ = [o for o in bpy.data.objects if o.name.startswith("cloth_")]
if n == "rider": exec(open(HERE + "/webbing.py").read())
for k in ("shirt", "blazer"):  # the outer layer goes over the inner ones, never the other way
    if k in parts and BELOW:
        inner_ = [frozen(parts[u], "layer2_" + u) for u in ("blouse", "drape", "inner") if u in parts]
        for _ in range(2): d = lay_on(parts[k], inner_, 0.005, 0.03)
        c = bpy.data.objects["cloth_" + k]; c.data.vertices.foreach_set("co", posed(parts[k]).ravel()); c.data.update(); print(n, k, "over the inner layer", round(d * 1000, 1), "mm")
for k, o in parts.items():
    if k in ("straps", "placket", "collar", "badge", "front", "belt"):  # bends as the cloth under it does
        src = [(c, parts[c.name[6:]]) for c in hung_]; t = kdtree.KDTree(sum(len(c.data.vertices) for c, _ in src)); who = []
        for c, x in src:
            for v in c.data.vertices: t.insert(v.co, len(who)); who.append((x, v.index))
        t.balance(); at = posed(o); inv_ = np.linalg.inv; [o.vertex_groups.remove(g) for g in list(o.vertex_groups)]
        for i, p_ in enumerate(at):
            near3 = t.find_n(Vector(p_), 4); tot = sum(1 / (d + 1e-4) for _, _, d in near3); mix = {}
            for _, j, d in near3:
                x, vi = who[j]
                for g in x.data.vertices[vi].groups: nm = x.vertex_groups[g.group].name; mix[nm] = mix.get(nm, 0) + g.weight / (d + 1e-4) / tot
            for nm, w in mix.items():
                if nm.startswith(P) and w > 0.003: (o.vertex_groups.get(nm) or o.vertex_groups.new(name=nm)).add([i], w, "REPLACE")
        rest = np.einsum("nij,nj->ni", inv_(skin_mats(o)), np.c_[at, np.ones(len(at))])[:, :3]; o.data.vertices.foreach_set("co", rest.ravel()); o.data.update()
    if k in SOFTGEAR - BELOW:
        if len(o.data.polygons) < 1500: finer(o, 1)
        d = lay_on(o, hung_, {"collar": 0.001, "straps": 0.008}.get(k, 0.0035), 0.03 if k == "straps" else 0.018)
        if d: print(n, k, "lifted", round(d * 1000, 1), "mm")
def put_back(o, at): rest = np.einsum("nij,nj->ni", np.linalg.inv(skin_mats(o)), np.c_[at, np.ones(len(at))])[:, :3]; o.data.vertices.foreach_set("co", rest.ravel()); o.data.update()
if "blazer" in parts and "lapels" in parts:  # the front edge runs under the lapel all the way up: it left a hole at each shoulder
    o = parts["blazer"]; at = posed(o); lp = frozen(parts["lapels"], "layer_lapels"); ends = {}
    for e in o.data.edges: ends[e.key] = 0
    for p in o.data.polygons:
        for k_ in p.edge_keys: ends[k_] += 1
    from mathutils.bvhtree import BVHTree as BT
    lt = BT.FromPolygons([v.co.copy() for v in lp.data.vertices], [list(p.vertices) for p in lp.data.polygons]); top_ = max(v.co.z for v in lp.data.vertices); edge_ = kdtree.KDTree(len(at)); pull = {}
    for i in sorted({i for k_, c in ends.items() if c == 1 for i in k_}):
        p = Vector(at[i]); q, nrm, _, d = lt.find_nearest(p, 0.075)
        if q is None or p.z < top_ - 0.17: continue
        inn = q + (q - p).normalized() * min(0.014, d) - Vector((0, 0, 0.004)); pull[i] = inn - p; edge_.insert(p, i)
    edge_.balance(); far_ = max((d.length for d in pull.values()), default=0)
    for i in range(len(at)):
        _, j, d = edge_.find(Vector(at[i]))
        if j is not None and d < 0.05: k_ = 1 - d / 0.05; at[i] += np.array(pull[j]) * k_ * k_ * (3 - 2 * k_)
    put_back(o, at)
    for _ in range(3): lay_on(o, inner_, 0.006, 0.04)
    c = frozen(o, "layer_blazer"); lay_on(parts["lapels"], [c], 0.004, 0.03); print(n, "blazer edge taken under the lapels, up to", round(far_ * 1000), "mm")
for k in ("skirt", "lungi"):  # one cloth round both legs: it leans with each leg and never steps between them
    if k not in parts: continue
    o = parts[k]; at = posed(o); J_ = {b: rig.matrix_world @ rig.pose.bones[P + b].head for b in ("LeftUpLeg", "RightUpLeg", "LeftLeg", "LeftFoot")}; hip_, knee_ = J_["LeftUpLeg"].z, J_["LeftLeg"].z; [o.vertex_groups.remove(g) for g in list(o.vertex_groups) if g.name.startswith(P)]
    g = {b: o.vertex_groups.new(name=P + b) for b in ("Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg")}; s_ = lambda x: (lambda x: x * x * (3 - 2 * x))(max(0.0, min(1.0, x)))
    for i, (x, y, z) in enumerate(at):
        d = s_((hip_ + 0.09 - z) / 0.30); l = s_(0.5 + x / 0.24); b = s_((knee_ + 0.11 - z) / 0.24)
        for nm, w in (("Hips", 1 - d), ("LeftUpLeg", d * l * (1 - b)), ("RightUpLeg", d * (1 - l) * (1 - b)), ("LeftLeg", d * l * b), ("RightLeg", d * (1 - l) * b)):
            if w > 0.003: g[nm].add([i], w, "REPLACE")
    put_back(o, at)
for o in [o for o in bpy.data.objects if o.name.startswith(("cloth_", "layer")) or o == under]: bpy.data.objects.remove(o)

# ---------- twist bones: the upper arm, forearm and thigh turn along their length, not all at the joint ----------
only(rig); bpy.ops.object.mode_set(mode="EDIT"); eb = rig.data.edit_bones
TW = [(s + b, end) for s in ("Left", "Right") for b, end in (("Arm", "parent"), ("ForeArm", "child"), ("UpLeg", "parent"))]
for b, _ in TW:
    p = eb[P + b]; t = eb.new(P + b + "Twist"); mid = (p.head + p.tail) / 2
    t.head, t.tail, t.roll, t.parent = mid, p.tail, p.roll, p
bpy.ops.object.mode_set(mode="OBJECT")
for o in parts.values():
    for b, end in TW:
        g = o.vertex_groups.get(P + b)
        if not g: continue
        bone = rig.data.bones[P + b]; a, z = rig.matrix_world @ bone.head_local, rig.matrix_world @ bone.tail_local; d = z - a; L = d.length_squared; new = None
        for v in o.data.vertices:
            w = next((x.weight for x in v.groups if x.group == g.index), 0)
            if w <= 0: continue
            t = max(0, min(1, ((o.matrix_world @ v.co - a).dot(d) / L - 0.15) / 0.7)); t = t * t * (3 - 2 * t); t = t if end == "child" else 1 - t
            if w * t > 0.001: new = new or o.vertex_groups.new(name=P + b + "Twist"); new.add([v.index], w * t, "REPLACE"); g.add([v.index], w * (1 - t), "REPLACE")
for b, end in TW:  # ForeArmTwist follows half the hand's roll; Arm and UpLeg give half of their own roll back near the shoulder and hip
    pb = rig.pose.bones[P + b + "Twist"]; pb.rotation_mode = "XYZ"; c = pb.constraints.new("COPY_ROTATION"); c.target = rig
    c.subtarget = P + (b.replace("ForeArm", "Hand") if end == "child" else b); c.use_x = c.use_z = False; c.euler_order = "YXZ"
    c.target_space = c.owner_space = "LOCAL"; c.influence = 0.6; c.invert_y = end == "parent"; c.name = "roll"

# ---------- smooth, thick, and the last detail ----------
for k, o in parts.items():
    for m in list(o.modifiers): o.modifiers.remove(m)
    a = o.modifiers.new("Armature", "ARMATURE"); a.object = rig
    if k in ("pouch", "press", "hip", "badge", "placket"):  # sewn and moulded things keep their edges, only rounded
        m = o.modifiers.new("Edges", "BEVEL"); m.width = 0.0012; m.segments = 3; m.limit_method = "ANGLE"; m.angle_limit = 0.6
    elif k not in ("beard", "moustache", "hair", "brows", "lashes"):
        big = k in SIM; m = o.modifiers.new("Smooth", "SUBSURF"); m.levels, m.render_levels = (1, 1) if big else (1, 2); m.boundary_smooth = "PRESERVE_CORNERS"
        if k == "skin": m.levels = m.render_levels = 2
    if k in SIM or k in ("drape", "blouse", "gamcha", "towel", "collar", "inner", "tail"):
        m = o.modifiers.new("Thick", "SOLIDIFY"); m.thickness = 0.0022 if k != "jeans" else 0.003; m.offset = -1; m.use_rim = True
    bm = bmesh.new(); bm.from_mesh(o.data); cr = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")
    for e in bm.edges:  # edges that are meant: a stripe, a sole, the corner of a buckle
        two = len(e.link_faces) == 2
        if two and (e.link_faces[0].material_index != e.link_faces[1].material_index or k not in SIM and k not in ("skin", "eyes") and e.calc_face_angle(0) > 0.9): e[cr] = 0.85
    bm.to_mesh(o.data); bm.free()
    for p in o.data.polygons: p.use_smooth = True
from drape import hide, hips, soles
soles(rig, [o for k, o in parts.items() if k.startswith("sandal")])
long_ = next((k for k in ("skirt", "lungi") if k in parts), None)
if long_: hide(parts["skin"], parts[long_], rig)
else: hips([parts[k] for k in ("skin", "trousers", "jeans", "shirt", "polo", "belt") if k in parts], rig)
bpy.data.objects.remove(whole); vl.update(); dg = bpy.context.evaluated_depsgraph_get()
tri = sum(sum(len(p.vertices) - 2 for p in o.evaluated_get(dg).data.polygons) for o in parts.values())
print(n, "DONE", tri, "triangles", len(rig.data.bones), "bones", round(time.time() - t0), "s", flush=True)
bpy.ops.wm.save_as_mainfile(filepath=out)
