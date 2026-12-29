"""All the guns in one Blender file, to look at and approve.
  build: Blender -b -P tools/guns/gallery.py -- build      (also copies each finished gun into blender-final/guns, the folder to keep)
  look:  Blender blender-final/guns/guns.blend -P tools/guns/gallery.py   (sidebar, "Guns": pick a gun, then a clip)"""
import bpy, json, os, sys
HD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/guns/hd"); FINAL = os.path.join(HD, "../../../blender-final/guns"); FILE = os.path.join(FINAL, "guns.blend")
ORDER = ["pip", "needle", "hornet", "wasp", "brute", "ranger", "lancer", "halberd", "kite", "longbow", "gale", "mauler", "knife"]


def build():
    os.makedirs(FINAL, exist_ok=True); bpy.context.preferences.filepaths.save_version = 0  # no .blend1 beside the finished files
    for id in ORDER:  # a plain copy would look for its pictures in the wrong folder and open pink: they go inside
        bpy.ops.wm.open_mainfile(filepath=os.path.join(HD, id + ".blend"), load_ui=False); bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(FINAL, id + ".blend"), compress=True, copy=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); first = bpy.context.scene; bpy.context.preferences.filepaths.save_version = 0
    for id in ORDER:
        with bpy.data.libraries.load(os.path.join(HD, id + ".blend")) as (src, got): got.scenes = [id.capitalize()]
    for kind in (bpy.data.images, bpy.data.materials):  # every file brought its own copy of the hands' and range's
        base = {}
        for d in sorted(kind, key=lambda d: d.name):
            n = d.name[:-4] if d.name[-4:-3] == "." and d.name[-3:].isdigit() else d.name
            if n in base and kind is bpy.data.images: d.user_remap(base[n]); kind.remove(d)
            else: base.setdefault(n, d)
    bpy.context.window.scene = bpy.data.scenes["Pip"]; bpy.data.scenes.remove(first); bpy.data.orphans_purge(do_recursive=True); bpy.ops.wm.save_as_mainfile(filepath=FILE, compress=True)
    print("GALLERY", [s.name for s in bpy.data.scenes], os.path.getsize(FILE) // 1000000, "MB")


class PickGun(bpy.types.Operator):
    bl_idname, bl_label = "guns.pick", "Pick gun"; name: bpy.props.StringProperty()
    def execute(self, c): c.window.scene = bpy.data.scenes[self.name]; look(c.window); bpy.ops.guns.clip(name=""); return {"FINISHED"}
class PickClip(bpy.types.Operator):
    bl_idname, bl_label = "guns.clip", "Play clip"; name: bpy.props.StringProperty()
    def execute(self, c):
        s = c.scene; a, b = json.loads(s["clips"]).get(self.name, (0, 0)); s.use_preview_range = bool(b)
        if b: s.frame_preview_start, s.frame_preview_end = int(a * 60) + 1, int(b * 60) + 1
        s.frame_set(int(a * 60) + 1)
        if not c.screen.is_animation_playing: bpy.ops.screen.animation_play()
        return {"FINISHED"}
class Panel(bpy.types.Panel):
    bl_idname, bl_label, bl_space_type, bl_region_type, bl_category = "VIEW3D_PT_guns", "Guns", "VIEW_3D", "UI", "Guns"
    def draw(self, c):
        g = self.layout.grid_flow(columns=2, align=True)
        for n in ORDER: n = n.capitalize(); g.operator("guns.pick", text=n, depress=c.scene.name == n).name = n
        if "clips" not in c.scene: return
        self.layout.label(text=f"{c.scene['title']}: {c.scene['tris']:,} triangles"); g = self.layout.grid_flow(columns=2, align=True); g.operator("guns.clip", text="Everything").name = ""
        for n in json.loads(c.scene["clips"]): g.operator("guns.clip", text=n).name = n


def look(win):
    win.scene.sync_mode = "FRAME_DROP"  # real speed, even when drawing is slower
    for a in win.screen.areas:
        if a.type == "VIEW_3D":
            v = a.spaces.active; v.shading.type = "RENDERED"; v.overlay.show_overlays = False; v.show_gizmo = False; v.show_region_ui = True; v.region_3d.view_perspective = "CAMERA"; v.lock_camera = False
            win.scene.camera.data.passepartout_alpha = 1  # only what the player sees
            with bpy.context.temp_override(window=win, area=a, region=next(r for r in a.regions if r.type == "WINDOW")): bpy.ops.view3d.view_center_camera()
            for r in a.regions:
                if r.type == "UI":
                    try: r.active_panel_category = "Guns"
                    except Exception: pass


if "build" in sys.argv: build()
elif not bpy.app.background:
    for k in (PickGun, PickClip, Panel): bpy.utils.register_class(k)
    bpy.app.timers.register(lambda: look(bpy.context.window_manager.windows[0]), first_interval=1.5)
