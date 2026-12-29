# Makes the finished files good to open: floor, light, camera, light-weight playing in the window, full detail in a render.
#   one:  Blender -b out/rider.blend -P tools/cast/stage.py -- rider.blend
#   all:  Blender -b blender-final/old/first-cast.blend -P tools/cast/stage.py -- tokkor.blend rider=out/rider.blend mama=...
import bpy, math, os, re, sys
from mathutils import Matrix, Vector
out, *many = sys.argv[sys.argv.index("--") + 1:]; sc = bpy.context.scene; ORDER = ["rider", "mama", "helper", "news", "guard", "ammu"]; STEP = 1.45
if many:
    old = bpy.data.collections.new("before (old models)"); sc.collection.children.link(old); names = {c.name for c in bpy.data.collections}
    for c in list(sc.collection.children):
        if c != old: old.children.link(c); sc.collection.children.unlink(c)
    for o in list(sc.collection.objects): old.objects.link(o); sc.collection.objects.unlink(o)
    for c in old.children: c.name = "old " + c.name
    for o in old.all_objects: o.name = "old " + o.name
    here = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../.."))
    for d in [*bpy.data.images, *bpy.data.materials]:
        d.name = "old " + d.name
        if isinstance(d, bpy.types.Image) and "/breachline/" in d.filepath and not d.packed_file: d.filepath = here + "/" + d.filepath.split("/breachline/", 1)[1]  # its pictures had been looked for in the wrong place: pink skin
    old.hide_render = True; bpy.context.view_layer.layer_collection.children[old.name].exclude = True
    for i, p in enumerate(many):
        who, path = p.split("=")
        with bpy.data.libraries.load(path) as (a, b): b.collections = [who]; b.scenes = a.scenes[:1] if i == 0 else []
        c = b.collections[0]; sc.collection.children.link(c); rig = next(o for o in c.all_objects if o.type == "ARMATURE" and o.name.startswith(who)); rig.location.x = (ORDER.index(who) - 2.5) * STEP
        if i == 0:
            src = b.scenes[0]; sc.timeline_markers.clear(); [sc.timeline_markers.new(m.name, frame=m.frame) for m in src.timeline_markers]; sc.frame_start, sc.frame_end = src.frame_start, src.frame_end; bpy.data.scenes.remove(src)
    for kind in (bpy.data.images, bpy.data.materials):  # the same steel, brass and Charge six times over: once is enough
        for d in list(kind):
            m = re.fullmatch(r"(.+)\.\d{3}", d.name); one = kind.get(m[1]) if m else None
            if one and one != d and not d.name.startswith("old") and (kind is not bpy.data.images or one.packed_file and d.packed_file and one.packed_file.size == d.packed_file.size): d.user_remap(one); kind.remove(d)
if many:  # the old models stay in old/first-cast.blend; here they only made the file heavy
    for o in list(old.all_objects): bpy.data.objects.remove(o)
    for c in list(old.children_recursive): bpy.data.collections.remove(c)
    bpy.data.collections.remove(old); bpy.ops.outliner.orphans_purge(do_recursive=True)
wide = STEP * 6 if many else 0
st = bpy.data.collections.new("Stage"); sc.collection.children.link(st)
def put(n, d, at=(0, 0, 0)): o = bpy.data.objects.new(n, d); o.location = at; st.objects.link(o); return o
me = bpy.data.meshes.new("floor"); r = 400; me.from_pydata([(-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)], [], [(0, 1, 2, 3)]); m = bpy.data.materials.new("floor"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (0.075, 0.08, 0.09, 1); b.inputs["Roughness"].default_value = 0.6; me.materials.append(m); put("floor", me)
def lamp(n, at, look, size, power, c): l = bpy.data.lights.new(n, "AREA"); l.size, l.energy, l.color = size, power, c; put(n, l, at).rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
for k, x in enumerate([0] if not many else [-3.5, 0, 3.5]):
    lamp(f"key{k}", (x - 2.2, -2.8, 3.0), (x, -0.2, 1), 1.4, 210, (1, 0.95, 0.88)); lamp(f"fill{k}", (x + 2.4, -2.2, 2.2), (x, -0.2, 1), 1.8, 100, (0.85, 0.92, 1)); lamp(f"rim{k}", (x + 0.4, 2.6, 2.9), (x, 0, 1.2), 1.2, 190, (0.9, 0.95, 1))
w = bpy.data.worlds.new("stage"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.055, 0.06, 0.07, 1)
t_ = w.node_tree.nodes; dark, mix, ray = t_.new("ShaderNodeBackground"), t_.new("ShaderNodeMixShader"), t_.new("ShaderNodeLightPath"); dark.inputs[0].default_value = (0.006, 0.0065, 0.0075, 1); k_ = w.node_tree.links  # lights the people, but looks dark: no band above the floor
k_.new(ray.outputs["Is Camera Ray"], mix.inputs[0]); k_.new(t_["Background"].outputs[0], mix.inputs[1]); k_.new(dark.outputs[0], mix.inputs[2]); k_.new(mix.outputs[0], next(n for n in t_ if n.type == "OUTPUT_WORLD").inputs[0])
cam = bpy.data.cameras.new("camera"); cam.lens = 86 if not many else 62; cam.clip_start = 0.05; at = Vector((-1.7, -5.3, 1.45)) if not many else Vector((-1.6, -15.5, 3.0)); c = put("camera", cam, at); c.rotation_euler = (Vector((0, -0.15, 0.92)) - at).to_track_quat("-Z", "Y").to_euler(); sc.camera = c
rn = sc.render; rn.engine = "BLENDER_EEVEE"; rn.fps = 30; rn.resolution_x, rn.resolution_y, rn.resolution_percentage = (1080, 1080, 100) if not many else (1920, 720, 100); sc.eevee.taa_render_samples = 32; sc.eevee.taa_samples = 4; sc.sync_mode = "FRAME_DROP"
for o in list(sc.collection.all_objects):  # a list: changing a modifier ends a live loop early
    for m in o.modifiers:
        if m.type == "SUBSURF": m.levels = 0; m.show_viewport = False  # even at level 0 it cost 120 of 135 ms a frame
        if m.type == "SOLIDIFY": m.show_viewport = False
    if o.type in ("ARMATURE", "EMPTY"): o.hide_render = True; o.show_in_front = False
    if o.type == "ARMATURE": o.data.display_type = "WIRE"
    if o.type == "EMPTY": o.empty_display_size = 0.01
for m in bpy.data.materials:  # the light view shows the active picture, or the plain colour
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m.node_tree else None
    if not b: continue
    todo, seen, pic = [b.inputs["Base Color"]], set(), None
    while todo and not pic:
        for k in todo.pop(0).links:
            n = k.from_node
            if n.type == "TEX_IMAGE" and n.image: pic = n; break
            if n.name not in seen: seen.add(n.name); todo += [i for i in n.inputs if i.type == "RGBA"] or list(n.inputs)
    if pic: m.node_tree.nodes.active = pic
    m.diffuse_color = b.inputs["Base Color"].default_value
for s in bpy.data.screens:
    for a in s.areas:
        if a.type == "VIEW_3D": sp = a.spaces.active; sp.shading.type = "SOLID" if many else "MATERIAL"; sp.shading.use_scene_lights = sp.shading.use_scene_world = True; sp.shading.color_type = "TEXTURE"; sp.shading.show_shadows = False; sp.region_3d.view_perspective = "CAMERA"; sp.overlay.show_overlays = False
sc.frame_set(20)
for i in bpy.data.images:
    if i.source == "FILE" and not i.packed_file and i.has_data and not i.name.startswith("old "): i.pack()
lost = [i.name for i in bpy.data.images if i.source == "FILE" and not i.packed_file and i.users and not i.name.startswith("old ")]; bpy.ops.outliner.orphans_purge(do_recursive=True) if not many else None
bpy.ops.wm.save_as_mainfile(filepath=out, compress=True); print("STAGED", out, "objects", len(sc.collection.all_objects), "pictures not inside the file:", lost, flush=True)
