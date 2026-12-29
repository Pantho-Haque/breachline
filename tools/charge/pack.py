"""Makes the Charge ready for the game: the light shape with the full one's detail in its pictures, and both animations.
  Blender -b assets-src/charge/charge.blend -P tools/charge/pack.py     → assets-src/charge/game.glb   (then pnpm assets / assets:glb)
Two rigs come out, each with the clips "plant" and "defuse" (3.5 s / 6 s of rules, then the hands leaving):
  charge_rig  one flat bone per moving part, and for each hand where its wrist and its touching point are ("folded" too: at rest)
  rider_rig   the body, on the heroes' own skeleton: hips, legs, spine and fingers (the arms reach by IK in the game)
About a minute; REUSE=1 keeps the pictures of the last run (only the motion changed). Works on a copy in memory: charge.blend is never touched."""
import bpy, os, sys, time
import numpy as np
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path.insert(0, HERE)
import model
SRC, SIZE, FPS, t0, P = os.path.join(HERE, "../../assets-src"), 2048, 30, time.time(), "mixamorig:"
sc, vl, O = bpy.context.scene, bpy.context.view_layer, bpy.data.objects
CLIPS = eval(sc["clips"]); PARTS = ["charge", "crown", "panel", *[f"key_{i}" for i in range(8)], *[f"{n}_{i}" for n in ("leg", "stake") for i in range(4)]]
ramp = lambda t, a, b: max(0.0, min(1.0, (t - a) / (b - a)))
def only(*sel):
    for o in vl.objects: o.select_set(o in sel)
    vl.objects.active = sel[0]

# --- 1. what moves, frame by frame, from the side clips (the whole body)
src = O["rider_rig"]; BODY = src.location.copy(); TIP = {"plant": lambda t: ramp(t, 1.70, 2.05) * (1 - ramp(t, 3.2, 3.5)), "defuse": lambda t: ramp(t, 0.3, 0.58) * (1 - ramp(t, 1.75, 2.1))}
motion = {}
for kind in ("plant", "defuse"):
    a, b = CLIPS[kind + "-side"]; motion[kind] = rows = []
    for f in range(a, b + 1):
        sc.frame_set(f); t = (f - a) / FPS; row = {"parts": {n: O[n].matrix_world.copy() for n in PARTS}, "body": {x.name: (x.matrix_basis.copy(), x.matrix.copy()) for x in src.pose.bones}}
        row["parts"] |= {f"cell_{k}": Matrix.Diagonal((max(0.001, min(1.0, (O[f"c_cell_{k}"]["glow"] - 0.06) * 4)),) * 3).to_4x4() for k in range(4)}  # its size: an empty cell isn't drawn
        for s in ("Right", "Left"):  # touching: the palm on a grip, the fingertip on a key
            hand = src.matrix_world @ src.pose.bones[P + s + "Hand"].matrix; tip = src.pose.bones[P + s + "HandIndex3"]; mid = src.pose.bones[P + s + "HandMiddle1"]
            palm = hand.translation.lerp(src.matrix_world @ mid.head, 0.85); at = palm.lerp(src.matrix_world @ tip.tail, TIP[kind](t) if s == "Right" else 0)
            row["parts"]["wrist" + s] = hand.normalized(); row["parts"]["touch" + s] = Matrix.Translation(at)
        rows.append(row)
sc.frame_set(1)

# --- 2. the full model at rest, taken apart (each piece in its own place, so none is baked onto another) next to the light one
high = [o for o in bpy.data.collections["Charge"].objects]
for o in high: o.animation_data_clear()
model.state(); vl.update()
for o in [o for o in O if o not in high]: bpy.data.objects.remove(o)
bpy.data.collections["Charge"].name = "High"
for o in high: o.name = "H_" + o.name
model.LITE = True; model.build(); model.state(); vl.update()
low = [o for o in bpy.data.collections["Charge"].objects if o.type == "MESH" and o.name != "c_glass"]
LIGHTS = ("c_ring_light", "c_side_light", "c_crown_light", "c_core", "c_cell", "c_leg_light"); pivot = {n: O[n].matrix_world.copy() for n in PARTS}
dg = bpy.context.evaluated_depsgraph_get(); flat = []
for i, o in enumerate(low):
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(o.matrix_world); x = O.new(o.name + "_low", me); sc.collection.objects.link(x)
    if o.matrix_world.determinant() < 0: me.flip_normals()
    x["light"] = o.name.startswith(LIGHTS); x["name"] = o.name; g = x.vertex_groups.new(name=o.name[2:] if o.name.startswith("c_cell") else o.parent.name); g.add(range(len(me.vertices)), 1, "REPLACE")
    if o.name.startswith("c_cell"): pivot[o.name[2:]] = Matrix.Translation(sum((v.co for v in me.vertices), Vector()) / len(me.vertices))
    at = me.attributes.new("part", "INT", "POINT"); at.data.foreach_set("value", [i] * len(me.vertices)); flat.append(x)
    uv = me.uv_layers; [uv.remove(u) for u in list(uv)[::-1]] if not o.name.startswith(("c_name", "c_stripe")) else None; new = uv.new(name="atlas"); uv.active = new
full = {}
for h in high:
    if h.type != "MESH": continue
    m = h.matrix_world.copy(); h.parent = None; h.matrix_world = m; n = h.name[2:]; full[n] = h
for i, x in enumerate(flat):
    shift = Matrix.Translation((i * 1.0, 0, 0)); x.data.transform(shift); n = x["name"]; h = full[n]; h.matrix_world = shift @ h.matrix_world
    if n.startswith("c_keycap"): d = full["c_digit_" + n[-1]]; d.matrix_world = shift @ d.matrix_world  # the number lies on its key
for o in [o for o in bpy.data.collections["Charge"].objects]: bpy.data.objects.remove(o)
bpy.data.objects.remove(full.pop("c_glass"))

# --- 3. one layout; what the player looks at gets more of it
BIG = {"c_panel": 1.5, "c_screen": 1.6, "c_keycap": 2.4, "c_name": 1.8, "c_stripe": 1.4, "c_core": 1.3, "c_upper": 1.25, "c_crown": 1.2, "c_vents": 0.3, "c_coils": 0.7, "c_board": 0.4, "c_cell": 0.4, "c_ring_light": 0.3, "c_side_light": 0.3, "c_leg_light": 0.3, "c_base": 0.6, "c_pins": 0.5}
only(*flat); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.001); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode="OBJECT")
for x in flat:
    k = next((v for n, v in BIG.items() if x["name"].startswith(n)), 1)
    for d in x.data.uv_layers["atlas"].data: d.uv *= k
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.003, shape_method="CONVEX"); bpy.ops.object.mode_set(mode="OBJECT")
def join(name, objs):
    only(*objs); bpy.ops.object.join(); o = objs[0]; o.name = o.data.name = name
    for u in [u.name for u in o.data.uv_layers if u.name != "atlas"]: o.data.uv_layers.remove(o.data.uv_layers[u])
    return o
lights = [x for x in flat if x["light"]]; body = join("charge_body", [x for x in flat if not x["light"]]); lamp = join("charge_lights", lights)
tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
print("CHARGE", tris(body), "+", tris(lamp), "triangles", round(time.time() - t0, 1), "s", flush=True)

# --- 4. the pictures: each input of each full material shown as plain light and photographed onto the light shape
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 1; sc.cycles.use_denoising = False
pic = bpy.data.materials.new("bake"); pic.use_nodes = True; node = pic.node_tree.nodes.new("ShaderNodeTexImage"); pic.node_tree.nodes.active = node
for o in (body, lamp):
    o.data.materials.clear(); o.data.materials.append(pic)
    for p in o.data.polygons: p.material_index = 0
    o.data.uv_layers.active = o.data.uv_layers["atlas"]; o.data.uv_layers["atlas"].active_render = True
def show(m, what):
    """The material as plain light of one of its inputs."""
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"); out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"); e = nt.nodes.get("show") or nt.nodes.new("ShaderNodeEmission"); e.name = "show"
    for l in list(e.inputs[0].links): nt.links.remove(l)
    name, k = m.name, b.inputs[what]
    if "ink" in name and what == "Base Color": e.inputs[0].default_value = (1.0, 0.72, 0.42, 1)
    elif "led" in name: e.inputs[0].default_value = (1, 1, 1, 1)
    elif "core" in name:
        q = nt.nodes["Principled BSDF"].inputs["Emission Strength"].links[0].from_node.inputs[1].links[0].from_socket; d = nt.nodes.new("ShaderNodeMath"); d.operation = "DIVIDE"; d.inputs[1].default_value = 1.5; nt.links.new(q, d.inputs[0]); nt.links.new(d.outputs[0], e.inputs[0])
    elif what == "Base Color" and ("name" in name or "stripe" in name):  # printed on the paint
        x = nt.nodes.new("ShaderNodeMix"); x.data_type = "RGBA"; x.inputs[6].default_value = (0.052, 0.060, 0.050, 1); nt.links.new(b.inputs["Alpha"].links[0].from_socket, x.inputs[0]); nt.links.new(k.links[0].from_socket, x.inputs[7]); nt.links.new(x.outputs[2], e.inputs[0])
    elif k.links: nt.links.new(k.links[0].from_socket, e.inputs[0])
    else: v = k.default_value; e.inputs[0].default_value = v if hasattr(v, "__len__") else (v, v, v, 1)
    nt.links.new(e.outputs[0], out.inputs[0])
def plain(m):
    nt = m.node_tree; nt.links.new(next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED").outputs[0], next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL").inputs[0])
mats = {s.material for h in full.values() for s in h.material_slots if s.material}
highs = [h for h in O if h.name.startswith("H_") and h.type == "MESH"]
def bake(kind, onto=(body, lamp), of=highs, **k):
    im = bpy.data.images.new("b", SIZE, SIZE, float_buffer=True); im.colorspace_settings.name = "Non-Color"; node.image = im
    for i, o in enumerate(onto):
        only(o, *of); bpy.ops.object.bake(type=kind, use_clear=i == 0, margin=8, **k)
    a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)[..., :3]
near = dict(use_selected_to_active=True, cage_extrusion=0.004, max_ray_distance=0.012); got = {}
OLD = os.environ.get("REUSE")  # only the motion changed: the pictures in assets-src/charge/ stay
for what in () if OLD else ("Base Color", "Roughness", "Metallic"):
    for m in mats: show(m, what)
    got[what] = bake("EMIT", **near)
for m in mats: plain(m)
if not OLD: got["Normal"] = bake("NORMAL", onto=(body,), **near); print("baked", round(time.time() - t0, 1), "s", flush=True)
# back in one piece; the soft shadow in the corners is taken standing open, as it is seen most
rows = motion["plant"][int(3.4 * FPS)]["parts"]; names = {g.index: g.name for g in body.vertex_groups}
def together(o, posed):
    part = o.data.attributes["part"].data; g = {x.index: x.name for x in o.vertex_groups}
    for v in o.data.vertices:
        co = v.co - Vector((part[v.index].value, 0, 0)); n = g[v.groups[0].group]; v.co = (rows[n] @ pivot[n].inverted() @ co) if posed and n in rows and not n.startswith("cell") else co
keep = np.empty(len(body.data.vertices) * 3, np.float32); body.data.vertices.foreach_get("co", keep)
together(body, True); sc.world = sc.world or bpy.data.worlds.new("w"); sc.world.light_settings.distance = 0.1; sc.cycles.samples = 24
for h in highs: h.hide_render = True
lamp.hide_render = True; shade = None if OLD else bake("AO", onto=(body,), of=()); body.data.vertices.foreach_set("co", keep); together(body, False); together(lamp, False); lamp.hide_render = False
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-6), 1 / 2.4) - 0.055)
lit = np.zeros((SIZE, SIZE, 1), np.float32)  # lights keep their full white
im = bpy.data.images.new("m", SIZE, SIZE, float_buffer=True); node.image = im; only(lamp); e = pic.node_tree.nodes.new("ShaderNodeEmission"); pic.node_tree.links.new(e.outputs[0], next(n for n in pic.node_tree.nodes if n.type == "OUTPUT_MATERIAL").inputs[0]); bpy.ops.object.bake(type="EMIT", margin=8)
a = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(a); lit = np.clip(a.reshape(SIZE, SIZE, 4)[..., :1], 0, 1)
shade = lit if OLD else np.maximum(shade, lit); one = np.ones((SIZE, SIZE, 1), np.float32)
def save(name, a, size, space):
    if OLD: im = bpy.data.images.load(os.path.join(SRC, "charge", name + ".png")); im.colorspace_settings.name = space; return im
    a = a()
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False); im.colorspace_settings.name = space; im.pixels.foreach_set(np.ascontiguousarray(np.concatenate([np.clip(a, 0, 1), one], 2), np.float32).ravel())
    if size != SIZE: im.scale(size, size)
    im.filepath_raw = os.path.join(SRC, "charge", name + ".png"); im.file_format = "PNG"; im.save(); im.pack(); return im
tex = {"color": save("game-color", lambda: srgb(np.clip(got["Base Color"], 0, 1)) * (0.45 + 0.55 * shade), 2048, "sRGB"), "normal": save("game-normal", lambda: got["Normal"], 2048, "Non-Color"),
       "orm": save("game-orm", lambda: np.concatenate([shade[..., :1], np.clip(got["Roughness"][..., :1], 0.2, 1), got["Metallic"][..., :1]], 2), 1024, "Non-Color")}
g = bpy.data.materials.new("charge"); g.use_nodes = True; nt = g.node_tree; L = nt.links.new; b = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"); t = {}
for k, im in tex.items(): t[k] = nt.nodes.new("ShaderNodeTexImage"); t[k].image = im
L(t["color"].outputs[0], b.inputs["Base Color"]); k = nt.nodes.new("ShaderNodeNormalMap"); L(t["normal"].outputs[0], k.inputs["Color"]); L(k.outputs[0], b.inputs["Normal"])
s = nt.nodes.new("ShaderNodeSeparateColor"); L(t["orm"].outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs["Roughness"]); L(s.outputs[2], b.inputs["Metallic"])
for o in (body, lamp): o.data.materials.clear(); o.data.materials.append(g); o.data.attributes.remove(o.data.attributes["part"])
for h in list(highs): bpy.data.objects.remove(h)

# --- 5. the rigs and their clips
def clip(rig, name, rows, put):
    ad = rig.animation_data or rig.animation_data_create(); act = bpy.data.actions.new(f"{rig.name}_{name}"); ad.action = act
    if not ad.action_slot: ad.action_slot = act.slots.new("OBJECT", rig.name)
    last = {}
    for f, row in enumerate(rows):
        for b, basis in put(row):
            loc, q, size = basis.decompose()
            if b.name in last and last[b.name].dot(q) < 0: q.negate()
            last[b.name] = q; b.rotation_mode = "QUATERNION"; b.location, b.rotation_quaternion, b.scale = loc, q, size
            for c in ("location", "rotation_quaternion", "scale"): b.keyframe_insert(c, frame=f)
    ad.action = None; tr = ad.nla_tracks.new(); tr.name = name; st = tr.strips.new(name, 0, act); st.name = name
    if st.action_slot is None: st.action_slot = act.slots[0]
    tr.mute = True
arm = bpy.data.armatures.new("charge_rig"); rig = O.new("charge_rig", arm); sc.collection.objects.link(rig); only(rig); bpy.ops.object.mode_set(mode="EDIT")
pivot |= {n: Matrix() for n in ("wristRight", "wristLeft", "touchRight", "touchLeft")}
for n in pivot: e = arm.edit_bones.new(n); e.head = (0, 0, 0); e.tail = (0, 0.05, 0); e.matrix = Matrix.Translation(pivot[n].translation)
bpy.ops.object.mode_set(mode="OBJECT")
def part_put(row):
    for n, m in row.items():
        r = pivot[n]; b = rig.pose.bones[n]; rest = b.bone.matrix_local; yield b, rest.inverted() @ (m @ r.inverted() if not n.startswith("cell") else row["panel"] @ pivot["panel"].inverted() @ r @ m @ r.inverted()) @ rest
clip(rig, "folded", [{n: pivot[n] if not n.startswith("cell") else Matrix.Diagonal((0.001,) * 3).to_4x4() for n in pivot}], part_put)
for kind, rows in motion.items(): clip(rig, kind, [r["parts"] for r in rows], part_put)
for o in (body, lamp): o.parent = rig; o.modifiers.new("rig", "ARMATURE").object = rig
with bpy.data.libraries.load(os.path.join(SRC, "cast/cast.blend")) as (a, b): b.objects = ["rider_rig"]
man = b.objects[0]; sc.collection.objects.link(man); man.name = "rider_rig"; man.animation_data_clear(); man.location = (0, 0, 0); man.hide_set(False); vl.update()
for x in man.pose.bones: x.matrix_basis.identity()
def body_put(row):
    at = {}
    for x in man.pose.bones:
        if x.name not in row["body"]: continue
        basis, m = row["body"][x.name]
        if "Thumb" in x.name:  # the full hand's thumb sits elsewhere: this one points the same way, joint by joint
            up = at.get(x.parent.name) or row["body"][x.parent.name][1]; m0 = up @ x.parent.bone.matrix_local.inverted() @ x.bone.matrix_local; q = m0.col[1].to_3d().rotation_difference(m.col[1].to_3d())
            m1 = Matrix.Translation(m0.translation) @ q.to_matrix().to_4x4() @ m0.to_3x3().to_4x4(); at[x.name] = m1; basis = m0.inverted() @ m1
        elif x.name != P + "Hips": basis = basis.to_quaternion().to_matrix().to_4x4()
        yield x, basis
for kind, rows in motion.items(): clip(man, kind, rows, body_put)
only(rig, body, lamp, man); out = os.path.join(SRC, "charge/game.glb"); sc.render.fps = FPS
bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_yup=True, export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_frame_range=False, export_optimize_animation_size=True)
print("PACKED", os.path.getsize(out) // 1024, "KB; the body stands", [round(v, 3) for v in BODY], round(time.time() - t0, 1), "s")
