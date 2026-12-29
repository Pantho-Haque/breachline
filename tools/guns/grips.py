"""Close-up pictures and a measured check of a gun's home grips, without baking its clips.
  Blender -b -P tools/guns/grips.py -- outdir id [id ...]
Prints every joint in degrees, how far each finger bone's skin is from the gun (mm), and the wrists; "BAD" marks what no hand does."""
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import show, hands
from mathutils import Matrix, Vector
D = math.degrees


def wrist(h, q, fore):
    """Bend toward the palm (+) or the back (-), and toward the thumb (+) or the little finger (-), degrees. fore: elbow to wrist."""
    v = q.inverted() @ fore.normalized(); return D(math.atan2(v.dot(h.p) * -1, v.dot(h.f))), D(math.atan2(v.dot(h.t) * -1, v.dot(h.f)))


def report(s, side, hold, skip=()):
    h = hands.HANDS[side]; part = hold.part; every = s.solid([k for k in s.g.parts if k not in ("shell", "loader")], part); bad = 0
    for n in (*hands.FINGERS, "Thumb"):
        a = hold.fingers[n]; pts, acc, gaps = h.points(n, a, hold.q, hold.w), hold.q, []
        for i, j in enumerate(h.joints(n, a)): acc = acc @ j; gaps.append(min(every.at(pts[i] + acc @ v) for v in h.skin[f"{n}{i + 1}"]) * 1000)
        note = "" if n in skip or n == "Thumb" else " BAD flat" if a[1] + a[2] + a[3] < hands.R(75) else " BAD hook" if a[3] > a[2] * 1.1 + 0.15 else " BAD off" if min(gaps[1:]) > 3 else ""; bad += bool(note)
        print(f"  {side[0]} {n:6} spread {D(a[0]):4.0f}  bends {D(a[1]):4.0f} {D(a[2]):4.0f} {D(a[3]):4.0f}  gaps {' '.join(f'{g:5.1f}' for g in gaps)}{note}")
    return bad


def main(out, ids):
    os.makedirs(out, exist_ok=True)
    for id in ids:
        bpy.ops.wm.read_factory_settings(use_empty=True); hands.order.clear(); s = show.Show(id); bpy.context.view_layer.update(); show.holds(s)
        for side in s.plan: s.plan[side] = [(-1, 1e9, s.R if side == "Right" else s.L, Vector())]
        s.t = 2 / 60; s.begin("hold"); s.end(s.t); s.bake(); sc = s.sc; sc.frame_set(1); print("GRIP", id, "trigger", s.misses)
        for side, hold in (("Right", s.R), ("Left", s.L)):
            if hold.part: report(s, side, hold, ("Index",) if side == "Right" and id != "knife" else ())
            m = {b.name: hands.rig.matrix_world @ b.matrix for b in hands.rig.pose.bones}; P = hands.P + side; h = hands.HANDS[side]; q = (m[P + "Hand"].to_quaternion() @ hands.rest[P + "Hand"].to_quaternion().inverted()); w = wrist(h, q, m[P + "Hand"].translation - m[P + "ForeArm"].translation)
            print(f"  {side[0]} wrist bend {w[0]:.0f} side {w[1]:.0f}{' BAD' if abs(w[0]) > 60 or not -32 < w[1] < 22 else ''}")
        r = sc.render; r.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "MATERIAL"; sc.display.shading.show_cavity = True; sc.display.shading.show_shadows = False; r.resolution_x = r.resolution_y = 480; r.film_transparent = False
        for o in s.sc.objects:
            if o.name.startswith(("range_", "stage", "floor", "wall")): o.hide_render = True
        root = s.g.parts["root"].matrix_world.copy(); cam = bpy.data.objects.new("look", bpy.data.cameras.new("look")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = "ORTHO"; cam.data.ortho_scale = 0.30; cam.data.clip_start = 0.001
        for side in ("Left", "Right"):
            m = hands.rig.matrix_world @ hands.rig.pose.bones[hands.P + side + "HandMiddle1"].matrix
            for i, d in enumerate(((-1, 0.0, 0.05), (1, 0.0, 0.05), (-0.3, 0.7, -0.8), (-0.2, -0.75, 0.7))):
                d = (root.to_3x3() @ Vector(d)).normalized(); cam.matrix_world = Matrix.Translation(m.translation + d * 0.6) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4(); r.filepath = f"{out}/{id}-{side[0]}{i}.png"; cam.data.clip_start = 0.35; bpy.ops.render.render(write_still=True)


if __name__ == "__main__": a = sys.argv[sys.argv.index("--") + 1:]; main(a[0], a[1:])
