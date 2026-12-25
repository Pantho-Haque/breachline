# Step 1 of a character: the body on a Mixamo skeleton. Run in the live Blender: python3 tools/blender/live.py run tools/cast/body.py
import bpy
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

name = "rider"
old = bpy.data.collections.get(name)
if old:  # start over
    for o in list(old.objects): bpy.data.objects.remove(o)
    bpy.data.collections.remove(old)
col = bpy.data.collections.new(name)
bpy.context.scene.collection.children.link(col)
for o in bpy.context.view_layer.objects: o.hide_set(True)
bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[col.name]
m = TargetService.get_default_macro_info_dict()
m.update(gender=1.0, age=0.5, muscle=0.42, weight=0.5, height=0.5, proportions=0.5)
m["race"] = {"asian": 0.34, "caucasian": 0.46, "african": 0.2}
body = HumanService.create_human(macro_detail_dict=m)
body.name = name + "_body"
# An invented face, nobody's portrait: common South Asian features, then a sarcastic look (one eyebrow up, half a smile, tired eyes).
import os
from bl_ext.blender_org.mpfb.services import targetservice
ROOT = os.path.join(os.path.dirname(os.path.dirname(targetservice.__file__)), "data", "targets")
FACE = {"nose/nose-hump-incr": 0.35, "nose/nose-width3-incr": 0.35, "nose/nose-point-down": 0.25, "nose/nose-volume-incr": 0.3,
    "eyebrows/eyebrows-trans-down": 0.3, "chin/chin-width-decr": 0.25, "chin/chin-prominent-incr": 0.2, "head/head-oval": 0.4,
    "mouth/mouth-lowerlip-volume-incr": 0.4, "mouth/mouth-laugh-lines-in": 0.5, "nose/nose-trans-in": 0.12, "mouth/mouth-trans-out": 0.1,
    **{f"cheek/{s}-cheek-bones-incr": 0.35 for s in "lr"}, **{f"cheek/{s}-cheek-volume-decr": 0.35 for s in "lr"},
    **{f"eyes/{s}-eye-bag-incr": 0.6 for s in "lr"}, **{f"eyes/{s}-eye-scale-incr": 0.2 for s in "lr"}}
MOOD = {"eyebrows-left-up": 0.9, "eyebrows-right-down": 0.45, "eye-right-slit": 0.45, "eye-left-slit": 0.2, "mouth-corner-puller": 0.4, "mouth-compression": 0.25, "nose-left-elevation": 0.2}
missing = []
for n, v in [*FACE.items(), *((f"expression/units/caucasian/{k}", v) for k, v in MOOD.items())]:
    f = next((os.path.join(ROOT, n + e) for e in (".target.gz", ".target") if os.path.exists(os.path.join(ROOT, n + e))), None)
    if f: TargetService.load_target(body, f, weight=v, name=n.replace("/", "-")[-60:])
    else: missing.append(n)
print("missing targets", missing)
rig = HumanService.add_builtin_rig(body, "mixamo")
rig.name = name + "_rig"
print("macro", m)
print("height", round(body.dimensions.z, 2), "faces", len(body.data.polygons), "bones", len(rig.data.bones), [b.name for b in rig.data.bones][:4])
print("groups", [g.name for g in body.vertex_groups if "mixamo" not in g.name.lower()][:90])
print("collection", [o.name for o in col.objects])
skin = bpy.data.materials.new(name + "_skin"); skin.diffuse_color = (0.42, 0.24, 0.14, 1)
skin.use_nodes = True
skin.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.36, 0.19, 0.11, 1)
skin.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.6
body.data.materials.clear(); body.data.materials.append(skin)
win = bpy.context.window_manager.windows[0]
area = next(a for a in win.screen.areas if a.type == "VIEW_3D"); region = next(r for r in area.regions if r.type == "WINDOW")
area.spaces.active.shading.type = "MATERIAL"; area.spaces.active.overlay.show_overlays = False
rig.hide_set(True)
for o in bpy.context.selected_objects: o.select_set(False)
body.select_set(True)
with bpy.context.temp_override(window=win, area=area, region=region):
    bpy.ops.view3d.view_axis(type="FRONT"); bpy.ops.view3d.view_selected()
