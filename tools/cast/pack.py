# Make one character ready for the game: one light mesh, one set of pictures (cloth patterns and skin baked in), one file.
#   Blender -b assets-src/cast/cast.blend -P tools/cast/pack.py -- mama      → assets-src/cast/mama/game.glb
# Works on a copy in memory: cast.blend and any open Blender are never touched. tools/cast/pack.sh runs all six.
import bpy, os, sys, time
import numpy as np
n, SIZE, BUDGET, t0 = sys.argv[-1], 2048, 30000, time.time()
out = os.path.join(os.path.dirname(bpy.data.filepath), n); os.makedirs(out, exist_ok=True)
sc, vl, rig = bpy.context.scene, bpy.context.view_layer, bpy.data.objects[n + "_rig"]
objs = [o for o in bpy.data.collections[n].objects if o.type == "MESH" and o.name != n + "_body" and not o.hide_get()
        and o.name not in ("news_papers", "helper_cash")]  # the hands hold guns in a match
for o in [o for o in bpy.data.objects if o not in objs and o != rig]: bpy.data.objects.remove(o)
rig.hide_set(False); rig.location.x = 0
for b in rig.pose.bones: b.matrix_basis.identity()

def only(*sel):
    for o in vl.objects: o.select_set(o in sel)
    vl.objects.active = sel[0]
tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)

# Fingertips: the game wraps the fingers round a gun by them (guns.ts handRig), and Blender's import dropped those end bones.
only(rig); bpy.ops.object.mode_set(mode="EDIT")
for b in [b for b in rig.data.edit_bones if "Hand" in b.name and b.name.endswith("3")]:
    e = rig.data.edit_bones.new(b.name[:-1] + "4"); e.head = b.tail; e.tail = b.tail + (b.tail - b.head) * 0.5; e.roll = b.roll; e.parent = b; e.use_deform = False
bpy.ops.object.mode_set(mode="OBJECT")

# Light: cloth needs no inner side (the material shows both), hard hats keep their thickness; then fewer triangles where nobody looks.
SOFT = {"front": 1, "skin": 0.62, "eyes": 0.3, "beard": 0.4, "shoes": 0.3, "hair": 0.75, "lashes": 1, "brows": 1, "gamcha": 1, "towel": 1, "tail": 0.8}
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import arms, build, seat
raw = 0
for o in objs:
    seat(rig, o, o.name[len(n) + 1:])
    only(o); o.hide_render = False
    for m in list(o.modifiers):
        if m.type == "SOLIDIFY":
            if any(k in o.name for k in ("helmet", "peak", "cap")): bpy.ops.object.modifier_apply(modifier=m.name)
            else: o.modifiers.remove(m)
    if o.name[len(n) + 1:] in ("vest", "polo", "shirt", "blazer", "blouse", "trousers", "jeans"):  # cut coarse: a round belly showed corners
        m = o.modifiers.new("round", "SUBSURF"); m.levels = 1
        while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier="round")
        bpy.ops.object.modifier_apply(modifier="round")
    raw += tris(o)
part = lambda o: o.name[len(n) + 1:]
for o in objs:  # flat pockets on a round chest: cut finer and laid on the shirt
    if part(o) != "front": continue
    import bmesh; from mathutils import Vector
    shirt = next(x for x in objs if part(x) == "shirt"); inv = shirt.matrix_world.inverted(); bm = bmesh.new(); bm.from_mesh(o.data)
    chest = lambda v: v.co.y < -0.15 and abs(v.co.x) > 0.034
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if all(chest(v) for v in e.verts) and e.calc_length() > 0.05], cuts=5, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    flat = max(v.co.y for v in bm.verts if chest(v))
    for v in bm.verts:
        if chest(v):
            p = o.matrix_world @ v.co; p.y = -1; hit = shirt.ray_cast(inv @ p, (inv.to_3x3() @ Vector((0, 1, 0))).normalized())
            if hit[0]: v.co.y += (shirt.matrix_world @ hit[1]).y - 0.001 - flat
    bm.to_mesh(o.data); bm.free()
tufts = {m for o in objs if part(o) in ("beard", "moustache") for m in o.data.materials}
kept = sum(tris(o) * SOFT[part(o)] for o in objs if part(o) in SOFT) + sum(tris(o) for o in objs if part(o) not in SOFT and tris(o) < 700)
big = [o for o in objs if part(o) not in SOFT and tris(o) >= 700]
rest = min(1, max(0.25, (BUDGET - kept) / max(1, sum(tris(o) for o in big))))
for o in objs:
    k = SOFT.get(part(o), rest if o in big else 1)
    if k < 1:
        only(o); m = o.modifiers.new("light", "DECIMATE"); m.ratio = k
        while o.modifiers[0] != m: bpy.ops.object.modifier_move_up(modifier="light")
        bpy.ops.object.modifier_apply(modifier="light")

# One layout for the whole character: the face gets the most room, hair and whiskers little.
for o in objs:
    uv, old = o.data.uv_layers, o.data.uv_layers.get("UVMap")
    if old: old.active_render = True
    new = uv.new(name="atlas"); uv.active = uv["atlas"]
    if old and part(o) in SOFT and part(o) != "front":  # these came with a layout of their own
        for i, d in enumerate(uv["atlas"].data): d.uv = uv["UVMap"].data[i].uv
    else:
        only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.002); bpy.ops.object.mode_set(mode="OBJECT")
only(*objs); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode="OBJECT")
neck = (rig.matrix_world @ rig.pose.bones["mixamorig:Neck"].head).z
for o in objs:
    d, k = o.data.uv_layers["atlas"].data, {"eyes": 1.5, "hair": 0.7, "beard": 0.25, "moustache": 0.4, "lashes": 0.7}.get(part(o), 1)
    for p in o.data.polygons:
        s = k if part(o) != "skin" else 2.4 if all((o.matrix_world @ o.data.vertices[i].co).z > neck and abs(o.data.vertices[i].co.x) < 0.16 for i in p.vertices) else 1
        if s != 1:
            for l in p.loop_indices: d[l].uv *= s
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.0025, shape_method="CONVEX"); bpy.ops.object.mode_set(mode="OBJECT")

# One mesh. Every part sits at the same origin, so patterns drawn in object space stay where they were.
skin = next(o for o in objs if part(o) == "skin"); only(skin, *[o for o in objs if o != skin]); bpy.ops.object.join()
body = skin; body.name = body.data.name = n; uv = body.data.uv_layers
uv["UVMap"].active_render = True; uv.active = uv["atlas"]
print(n, "triangles", raw, "→", tris(body), "materials", len(body.data.materials), round(time.time() - t0, 1), "s", flush=True)

arms(rig, body); build(bpy, rig, body, n); only(body); print(n, "with elbows", tris(body), flush=True)
if os.environ.get("LOOK"):  # shapes only: four plain views, arms bent, no pictures baked
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "MATERIAL"; sc.render.resolution_x, sc.render.resolution_y = 500, 900
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = 2.1
    from mathutils import Euler, Vector
    import math
    for side, k, deg in (("Left", 1, 100), ("Right", -1, 60)):
        for bone, ax, d in (("Arm", (0, 1, 0), 55 * k), ("ForeArm", (0, 0, 1), -deg * k)):  # down by the side, then the elbow
            pb = rig.pose.bones[f"mixamorig:{side}{bone}"]; vl.update(); m = rig.matrix_world @ pb.matrix; at = m.translation.copy()
            turn = math.radians(d); axis = Vector(ax) if bone == "Arm" else (rig.matrix_world.to_3x3() @ rig.pose.bones[f"mixamorig:{side}Arm"].matrix.to_3x3()) @ ((rig.matrix_world.to_3x3() @ rig.pose.bones[f"mixamorig:{side}Arm"].bone.matrix_local.to_3x3()).inverted() @ Vector(ax))
            from mathutils import Matrix
            m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, axis) @ Matrix.Translation(-at) @ m; pb.matrix = rig.matrix_world.inverted() @ m
    vl.update()
    for i, a in enumerate((0, 90, 180, 35)):
        r = math.radians(a); cam.location = (math.sin(r) * 5, -math.cos(r) * 5, 0.95); cam.rotation_euler = Euler((math.pi / 2, 0, r)); sc.render.filepath = f"{os.environ['LOOK']}/{n}-{i}.png"; bpy.ops.render.render(write_still=True)
    sys.exit()

# Bake: each input of each material is shown as plain light and photographed into the layout.
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 1; sc.cycles.use_denoising = False
if sc.world is None: sc.world = bpy.data.worlds.new("w")
sc.world.light_settings.distance = 0.12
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
im = picture("normal"); bpy.ops.object.bake(type="NORMAL", margin=6, use_clear=True); normal = pixels(im)
sc.cycles.samples = 24; im = picture("shade"); bpy.ops.object.bake(type="AO", margin=6, use_clear=True); shade = pixels(im)[..., :1]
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
rgb = srgb(np.clip(color[..., :3], 0, 1) * (0.5 + 0.5 * shade))

def save(name, a, size, space):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=True); im.colorspace_settings.name = space; im.alpha_mode = "CHANNEL_PACKED"
    im.pixels.foreach_set(np.ascontiguousarray(a, np.float32).ravel())
    if size != SIZE: im.scale(size, size)
    im.filepath_raw = f"{out}/{name}.png"; im.file_format = "PNG"; im.save(); im.pack(); return im
one = np.ones((SIZE, SIZE, 1), np.float32)
tex = {"color": save("game_color", np.concatenate([rgb, alpha[..., :1]], 2), 2048, "sRGB"),
       "normal": save("game_normal", np.concatenate([normal[..., :3], one], 2), 1024, "Non-Color"),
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
only(rig, body)
bpy.ops.export_scene.gltf(filepath=f"{out}/game.glb", use_selection=True, export_apply=False, export_animations=False, export_yup=True)
print("packed", n, tris(body), "triangles", os.path.getsize(f"{out}/game.glb") // 1024, "KB", round(time.time() - t0, 1), "s", flush=True)
