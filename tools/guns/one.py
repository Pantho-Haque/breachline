"""Quick look: Blender -b -P tools/guns/one.py -- out_dir id [id..]  → <id>-a.png (right, 3/4), <id>-b.png (left, 3/4)"""
import bpy, sys, os, math; from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import models
out, *ids = sys.argv[sys.argv.index("--") + 1:]
for id in ids or list(models.GUNS):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; g = models.GUNS[id](); print(id, "tris", g.tris(), "muzzle", g.at.get("muzzle"), "sight", g.at.get("sight"))
    bpy.context.view_layer.update(); pts = [o.matrix_world @ Vector(c) for o in g.col.objects if o.type == "MESH" and not o.hide_render for c in o.bound_box]; lo, hi = [Vector([f(p[k] for p in pts) for k in range(3)]) for f in (min, max)]; c = (lo + hi) / 2; L = max(hi.y - lo.y, (hi.z - lo.z) * 2.1)
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; e = w.node_tree.nodes.new("ShaderNodeTexEnvironment"); e.image = bpy.data.images.load(os.path.join(bpy.utils.system_resource("DATAFILES"), "studiolights/world/interior.exr")); hs = w.node_tree.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 0.25; w.node_tree.links.new(e.outputs[0], hs.inputs['Color']); w.node_tree.links.new(hs.outputs[0], w.node_tree.nodes["Background"].inputs[0]); w.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    def area(loc, en, size, col):
        l = bpy.data.lights.new("a", "AREA"); l.energy, l.size, l.color = en * L * L, size * L, col; o = bpy.data.objects.new("a", l); o.location = c + Vector(loc) * L; o.rotation_euler = (c - o.location).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(o)
    area((1.2, 0.5, 1.4), 45, 0.7, (1, 0.95, 0.88)); area((-1.3, 0.6, 1.2), 45, 0.7, (0.9, 0.95, 1)); area((0, -1.4, 0.6), 25, 0.6, (1, 0.85, 0.7)); area((0, 0.2, -1.2), 8, 1, (0.8, 0.9, 1))
    cam = bpy.data.cameras.new("c"); cam.lens = 85; cam.clip_start = 0.01; co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
    r = sc.render; r.engine = "BLENDER_EEVEE"; r.resolution_x, r.resolution_y = 1500, 800; r.film_transparent = False; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.eevee.taa_render_samples = 24; sc.eevee.use_raytracing = True
    bg = w.node_tree; lp = bg.nodes.new("ShaderNodeLightPath"); b2 = bg.nodes.new("ShaderNodeBackground"); b2.inputs[0].default_value = (0.105, 0.11, 0.12, 1); mx = bg.nodes.new("ShaderNodeMixShader"); bg.links.new(lp.outputs[0], mx.inputs[0]); bg.links.new(bg.nodes["Background"].outputs[0], mx.inputs[1]); bg.links.new(b2.outputs[0], mx.inputs[2]); bg.links.new(mx.outputs[0], bg.nodes["World Output"].inputs[0])
    for tag, d in (("a", Vector((1, 0.28, 0.24))), ("b", Vector((-1, 0.18, 0.3)))):
        co.location = c + d.normalized() * L * 2.7; co.rotation_euler = (c - co.location).to_track_quat("-Z", "Y").to_euler(); r.filepath = os.path.join(out, f"{id}-{tag}.png"); bpy.ops.render.render(write_still=True)
