# Pictures of the cast: WHO (names), KIND "body", "face" or "all" (everyone in one picture), OUT folder.
import bpy, math
from mathutils import Vector
OUT = globals().get("OUT", "/tmp"); KIND = globals().get("KIND", "all"); ALL = ["guard", "helper", "rider", "mama", "ammu", "news"]; WHO = globals().get("WHO", ALL)
sc = bpy.context.scene; old = bpy.data.collections.get("studio")
if old:
    for o in list(old.objects): bpy.data.objects.remove(o)
    bpy.data.collections.remove(old)
st = bpy.data.collections.new("studio"); sc.collection.children.link(st); have = [n for n in ALL if n in bpy.data.collections]
def lamp(at, look, size, power, rgb):
    l = bpy.data.lights.new("studio", "AREA"); l.size, l.energy, l.color = size, power, rgb; o = bpy.data.objects.new("studio", l); o.location = at; o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); st.objects.link(o)
cd = bpy.data.cameras.new("studio"); cam = bpy.data.objects.new("studio", cd); st.objects.link(cam); sc.camera = cam; sc.render.image_settings.file_format = "PNG"; sc.render.resolution_percentage = 100
def show(names):
    keep = {o.name for n in names for o in bpy.data.collections[n].objects if not o.name.endswith("_body")} | {o.name for o in st.objects}
    for o in sc.objects: o.hide_render = o.name not in keep
def shot(name, at, look, lens, res):
    cam.location = at; cam.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); cd.lens = lens; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = f"{OUT}/{name}.png"; bpy.ops.render.render(write_still=True)
def lights(x, k=1.0):
    lamp((x - 1.8, -2.4, 2.6), (x, 0, 1.2), 1.2 * k, 110 * k * k, (1, 0.93, 0.84)); lamp((x + 2.4, -1.6, 1.6), (x, 0, 1.2), 2 * k, 35 * k * k, (0.8, 0.88, 1)); lamp((x + 1.2, 2.4, 2.6), (x, 0, 1.2), k, 130 * k, (0.85, 0.92, 1))
if KIND == "all":
    show(have); xs = [bpy.data.objects[n + "_rig"].location.x for n in have]; m = (min(xs) + max(xs)) / 2
    for x in (m - 1.6, m + 1.6): lights(x, 1.0)
    w = max(xs) - min(xs) + 1.3; shot("all", (m, -9, 1.35), (m, 0, 0.92), 36 * 9 / w, (2000, int(2000 * 2.1 / w)))
else:
    for n in WHO:
        x = bpy.data.objects[n + "_rig"].location.x; show([n]); before = set(st.objects); lights(x); h = bpy.data.objects[n + "_rig"].data.bones["mixamorig:Head"].head_local.z + 0.07
        if KIND == "body": shot(n + "_front", (x - 1.3, -4.3, 1.4), (x, 0, 0.92), 78, (640, 1100)); shot(n + "_back", (x + 1.9, 4.0, 1.5), (x, 0, 0.92), 78, (640, 1100))
        else: shot(n + "_face", (x - 0.36, -1.12, h + 0.04), (x, -0.05, h), 100, (900, 1100))
        for o in set(st.objects) - before: bpy.data.objects.remove(o)
st.hide_viewport = True
