# Point the live Blender's view at the rider: VIEW = FRONT, BACK, LEFT, RIGHT or a 3/4 "HERO" view.
import bpy, os, math
from mathutils import Euler
VIEW = globals().get("VIEW", "HERO")
objs = [o for o in bpy.data.collections["rider"].objects if o.type == "MESH" and not o.hide_get()]
for o in bpy.context.selected_objects: o.select_set(False)
for o in objs: o.select_set(True)
win = bpy.context.window_manager.windows[0]
area = next(a for a in win.screen.areas if a.type == "VIEW_3D"); region = next(r for r in area.regions if r.type == "WINDOW")
with bpy.context.temp_override(window=win, area=area, region=region):
    if VIEW == "HERO": area.spaces.active.region_3d.view_rotation = Euler((math.radians(80), 0, math.radians(-30))).to_quaternion()
    else: bpy.ops.view3d.view_axis(type=VIEW)
    bpy.ops.view3d.view_selected()
bpy.data.objects["rider_rig"].hide_set(True)
