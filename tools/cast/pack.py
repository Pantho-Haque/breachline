# Make one character ready for the game: the high-poly body (cloth folds, smooth skin) as a light mesh with its detail in pictures.
#   Blender -b blender-final/source/mama.blend -P tools/cast/pack.py -- mama      → assets-src/cast/mama/game.glb
# Two meshes on one skeleton: "<name>" (about 23,000 triangles) near the eye and "<name>_far" (about 7,000) further off and on
# weak phones; both use the same three pictures. Works on a copy in memory. tools/cast/pack.sh runs all six.
import bmesh, bpy, math, os, sys, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
n, SIZE, BUDGET, FAR, t0 = sys.argv[-1], 2048, 22000, 7000, time.time()
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")); out = f"{ROOT}/assets-src/cast/{n}"; os.makedirs(out, exist_ok=True)
sc, vl, rig = bpy.context.scene, bpy.context.view_layer, bpy.data.objects[n + "_rig"]
part = lambda o: o.name[len(n) + 1:]
highs = [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith(n + "_") and o.name not in ("news_papers", "helper_cash")]  # the hands hold guns in a match
for o in [o for o in bpy.data.objects if o not in highs and o != rig]: bpy.data.objects.remove(o)
rig.hide_set(False); rig.location = (0, 0, 0)
for b in rig.pose.bones:
    b.matrix_basis.identity()
    for c in b.constraints: c.mute = True

def only(*sel):
    vl.update()
    for o in vl.objects:
        if o: o.select_set(o in sel)
    vl.objects.active = sel[0]
tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)

# Fingertips: the game bends the fingers by them, and Blender's import dropped those end bones.
only(rig); bpy.ops.object.mode_set(mode="EDIT")
for b in [b for b in rig.data.edit_bones if "Hand" in b.name and b.name.endswith("3")]:
    e = rig.data.edit_bones.new(b.name[:-1] + "4"); e.head = b.tail; e.tail = b.tail + (b.tail - b.head) * 0.5; e.roll = b.roll; e.parent = b; e.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")

# The light copy of every part: its own shape without the cloth's inner side (the material shows both), then fewer triangles,
# most where the eye goes: face and hands, then by how much of the body a part covers.
ON = ("lapels", "front", "placket", "straps", "badge", "press", "belt")  # flaps lying on a garment keep their full shape: they crumple at once
KEEP = {"skin": 0.5, "eyes": 0.3, "beard": 0.4, "moustache": 1, **dict.fromkeys(ON, 1), "shoe_Left": 1, "shoe_Right": 1, "hair": 0.75, "lashes": 1, "brows": 1}  # share of the part's own triangles
objs, raw = [], 0; dg = bpy.context.evaluated_depsgraph_get()
for h in highs:
    h.hide_render = False; h.hide_set(False); raw += sum(len(p.vertices) - 2 for p in h.evaluated_get(dg).data.polygons)
    o = h.copy(); o.data = h.data.copy(); o.name = "low_" + part(h); o.animation_data_clear()
    for c in h.users_collection: c.objects.link(o)
    for g in [g for g in o.vertex_groups if g.name not in rig.data.bones]: o.vertex_groups.remove(g)  # MakeHuman's own marks would take the place of bones
    o["part"] = part(h); o["of"] = h.name; objs.append(o); only(o)
    for m in list(o.modifiers):
        if m.type == "SUBSURF" and tris(o) < 8000 and part(h) not in ("eyes", *ON): m.levels = 1; bpy.ops.object.modifier_apply(modifier=m.name)  # rounded as it is seen; dense cloth is round enough
        elif m.type == "BEVEL": m.segments = 1; bpy.ops.object.modifier_apply(modifier=m.name)
        elif m.type != "ARMATURE": o.modifiers.remove(m)
# What another garment always covers goes: it costs triangles and comes through when the layers bend apart. Kept: 5 cm inside every edge
# (20 cm up a lungi or saree, whose hem lifts), and the forearms, seen up close in first person.
COVERS = ("polo", "jeans", "lungi", "vest", "blouse", "skirt", "blazer", "shirt", "trousers")
def shell(o):
    bm = bmesh.new(); bm.from_mesh(o.data); rim = [v.co.copy() for v in bm.verts if v.is_boundary]; kd = KDTree(len(rim)); low = min(v.co.z for v in bm.verts)
    for i, c in enumerate(rim): kd.insert(c, i)
    kd.balance(); t = BVHTree.FromBMesh(bm); bm.free(); return t, kd, low + (0.2 if o["part"] in ("lungi", "skirt") else 0)
over = {o: shell(o) for o in objs if o["part"] in COVERS}
tilts = [Vector((0, 0, 1))] + [Vector((math.sin(1) * math.cos(a), math.sin(1) * math.sin(a), math.cos(1))) for a in (0, 1.257, 2.513, 3.77, 5.027)]
def covered(c, no, shells):
    for t, kd, low in shells:
        q = no.to_track_quat("Z", "Y")
        for i, d in enumerate(tilts):
            r = q @ d; hit, nor, _, _ = t.ray_cast(c + no * 0.0003, r, 0.4 if i else 0.2)
            if hit is None or nor.dot(r) < 0 or hit.z < low or kd.find(hit)[2] < 0.05: break
        else: return True
    return False
for o in objs:
    shells = [s for x, s in over.items() if x is not o]; bare = {g.index for g in o.vertex_groups if "Hand" in g.name or "ForeArm" in g.name} if o["part"] == "skin" else set()
    bm = bmesh.new(); bm.from_mesh(o.data); wl = bm.verts.layers.deform.verify()
    gone = [f for f in bm.faces if covered(f.calc_center_median(), f.normal, shells) and not any(v[wl].get(g, 0) > 0.3 for v in f.verts for g in bare)]
    if gone and len(gone) < len(bm.faces): print("   covered", o["part"], len(gone), "of", len(bm.faces), flush=True); bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(o.data)
    bm.free()

# A garment has no cloth under a flap that lies on it (lapel, pocket, button strip): the light one would come through.
flaps = [BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]) for o in objs if o["part"] in (*ON, "collar", "drape", "gamcha", "towel")]
for o in over if flaps else ():
    bm = bmesh.new(); bm.from_mesh(o.data); gone = []
    for f in bm.faces:
        q = f.normal.to_track_quat("Z", "Y"); c = f.calc_center_median() - f.normal * 0.004
        if any(all(t.ray_cast(c + q @ Vector(d), f.normal, 0.02)[0] for d in ((0.007, 0, 0), (-0.007, 0, 0), (0, 0.007, 0), (0, -0.007, 0))) for t in flaps): gone.append(f)
    if gone: print("   under flaps", o["part"], len(gone), flush=True); bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(o.data)
    bm.free()

LONG = 0.08  # metres: no side of a triangle is longer, or the cloth breaks instead of bending
def lighter(o, n, long):
    """Fewer triangles, evenly spread enough to bend: flat cloth keeps some too, colour borders and hands keep theirs."""
    only(o); me = o.data; old = me.copy(); src = BVHTree.FromPolygons([v.co.copy() for v in me.vertices], [tuple(p.vertices) for p in me.polygons])
    seen, border = {}, set()
    for p in me.polygons:
        for e in p.edge_keys:
            if seen.setdefault(e, p.material_index) != p.material_index: border.update(e)
    k = max(n, 3 * len(border)) / max(1, tris(o))
    if k < 0.99:
        g = o.vertex_groups.new(name="less"); hand_ = {x.index for x in o.vertex_groups if "Hand" in x.name} if o.get("part") == "skin" else set()
        for v in me.vertices: g.add([v.index], 0 if v.index in border else 0.25 if any(x.group in hand_ and x.weight > 0.3 for x in v.groups) else 1 - EVEN, "REPLACE")
        m = o.modifiers.new("light", "DECIMATE"); m.ratio = k; m.vertex_group = "less"; m.vertex_group_factor = 1
        bpy.ops.object.modifier_move_to_index(modifier="light", index=0); bpy.ops.object.modifier_apply(modifier="light"); o.vertex_groups.remove(o.vertex_groups["less"])
    bm = bmesh.new(); bm.from_mesh(o.data)
    for _ in range(4):
        far_ = [e for e in bm.edges if e.calc_length() > long]
        if not far_: break
        bmesh.ops.subdivide_edges(bm, edges=far_, cuts=1)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.normal_update(); wl = bm.verts.layers.deform.verify()  # the collapse mixes up which bones hold a point: read them off the full part, from cloth facing the same way (not the other leg)
    for v in bm.verts:
        best = None; was = dict(v[wl].items())
        for at, no, f, d in sorted(src.find_nearest_range(v.co, 0.02) or [src.find_nearest(v.co)], key=lambda h: h[3])[:16]:
            vs = [old.vertices[i] for i in old.polygons[f].vertices]; near = [1 / ((x.co - at).length + 1e-5) for x in vs]; x_ = {}
            for x, q in zip(vs, near):
                for g in x.groups: x_[g.group] = x_.get(g.group, 0) + g.weight * q / sum(near)
            cost = d - 0.01 * no.dot(v.normal) + 0.01 * sum(abs(x_.get(g, 0) - was.get(g, 0)) for g in {*x_, *was})
            if best is None or cost < best: best, w = cost, x_
        v[wl].clear()
        for g, q in w.items(): v[wl][g] = q
    bm.to_mesh(o.data); bm.free(); bpy.data.meshes.remove(old)
EVEN = 1e-6
def four(o):
    """The game moves a point by four bones at most. The fifth's share comes off the other four, so neighbours that keep different bones still move together."""
    bm = bmesh.new(); bm.from_mesh(o.data); wl = bm.verts.layers.deform.verify()
    for v in bm.verts:
        w = sorted(v[wl].items(), key=lambda x: -x[1]); cut = w[4][1] if len(w) > 4 else 0; w = [(g, q - cut) for g, q in w[:4] if q > cut] or w[:1]; t = sum(q for _, q in w); v[wl].clear()
        for g, q in w: v[wl][g] = q / t
    bm.to_mesh(o.data); bm.free()
area = lambda o: sum(p.area for p in o.data.polygons); own = {o: tris(o) if o["part"] in ("skin", *ON) else tris(bpy.data.objects[o["of"]]) for o in objs}
want = {o: own[o] * KEEP[o["part"]] for o in objs if o["part"] in KEEP}; rest = [o for o in objs if o not in want]
left = BUDGET * 0.93 - sum(want.values()); small = {o: min(tris(o), max(140, min(own[o] * 0.5, 400 + area(o) * 6000))) for o in rest if area(o) < 0.12}; want.update(small); left -= sum(small.values()); big = [o for o in rest if o not in small]; tot = sum(area(o) for o in big)
for o in big: want[o] = min(tris(o), left * area(o) / tot)
for o in objs:
    only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode="OBJECT")
    lighter(o, want[o], LONG)
    print("  ", o["part"], own[o], "→", tris(o), flush=True)
part = lambda o: o["part"]
tufts = {m for o in objs if part(o) in ("beard", "moustache") for m in o.data.materials}

# One layout for the whole character: the face gets the most room, then the hands; hair and whiskers little.
OWN = ("skin", "eyes", "beard", "moustache", "hair", "lashes", "brows")  # these came with a layout of their own
for o in objs:
    uv, old = o.data.uv_layers, o.data.uv_layers.get("UVMap")
    if old: old.active_render = True
    uv.new(name="atlas"); uv.active = uv["atlas"]
    if old and part(o) in OWN:
        for i, d in enumerate(uv["atlas"].data): d.uv = uv["UVMap"].data[i].uv
    else:
        only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.3, island_margin=0.002); bpy.ops.object.mode_set(mode="OBJECT")
only(*objs); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode="OBJECT")
neck = (rig.matrix_world @ rig.pose.bones["mixamorig:Neck"].head).z
for o in objs:
    d, k = o.data.uv_layers["atlas"].data, {"eyes": 1.5, "hair": 0.7, "beard": 0.25, "moustache": 0.4, "lashes": 0.7}.get(part(o), 1)
    for p in o.data.polygons:
        co = [o.matrix_world @ o.data.vertices[i].co for i in p.vertices]
        s = k if part(o) != "skin" else 2.4 if all(c.z > neck and abs(c.x) < 0.16 for c in co) else 1.5
        if s != 1:
            for l in p.loop_indices: d[l].uv *= s
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.002, shape_method="CONVEX"); bpy.ops.object.mode_set(mode="OBJECT")

# The folds, seams and weave of the high-poly part as a normal picture, and its shade; each part only sees its own original.
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 1; sc.cycles.use_denoising = False
if sc.world is None: sc.world = bpy.data.worlds.new("w")
sc.world.light_settings.distance = 0.10
flat_ = bpy.data.materials.new("into"); flat_.use_nodes = True; hole = flat_.node_tree.nodes.new("ShaderNodeTexImage"); flat_.node_tree.nodes.active = hole
def grab(im): a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)
maps = {}
for kind, samples, size in (("NORMAL", 4, SIZE), ("AO", 32, SIZE // 2)):
    im = bpy.data.images.new("hi_" + kind, size, size, alpha=True, float_buffer=False); im.colorspace_settings.name = "Non-Color"; im.generated_color = (0.5, 0.5, 1, 0) if kind == "NORMAL" else (1, 1, 1, 0); hole.image = im; sc.cycles.samples = samples; first = True
    for o in objs: o.hide_render = True
    for o in objs:
        h = bpy.data.objects[o["of"]]; was = list(o.data.materials); o.hide_render = False
        for x in highs: x.hide_render = kind == "NORMAL" and x is not h
        for i in range(len(was)): o.material_slots[i].material = flat_
        only(h, o); vl.objects.active = o
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.006, max_ray_distance=0.02, margin=5 if size == SIZE else 3, use_clear=first); first = False; o.hide_render = True; print("   ", kind, part(o), round(time.time() - t0, 1), flush=True)
        for i, m in enumerate(was): o.material_slots[i].material = m
    if size != SIZE: im.scale(SIZE, SIZE)
    maps[kind] = grab(im)
for o in objs: o.hide_render = False
for h in highs: bpy.data.objects.remove(h)
print(n, "folds photographed", round(time.time() - t0, 1), "s", flush=True)

# One mesh. Every part sits at the same origin, so patterns drawn in object space stay where they were.
skin = next(o for o in objs if part(o) == "skin"); only(skin, *[o for o in objs if o != skin]); bpy.ops.object.join()
body = skin; body.name = body.data.name = n; uv = body.data.uv_layers
uv["UVMap"].active_render = True; uv.active = uv["atlas"]
four(body)
print(n, "triangles", raw, "→", tris(body), "materials", len(body.data.materials), round(time.time() - t0, 1), "s", flush=True)

# Bake: each input of each material is shown as plain light and photographed into the layout.
mats = [m for m in dict.fromkeys(body.data.materials) if m]
target = {}
for m in mats:
    t = target[m] = m.node_tree.nodes.new("ShaderNodeTexImage"); u = m.node_tree.nodes.new("ShaderNodeUVMap"); u.uv_map = "atlas"
    m.node_tree.links.new(u.outputs[0], t.inputs[0]); m.node_tree.nodes.active = t
def picture(name, fill=(0, 0, 0, 1)):
    im = bpy.data.images.new(f"{n}_{name}", SIZE, SIZE, alpha=True, float_buffer=False); im.colorspace_settings.name = "Non-Color"
    for m in mats: target[m].image = im; m.node_tree.nodes.active = target[m]
    return im
def pixels(im): a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)
def light(socket):  # the socket's value, seen as light
    undo = []
    for m in mats:
        nt = m.node_tree; b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"); surf = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL" and x.is_active_output).inputs[0]
        was, e, s = surf.links[0].from_socket, nt.nodes.new("ShaderNodeEmission"), b.inputs[socket]
        if s.is_linked: nt.links.new(s.links[0].from_socket, e.inputs[0])
        else: v = s.default_value; e.inputs[0].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
        nt.links.new(e.outputs[0], surf); undo.append((nt, e, was, surf))
    im = picture(socket); bpy.ops.object.bake(type="EMIT", margin=6, use_clear=True); a = pixels(im)
    for nt, e, was, surf in undo: nt.links.new(was, surf); nt.nodes.remove(e)
    return a
def mask(these, by=None):  # white where these materials are; `by`: times that vertex layer
    undo = []
    for m in mats:
        nt = m.node_tree; surf = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL" and x.is_active_output).inputs[0]; was = surf.links[0].from_socket
        e = nt.nodes.new("ShaderNodeEmission"); v = float(m in these); e.inputs[0].default_value = (v, v, v, 1); nt.links.new(e.outputs[0], surf)
        if by and v: a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = by; nt.links.new(a.outputs["Color"], e.inputs[0])
        undo.append((nt, e, was, surf))
    im = picture("mask"); bpy.ops.object.bake(type="EMIT", margin=6, use_clear=True); a = pixels(im)[..., :1]
    for nt, e, was, surf in undo: nt.links.new(was, surf); nt.nodes.remove(e)
    return a
color, rough, metal, alpha = (light(s) for s in ("Base Color", "Roughness", "Metallic", "Alpha"))
normal, shade = maps["NORMAL"], maps["AO"][..., :1].copy(); shade[maps["AO"][..., 3] < 0.5] = 1; normal[normal[..., 2] < 0.55] = (0.5, 0.5, 1, 1)  # in a tight fold the ray met the back of the cloth: a bright or black speck
normal[normal[..., 3] < 0.5] = (0.5, 0.5, 1, 1)
if tufts: shade = np.maximum(shade, mask(tufts) * 0.8)  # hairs shade each other black and white: a beard that sparkled
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
if tufts:  # grey roots: dark skin between white hairs looked like static
    hairs = [body.matrix_world @ body.data.vertices[i].co for i in {i for p in body.data.polygons if body.data.materials[p.material_index] in tufts for i in p.vertices}]
    from mathutils.kdtree import KDTree
    kd = KDTree(len(hairs))
    for i, c in enumerate(hairs): kd.insert(c, i)
    kd.balance(); at = body.data.color_attributes.new("roots", "FLOAT_COLOR", "POINT")
    for v in body.data.vertices:
        near = kd.find_n(body.matrix_world @ v.co, 6); k = max(0, min(1, (0.010 - near[-1][2]) / 0.005)); at.data[v.index].color = (k, k, k, 1)
    m = mask(tufts); grey = color[..., :3][m[..., 0] > 0.9].mean(0); color[..., :3] += (grey - color[..., :3]) * m * 0.5
    wide = m[..., 0] > 0.5  # the gaps between the hairs' specks in the picture: grey too, or far off the black between them shows
    for step_ in (1, 2, 4, 8, 16): wide = wide | np.roll(wide, step_, 0) | np.roll(wide, -step_, 0); wide = wide | np.roll(wide, step_, 1) | np.roll(wide, -step_, 1)
    gap = wide & (color[..., 3] < 0.5); color[gap] = (*grey, 1); alpha[gap] = 1; shade[gap] = 0.9; rough[gap] = 0.8; k = mask({m for m in mats if m.name.endswith("_skin")}, "roots") * 0.8
    color[..., :3] = color[..., :3] * (1 - k) + grey * 0.7 * k; shade = np.maximum(shade, k)
lin = np.clip(color[..., :3], 0, 1) * (0.42 + 0.58 * shade); grey = (lin @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
rgb = srgb(grey + (lin - grey) * 0.87)  # Blender's film look (AgX) mutes colours a little, the game's doesn't: muted here, the two match

def save(name, a, size, space):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=True); im.colorspace_settings.name = space; im.alpha_mode = "CHANNEL_PACKED"
    im.pixels.foreach_set(np.ascontiguousarray(a, np.float32).ravel())
    if size != SIZE: im.scale(size, size)
    im.filepath_raw = f"{out}/{name}.png"; im.file_format = "PNG"; im.save(); im.pack(); return im
one = np.ones((SIZE, SIZE, 1), np.float32)
tex = {"color": save("game_color", np.concatenate([rgb, alpha[..., :1]], 2), 2048, "sRGB"),
       "normal": save("game_normal", np.concatenate([normal[..., :3], one], 2), 2048, "Non-Color"),
       "orm": save("game_orm", np.concatenate([one, np.clip(rough[..., :1], 0.35, 1), metal[..., :1] * 0.6, one], 2), 1024, "Non-Color")}

g = bpy.data.materials.new(n); g.use_nodes = True; g.use_backface_culling = False; nt = g.node_tree; L = nt.links.new
b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"); t = {}
for k, im in tex.items(): t[k] = nt.nodes.new("ShaderNodeTexImage"); t[k].image = im
r = nt.nodes.new("ShaderNodeMath"); r.operation = "ROUND"; L(t["color"].outputs["Alpha"], r.inputs[0]); L(r.outputs[0], b.inputs["Alpha"]); L(t["color"].outputs["Color"], b.inputs["Base Color"])
k = nt.nodes.new("ShaderNodeNormalMap"); L(t["normal"].outputs[0], k.inputs["Color"]); L(k.outputs[0], b.inputs["Normal"])
s = nt.nodes.new("ShaderNodeSeparateColor"); L(t["orm"].outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs["Roughness"]); L(s.outputs[2], b.inputs["Metallic"])
if tufts:  # every hair faces out and is lit like the chin under it, not by its own tilt
    import bmesh
    from mathutils.kdtree import KDTree
    hair = [p.index for p in body.data.polygons if body.data.materials[p.material_index] in tufts]; hv = {i for f in hair for i in body.data.polygons[f].vertices}
    face = [v for v in body.data.vertices if v.index not in hv and (body.matrix_world @ v.co).z > neck - 0.1]; kd = KDTree(len(face))
    for i, v in enumerate(face): kd.insert(v.co, i)
    kd.balance(); out_ = lambda co: sum((face[i].normal for _, i, _ in kd.find_n(co, 12)), face[0].normal * 0).normalized()
    want = [out_(v.co) if v.index in hv else v.normal.copy() for v in body.data.vertices]
    bm = bmesh.new(); bm.from_mesh(body.data); bm.faces.ensure_lookup_table()
    bmesh.ops.reverse_faces(bm, faces=[bm.faces[f] for f in hair if bm.faces[f].normal.dot(want[bm.faces[f].verts[0].index]) < 0]); bm.to_mesh(body.data); bm.free()
    keep = [want[l.vertex_index] if l.vertex_index in hv else c.vector.copy() for l, c in zip(body.data.loops, body.data.corner_normals)]
    body.data.normals_split_custom_set(keep)
body.data.materials.clear(); body.data.materials.append(g)
for p in body.data.polygons: p.material_index = 0
for u in [u.name for u in uv if u.name != "atlas"]: uv.remove(uv[u])
for a in [a.name for a in body.data.color_attributes]: body.data.color_attributes.remove(body.data.color_attributes[a])
uv["atlas"].active_render = True
far = body.copy(); far.data = body.data.copy(); far.name = far.data.name = n + "_far"; body.users_collection[0].objects.link(far); only(far)
far["part"] = "whole"; lighter(far, FAR * 0.93, LONG * 1.8)
four(far)
# The soles at 0: the game takes the height of the hips from the resting pose, and a body that rests lower sinks in every movement.
from mathutils import Matrix
up_ = Matrix.Translation((0, 0, -min(v.co.z for v in body.data.vertices)))
for o in (body, far): o.data.transform(up_)
rig.data.transform(up_)
only(rig, body, far)
bpy.ops.export_scene.gltf(filepath=f"{out}/game.glb", use_selection=True, export_apply=False, export_animations=False, export_yup=True)
print("packed", n, tris(body), "and", tris(far), "triangles", os.path.getsize(f"{out}/game.glb") // 1024, "KB", round(time.time() - t0, 1), "s", flush=True)
