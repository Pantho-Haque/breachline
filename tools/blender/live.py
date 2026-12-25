"""Live link: build models in an open Blender, one step at a time.

  python3 tools/blender/live.py open             start Blender with the link on
  python3 tools/blender/live.py run step.py      run a script inside that Blender, print its output
  python3 tools/blender/live.py shot out.png     save a picture of the 3D view

Steps pass through a private folder (only this user can write there); nothing listens on the network.
"""
import contextlib, io, os, subprocess, sys, time, traceback

BOX = os.path.expanduser("~/.breachline-blender")
CMD, OUT = os.path.join(BOX, "cmd.py"), os.path.join(BOX, "out.txt")

SHOT = """
import bpy
win = bpy.context.window_manager.windows[0]
area = next(a for a in win.screen.areas if a.type == "VIEW_3D")
region = next(r for r in area.regions if r.type == "WINDOW")
r = bpy.context.scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = 1280, 960, 100
r.image_settings.file_format = "PNG"
old, r.filepath = r.filepath, {path!r}
with bpy.context.temp_override(window=win, area=area, region=region):
    bpy.ops.render.opengl(write_still=True, view_context=True)
r.filepath = old
print("saved", {path!r})
"""


def put(path, text):
    with open(path + ".tmp", "w") as f:
        f.write(text)
    os.replace(path + ".tmp", path)  # atomic: the other side never reads half a file


def poll():  # inside Blender
    import bpy
    if os.path.exists(CMD):
        with open(CMD) as f:
            code = f.read()
        os.remove(CMD)
        buf, status = io.StringIO(), "OK"
        with contextlib.redirect_stdout(buf):
            try:
                exec(compile(code, "step", "exec"), {"__name__": "__main__", "bpy": bpy})
            except BaseException:
                status = "ERROR"
                traceback.print_exc(file=buf)
        put(OUT, status + "\n" + buf.getvalue())
    return 0.2


def send(code, wait=110):
    for p in (CMD, OUT):
        if os.path.exists(p):
            os.remove(p)
    put(CMD, code)
    end = time.time() + wait
    while time.time() < end:
        if os.path.exists(OUT):
            with open(OUT) as f:
                status, _, text = f.read().partition("\n")
            print(text, end="")
            return 0 if status == "OK" else 1
        time.sleep(0.1)
    if os.path.exists(CMD):
        os.remove(CMD)  # never picked up: don't let it run later by surprise
        print("Blender did not answer. Is it open with the link on?")
    else:
        print("The step is still running in Blender.")
    return 1


def main(args):
    if args[:1] == ["open"]:
        return subprocess.call(["open", "-n", "-a", "Blender", "--args", "--python", os.path.abspath(__file__)])
    if len(args) == 2 and args[0] == "run":
        with open(args[1]) as f:
            return send(f.read())
    if len(args) == 2 and args[0] == "shot":
        return send(SHOT.format(path=os.path.abspath(args[1])))
    print(__doc__)
    return 2


os.makedirs(BOX, mode=0o700, exist_ok=True)
os.chmod(BOX, 0o700)
try:
    import bpy
except ImportError:
    sys.exit(main(sys.argv[1:]))
bpy.app.timers.register(poll, persistent=True)
print("Breachline live link is on")
