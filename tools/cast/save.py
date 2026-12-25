# Last step: export every finished character for the game, and save the whole scene. All land in assets-src/ (not committed).
import bpy, os
out = "/Users/guess/Desktop/mine/breachline/assets-src/cast"
for n in [n for n in ("rider", "mama", "helper", "guard", "ammu", "news") if n in bpy.data.collections]:
    col, rig = bpy.data.collections[n], bpy.data.objects[n + "_rig"]; os.makedirs(f"{out}/{n}", exist_ok=True); rig.hide_set(False)
    pose, x = {b.name: b.matrix_basis.copy() for b in rig.pose.bones}, rig.location.x  # export at rest, in the middle
    for b in rig.pose.bones: b.matrix_basis.identity()
    rig.location.x = 0; bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects: o.select_set(o.name in col.objects and o.name != n + "_body" and not o.hide_get())
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(filepath=f"{out}/{n}/model.glb", use_selection=True, export_apply=True, export_animations=False)
    for b in rig.pose.bones: b.matrix_basis = pose[b.name]
    rig.location.x = x; rig.hide_set(True); print(n, os.path.getsize(f"{out}/{n}/model.glb") // 1024, "KB")
bpy.ops.object.select_all(action="DESELECT"); bpy.ops.wm.save_as_mainfile(filepath=out + "/cast.blend", copy=True)
