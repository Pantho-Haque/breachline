"""All the guns in one Blender file, to look at and approve.
  build: Blender -b -P tools/guns/gallery.py -- build      (also copies each finished gun into blender-final/guns, the folder to keep)
  look:  Blender blender-final/guns/guns.blend -P tools/guns/gallery.py   (sidebar, "Guns": pick a gun and it is drawn, with its sound; or pick a clip)"""
import bpy, json, os, sys
HD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/guns/hd"); FINAL = os.path.join(HD, "../../../blender-final/guns"); FILE = os.path.join(FINAL, "guns.blend")
ORDER = ["pip", "needle", "hornet", "wasp", "brute", "ranger", "lancer", "halberd", "kite", "longbow", "gale", "mauler", "knife"]


def see():  # the file itself opens looking through the player's eyes; without the buttons nothing could unlock the view, so there it is free to turn
    w = bpy.context.window_manager.windows[0]; look(w)
    for a in w.screen.areas:
        if a.type == "VIEW_3D": v = a.spaces.active; v.region_3d.lock_rotation = False; v.shading.type = "MATERIAL"; v.shading.use_scene_lights = v.shading.use_scene_world = True  # "RENDERED" is not kept in a file


def build():
    os.makedirs(FINAL, exist_ok=True); bpy.context.preferences.filepaths.save_version = 0  # no .blend1 beside the finished files
    for id in ORDER:  # a plain copy would look for its pictures in the wrong folder and open pink: they go inside
        bpy.ops.wm.open_mainfile(filepath=os.path.join(HD, id + ".blend"), load_ui=False); bpy.ops.file.pack_all(); see(); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(FINAL, id + ".blend"), compress=True, copy=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); first = bpy.context.scene; bpy.context.preferences.filepaths.save_version = 0
    for id in ORDER:
        with bpy.data.libraries.load(os.path.join(HD, id + ".blend")) as (src, got): got.scenes = [id.capitalize()]
    for kind in (bpy.data.images, bpy.data.materials):  # every file brought its own copy of the hands' and range's
        base = {}
        for d in sorted(kind, key=lambda d: d.name):
            n = d.name[:-4] if d.name[-4:-3] == "." and d.name[-3:].isdigit() else d.name
            if n in base and kind is bpy.data.images: d.user_remap(base[n]); kind.remove(d)
            else: base.setdefault(n, d)
    bpy.context.window.scene = bpy.data.scenes["Pip"]; bpy.data.scenes.remove(first); bpy.data.orphans_purge(do_recursive=True); see(); bpy.ops.wm.save_as_mainfile(filepath=FILE, compress=True)
    print("GALLERY", [s.name for s in bpy.data.scenes], os.path.getsize(FILE) // 1000000, "MB")


REST = 0.7  # seconds
LOADED = set()
class PickGun(bpy.types.Operator):
    bl_idname, bl_label = "guns.pick", "Pick gun"; name: bpy.props.StringProperty()
    def execute(self, c): c.window.scene = bpy.data.scenes[self.name]; look(c.window); bpy.ops.guns.clip(name="draw"); return {"FINISHED"}  # as in the game: switching to a gun draws it
class Tour(bpy.types.Operator):
    """Every weapon drawn, one after another, once"""
    bl_idname, bl_label = "guns.tour", "Draw them all"
    def execute(self, c):
        left, now = list(ORDER), {"seen": 0}
        def step():  # the next one only when this one has been played to its end: the first showing of a gun takes a moment to load
            w = bpy.context.window_manager.windows[0]; f = w.scene.frame_current
            if "end" in now and w.scene.name == now["name"] and now["seen"] <= f < now["end"]: now["seen"] = f; return 0.05
            if not left or "name" in now and w.scene.name != now["name"]: return None  # done, or another gun was picked by hand
            n = left.pop(0).capitalize()
            with bpy.context.temp_override(window=w, screen=w.screen): bpy.ops.guns.pick(name=n)
            now.update(name=n, seen=0, end=w.scene.frame_preview_end - 12); return 0.05
        bpy.app.timers.register(step); return {"FINISHED"}
class Free(bpy.types.Operator):
    """Turn the view freely around the gun, or go back to the player's eyes"""
    bl_idname, bl_label = "guns.free", "Look around"
    def execute(self, c): look(c.window, c.space_data.region_3d.lock_rotation); return {"FINISHED"}
class PickClip(bpy.types.Operator):
    bl_idname, bl_label = "guns.clip", "Play clip"; name: bpy.props.StringProperty()
    def execute(self, c):
        s = c.scene; a, b = json.loads(s["clips"]).get(self.name, (0, 0)); s.use_preview_range = bool(b); b += REST if self.name == "draw" else 0  # it is held a moment before it is drawn again
        if b: s.frame_preview_start, s.frame_preview_end = int(a * 60) + 1, int(b * 60) + 1
        if c.screen.is_animation_playing: bpy.ops.screen.animation_cancel(restore_frame=False)  # the sound clock belongs to the gun before: left running, the new one stands still
        if s.name not in LOADED:  # shown once in full first, so loading does not eat the start of the movement
            LOADED.add(s.name)
            for f in (0.45, 0.6, 0.9): s.frame_set(int((a + f) * 60)); bpy.ops.wm.redraw_timer(type="DRAW_WIN_SWAP", iterations=1)
        s.frame_set(int(a * 60) + 1); bpy.ops.wm.redraw_timer(type="DRAW_WIN_SWAP", iterations=1); bpy.ops.screen.animation_play()
        return {"FINISHED"}
class Panel(bpy.types.Panel):
    bl_idname, bl_label, bl_space_type, bl_region_type, bl_category = "VIEW3D_PT_guns", "Guns", "VIEW_3D", "UI", "Guns"
    def draw(self, c):
        eyes = c.space_data.region_3d.lock_rotation; self.layout.operator("guns.tour", icon="PLAY"); self.layout.operator("guns.free", text="Look around" if eyes else "Back to the player's eyes", icon="ORIENTATION_GIMBAL" if eyes else "CAMERA_DATA"); g = self.layout.grid_flow(columns=2, align=True)
        for n in ORDER: n = n.capitalize(); g.operator("guns.pick", text=n, depress=c.scene.name == n).name = n
        if "clips" not in c.scene: return
        self.layout.label(text=f"{c.scene['title']}: {c.scene['tris']:,} triangles"); g = self.layout.grid_flow(columns=2, align=True); g.operator("guns.clip", text="Everything").name = ""
        for n in json.loads(c.scene["clips"]): g.operator("guns.clip", text=n).name = n


def look(win, free=False):
    """The view through the player's eyes. A swipe on the trackpad must not turn it away: turning is locked, until "Look around" frees it."""
    win.scene.sync_mode = "AUDIO_SYNC"  # real speed and in step with the sound, even when drawing is slower
    win.scene.camera.data.passepartout_alpha = 1  # only what the player sees
    if not bpy.app.background:  # lighter while it is watched live, twice as smooth; the files keep the full quality
        s = win.scene; s.render.preview_pixel_size = "2"; s.eevee.shadow_resolution_scale = 0.25; s.eevee.shadow_ray_count = 1; s.eevee.shadow_step_count = 2
        for o in s.objects:
            if o.type == "LIGHT": o.data.use_shadow = o.name.startswith("key")
    for a in win.screen.areas:
        if a.type == "VIEW_3D":
            v = a.spaces.active; e = v.region_3d; v.shading.type = "RENDERED"; v.overlay.show_overlays = False; v.show_gizmo = False; v.show_region_ui = True; v.lock_camera = False; v.use_local_camera = False
            e.lock_rotation = False
            if not free: e.view_perspective = "CAMERA"; e.view_camera_offset = (0, 0); e.view_camera_zoom = 29.29  # the picture as wide as the window
            e.lock_rotation = not free
            for r in a.regions:
                if r.type == "UI":
                    try: r.active_panel_category = "Guns"
                    except Exception: pass


if "build" in sys.argv: build()
elif not bpy.app.background:
    for k in (PickGun, PickClip, Tour, Free, Panel): bpy.utils.register_class(k)
    bpy.app.timers.register(lambda: bpy.ops.guns.tour() and None, first_interval=2)
