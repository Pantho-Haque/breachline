# Studio pictures of the rider: OUT (folder) gets front.png, back.png and face.png.
import bpy, math
from mathutils import Vector
OUT = globals().get("OUT", "/tmp"); SHOTS = globals().get("SHOTS", ("front", "back", "side", "face"))
sc = bpy.context.scene; old = bpy.data.collections.get("studio")
if old:
    for o in list(old.objects): bpy.data.objects.remove(o)
    bpy.data.collections.remove(old)
st = bpy.data.collections.new("studio"); sc.collection.children.link(st)
for o in sc.objects: o.hide_render = o.name not in bpy.data.collections["rider"].objects or o.name == "rider_body"
def lamp(at, size, power, rgb):
    l = bpy.data.lights.new("studio", "AREA"); l.size, l.energy, l.color = size, power, rgb; o = bpy.data.objects.new("studio", l); o.location = at
    o.rotation_euler = (Vector((0, 0, 1.2)) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); st.objects.link(o)
lamp((-1.8, -2.4, 2.6), 1.2, 110, (1, 0.93, 0.84)); lamp((2.4, -1.6, 1.6), 2, 35, (0.8, 0.88, 1)); lamp((1.2, 2.4, 2.6), 1, 130, (0.85, 0.92, 1)); lamp((-1.6, 2.2, 2.0), 1.4, 60, (1, 0.9, 0.8))
cd = bpy.data.cameras.new("studio"); cam = bpy.data.objects.new("studio", cd); st.objects.link(cam); sc.camera = cam
sc.render.image_settings.file_format = "PNG"; sc.render.resolution_percentage = 100
for name, at, look, lens, res in (("front", (-1.5, -4.2, 1.45), (0, 0, 0.92), 62, (900, 1100)), ("back", (1.9, 4.0, 1.7), (0, 0, 0.92), 62, (900, 1100)), ("side", (-4.6, -0.1, 1.45), (0, 0.03, 1.38), 130, (900, 1100)), ("skin", (-0.30, -0.95, 1.63), (0, -0.08, 1.60), 135, (1200, 1300)), ("skin_side", (-0.95, -0.35, 1.62), (0, -0.06, 1.60), 125, (1200, 1300)), ("face", (-0.42, -1.15, 1.62), (0, 0, 1.56), 75, (900, 1100))):
    if name not in SHOTS: continue
    cam.location = at; cam.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); cd.lens = lens
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = f"{OUT}/{name}.png"; bpy.ops.render.render(write_still=True)
st.hide_viewport = True
