"""Makes one finished gun light enough for the game:
  Blender -b assets-src/guns/hd/<id>.blend -P tools/guns/pack.py -- <id>     → assets-src/guns/game/<id>.glb and far/<id>.glb   (all: tools/guns/pack.sh)
Each moving part stays a part ("<part>"), about 12,000 triangles in all, with every edge, groove and letter of the full gun in one set of
pictures. For other players' hands and the floor there is a second, tiny gun in a file of its own ("far_<part>", about 2,400 triangles, coloured by
point, no pictures) that keeps only the parts seen to move from outside. The file stays in the guns' own space (mm tool: y forward, z up)."""
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
id, SIZE, NEAR, FAR, t0 = sys.argv[-1], 2048, 12000, 2400, time.time()  # smaller pictures or fewer triangles blur the lettering
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/guns/game"); os.makedirs(OUT, exist_ok=True)
MOVES = ("root", "mag", "slide", "bolt", "pump", "shell", "loader", "crane", "cyl")  # seen to move on someone else's gun
sc, vl = bpy.context.scene, bpy.context.view_layer
empties = {("root" if o.name == id else o.name[len(id) + 1:]): o for o in bpy.data.objects if o.type == "EMPTY" and (o.name == id or o.name.startswith(id + ".")) and "." not in o.name[len(id) + 1:] and not o.name[len(id) + 1:].startswith(("case", "flash", "spent"))}
for o in empties.values(): o.animation_data_clear(); o.rotation_mode = "XYZ"; o.rotation_euler = (0, 0, 0); o.scale = (1, 1, 1); o.location = Vector(o["home"]) if "home" in o else (0, 0, 0)
who = {o: k for k, o in empties.items()}; high = {k: [] for k in empties}
for o in bpy.data.objects:
    if o.type == "MESH" and o.parent in who and not any(x in o.name for x in ("reticle", "dot_glass", "lens_", "flash", ".spent")): high[who[o.parent]].append(o)
for o in [o for o in bpy.data.objects if o not in who and not any(o in v for v in high.values())]: bpy.data.objects.remove(o)
high = {k: v for k, v in high.items() if v}
for v in high.values():
    for o in v: o.animation_data_clear(); o.hide_render = o.hide_viewport = False; o.hide_set(False)
vl.update(); tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
def only(*s):
    vl.update()
    for o in [o for o in vl.objects if o]: o.select_set(o in s)
    vl.objects.active = s[0]
def joined(name, k, obs, bevels):
    """The part's meshes as one, in the part's own space."""
    new = []
    for o in obs:
        off = [m for m in o.modifiers if m.type == "BEVEL" and m.name != "pre"] if not bevels else []
        for m in off: m.show_viewport = False
        vl.update(); dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); me.transform(o.matrix_basis)
        for m in off: m.show_viewport = True
        x = bpy.data.objects.new(name, me); sc.collection.objects.link(x); new.append(x)
    only(*new); bpy.ops.object.join() if len(new) > 1 else None; o = new[0]; o.name = name; o.parent = empties[k]; return o
full = {k: joined("hi_" + k, k, v, True) for k, v in high.items()}
plain_ = lambda v: [o for o in v if ".text." not in o.name and "led" not in o.name]
low = {k: joined("lo_" + k, k, plain_(v), False) for k, v in high.items() if plain_(v)}
for v in high.values():
    for o in v: bpy.data.objects.remove(o)
raw = sum(tris(o) for o in full.values()); area = lambda o: sum(p.area for p in o.data.polygons)
around = [Vector((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z)) for i in range(40) for z in [(i + 0.5) / 40] for a in [i * 2.399963]]
for k, o in low.items():
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00002); bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(4), verts=bm.verts, edges=bm.edges); bmesh.ops.triangulate(bm, faces=bm.faces)
    tree = BVHTree.FromBMesh(bm); gone, flip = [], []  # what no eye can reach: the inside of the receiver, the ends of buried pins
    for f in bm.faces:
        n = f.normal; c = f.calc_center_median(); seen = lambda n: any(tree.ray_cast(p, q @ d, 0.6)[0] is None for q in [n.to_track_quat("Z", "Y")] for p in [c + n * 0.0002] + [c.lerp(v.co, 0.8) + n * 0.0002 for v in f.verts] for d in around)
        if seen(n): continue
        (flip if seen(-n) else gone).append(f)  # some parts were modelled inside out
    bmesh.ops.reverse_faces(bm, faces=flip); bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(o.data); bm.free()
for k in [k for k, o in low.items() if len(o.data.polygons) < 4]: bpy.data.objects.remove(low.pop(k)); print("never seen:", k)  # buried springs and pins
want = {k: area(o) ** 0.75 for k, o in low.items()}; tot = sum(want.values())
def lighter(o, n):
    k = n / max(1, tris(o))
    if k < 0.98: only(o); m = o.modifiers.new("light", "DECIMATE"); m.ratio = k; m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier="light")
spare = NEAR
for k in sorted(low, key=lambda k: tris(low[k]) / want[k]):  # what a simple part doesn't need goes to the others
    lighter(low[k], max(60, spare * want[k] / tot)); spare -= tris(low[k]); tot -= want[k]
into = bpy.data.materials.new("gun_" + id); into.use_nodes = True; hole = into.node_tree.nodes.new("ShaderNodeTexImage"); into.node_tree.nodes.active = hole
for o in low.values():
    o.data.materials.clear(); o.data.materials.append(into); o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(40))
    for p in o.data.polygons: p.material_index = 0
    for u in list(o.data.uv_layers): o.data.uv_layers.remove(u)
    o.data.uv_layers.new(name="atlas"); only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=math.radians(42), island_margin=0.002); bpy.ops.object.mode_set(mode="OBJECT")
only(*low.values()); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.003, shape_method="CONVEX"); bpy.ops.object.mode_set(mode="OBJECT")
print(id, raw, "→", sum(tris(o) for o in low.values()), {k: tris(o) for k, o in low.items()}, round(time.time() - t0), "s", flush=True)

# the full gun photographed on to the light one, part by part (a surface that was modelled inside out gives its normal backwards: turned below)
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.use_denoising = False; sc.world = sc.world or bpy.data.worlds.new("w"); sc.world.light_settings.distance = 0.03
def shot(kind, samples, clear):
    im = bpy.data.images.new("b", SIZE, SIZE, alpha=True, float_buffer=kind == "EMIT"); im.colorspace_settings.name = "Non-Color"; im.generated_color = clear; hole.image = im; sc.cycles.samples = samples; first = True
    for k, o in low.items():
        for x in [*full.values(), *low.values()]: x.hide_render = x not in ((o, full[k]) if kind != "AO" else (o, *full.values())) or kind == "AO" and x is not full[k] and k != "root" and x is full["root"]  # a magazine isn't dark for sitting in its well
        only(full[k], o); vl.objects.active = o
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.0012, max_ray_distance=0.004, margin=8, use_clear=first); first = False
    a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(SIZE, SIZE, 4)
mats = {m for o in full.values() for m in o.data.materials if m}
def light(socket):
    undo = []
    for m in mats:
        nt = m.node_tree; b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"); surf = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL" and x.is_active_output).inputs[0]; was, e, s = surf.links[0].from_socket, nt.nodes.new("ShaderNodeEmission"), b.inputs[socket]
        if s.is_linked: nt.links.new(s.links[0].from_socket, e.inputs[0])
        else: v = s.default_value; e.inputs[0].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
        nt.links.new(e.outputs[0], surf); undo.append((nt, e, was, surf))
    a = shot("EMIT", 8, (0, 0, 0, 0))
    for nt, e, was, surf in undo: nt.links.new(was, surf); nt.nodes.remove(e)
    return a
color, rough, metal = (light(s) for s in ("Base Color", "Roughness", "Metallic")); normal = shot("NORMAL", 8, (0.5, 0.5, 1, 0)); shade = shot("AO", 24, (1, 1, 1, 0))[..., :1]
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
lin = np.clip(color[..., :3], 0, 1) * (0.35 + 0.65 * shade); normal[normal[..., 3] < 0.5] = (0.5, 0.5, 1, 1); nm = normal[..., :3] * 2 - 1; nm = np.where(nm[..., 2:] < 0, -nm, nm); nm = nm / np.maximum(1e-6, np.linalg.norm(nm, axis=2, keepdims=True)) * 0.5 + 0.5; one = np.ones((SIZE, SIZE, 1), np.float32)
def save(name, a, size, space):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False); im.colorspace_settings.name = space; im.pixels.foreach_set(np.ascontiguousarray(np.concatenate([a, one], 2), np.float32).ravel())
    if size != SIZE: im.scale(size, size)
    im.filepath_raw = f"{bpy.app.tempdir}{id}_{name}.png"; im.file_format = "PNG"; im.save(); im.pack(); return im
R_, M_ = rough[..., :1], metal[..., :1]; tex = {"color": save("color", srgb(lin), SIZE, "sRGB"), "normal": save("normal", nm, SIZE, "Non-Color"), "orm": save("orm", np.concatenate([one, np.clip(R_, 0.18, 1), M_], 2), SIZE // 2, "Non-Color")}
nt = into.node_tree; nt.nodes.remove(hole); b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"); L = nt.links.new; t = {}
for k, im in tex.items(): t[k] = nt.nodes.new("ShaderNodeTexImage"); t[k].image = im
L(t["color"].outputs[0], b.inputs["Base Color"]); k = nt.nodes.new("ShaderNodeNormalMap"); L(t["normal"].outputs[0], k.inputs["Color"]); L(k.outputs[0], b.inputs["Normal"]); s = nt.nodes.new("ShaderNodeSeparateColor"); L(t["orm"].outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs["Roughness"]); L(s.outputs[2], b.inputs["Metallic"])

# the far gun: parts that don't show their moving from outside join the one they sit on; colours from the picture, metal and roughness beside them
for o in full.values(): bpy.data.objects.remove(o)
up = lambda k: next((p for p, q in empties.items() if q is empties[k].parent), None); keep = {}
for k in low:
    p = k
    while p not in MOVES or p not in low: p = up(p) or "root"
    keep.setdefault(p, []).append(k)
plain = bpy.data.materials.new("far"); plain.use_nodes = True; pn = plain.node_tree; va = pn.nodes.new("ShaderNodeVertexColor"); va.layer_name = "Color"; pn.links.new(va.outputs[0], next(x for x in pn.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"])
far = {}
for p, ks in keep.items():
    new = []
    for k in ks: x = low[k].copy(); x.data = low[k].data.copy(); sc.collection.objects.link(x); x.data.transform(empties[p].matrix_world.inverted() @ empties[k].matrix_world); x.parent = empties[p]; new.append(x)
    only(*new); bpy.ops.object.join() if len(new) > 1 else None; far[p] = new[0]; far[p].name = "far_" + p
a = {k: area(o) ** 0.75 for k, o in far.items()}
for k, o in far.items():
    lighter(o, max(40, FAR * a[k] / sum(a.values()))); me = o.data; uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2); out = np.ones((len(me.loops), 4), np.float32)
    for p in me.polygons:  # the face's own middle and corners, mixed: small bright scratches don't stain whole faces
        c = uv[list(p.loop_indices)]; m = c.mean(0); w = [(m * (1 - j) + q * j) for q in c for j in (0.0, 0.35, 0.7)]; ix = [(min(SIZE - 1, max(0, int(y * SIZE))), min(SIZE - 1, max(0, int(x * SIZE)))) for x, y in w]; out[list(p.loop_indices), :3] = np.mean([lin[i] for i in ix], 0)
    at = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER"); at.data.foreach_set("color", out.ravel()); me.uv_layers.remove(me.uv_layers[0]); me.materials.clear(); me.materials.append(plain); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(45))
for k, o in low.items(): o.name = o.data.name = k
for k, o in far.items(): o.data.name = "far_" + k
for k, e in empties.items(): e.name = "at_" + k
os.makedirs(f"{OUT}/far", exist_ok=True)
for file, parts in ((f"{OUT}/{id}.glb", low), (f"{OUT}/far/{id}.glb", far)):
    only(*parts.values(), *empties.values()); bpy.ops.export_scene.gltf(filepath=file, use_selection=True, export_yup=False, export_apply=False, export_animations=False, export_vertex_color="ACTIVE", export_extras=False, export_tangents=False)
print("PACKED", id, "far", sum(tris(o) for o in far.values()), list(far), os.path.getsize(f"{OUT}/{id}.glb") // 1024, "KB", round(time.time() - t0), "s", flush=True)
