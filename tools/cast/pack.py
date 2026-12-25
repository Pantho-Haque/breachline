# Make one character ready for the game: one light mesh, one set of pictures (cloth patterns and skin baked in), one file.
#   Blender -b assets-src/cast/cast.blend -P tools/cast/pack.py -- mama      → assets-src/cast/mama/game.glb
# Works on a copy in memory: cast.blend and any open Blender are never touched. tools/cast/pack.sh runs all six.
import bpy, os, sys, time
import numpy as np
n, SIZE, BUDGET, t0 = sys.argv[-1], 2048, 24000, time.time()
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
SOFT = {"skin": 0.62, "eyes": 0.3, "beard": 0.4, "shoes": 0.3, "hair": 0.75, "lashes": 1, "brows": 1, "gamcha": 1, "towel": 1, "tail": 0.8}
raw = 0
for o in objs:
    only(o); o.hide_render = False
    for m in list(o.modifiers):
        if m.type == "SOLIDIFY":
            if any(k in o.name for k in ("helmet", "peak", "cap")): bpy.ops.object.modifier_apply(modifier=m.name)
            else: o.modifiers.remove(m)
    raw += tris(o)
part = lambda o: o.name[len(n) + 1:]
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
    if old and part(o) in SOFT:  # these came with a layout of their own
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
color, rough, metal, alpha = (light(s) for s in ("Base Color", "Roughness", "Metallic", "Alpha"))
im = picture("normal"); bpy.ops.object.bake(type="NORMAL", margin=6, use_clear=True); normal = pixels(im)
sc.cycles.samples = 24; im = picture("shade"); bpy.ops.object.bake(type="AO", margin=6, use_clear=True); shade = pixels(im)[..., :1]
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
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
body.data.materials.clear(); body.data.materials.append(g)
for p in body.data.polygons: p.material_index = 0
for u in [u.name for u in uv if u.name != "atlas"]: uv.remove(uv[u])
for a in [a.name for a in body.data.color_attributes]: body.data.color_attributes.remove(body.data.color_attributes[a])
uv["atlas"].active_render = True
only(rig, body)
bpy.ops.export_scene.gltf(filepath=f"{out}/game.glb", use_selection=True, export_apply=False, export_animations=False, export_yup=True)
print("packed", n, tris(body), "triangles", os.path.getsize(f"{out}/game.glb") // 1024, "KB", round(time.time() - t0, 1), "s", flush=True)
