# Turn the skin's layers into three images the game can load: colour, roughness, normal. Run after rider.py; save.py then exports them.
import bpy, os, time
SIZE = globals().get("SIZE", 2048); out = "/Users/guess/Desktop/mine/breachline/assets-src/cast/rider/textures"; os.makedirs(out, exist_ok=True)
sc, sk, layers = bpy.context.scene, bpy.data.objects["rider_skin"], bpy.data.materials["rider_skin"]; t0 = time.time()
for o in bpy.context.selected_objects: o.select_set(False)
sk.hide_set(False); sk.hide_render = False; sk.select_set(True); bpy.context.view_layer.objects.active = sk
uv = sk.data.uv_layers
if "game" not in uv:  # only head and arms are left: give them the whole picture, the face most of it
    uv["UVMap"].active_render = True; uv.new(name="game"); uv.active = uv["game"]
    for p in sk.data.polygons:
        head = all(abs(sk.data.vertices[i].co.x) < 0.16 for i in p.vertices)
        for l in p.loop_indices: uv["game"].data[l].uv = uv["UVMap"].data[l].uv * (1.9 if head else 1.0)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.004); bpy.ops.object.mode_set(mode="OBJECT")
uv.active = uv["game"]; sk.data.materials[0] = layers
for n in layers.node_tree.nodes:  # the photo keeps using its own layout
    if n.type == "TEX_IMAGE" and n.image and "skins/" in n.image.filepath.replace("\\", "/") and not n.inputs[0].is_linked:
        u = layers.node_tree.nodes.new("ShaderNodeUVMap"); u.uv_map = "UVMap"; layers.node_tree.links.new(u.outputs[0], n.inputs[0])
sc.render.engine = "CYCLES"; sc.cycles.samples = 1; sc.cycles.device = "CPU"
target = layers.node_tree.nodes.new("ShaderNodeTexImage"); layers.node_tree.nodes.active = target; done = {}
bsdf = layers.node_tree.nodes["Principled BSDF"]; sss = bsdf.inputs["Subsurface Weight"].default_value; bsdf.inputs["Subsurface Weight"].default_value = 0
try:
    for kind, name in (("DIFFUSE", "color"), ("ROUGHNESS", "roughness"), ("NORMAL", "normal")):
        old = bpy.data.images.get("rider_skin_" + name)
        if old: bpy.data.images.remove(old)
        im = bpy.data.images.new("rider_skin_" + name, SIZE, SIZE); im.colorspace_settings.name = "sRGB" if name == "color" else "Non-Color"; target.image = im
        bpy.ops.object.bake(type=kind, pass_filter={"COLOR"} if kind == "DIFFUSE" else set(), margin=12, use_clear=True)
        im.filepath_raw = f"{out}/skin_{name}.png"; im.file_format = "PNG"; im.save(); done[name] = im
finally:
    layers.node_tree.nodes.remove(target); bsdf.inputs["Subsurface Weight"].default_value = sss; sc.render.engine = "BLENDER_EEVEE"
m = bpy.data.materials.get("rider_skin_game") or bpy.data.materials.new("rider_skin_game"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
b, o = nt.nodes.new("ShaderNodeBsdfPrincipled"), nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(b.outputs[0], o.inputs[0]); u = nt.nodes.new("ShaderNodeUVMap"); u.uv_map = "game"
for name, im in done.items():
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = im; nt.links.new(u.outputs[0], t.inputs[0])
    if name == "normal": k = nt.nodes.new("ShaderNodeNormalMap"); k.uv_map = "game"; nt.links.new(t.outputs[0], k.inputs["Color"]); nt.links.new(k.outputs[0], b.inputs["Normal"])
    else: nt.links.new(t.outputs[0], b.inputs["Base Color" if name == "color" else "Roughness"])
layers.use_fake_user = True; sk.data.materials[0] = m; uv["game"].active_render = True
print("baked", SIZE, round(time.time() - t0, 1), "s", {f: os.path.getsize(f"{out}/{f}") // 1024 for f in os.listdir(out)}, "KB")
