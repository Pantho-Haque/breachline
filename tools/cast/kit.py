# Shared kit for the cast. A character script sets NAME, then runs this file in its own namespace:
#   NAME = "mama"; exec(open(KIT).read())
# Everything is built at the origin in the game's T-pose; park() then moves the finished character to its place in the line-up.
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, noise as mnoise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from bl_ext.blender_org.mpfb.services import targetservice
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService
exec(compile(open(os.path.join(os.path.dirname(KIT), "likeness.py")).read(), "likeness.py", "exec"))
def only(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
def mat(name, rgb, rough=0.7, metal=0.0):
    m = bpy.data.materials.get(f"{NAME}_{name}") or bpy.data.materials.new(f"{NAME}_{name}")
    m.use_fake_user = True  # MPFB throws unused materials away when it loads a part
    m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m
def draw():
    bpy.ops.wm.redraw_timer(type="DRAW_WIN_SWAP", iterations=1)


def make_body(macro, race, face, mood):
    """A body with its own build and face, on the Mixamo skeleton, in the game's rest pose. Faces are invented."""
    global body, rig, col, J, waist, ankle, wrist, neck, chest, elbow
    old = bpy.data.collections.get(NAME)
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o)
        bpy.data.collections.remove(old)
    col = bpy.data.collections.new(NAME); bpy.context.scene.collection.children.link(col)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[col.name]
    m = TargetService.get_default_macro_info_dict(); m.update(macro); m["race"] = race
    body = HumanService.create_human(macro_detail_dict=m); body.name = NAME + "_body"
    root = os.path.join(os.path.dirname(os.path.dirname(targetservice.__file__)), "data", "targets")
    todo = {}
    for n, v in face.items():  # "@" stands for both sides
        for side in ("lr" if "@" in n else " "): todo[n.replace("@", side)] = v
    todo.update({"expression/units/caucasian/" + n: v for n, v in mood.items()})
    for n, v in todo.items():
        f = next((os.path.join(root, n + e) for e in (".target.gz", ".target") if os.path.exists(os.path.join(root, n + e))), None)
        if f: TargetService.load_target(body, f, weight=v, name=n.replace("/", "-")[-60:])
        else: print("no such target", n)
    rig = HumanService.add_builtin_rig(body, "mixamo"); rig.name = NAME + "_rig"; game = bpy.data.objects["Armature"]
    only(body)
    if body.data.shape_keys: bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    only(rig); bpy.ops.object.mode_set(mode="POSE")
    turn = game.matrix_world.to_quaternion().to_matrix()
    want = {b.name: rig.matrix_world.to_3x3().inverted() @ turn @ b.matrix_local.to_3x3().normalized() for b in game.data.bones}
    feet = [n for n in rig.pose.bones.keys() if n.endswith(("Foot", "ToeBase"))]  # shoes differ: keep the foot flat on the floor
    flat = {n: rig.data.bones[n].matrix_local.to_3x3() for n in feet}
    for pb in [rig.pose.bones[0], *rig.pose.bones[0].children_recursive]:
        r = flat.get(pb.name) or want.get(pb.name)
        if r:
            pb.matrix = Matrix.Translation(pb.matrix.translation) @ r.to_4x4()
            bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")
    only(body)
    for m in [m for m in body.modifiers if m.type == "MASK"]: body.modifiers.remove(m)
    arm = next(m for m in body.modifiers if m.type == "ARMATURE"); bpy.ops.object.modifier_apply(modifier=arm.name)
    only(rig); bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="EDIT")
    for n in feet:  # now turn just those bones: the mesh is not touched
        e = rig.data.edit_bones[n]; e.use_connect = False
        for ch in e.children: ch.use_connect = False
        size = e.length; e.tail = e.head + want[n].col[1] * size; e.align_roll(want[n].col[2])
    bpy.ops.object.mode_set(mode="OBJECT")
    m = body.modifiers.new("Armature", "ARMATURE"); m.object = rig
    low = min(v.co.z for v in body.data.vertices if any(body.vertex_groups[g.group].name == "body" for g in v.groups))
    low += 0.0
    J = {b.name.split(":")[1]: (b.head_local.copy(), b.tail_local.copy()) for b in rig.data.bones}
    waist, ankle, wrist, neck, chest = J["Hips"][0].z + 0.02, J["LeftFoot"][0].z, abs(J["LeftHand"][0].x), J["Neck"][0].z, J["Spine2"][0].z
    elbow = abs(J["LeftForeArm"][0].x); print(NAME, "height", round(body.dimensions.z, 2), "waist", round(waist, 2), "neck", round(neck, 2))
def points(group): i = body.vertex_groups[group].index; return [v.co.copy() for v in body.data.vertices if any(q.group == i for q in v.groups)]
def plane(a): return Vector((a == "x", a == "y", a == "z")) if isinstance(a, str) else Vector(a).normalized()
def piece(name, group, keep, materials, pick, puff, cuts=(), soft=0, fine=0, shape=None, trim=8):
    """Copy the faces of a vertex group that `keep` wants into their own mesh, pushed out by `puff` metres."""
    old = bpy.data.objects.get(f"{NAME}_{name}")
    if old: bpy.data.objects.remove(old)
    o = body.copy(); o.data = body.data.copy(); o.name = f"{NAME}_{name}"; col.objects.link(o)
    gi = body.vertex_groups[group].index
    bm = bmesh.new(); bm.from_mesh(o.data); d = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(gi in v[d] for v in f.verts)], context="FACES")
    for axis, at in cuts:  # clean edges for hems and stripes
        n = plane(axis); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * at, plane_no=n, dist=1e-5)
    d = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not (all(gi in v[d] for v in f.verts) and keep(f.calc_center_median()))], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    for f in bm.faces: f.material_index = pick(f.calc_center_median()); f.smooth = True  # before the puff: edges stay straight
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.is_boundary], dist=0.004)  # no slivers along the hem
    for _ in range(trim):  # round the corners of necklines and armholes
        new = {}
        for v in bm.verts:
            nb = [e.other_vert(v).co for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: new[v] = v.co * 0.5 + (nb[0] + nb[1]) * 0.25
        for v, c in new.items(): v.co = c
    edge = {v for e in bm.edges if e.is_boundary for v in e.verts} | {v for v in bm.verts for axis, at in cuts if abs(v.co.dot(plane(axis)) - at) < 1e-4}
    for _ in range(soft): bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if v not in edge], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    if fine: bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=fine, use_grid_fill=True, smooth=0.3)
    bm.normal_update()
    ns = {v: v.normal.copy() for v in bm.verts}
    for _ in range(4): ns = {v: (n + sum((ns[e.other_vert(v)] for e in v.link_edges), Vector())).normalized() for v, n in ns.items()}  # even push: no horns at the edges
    for v, n in ns.items(): v.co += n * (puff(v.co) if callable(puff) else puff)
    if shape:
        for v in bm.verts: v.co = shape(v.co.copy())
    lay = bm.loops.layers.uv.get("cloth") or bm.loops.layers.uv.new("cloth")  # round the body and up, in metres: for checks and stripes
    for f in bm.faces:
        c = f.calc_center_median(); a0 = math.atan2(c.x, -c.y)
        for l in f.loops:
            a = math.atan2(l.vert.co.x, -l.vert.co.y); a += 2 * math.pi * round((a0 - a) / (2 * math.pi)); l[lay].uv = (a * 0.17, l.vert.co.z)
    o.data.materials.clear()
    for m in materials: o.data.materials.append(m)
    bm.to_mesh(o.data); bm.free(); return o
def rigid(o, bone):
    """Gear that follows one bone."""
    g = o.vertex_groups.new(name="mixamorig:" + bone); g.add(range(len(o.data.vertices)), 1.0, "REPLACE")
    o.parent = rig; m = o.modifiers.new("Armature", "ARMATURE"); m.object = rig
def gear(name, bone, build, materials):
    old = bpy.data.objects.get(f"{NAME}_{name}")
    if old: bpy.data.objects.remove(old)
    me = bpy.data.meshes.new(f"{NAME}_{name}"); bm = bmesh.new(); build(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for m in materials: me.materials.append(m)
    o = bpy.data.objects.new(f"{NAME}_{name}", me); col.objects.link(o); rigid(o, bone); return o
def box(bm, at, size, bevel=0.02, m=0):
    r = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    vs = r["verts"]; es = {e for v in vs for e in v.link_edges}; fs = {f for v in vs for f in v.link_faces}
    for f in fs: f.material_index = m
    if bevel: bmesh.ops.bevel(bm, geom=list(es), offset=bevel, segments=2, affect="EDGES", material=m)


def cloth(name, rgb, weave=900, fold=1.0, fade=0.35, rough=0.88):
    """Fabric: sun-faded patches, dirt towards the edges, long folds and a fine weave."""
    m = mat(name, rgb, rough); nt = m.node_tree; N, L = nt.nodes, nt.links
    for n in [n for n in N if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]: N.remove(n)
    b = N["Principled BSDF"]; b.inputs["Specular IOR Level"].default_value = 0.2
    co = N.new("ShaderNodeTexCoord"); squash = N.new("ShaderNodeMapping"); squash.inputs["Scale"].default_value = (1, 1, 2.2); squash.inputs["Rotation"].default_value = (0.3, 0.5, 0); L.new(co.outputs["Object"], squash.inputs[0])
    def noise(scale, detail, src, warp=0.0):
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Distortion"].default_value = warp; L.new(src, n.inputs["Vector"]); return n.outputs[0]
    big, fine = noise(5, 6, co.outputs["Object"]), noise(weave, 2, co.outputs["Object"])
    folds = noise(6, 2.5, squash.outputs[0], 0.35)
    ramp = N.new("ShaderNodeValToRGB"); L.new(big, ramp.inputs[0]); e = ramp.color_ramp.elements
    e[0].position, e[1].position = 0.32, 0.72; e[0].color = (*[c * (1 - fade) for c in rgb], 1); e[1].color = (*[c + (0.5 - c) * fade * 0.35 for c in rgb], 1)
    L.new(ramp.outputs[0], b.inputs["Base Color"])
    b1, b2 = N.new("ShaderNodeBump"), N.new("ShaderNodeBump")
    b1.inputs["Distance"].default_value = 0.035 * fold; b1.inputs["Strength"].default_value = 0.55; L.new(folds, b1.inputs["Height"])
    b2.inputs["Distance"].default_value = 0.0012; b2.inputs["Strength"].default_value = 0.6; L.new(fine, b2.inputs["Height"]); L.new(b1.outputs[0], b2.inputs["Normal"]); L.new(b2.outputs[0], b.inputs["Normal"]); return m
PACK = "/Users/guess/Desktop/mine/breachline/assets-src/downloads/makehuman-system/data/"  # MakeHuman system assets, CC0
def human(m, tint, photo, hairs=(0.014, 0.011, 0.010)):
    """Skin in layers, bottom to top: photo, brown tint, blotches, zones painted on the mesh (see `zones`), marks, beard shadow, single hairs."""
    nt = m.node_tree; N, L = nt.nodes, nt.links; b = N["Principled BSDF"]
    for n in [n for n in N if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]: N.remove(n)
    def put(sock, v):
        if hasattr(v, "links"): L.new(v, sock)
        else: sock.default_value = v
    def mix(kind, f, a, c):
        n = N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = kind
        for i, v in ((0, f), (6, a), (7, c)): put(n.inputs[i], v)
        return n.outputs[2]
    def math_(op, a, c, clamp=False):
        n = N.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp; put(n.inputs[0], a); put(n.inputs[1], c); return n.outputs[0]
    def ramp(v, lo, hi, a=0.0, c=1.0):
        n = N.new("ShaderNodeMapRange"); n.interpolation_type = "SMOOTHSTEP"
        for i, x in enumerate((v, lo, hi, a, c)): put(n.inputs[i], x)
        return n.outputs[0]
    def noise(scale, detail, src=None):
        n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; L.new(src or co.outputs["Object"], n.inputs["Vector"]); return n.outputs[0]
    def cells(scale, src=None):
        n = N.new("ShaderNodeTexVoronoi"); n.inputs["Scale"].default_value = scale; L.new(src or co.outputs["Object"], n.inputs["Vector"]); return n
    co = N.new("ShaderNodeTexCoord"); img = N.new("ShaderNodeTexImage"); img.image = bpy.data.images.load(PACK + "skins/" + photo, check_existing=True)
    z = N.new("ShaderNodeAttribute"); z.attribute_name = "zones"; sep = N.new("ShaderNodeSeparateColor"); L.new(z.outputs["Color"], sep.inputs[0]); dark, oily, red = sep.outputs
    y = N.new("ShaderNodeAttribute"); y.attribute_name = "hairy"; sep2 = N.new("ShaderNodeSeparateColor"); L.new(y.outputs["Color"], sep2.inputs[0]); beard, scalp, lips = sep2.outputs
    c = mix("MULTIPLY", 1.0, img.outputs[0], (*tint, 1))
    c = mix("MULTIPLY", ramp(noise(16, 5), 0.35, 0.75, 0, 0.55), c, (0.70, 0.62, 0.58, 1))       # broad blotches
    c = mix("MULTIPLY", ramp(noise(110, 4), 0.45, 0.75, 0, 0.35), c, (0.72, 0.60, 0.55, 1))      # fine mottling
    c = mix("MULTIPLY", math_("MULTIPLY", red, 0.55), c, (1.0, 0.66, 0.60, 1))
    c = mix("MULTIPLY", math_("MULTIPLY", dark, 0.8), c, (0.50, 0.42, 0.44, 1))                   # under the eyes, lids, round the mouth
    c = mix("MULTIPLY", math_("MULTIPLY", lips, 0.75), c, (0.66, 0.60, 0.66, 1))
    spots = cells(75); sel = N.new("ShaderNodeSeparateColor"); L.new(spots.outputs["Color"], sel.inputs[0])
    mark = math_("MULTIPLY", ramp(spots.outputs["Distance"], 0.07, 0.16, 1, 0), ramp(sel.outputs[0], 0.90, 0.905)); c = mix("MULTIPLY", math_("MULTIPLY", mark, 0.6), c, (0.36, 0.25, 0.22, 1))  # old spots
    pore = cells(1150); pit = ramp(pore.outputs["Distance"], 0.0, 0.38, 1, 0); c = mix("MULTIPLY", math_("MULTIPLY", pit, math_("ADD", 0.10, math_("MULTIPLY", oily, 0.28))), c, (0.45, 0.34, 0.30, 1))
    # hairs: short strokes, denser where the paint says so
    squash = N.new("ShaderNodeMapping"); squash.inputs["Scale"].default_value = (1, 1, 0.42); squash.inputs["Rotation"].default_value = (0.35, 0.25, 0); L.new(co.outputs["Object"], squash.inputs[0])
    st = cells(2000, squash.outputs[0]); rs = N.new("ShaderNodeSeparateColor"); L.new(st.outputs["Color"], rs.inputs[0])
    hair = lambda amount, size: math_("MULTIPLY", ramp(st.outputs["Distance"], size * 0.6, size, 1, 0), ramp(math_("SUBTRACT", math_("MULTIPLY", amount, 1.15), rs.outputs[0]), 0.0, 0.06))
    patch = math_("MULTIPLY", beard, ramp(noise(60, 3), 0.25, 0.6, 0.55, 1.0))
    c = mix("MULTIPLY", math_("MULTIPLY", patch, 0.55), c, (0.50, 0.47, 0.50, 1)); strokes = hair(math_("MULTIPLY", patch, 1.35), 0.31); c = mix("MIX", math_("MULTIPLY", strokes, 0.72), c, (*hairs, 1))
    c = mix("MIX", math_("MULTIPLY", scalp, 0.80), c, (*[h * 0.8 + 0.02 for h in hairs], 1)); buzz = hair(scalp, 0.55); c = mix("MIX", math_("MULTIPLY", buzz, 0.85), c, (*[h * 0.7 for h in hairs], 1))
    L.new(c, b.inputs["Base Color"])
    r = math_("ADD", ramp(oily, 0, 1, 0.60, 0.43), math_("MULTIPLY", math_("SUBTRACT", noise(45, 4), 0.5), 0.22)); r = math_("ADD", r, math_("MULTIPLY", math_("MAXIMUM", patch, scalp), 0.22)); r = math_("SUBTRACT", r, math_("MULTIPLY", lips, 0.10), True)
    L.new(r, b.inputs["Roughness"])
    h = math_("SUBTRACT", math_("MULTIPLY", noise(420, 3), 0.45), math_("MULTIPLY", pit, math_("ADD", 0.25, math_("MULTIPLY", oily, 0.5)))); h = math_("ADD", h, math_("MULTIPLY", math_("MAXIMUM", strokes, buzz), 0.7))
    bump = N.new("ShaderNodeBump"); bump.inputs["Distance"].default_value = 0.00035; bump.inputs["Strength"].default_value = 0.55; L.new(h, bump.inputs["Height"]); L.new(bump.outputs[0], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = 0.42; b.inputs["Subsurface Weight"].default_value = 0.12; b.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.18); b.inputs["Subsurface Scale"].default_value = 0.004


def pattern(m, kind, a, b, size):
    """Woven colours over a cloth material: "check" (lungi, gamcha) or "stripe"."""
    nt = m.node_tree; N, L = nt.nodes, nt.links; bs = N["Principled BSDF"]; old = bs.inputs["Base Color"].links[0].from_socket
    u = N.new("ShaderNodeUVMap"); u.uv_map = "cloth"; s = N.new("ShaderNodeSeparateXYZ"); L.new(u.outputs[0], s.inputs[0])
    def band(sock, width):
        x = N.new("ShaderNodeMath"); x.operation = "DIVIDE"; x.inputs[1].default_value = size; L.new(sock, x.inputs[0])
        f = N.new("ShaderNodeMath"); f.operation = "FRACT"; L.new(x.outputs[0], f.inputs[0]); t = N.new("ShaderNodeMath"); t.operation = "LESS_THAN"; t.inputs[1].default_value = width; L.new(f.outputs[0], t.inputs[0]); return t.outputs[0]
    f = band(s.outputs[0], 0.42)
    if kind == "check": q = N.new("ShaderNodeMath"); q.operation = "ADD"; L.new(f, q.inputs[0]); L.new(band(s.outputs[1], 0.42), q.inputs[1]); h = N.new("ShaderNodeMath"); h.operation = "MULTIPLY"; h.inputs[1].default_value = 0.5; L.new(q.outputs[0], h.inputs[0]); f = h.outputs[0]
    mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; L.new(f, mx.inputs[0]); mx.inputs[6].default_value, mx.inputs[7].default_value = (*a, 1), (*b, 1)
    g = N.new("ShaderNodeMix"); g.data_type = "RGBA"; g.blend_type = "MIX"; g.inputs[0].default_value = 0.25; L.new(mx.outputs[2], g.inputs[6]); L.new(old, g.inputs[7]); L.new(g.outputs[2], bs.inputs["Base Color"]); return m

def cover(o, under, gap=0.006, reach=0.05):
    """Keep `o` outside the meshes in `under`, so nothing pokes through."""
    b = bmesh.new()
    for u in under: b.from_mesh(u.data)
    b.normal_update(); t = BVHTree.FromBMesh(b)
    for _ in range(2):
        for v in o.data.vertices:
            p, n, _i, dist = t.find_nearest(v.co, reach)
            if p and (v.co - p).dot(n) < gap and (dist < 0.004 or abs((v.co - p).normalized().dot(n)) > 0.6): v.co = p + n * gap
    o.data.update(); return o
def surface(*objs):
    """What gear lies on: a ray target made of these meshes."""
    global tree; bm = bmesh.new()
    for o in objs: bm.from_mesh(o.data)
    tree = BVHTree.FromBMesh(bm); return tree
def on(origin, way, off=0.004, far=0.6):
    way = Vector(way).normalized(); h = tree.ray_cast(Vector(origin) + way * far, -way); return (h[0] + way * off, way) if h[0] else (None, None)
def follow(o, src=None):
    """Bend with the nearest points of a skinned mesh."""
    src = src or body; kd = KDTree(len(src.data.vertices))
    names = [g.name for g in src.vertex_groups]; real = names.index("body") if src == body else -1
    for v in src.data.vertices:
        if real < 0 or any(g.group == real for g in v.groups): kd.insert(v.co, v.index)  # the real skin, not MakeHuman's helper shapes
    kd.balance(); o.vertex_groups.clear()
    for v in o.data.vertices:
        for g in src.data.vertices[kd.find(v.co)[1]].groups:
            n = names[g.group]
            if n.startswith("mixamorig") and g.weight > 0.01: (o.vertex_groups.get(n) or o.vertex_groups.new(name=n)).add([v.index], g.weight, "REPLACE")
    return o
def strip(bm, pts, half, m=0, thick=0.004, side=None, wave=0.0, border=None, ease=3):
    """A band of cloth or strap along points [(where, which way it faces)]. `side` fixes its width direction."""
    rows, lay = [], bm.loops.layers.uv.get("cloth") or bm.loops.layers.uv.new("cloth"); pts = [p for p in pts if p[0]]; cols = 1 if half < 0.03 else 8; run = 0.0
    if not side:  # turn gently: no kinks
        for _ in range(ease): pts = [(p if i in (0, len(pts) - 1) else (pts[i - 1][0] + p * 2 + pts[i + 1][0]) / 4, (pts[max(i - 1, 0)][1] + n * 2 + pts[min(i + 1, len(pts) - 1)][1]).normalized()) for i, (p, n) in enumerate(pts)]
    for i, (p, n) in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)][0] - pts[max(i - 1, 0)][0]).normalized(); s = Vector(side) if side else t.cross(n).normalized(); run += (p - pts[i - 1][0]).length if i else 0
        top = [(p + s * half * (2 * j / cols - 1) + n * (thick + wave * math.sin(j * 2.1 + run * 9))) for j in range(cols + 1)]
        rows.append(([bm.verts.new(q) for q in top], [bm.verts.new(q - n * thick) for q in top], run))
    for (a, a2, u), (b, b2, w) in zip(rows, rows[1:]):
        for j in range(cols):
            for q, flip in (((a[j], a[j + 1], b[j + 1], b[j]), 0), ((a2[j], b2[j], b2[j + 1], a2[j + 1]), 1)):
                f = bm.faces.new(q); f.smooth = True; f.material_index = border if border is not None and (j in (0, cols - 1)) else m
                for l in f.loops: k = (a if l.vert in a else b if l.vert in b else a2 if l.vert in a2 else b2); l[lay].uv = (half * (2 * k.index(l.vert) / cols - 1), u if k in (a, a2) else w)
        for j in (0, cols): bm.faces.new((a[j], b[j], b2[j], a2[j])).material_index = border if border is not None else m
    for a, a2, _ in (rows[0], rows[-1]):
        for j in range(cols): bm.faces.new((a[j], a2[j], a2[j + 1], a[j + 1])).material_index = border if border is not None else m
def loop(c, rx, ry, n=20, normal="z", a0=0, a1=360):
    """Points round an ellipse, facing out."""
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n); x, y = math.cos(a), math.sin(a)
        v = Vector((x * rx, y * ry, 0)) if normal == "z" else Vector((x * rx, 0, y * ry)) if normal == "y" else Vector((0, x * rx, y * ry)); out.append((Vector(c) + v, v.normalized()))
    return out
def cyl(bm, at, r1, r2, h, m=0, axis="Z", n=16):
    rot = {"Z": Matrix.Identity(4), "X": Matrix.Rotation(math.radians(90), 4, "Y"), "Y": Matrix.Rotation(math.radians(90), 4, "X")}[axis]
    r = bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r1, radius2=r2, depth=h, matrix=Matrix.Translation(at) @ rot)
    for f in {f for v in r["verts"] for f in v.link_faces}: f.material_index = m; f.smooth = len(f.verts) == 4
step = lambda x, a, b: max(0.0, min(1.0, (x - a) / (b - a)))
def fitted(name, path, image, tint=None, bone="Head", hsv=None):
    """A ready-made part from the pack, fitted to this body. tint: flat dark colour, keep only the picture's outline."""
    old = bpy.data.objects.get(f"{NAME}_{name}")
    if old: bpy.data.objects.remove(old)
    o = HumanService.add_mhclo_asset(PACK + path, body, asset_type=path.split("/")[0], subdiv_levels=0, set_up_rigging=False, import_subrig=False, import_weights=False)
    o.name = f"{NAME}_{name}"; o.parent = None; o.matrix_world = Matrix.Identity(4)
    for m in list(o.modifiers): o.modifiers.remove(m)
    o.vertex_groups.clear()
    for c in list(o.users_collection): c.objects.unlink(o)
    col.objects.link(o); m = mat(name, tint or (0.5, 0.5, 0.5), 0.6); nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    for n in [n for n in nt.nodes if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL")]: nt.nodes.remove(n)
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(PACK + image, check_existing=True); src = t.outputs[0]
    if hsv: h = nt.nodes.new("ShaderNodeHueSaturation"); h.inputs["Hue"].default_value, h.inputs["Saturation"].default_value, h.inputs["Value"].default_value = hsv; nt.links.new(src, h.inputs["Color"]); src = h.outputs[0]
    if name == "hair": b.inputs["Roughness"].default_value = 0.72; b.inputs["Specular IOR Level"].default_value = 0.2
    if not tint: nt.links.new(src, b.inputs["Base Color"])
    nt.links.new(t.outputs[1], b.inputs["Alpha"]); o.data.materials.clear(); o.data.materials.append(m)
    if bone: rigid(o, bone)
    else: o.parent = rig; follow(o); q = o.modifiers.new("Armature", "ARMATURE"); q.object = rig
    return o
def head(show, photo, tint, brow="012", lift=0.0, beard=0.0, scalp=0.0, hairs=(0.014, 0.011, 0.010), redlips=0.0, keep=0.55, browtint=(0.02, 0.015, 0.012)):
    """Skin (only where `show` says it can be seen), its painted zones, eyes, brows and lashes."""
    global sk, skt, el, er, ez, mo, face
    skin = mat("skin", (0.3, 0.17, 0.1)); human(skin, tint, photo, hairs)
    sk = piece("skin", "body", show, [skin], lambda c: 0, 0)
    only(sk); d = sk.modifiers.new("Lighter", "DECIMATE"); d.ratio = keep; bpy.ops.object.modifier_move_to_index(modifier="Lighter", index=0); bpy.ops.object.modifier_apply(modifier="Lighter")
    mean = lambda v: sum(v, Vector()) / len(v)
    el, er = mean(points("helper-l-eye")), mean(points("helper-r-eye")); ez = (el.z + er.z) / 2; eyx = (el.x - er.x) / 2
    face = [v.co for v in sk.data.vertices if v.co.z > neck + 0.02 and abs(v.co.x) < 0.12]
    mz = (min(p.z for p in points("helper-upper-teeth")) + max(p.z for p in points("helper-lower-teeth"))) / 2
    mo = Vector((0, min(p.y for p in face if abs(p.z - mz) < 0.014 and abs(p.x) < 0.025), mz)); print(" eye to mouth", round(ez - mz, 3))
    zones, hairy = sk.data.color_attributes.new("zones", "FLOAT_COLOR", "POINT"), sk.data.color_attributes.new("hairy", "FLOAT_COLOR", "POINT")
    spot = lambda c, x, z, sx, sz: math.exp(-(((abs(c.x) - x) / sx) ** 2 + ((c.z - z) / sz) ** 2)); ey = (el.y + er.y) / 2
    for i, v in enumerate(sk.data.vertices):
        c = v.co
        if abs(c.x) > 0.12 or c.z < neck - 0.06:
            zones.data[i].color = (0, 0.1, step(abs(c.x), wrist - 0.01, wrist + 0.07) * 0.5, 1); hairy.data[i].color = (0, 0, 0, 1); continue
        front = step(ey + 0.075 - c.y, 0, 0.03)
        li = (1 - step(((c.x / 0.026) ** 2 + ((c.z - mo.z) / 0.0105) ** 2) ** 0.5, 0.75, 1.15)) * front if c.y < mo.y + 0.018 else 0
        low = step(mo.z + 0.025 - c.z + 0.10 * abs(c.x), -0.004, 0.014); side_ = step(ez - 0.012 - c.z, 0, 0.04) * step(abs(c.x), 0.050, 0.068)
        bd = max(low, side_) * (1 - li) * step(c.z, neck + 0.012, neck + 0.05) * step(ey + 0.14 - c.y, 0, 0.035)
        dy = c.y - ey; line = ez + 0.058 if dy < 0.045 else ez + 0.058 - (dy - 0.045) / 0.05 * 0.070 if dy < 0.095 else ez - 0.012 - step(dy, 0.12, 0.15) * 0.040
        sc = step(c.z, line - 0.012, line + 0.016) * (0 if abs(c.x) > 0.081 and dy > 0.09 and abs(c.z - ez + 0.01) < 0.045 else 1)
        dk = min(1, spot(c, eyx, ez - 0.016, 0.017, 0.007) + 0.6 * spot(c, eyx, ez + 0.006, 0.021, 0.011) + 0.45 * spot(c, 0.024, mo.z, 0.013, 0.013) + 0.35 * spot(c, 0, ez + 0.075, 0.07, 0.022)) * front
        oi = min(1, spot(c, 0, ez + 0.045, 0.035, 0.022) + spot(c, 0, ez - 0.025, 0.013, 0.030) + 0.6 * spot(c, 0.040, ez - 0.026, 0.016, 0.012) + 0.5 * spot(c, 0, mo.z - 0.030, 0.014, 0.010)) * front
        rd = min(1, 0.8 * spot(c, 0, ez - 0.042, 0.018, 0.012) * front + 0.5 * spot(c, 0.045, ez - 0.036, 0.018, 0.014) * front + 0.8 * step(abs(c.x), 0.078, 0.088) + redlips * li)
        zones.data[i].color = (dk, oi, rd, 1); hairy.data[i].color = (bd * beard * (1 - sc * (scalp > 0)), sc * scalp, li * (1 - redlips), 1)
    b = bmesh.new(); b.from_mesh(sk.data); skt = BVHTree.FromBMesh(b)
    br = fitted("brows", f"eyebrows/eyebrow{brow}/eyebrow{brow}.mhclo", f"eyebrows/eyebrow{brow}/eyebrow{brow}.png", browtint)
    for v in br.data.vertices:
        if v.co.x > 0.008: v.co.z += lift * min(1, (v.co.x - 0.008) / 0.02)
    fitted("lashes", "eyelashes/eyelashes01/eyelashes01.mhclo", "eyelashes/eyelashes01/eyelashes01.png", (0.01, 0.008, 0.007))
    fitted("eyes", "eyes/high-poly/high-poly.mhclo", "eyes/materials/brown_eye.png", hsv=(0.52, 0.65, 0.42)); bpy.data.materials[NAME + "_eyes"].node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.08
def whiskers(name, count, where, length, colors, seed=1, droop=0.8, spread=0.5):
    """Real strands. where(x, z) gives the density 0..1 on the face seen from the front; length(x, z) metres."""
    def build(bm):
        rnd = random.Random(seed); made = 0
        for _ in range(count * 12):
            if made >= count: break
            a = rnd.uniform(-1.35, 1.35); z = rnd.uniform(neck + 0.0, ez + 0.01); way = Vector((math.sin(a), -math.cos(a), 0)); h = skt.ray_cast(Vector((0, el.y + 0.09, z)) + way * 0.2, -way)
            if not h[0] or rnd.random() > where(h[0].x, h[0].z): continue
            p, n = h[0], h[1]; l = length(p.x, p.z) * rnd.uniform(0.6, 1.1); g = (n * spread + Vector((rnd.uniform(-0.25, 0.25) + (0.7 if p.x > 0 else -0.7) * min(1, abs(p.x) / 0.03) * (0.5 if p.z > mo.z else 0.1), 0, -droop))).normalized()
            w = g.cross(n).normalized() * rnd.uniform(0.0004, 0.0008); mid = p + g * l * 0.55 + n * l * 0.1; tip = p + g * l + Vector((0, 0, -l * 0.15)); k = rnd.randrange(len(colors))
            v = [bm.verts.new(q) for q in (p - w, p + w, mid + w * 0.8, mid - w * 0.8, tip)]
            for f in ((v[0], v[1], v[2], v[3]), (v[3], v[2], v[4])): bm.faces.new(f).material_index = k
            made += 1
    return gear(name, "Head", build, colors)
def collar(name, m, open_=11, rise=0.031):
    nk = [p for p in points("body") if abs(p.z - neck - 0.012) < 0.012 and abs(p.x) < 0.1]; ey = J["Neck"][0].y
    y0, y1, nx = min(p.y for p in nk if p.y > ey - 0.095), max(p.y for p in nk), max(abs(p.x) for p in nk)
    def build(bm):
        c, n, rows = Vector((0, (y0 + y1) / 2, neck)), 32, []
        for out, z in ((0.012, -0.022), (0.006, rise - 0.005), (0.010, rise), (0.026, -0.004), (0.022, -0.007)):
            ring = []
            for i in range(n + 1):
                a = math.radians(-90 + open_ + (360 - 2 * open_) * i / n); front = max(0, -math.sin(a)) ** 3
                ring.append(bm.verts.new(c + Vector((math.cos(a) * (nx + out), math.sin(a) * ((y1 - y0) / 2 + out), z + 0.012 * math.sin(a) - front * (0.03 if out > 0.02 else 0.016)))))
            rows.append(ring)
        for p, q in zip(rows, rows[1:]):
            for i in range(n): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i])).smooth = True
    return gear(name, "Spine2", build, [m]), (y0 + y1) / 2, (y1 - y0) / 2, nx
def sandals(m_sole, m_strap):
    for s, side in ((1, "Left"), (-1, "Right")):
        ft = [p for p in points("body") if p.x * s > 0 and p.z < 0.05]; y0, y1 = min(p.y for p in ft), max(p.y for p in ft)
        def build(bm):
            n, ring = 14, []
            for i in range(n + 1):
                y = y0 - 0.006 + (y1 - y0 + 0.012) * i / n; near = [p.x for p in ft if abs(p.y - y) < 0.016] or [sum(p.x for p in ft) / len(ft)]; mid, w = (min(near) + max(near)) / 2, max(0.012, (max(near) - min(near)) / 2 + 0.004) * (0.75 if i in (0, n) else 1)
                ring.append([bm.verts.new(Vector((mid + w * a, y, z))) for a, z in ((-1, -0.014), (1, -0.014), (1, 0.004), (-1, 0.004))])
            for a, b in zip(ring, ring[1:]):
                for j in range(4): bm.faces.new((a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]))
            bm.faces.new(ring[0]); bm.faces.new(ring[-1][::-1]); cx = sum(p.x for p in ft) / len(ft)
            for y, tilt in ((y0 + 0.075, 0.02), (y0 + 0.105, -0.02)):
                pts = []
                for i in range(13):
                    a = math.radians(-5 + 190 * i / 12); way = Vector((math.cos(a), 0, math.sin(a))); h = skt.ray_cast(Vector((cx, y + tilt * math.cos(a) * s, 0.012)) + way * 0.075, -way)
                    if h[0]: pts.append((h[0] + way * 0.001, way))
                if len(pts) > 3: strip(bm, pts, 0.011, 1, 0.003, side=(0, 1, 0))
        gear("sandal_" + side, side + "Foot", build, [m_sole, m_strap])
def relax(r):
    """Arms down, for looking at. The rest pose is not changed."""
    bpy.context.view_layer.update()
    for side, s in (("Left", 1), ("Right", -1)):
        for bone, angle in (("Shoulder", 10), ("Arm", 56)):  # the shoulder drops too, or the cloth on top stands up
            pb = r.pose.bones[f"mixamorig:{side}{bone}"]; bpy.context.view_layer.update(); at = pb.matrix.translation.copy()
            pb.matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(angle * s), 4, "Y") @ Matrix.Translation(-at) @ pb.matrix
    bpy.context.view_layer.update()
def park(x):
    body.hide_set(True); body.hide_render = True; relax(rig); rig.location.x = x; rig.hide_set(True); deps = bpy.context.evaluated_depsgraph_get()
    print(NAME, "triangles", sum(sum(len(p.vertices) - 2 for p in o.evaluated_get(deps).data.polygons) for o in col.objects if o.type == "MESH" and o != body)); draw()

def tied(value, rgb):
    """Hair combed back into a bun: the ponytail's cap without its tail."""
    hair = fitted("hair", "hair/ponytail01/ponytail01.mhclo", "hair/ponytail01/ponytail01_diffuse.png", hsv=(0.5, 0.35, value)); bm = bmesh.new(); bm.from_mesh(hair.data); drop, seen = [], set()
    for v in bm.verts:
        if v in seen: continue
        todo, isl = [v], []
        while todo:
            x = todo.pop()
            if x in seen: continue
            seen.add(x); isl.append(x); todo += [e.other_vert(x) for e in x.link_edges]
        if min(x.co.z for x in isl) < ez - 0.13: drop += isl
    bmesh.ops.delete(bm, geom=drop, context="VERTS"); bm.to_mesh(hair.data); bm.free(); bun((0, max(p.y for p in face) + 0.030, ez + 0.005), 0.043, mat("bunhair", rgb, 0.65))
def bun(at, size, m):
    """Hair wound into a knot at the back of the head."""
    def build(bm):
        q = bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=1)
        for v in q["verts"]:
            c = v.co.copy(); a = math.atan2(c.z, c.x); r = math.hypot(c.x, c.z); k = 1 + 0.07 * math.sin(3 * a + 9 * r)
            v.co = Vector(at) + Vector((c.x * size * k, c.y * size * 0.72 * (1 - 0.18 * (r < 0.25)), c.z * size * k))
        for f in bm.faces: f.smooth = True
    return gear("bun", "Head", build, [m])
def saree(cloth_, edge, blouse, low=0.03, puff=0.024, tail=0.32):
    """Pleated skirt, and the end drawn from the right hip over the left shoulder, hanging down the back."""
    border = 0.075
    def fall(v):
        a = math.atan2(v.x, -v.y); down = step(waist - v.z, 0, 0.6); front = max(0, 1 - abs(a - 0.25) / 0.55)
        r = 1 + 0.02 * down + down * (0.012 * math.sin(a * 11) + 0.055 * front * math.sin(a * 34)); v.x *= r; v.y *= r
        if v.z < 0.16: v.z = low + (v.z - 0.10) * (0.16 - low) / 0.06 if v.z > 0.10 else low
        return v
    z0 = min(p.z for p in points("helper-skirt")); cutz = max(z0 + 0.002, 0.10)
    sk_ = piece("skirt", "helper-skirt", lambda c: cutz < c.z < waist + 0.045, [cloth_, edge], lambda c: 1 if c.z < 0.10 + border * 0.46 + 0.01 else 0, 0.012, [("z", cutz), ("z", waist + 0.045), ("z", 0.10 + border * 0.46 + 0.01)], 2, fine=2, shape=fall)
    arm = J["LeftArm"][0].z; n = Vector((-(neck - arm + 0.12) / 0.225, 0, 1)).normalized(); d = n.dot(Vector((0.065, 0, neck))); b = 0.038; out = 0.165
    keep = lambda c: c.dot(n) < d and c.z > waist - 0.01 and abs(c.x) < (out if c.z > arm - 0.12 else 0.3)
    dr = piece("drape", "helper-tights", keep, [cloth_, edge], lambda c: 1 if c.dot(n) > d - b else 0, lambda c: puff + 0.004 * math.sin((c.dot(n)) * 150), [(tuple(n), d), (tuple(n), d - b), ("z", waist - 0.01), ("x", out)], 9, fine=1)
    cover(dr, [blouse], 0.010); cover(sk_, [blouse], 0.006); s = dr.modifiers.new("Thick", "SOLIDIFY"); s.thickness = 0.003; surface(dr, blouse)
    def hang(bm):
        pts = []
        for i in range(16): a = math.radians(-4 + 82 * i / 15); pts.append(on((0.125, 0.0, chest + 0.06), (0, math.sin(a), math.cos(a)), 0.007))
        e = [p for p in pts if p[0]][-1][0]; pts += [(e + Vector((0, 0.012 + 0.0015 * k, -0.035 * k)), Vector((0, 1, 0))) for k in range(1, int((e.z - tail) / 0.035))]
        strip(bm, pts, 0.060, 0, 0.004, side=(1, 0, 0), wave=0.004, border=1)
    t = gear("tail", "Spine2", hang, [cloth_, edge]); cover(t, [dr, sk_], 0.005); follow(t, blouse); return sk_, dr
