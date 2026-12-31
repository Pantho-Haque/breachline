"""Animates one gun in the player's hands and saves it as a scene: assets-src/guns/hd/<id>.blend
  Blender -b -P tools/guns/show.py -- id [stills_dir]      (DRAFT=dir: only the draw, saved there instead, to try a change quickly)
Every clip follows the game's own numbers (packages/game/src/data.ts): shots at the weapon's rate, reloads in its reload time.
Nothing slides: a hand on a part is kept in that part's space, so it goes where the part goes.
Clips, their times and the sound cues are kept in the scene ("clips", "cues") for the game to read."""
import bisect, bpy, json, math, os, random, sys
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import draws, hands, kit, models, sounds, stage
from hands import FINGERS, OPENED, RELAX, P, R
DRAFT = os.environ.get("DRAFT"); OUT = DRAFT or os.path.join(HERE, "../../assets-src/guns/hd"); FPS = 60
RULES = {  # rate (shots a second), rounds, reload seconds, shots in the automatic clip, zoomed lens
    "pip": (6.75, 12, 1.5, 4), "needle": (3.5, 8, 1.7, 3), "hornet": (16, 22, 2.0, 12), "wasp": (13, 30, 2.2, 10), "brute": (1.1, 6, 2.6, 2), "ranger": (9, 20, 2.4, 6), "lancer": (10.5, 25, 2.5, 8), "halberd": (11.5, 30, 2.3, 8),
    "kite": (1.6, 7, 2.4, 2), "longbow": (0.7, 5, 3.6, 2), "gale": (10, 40, 3.4, 9), "mauler": (12, 60, 4.5, 14), "knife": (0, 0, 0, 0)}
# recoil: back (m), muzzle climb and roll (degrees), how fast it settles
KICK = {"pip": (0.022, 5.5, 1.2, 15), "needle": (0.034, 11, 2, 10), "hornet": (0.009, 0.9, 0.7, 20), "wasp": (0.008, 0.7, 0.6, 20), "brute": (0.055, 8, 2.2, 8), "ranger": (0.013, 1.1, 0.7, 17), "lancer": (0.017, 1.5, 1.1, 16),
    "halberd": (0.013, 1.0, 0.8, 17), "kite": (0.042, 6, 1.6, 9), "longbow": (0.060, 7.5, 1.8, 7), "gale": (0.014, 1.1, 1.0, 17), "mauler": (0.016, 1.0, 1.3, 16), "knife": (0, 0, 0, 1)}
smooth = lambda x: (lambda x: x * x * x * (x * (6 * x - 15) + 10))(max(0.0, min(1.0, x)))
EASE = {"io": smooth, "in": lambda x: x * x, "out": lambda x: 1 - (1 - x) ** 3, "lin": lambda x: x}
mm = lambda v: Vector(v) * 0.001


class Track:
    """Keys (time, value, ease into it); holds its first and last value."""
    def __init__(s, zero): s.t, s.v, s.e = [-1e9], [np.array(zero, float)], ["io"]
    def key(s, t, v, e="io"):
        i = bisect.bisect_right(s.t, t); s.t.insert(i, t); s.v.insert(i, np.atleast_1d(np.array(v, float))); s.e.insert(i, e); return s
    def at(s, t):
        i = bisect.bisect_right(s.t, t) - 1
        if i + 1 >= len(s.t) or s.t[i] < -1e8: return s.v[i]
        return s.v[i] + (s.v[i + 1] - s.v[i]) * EASE[s.e[i + 1]]((t - s.t[i]) / (s.t[i + 1] - s.t[i]))


class Hold:
    def __init__(s, part, w, q, fingers): s.part, s.w, s.q, s.fingers = part, w, q, fingers


class Show:
    def __init__(s, id):
        s.id, s.t = id, 0.0; s.sc = bpy.context.scene; s.sc.name = id.capitalize(); s.g = models.GUNS[id](); s.at = s.g.at; s.rate, s.rounds, s.reload_t, s.many = RULES[id]
        hands.load(s.sc); s.fx = stage.effects(s.sc, s.g, id); s.cam, s.world = stage.build(s.sc)
        s.tilt, s.ads, s.view = Track((0,) * 6), Track((0,)), Track((0,) * 3); s.parts, s.vis, s.plan = {}, {}, {"Right": [], "Left": []}
        s.shots, s.bumps, s.clips, s.cues, s.trees, s.extra, s.press = [], [], {}, [], {}, [], Track((0,)); s.kind = "knife" if id == "knife" else "pistol" if id in ("pip", "needle") else "long"; s.solids_note = {}
        s.scoped = "scope" in s.at; s.chosen = []
    # --- writing a clip
    def part(s, name, t, loc=(0, 0, 0), rot=(0, 0, 0), e="io"): s.parts.setdefault(name, Track((0,) * 6)).key(t, (*loc, *rot), e)
    def show(s, name, t, on): s.vis.setdefault(name, []).append((t, on))
    def pose(s, t, pos=(0, 0, 0), rot=(0, 0, 0), e="io"): s.tilt.key(t, (*pos, *rot), e)
    def bump(s, t, back=0.0, up=0.0, pitch=0.0, roll=0.0, yaw=0.0): s.bumps.append((t, np.array((0, -back, up, pitch, roll, yaw))))
    def hand(s, side, a, b, hold, via=(0, 0, 0)): s.plan[side].append((a, b, hold, Vector(via)))
    def cue(s, t, name): s.cues.append((round(t, 3), name))
    def begin(s, name): s.clips[name] = [s.t, None]; s.name = name
    def end(s, t): s.clips[s.name][1] = t; s.t = t
    # --- laying hands on parts
    def tree(s, parts, base, extra=()):
        k = (tuple(parts), base)
        if k not in s.trees or extra:
            dg = bpy.context.evaluated_depsgraph_get(); inv = s.g.parts[base].matrix_world.inverted(); vs, fs = [], []; want = {s.g.parts[p] for p in parts}
            for o in s.g.col.objects:
                if o.type != "MESH" or o.parent not in want or any(x in o.name for x in ("text", "lens", "glass", "reticle", "checker", "studs")): continue
                e = o.evaluated_get(dg); me = e.to_mesh(); m = inv @ o.matrix_world; n = len(vs); vs += [m @ v.co for v in me.vertices]; fs += [[n + i for i in p.vertices] for p in me.polygons]; e.to_mesh_clear()
            for a, b, r in extra:
                bm = kit.rod(a, b, r, 12); n = len(vs); bm.verts.index_update(); vs += [v.co.copy() for v in bm.verts]; fs += [[n + v.index for v in f.verts] for f in bm.faces]; bm.free()
            t = hands.BVHTree.FromPolygons(vs, fs)
            if extra: return t
            s.trees[k] = t
        return s.trees[k]
    def lay(s, side, part, solids, at, f, p, palm=(0.082, 0.0, 0.019), thumb=0.35, skip=(), extra=(), start=OPENED, gap=0.0, fit=True, thumb_to=None, **how):
        """A palm on the point `at` (mm, gun space), fingers along f, the palm looking along p; then the fingers close on the solids and the whole hand settles on them (hands.settle takes **how)."""
        h = hands.HANDS[side]; q = h.turn(f, p); w = s.g.parts[part].matrix_world.inverted() @ mm(at) - q @ (h.f * palm[0] + h.t * palm[1] + h.p * palm[2])
        t = s.tree(solids, part, extra); touch, avoid = s.solid(solids, part, extra), s.solid([k for k in s.g.parts if k not in ("shell", "loader", part if part == "shell" else "")], part)
        b = hands.close(h, t, q, w, start, skip, thumb, gap)
        if fit: q, w, b = hands.settle(h, touch, avoid, q, w, b, skip, thumb_to, thumb=thumb, **how)
        s.scores = getattr(s, "scores", []) + [f"{side[0]} {part} {hands.SCORE[0]:.0f}"]
        out = Hold(part, w, q, b); out.score = hands.SCORE[0] if fit else 0; return out
    def best(s, tries, score=lambda h: 0):
        """The best fitting of several ways to take hold."""
        got = []
        for t in tries:
            got.append(t())
            if got[-1].score + score(got[-1]) < 45: break
        n = min(range(len(got)), key=lambda i: got[i].score + score(got[i])); s.chosen.append((n, round(got[n].score), [round(g.score) for g in got])); return got[n]
    def solid(s, parts, base, extra=()):
        """The same parts as closed shapes, to tell inside from outside."""
        k = ("solid", tuple(parts), base, len(extra))
        if k not in s.trees:
            dg = bpy.context.evaluated_depsgraph_get(); inv = s.g.parts[base].matrix_world.inverted(); want = {s.g.parts[p] for p in parts}; out = []
            def add(vs, fs): out.append((hands.BVHTree.FromPolygons(vs, fs), [min(v[i] for v in vs) for i in range(3)], [max(v[i] for v in vs) for i in range(3)]))
            for o in s.g.col.objects:
                if o.type != "MESH" or o.parent not in want or any(x in o.name for x in ("text", "lens", "glass", "reticle", "checker", "stud", "_dark")): continue
                e = o.evaluated_get(dg); me = e.to_mesh(); m = inv @ o.matrix_world
                if len(me.polygons): add([m @ v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
                e.to_mesh_clear()
            for a, b, r in extra: bm = kit.rod(a, b, r, 12); bm.verts.index_update(); add([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]); bm.free()
            s.trees[k] = hands.Solid(out)
        return s.trees[k]
    def free(s, side, at, f, p, bends=RELAX): return Hold(None, Vector(at), hands.HANDS[side].turn(f, p), bends)
    def fire(s, t, hip=True): s.shots.append(t); s.cue(t, "fire")
    # --- the moment t
    def local(s, k, t):
        """A part's own move at t: place and turn on its parent."""
        v = s.parts[k].at(t).copy() if k in s.parts else np.zeros(6)
        for fn in s.extra: v = v + fn(k, t)
        return Vector(s.g.parts[k]["home"]) + mm(v[:3]), Euler([R(x) for x in v[3:]], "XYZ")
    def rel(s, k, t):
        """A part's place on the gun at t."""
        loc, e = s.local(k, t); m = Matrix.Translation(loc) @ e.to_matrix().to_4x4(); up = next((p for p, q in s.g.parts.items() if q is s.g.parts[k].parent), "root"); return m if up == "root" else s.rel(up, t) @ m
    def hand_at(s, side, t, world):
        plan = s.plan[side]; i = max(0, bisect.bisect_right([p[0] for p in plan], t) - 1); a = plan[i]
        def place(h, when=None):
            m = Matrix() if not h.part else world[h.part] if when is None or h.part in ("root", "spin") else world["root"] @ s.rel(h.part, when); return m @ h.w, m.to_quaternion() @ h.q
        if t <= a[1] or i + 1 == len(plan): return *place(a[2]), a[2].fingers
        b = plan[i + 1]; x = (t - a[1]) / max(1e-6, b[0] - a[1]); (w0, q0), (w1, q1) = place(a[2], a[1]), place(b[2], b[0])  # from where it let go to where the part will be: parts move, and new ones appear, meanwhile
        if q0.dot(q1) < 0: q1 = -q1
        if a[2] is b[2]: return w0, q0, a[2].fingers
        if (a[2].w - b[2].w).length < 1e-6 and a[2].part == b[2].part: return w0, q0, {n: tuple(u + (v - u) * smooth(x) for u, v in zip(a[2].fingers[n], b[2].fingers[n])) for n in a[2].fingers}  # only a finger moves
        # the fingers open, the palm backs off, the hand travels, comes down on the new hold and closes
        h = hands.HANDS[side]; near = (w1 - w0).length; lift = min(0.05, near * 0.35); k = smooth((x - 0.10) / 0.80); off = lambda q, m: (q @ -h.p) * lift * m
        w = (w0 + off(q0, smooth(x / 0.35) if a[2].part else 0)).lerp(w1 + off(q1, 1 - smooth((x - 0.62) / 0.36) if b[2].part else 0), k) + b[3] * math.sin(math.pi * k); out = {}
        for n in a[2].fingers:
            go2 = smooth((x - 0.25) / 0.4); late = {"Index": 0.0, "Middle": 0.015, "Ring": 0.03, "Pinky": 0.045, "Thumb": 0.0}[n]; go, take = smooth(x / (0.2 + late)), smooth((x - 0.74 - late) / (0.26 - late))
            out[n] = tuple((u + (o - u) * go * 0.6) * (1 - go2) + (v + (o - v) * 0.5 * (1 - take)) * go2 for u, v, o in zip(a[2].fingers[n], b[2].fingers[n], OPENED[n]))  # half open on the way, shaped for what it goes to
        return w, q0.slerp(q1, smooth((x - 0.12) / 0.74)), out
    def spring(s, t):
        """Recoil and knocks: each one a fast blow that settles with a small swing back."""
        back, climb, roll, settle = KICK[s.id]; v = np.zeros(6); a = float(s.ads.at(t)[0]); soft = 1 - a * (0.45 if s.kind != "pistol" else 0.3)
        for i, t0 in enumerate(s.shots):
            d = t - t0
            if 0 <= d < 1.6:
                r = random.Random(i * 7 + 3); e = (1 - math.exp(-d * 130)) * math.exp(-d * settle); sw = (1 - math.exp(-d * 60)) * math.exp(-d * settle * 0.62) * math.cos(d * settle * 0.95)
                v += np.array((r.uniform(-1, 1) * back * 0.12 * e, -back * e, back * 0.10 * sw, climb * sw, roll * r.choice((-1, 1)) * r.uniform(0.5, 1) * sw, climb * 0.35 * r.uniform(-1, 1) * sw)) * soft
        for t0, b in s.bumps:
            d = t - t0
            if 0 <= d < 0.6: v += b * (1 - math.exp(-d * 90)) * math.exp(-d * 13) * math.cos(d * 26) * 1.25
        return v
    def ready(s):
        """The gun held ready: place, turn (pitch, roll, yaw), and how far off its sight is when aimed."""
        pos, turn, dist = {"long": ((0.105, 0.25, -0.160), (2.0, 0, 3.2), 0.17), "pistol": ((0.075, 0.325, -0.125), (1.0, 0, 6.0), 0.37), "knife": ((0.14, 0.34, -0.148), (52, -12, 16), 0.3)}[s.kind]
        if s.id == "brute": dist = 0.31
        if s.id == "gale": pos = (0.115, 0.36, -0.185)
        if s.id in ("kite", "longbow"): pos = (0.12, 0.27, -0.165)
        return pos, turn, dist
    def euler(s, rot): return Euler([R(v) for v in rot], "YXZ").to_matrix().to_4x4()
    def gun_at(s, t):
        """The gun's place before the eye (the eye at 0, looking along +y)."""
        pos, turn, dist = s.ready()
        a = float(s.ads.at(t)[0]); x = smooth(a) ; tilt, kick = s.tilt.at(t), s.spring(t); hip = 1 - x; w = 0.35 + 0.65 * hip
        idle = np.array((math.sin(t * 1.3) * 0.0016, 0, math.sin(t * 2.1) * 0.0024, math.sin(t * 1.7) * 0.25, math.sin(t * 1.1) * 0.35, math.sin(t * 0.9) * 0.3)) * (hip * 0.9 + 0.02)
        rot = np.array(turn) * hip + tilt[3:] + kick[3:] + idle[3:]; loc = np.array(pos) * hip + tilt[:3] + kick[:3] + idle[:3]
        m = s.euler(rot)
        if x and s.at.get("sight"):  # aimed: the sight's middle straight ahead of the eye
            c = mm(s.at["sight"]); d = 0.058 if s.scoped else dist; eye = Vector((0, d, 0)) - c; loc = loc + np.array(eye) * x
            swing = m.to_3x3() @ c - c; loc = loc - np.array((swing.x * 0.9, swing.y, swing.z * 0.9)) * x  # turns about the sight, not the grip
            # a bow on the way up: the gun dips in and settles
            loc = loc + np.array((0, 0, -0.018)) * math.sin(math.pi * x) * hip * 2; m = m @ Matrix.Rotation(R(6) * math.sin(math.pi * x), 4, "Y")
        return Matrix.Translation(loc) @ m, a
    def cycle(s, t, length, rise=0.35):
        """How far the action is back after the latest shot (0..1)."""
        v = 0
        for t0 in s.shots:
            x = (t - t0) / length
            if 0 <= x < 1: v = max(v, smooth(x / rise) if x < rise else 1 - smooth((x - rise) / (1 - rise)))
        return v
    def bake(s):
        """Every frame's bones, parts, effects and camera, then written as keys."""
        g, H, sc = s.g, hands, s.sc; n = int(round(s.t * FPS)) + 1; rec = {}
        def put(o, path, f, v): rec.setdefault((o.id_type, o.name, path), np.zeros((n, len(v))))[f] = v
        back = {k: next((p for p, q in g.parts.items() if q is o.parent), None) for k, o in g.parts.items()}; last = {}; worst = 0; bent = {}; held = {"Right": [], "Left": []}
        arms = [n_ for n_ in H.order if any(x in n_ for x in ("Shoulder", "Arm", "Hand"))]; inv = H.rig.matrix_world.inverted(); fx = s.fx; fx.begin(s, n)
        for f in range(n):
            t = f / FPS; root, a = s.gun_at(t); world = {"root": root}; put(g.parts["root"], "location", f, root.translation); q = root.to_quaternion()
            if "gun" in last and last["gun"].dot(q) < 0: q.negate()
            last["gun"] = q.copy(); put(g.parts["root"], "rotation_quaternion", f, q)
            for k, o in g.parts.items():
                if k == "root": continue
                loc, e = s.local(k, t); world[k] = world[back[k]] @ Matrix.Translation(loc) @ e.to_matrix().to_4x4()
                put(o, "location", f, loc); put(o, "rotation_euler", f, e)
                if k in s.vis: on = [v2 for t2, v2 in s.vis[k] if t2 <= t + 1e-6]; put(o, "scale", f, (1.0 if (on[-1] if on else s.vis[k][0][1] if s.vis[k][0][0] <= 0 else True) else 1e-5,) * 3)
            for side in ("Right", "Left"):
                w, q, bends = s.hand_at(side, t, world)
                if side == "Right" and s.trig:  # the trigger finger: on the trigger, pressing with each shot
                    k = float(s.press.at(t)[0]); hold = next(p for p in reversed(s.plan["Right"]) if p[0] <= t + 1e-6 or p is s.plan["Right"][0])
                    if hold[2] is s.trig[0] and t <= hold[1]: bends = dict(bends); bends["Index"] = tuple(u + (v - u) * k for u, v in zip(s.trig[1], s.trig[2]))
                x = 1 if side == "Right" else -1; aim = smooth(a); sh = Vector((x * 0.19, -0.05, -0.25)).lerp(Vector((x * 0.17, -0.06, -0.20)), aim)
                pole = (x * (0.75 - 0.35 * aim), -0.25, -0.75) if s.id not in ("kite", "brute") or x < 0 else (0.85, -0.25, -0.60)
                held[side].append((w, q, bends, pole, H.elbow(side, w, q, Vector((x * 0.20, -0.04, -0.40)) if s.id == "knife" else sh, pole, -32 if x > 0 and s.id in ("kite", "brute") else -20)))
            fx.frame(s, f, t, world, put); s.camera(f, t, a, put)
        ways = {side: H.steady([h[0] for h in v], [h[4] for h in v]) for side, v in held.items()}
        for f in range(n):
            t = f / FPS; mats = {}
            for side in ("Right", "Left"):
                w, q, bends, pole, _ = held[side][f]; mats.update(H.arm(side, w, q, *ways[side][f], pole)); mats.update(H.fingers(side, w, q, bends)); bent[f"{side[0]}"] = max(bent.get(side[0], (0,)), (round(math.degrees(H.BEND[side])), next((c for c, (a0, b0) in s.clips.items() if b0 is None or t <= b0), ""), round(t, 2))); worst = max(worst, (mats[side + "Hand"].translation - w).length)
            full = {}
            for b in arms:
                pm = full.get(H.parent[b]) or H.rest[H.parent[b]]; m = mats.get(b[len(P):]); m = m if m is not None else pm @ H.rel[b]; full[b] = m; ba = (pm @ H.rel[b]).inverted() @ m; q = ba.to_quaternion()
                if b in last and last[b].dot(q) < 0: q.negate()
                last[b] = q; put(H.rig, f'pose.bones["{b}"].rotation_quaternion', f, q)
                if "Shoulder" in b: put(H.rig, f'pose.bones["{b}"].location', f, ba.translation)
        H.rig.rotation_mode = "XYZ"; g.parts["root"].rotation_mode = "QUATERNION"; write(rec); print(f"{s.id}: {n} frames, {len(rec)} tracks, wrists off by {worst * 1000:.1f} mm, reach {s.misses}, fits {s.chosen} {s.scores}, most bent wrists {bent}")
    def camera(s, f, t, a, put):
        kick = s.spring(t); look = s.view.at(t); x = smooth(a); breath = (math.sin(t * 1.3) * 0.10, math.sin(t * 1.05 + 1) * 0.12)
        put(s.cam, "location", f, (0, kick[1] * 0.10 * (1 - x), kick[2] * 0.2)); shake = 0.22 if not s.scoped else 0.22 - 0.16 * x
        put(s.cam, "rotation_euler", f, (math.pi / 2 + R(0), R(kick[4] * shake * 0.5), 0))
        wide, tight = 54, (math.degrees(s.at["see"]) * 2.12 if s.scoped else 44 if s.kind == "long" else 47); z = math.tan(R(wide / 2)) * (math.tan(R(tight / 2)) / math.tan(R(wide / 2))) ** (smooth((a - 0.45) / 0.55) if s.scoped else x)
        put(s.cam.data, "lens", f, (12 / z,)); put(s.world, "rotation_euler", f, (-R((breath[0] + kick[3] * shake) + look[0]), 0, -R(breath[1] * 0.5 + kick[5] * shake * 0.6 + look[2])))
    misses = {}
    trig = None


def write(rec):
    """Bulk keys: linear, and none where nothing changes."""
    names = {}
    for (kind, name, path), v in rec.items(): names.setdefault((kind, name), []).append((path, v))
    for (kind, name), tracks in names.items():
        o = {"OBJECT": bpy.data.objects, "CAMERA": bpy.data.cameras, "LIGHT": bpy.data.lights}[kind][name]; act = bpy.data.actions.new(name); (o.animation_data or o.animation_data_create()).action = act
        for path, v in tracks:
            for i in range(v.shape[1]):
                c = v[:, i]; keep = np.ones(len(c), bool)
                if len(c) > 2: keep[1:-1] = (np.abs(c[1:-1] - c[:-2]) > 1e-7) | (np.abs(c[1:-1] - c[2:]) > 1e-7)
                if np.ptp(c) < 1e-7: keep[:] = False; keep[0] = True
                x = np.nonzero(keep)[0]; scalar = v.shape[1] == 1; fc = act.fcurve_ensure_for_datablock(o, path) if scalar else act.fcurve_ensure_for_datablock(o, path, index=i)
                fc.keyframe_points.add(len(x)); co = np.empty(len(x) * 2, np.float32); co[0::2], co[1::2] = x + 1, c[x]; fc.keyframe_points.foreach_set("co", co); fc.keyframe_points.foreach_set("interpolation", np.ones(len(x), np.int32)); fc.update()


# ------------------------------------------------------------------------------------------------ what each gun does
FORE = {"long": ((0.42, -0.68, -0.60), (-0.25, -0.72, -0.65)), "stock": ((0.55, -0.72, -0.42), (-0.25, -0.72, -0.65)), "pistol": ((0.25, -0.93, -0.28), (-0.35, -0.90, -0.28))}  # from the wrist to the elbow, right and left
THUMB = {"pip": (-22, 14, 38), "needle": (-22, 12, 36)}  # where the shooting thumb's tip lies: past the back of the grip, along the left side
BACK = {"lancer": 30}  # the support hand holds the middle of the handguard, not its end (mm back)
def holds(s):
    """Both hands' home grips, the trigger finger, and the hand on the magazine."""
    id, at = s.id, s.at; long = s.kind == "long"; rake = {"pip": 14.5, "needle": 18, "hornet": 12, "wasp": 17, "ranger": 24, "gale": 15, "longbow": 24, "kite": 24, "brute": 22, "knife": 0}.get(id, 22)
    a = R(rake); fwd = Vector((0, math.cos(a), -math.sin(a))); every = [k for k in s.g.parts if k != "shell"]
    hx = {"pip": 13.6, "needle": 13.4, "longbow": 19.5, "kite": 13.6, "brute": 13.8, "hornet": 14, "ranger": 14}.get(id, 13.6); y0 = {"longbow": -20, "kite": -14, "brute": -16, "needle": -14, "hornet": -13}.get(id, -7); z0 = {"longbow": 0, "kite": 6, "brute": 2, "needle": 0, "pip": 4, "hornet": 2}.get(id, 6)
    if id == "knife":
        hands.CURL.update({n: (62, 85) for n in hands.CURL})  # a fist, tighter than round a grip
        # the handle aslant across the palm, so that the forearm comes up from below in line with the hand; all four fingers behind the guard, the thumb over the top
        s.R = s.lay("Right", "root", ["root"], (12, -14, 0), (0.15, 0.55, -0.83), (-1, 0.1, -0.3), palm=(0.092, 0.004, 0.012), thumb=0.5, thumb_to=mm((-20, 22, 6)), fore=(0.2, -0.75, 0.6), loose=(12, 16), strain=2.0); s.L = s.free("Left", (-0.24, 0.20, -0.42), (0.3, 0.9, 0.2), (0.6, 0, -0.8)); s.trig = None
        s.hand("Right", -1, 1e9, s.R); return
    h = hands.HANDS["Right"]; r = h.rad["Index"] * 1000; ty, tz = s.g.pivot["trigger"].y, s.g.pivot["trigger"].z
    stock = id in ("kite", "brute"); on_trigger = mm((3, ty + 5 + r, tz - 14))  # a straight stock's wrist, or a pistol grip
    def take(yaw, dz, dy=0):  # yaw: how far the palm comes round behind the grip. The grip lies aslant in the palm, from the root of the index to the heel, so the fingers point higher than square to it and the wrist stays straight
        n = Vector((-math.cos(yaw), math.sin(yaw), 0)); side = Vector((math.sin(yaw), math.cos(yaw), 0)) if not stock else Vector((-0.12, 1, 0)); b = a - R(20) if not stock else R(44 if id == "kite" else 32); f = side * math.cos(b) + Vector((0, 0, -math.sin(b)))
        return s.lay("Right", "root", ["root", "trigger"], (hx * (0.9 - yaw * 0.35), y0 - yaw * 9 + dy, z0 + dz), f, n, palm=(0.078, 0.006, 0.0135), thumb=0.5, skip=("Index",), trigger=on_trigger, fore=FORE["stock" if stock else s.kind][0], loose=(12, 14) if stock else (22, 24), beyond=[((-1, 0, 0), 2 if stock else hx + 3)], strain=0.3 if stock else 0.6, thumb_to=None if stock else mm(THUMB.get(id, (-hx - 8, ty - 34, tz - 6))), web=None if stock else tz - 14)
    grip = s.best([lambda y=y: take(*y) for y in (((0.22, 12, 0), (0.7, 12, 0), (0.45, 0, 0), (0.22, 24, 0)) if stock else ((0.2, -14, 0), (0.35, -18, -4), (0.5, -18, -8)))])
    on, d0 = hands.reach(h, on_trigger, grip.q, grip.w, start=grip.fingers["Index"]); pull, d1 = hands.reach(h, mm((2, ty - 1 + r, tz - 14)), grip.q, grip.w, start=on); along, d2 = hands.reach(h, mm((13, ty + 8, tz - 13)), grip.q, grip.w, start=(0, 0.1, 0.2, 0.1))
    s.misses = {"trigger": round(d0 * 1000, 1), "pulled": round(d1 * 1000, 1), "along": round(d2 * 1000, 1)}; s.R = Hold("root", grip.w, grip.q, grip.fingers | {"Index": on}); s.Rsafe = Hold("root", grip.w, grip.q, grip.fingers | {"Index": along}); s.trig = (s.R, on, pull)
    if id in ("pip", "needle"):  # the support hand over the shooting hand's fingers, thumbs forward
        bones = [(pts[i], pts[i + 1], h.rad[n] * 0.98) for n in ("Middle", "Ring", "Pinky", "Thumb") for pts in (h.points(n, grip.fingers[n], grip.q, grip.w),) for i in range(3)]
        s.L = s.best([lambda y=y, z=z: s.lay("Left", "root", ["root"], (-hx - 14, y, z), (-0.06, 0.95, -0.28), (0.97, 0.10, 0.08), palm=(0.080, 0.0, 0.0125), thumb=-0.25, extra=bones, thumb_to=mm((-hx - 8, 60, 40) if id == "pip" else (-hx - 9, 40, 46)), fore=FORE["pistol"][1]) for y, z in ((4, -14), (-4, -20), (8, -8))])
    elif "fore" in at and id in ("hornet", "gale"): 
        c = at["fore"]; hl = hands.HANDS["Left"]; whole = s.solid([k for k in s.g.parts if k not in ("shell", "loader")], "root")
        def clear(g):  # the forearm behind the wrist must miss the gun too
            back = -(g.q @ hl.f); down = Vector((-0.45, -0.75, -0.45)).normalized(); d = (back + down).normalized(); return sum(max(0, 0.032 - whole.at(g.w + d * k * 0.02)) * 1000 * 3 for k in range(1, 9))
        s.L = s.best([lambda y=y, z=z: s.lay("Left", "root", ["root"], (-15 * math.cos(y), c[1] + 15 * math.sin(y), c[2] + z), (math.sin(y), math.cos(y), 0.10), (math.cos(y), -math.sin(y), 0), palm=(0.080, 0.004, 0.014), thumb=0.35) for y in (0.35, 0.7, 1.0) for z in (0, -8)], clear)
    elif id == "wasp": s.L = s.lay("Left", "root", ["root"], (-2, 176, 38), (0.74, 0.64, 0.10), (-0.08, 0.0, 1), palm=(0.080, 0.0, 0.0145), thumb=0.1)
    else:
        c = at["fore"]; part = "pump" if id == "brute" else "root"; tree = s.tree([part], part); inv = s.g.parts[part].matrix_world.inverted(); hit = tree.ray_cast(inv @ mm((-3, c[1], -120)), Vector((0, 0, 1)), 0.4); low = (s.g.parts[part].matrix_world @ hit[0]).z * 1000 if hit[0] else c[2]
        y = c[1] - BACK.get(id, 0); side = tree.ray_cast(inv @ mm((-120, y + 22, c[2] + 4)), Vector((1, 0, 0)), 0.2)[0]; web = (s.g.parts[part].matrix_world @ side) * 1000 if side else Vector((-22, y + 22, c[2] + 4))
        s.L = s.lay("Left", part, [part], (-3, c[1] - BACK.get(id, 0), low), (0.80, 0.58, 0.10), (-0.08, 0.0, 1), palm=(0.066, 0.0, 0.0145), thumb=0.3, beyond=[((-1, 0, 0), -(web.x - 6)), ((0, 0, 1), low + 16)], fore=FORE[s.kind][1], loose=(18, 22), along=(0, 1, 0))  # under it, in the V of thumb and fingers
    if "mag" in s.g.parts:
        low, mid, dn = Vector(at["mag_low"]), Vector(at["mag_mid"]), Vector(at["mag_down"]); up = -dn; fw = Vector((0, up.z, -up.y)); wd = {"pip": 10, "mauler": 31}.get(id, 12)
        if id == "pip": s.Lm = s.lay("Left", "mag", ["mag"], low + Vector((-9, -2, 14)), up * 0.8 + fw * 0.55 + Vector((-0.1, 0, 0)), (0.95, 0.1, 0.25), palm=(0.086, 0.004, 0.0135), thumb=0.3); s.Lslap = s.lay("Left", "mag", ["mag"], low + dn * 7, fw * 0.85 + Vector((0.45, 0, 0)) + up * 0.35, up, palm=(0.04, 0, 0.018), start=RELAX, fore=(-0.30, -0.70, -0.65))  # the heel of the hand pushes it home from below, the elbow low
        elif id == "mauler": s.Lm = s.lay("Left", "mag", ["mag"], low + Vector((-14, 0, 2)), (0.72, 0.62, 0.3), (0.28, 0.05, 1), palm=(0.082, 0, 0.0155), thumb=0.1); s.Lslap = s.Lm
        else: s.Lm = s.lay("Left", "mag", ["mag"], (low + mid) / 2 + Vector((-wd, -3, 0)) + dn * (26 if id == "kite" else 0), (-0.22, 0.94, 0.12), (0.95, 0.24, 0.1), palm=(0.080, 0.002, 0.014), thumb=0.35, loose=(25, 25), fore=(-0.35, -0.78, -0.52)); s.Lslap = s.lay("Left", "mag", ["mag"], low + dn * 8, fw * 0.6 + Vector((0.8, 0, 0)), up, palm=(0.045, 0, 0.020), start=RELAX)
    s.Lout = s.free("Left", (-0.26, 0.24, -0.52), (0.35, 0.85, 0.2), (0.7, 0, -0.7))
    s.hand("Right", -1, -0.5, s.Rsafe); s.hand("Left", -1, -0.5, s.L)


def squeeze(s, shots, lead=0.05, hold=0.05):
    for t in shots: s.press.key(t - lead, 0).key(t, 1, "in").key(t + hold, 1).key(t + hold + 0.05, 0)


def actions(s):
    """What moves by itself with each shot: slide or bolt, trigger, hammer, cylinder."""
    id = s.id; far = {"pip": -42, "hornet": -50, "wasp": -46, "ranger": -62, "lancer": -72, "halberd": -72, "mauler": -72, "gale": -58}.get(id, 0); length = min(0.075, 0.82 / s.rate) if s.rate else 1
    def move(k, t):
        v = np.zeros(6)
        if k in ("slide", "bolt") and far and s.cyc(t): v[1] = far * s.cycle(t, length)
        if k == "trigger": v[3] = -13 * float(s.press.at(t)[0])
        if k == "hammer" and id == "pip": v[3] = 34 * min(1, s.cycle(t, length, 0.3) * 1.2) if s.shots else 0
        if k == "hammer" and id == "needle":  # cocked as the trigger comes back, falls on the shot
            for t0 in s.shots:
                if t0 - 0.13 < t < t0: v[3] = 38 * smooth((t - t0 + 0.13) / 0.115)
        if k == "cyl": v[4] = sum(45 * smooth((t - t0 + 0.13) / 0.115) for t0 in s.shots)
        if k == "cover" and id == "ranger" and s.shots and t >= s.shots[0]: v[4] = 0
        return v
    s.extra.append(move)
Show.cyc = lambda s, t: True


def volley(s, name, times, tail=0.45, press=True):
    """Shots at the given offsets."""
    s.begin(name); ts = [s.t + x for x in times]
    if press and s.rate >= 8 and len(ts) > 1: s.press.key(ts[0] - 0.05, 0).key(ts[0], 1, "in").key(ts[-1] + 0.02, 1).key(ts[-1] + 0.08, 0)
    else: squeeze(s, ts)
    for t in ts: s.fire(t)
    s.end(ts[-1] + tail); return ts


def bolt_cycle(s, t0, T, aimed=False):
    """The right hand works the bolt: up, back, forward, down. T is how long it has."""
    B = s.g.parts["bolt"]; k = lambda x: t0 + T * x; up, far = -62, {"kite": -66, "longbow": -88}[s.id]  # turned up about the bore
    s.hand("Right", k(0.20), k(0.74), s.Rb, (0.02, 0, 0.015)); s.hand("Right", k(1.0), k(1.0), s.R, (0.02, 0, 0))
    s.part("bolt", k(0.20)); s.part("bolt", k(0.32), (0, 0, 0), (0, up, 0)); s.part("bolt", k(0.47), (0, far, 0), (0, up, 0), "out"); s.part("bolt", k(0.52), (0, far, 0), (0, up, 0)); s.part("bolt", k(0.65), (0, 0, 0), (0, up, 0)); s.part("bolt", k(0.74))
    s.cue(k(0.32), "bolt-up"); s.cue(k(0.47), "bolt-back"); s.cue(k(0.65), "bolt-home"); a = 0.35 if aimed else 1
    s.pose(k(0.05), *TILT0) if not aimed else None
    if not aimed: s.pose(k(0.28), (-0.012, -0.01, 0.006), (3, 9, 2)); s.pose(k(0.74), (-0.012, -0.012, 0.004), (2.5, 9, 2)); s.pose(k(1.0))
    s.bump(k(0.47), 0.006 * a, 0, 1.2 * a, -1.5 * a); s.bump(k(0.65), -0.006 * a, 0, -1.0 * a, 1.2 * a); s.casing(k(0.45))
TILT0 = ((0, 0, 0), (0, 0, 0))
def casing(s, t): s.fx.eject.append(t)
Show.casing = casing


def pump_cycle(s, t0, T):
    k = lambda x: t0 + T * x
    for p, far in (("pump", -78), ("bolt", -74)): s.part(p, k(0.0)); s.part(p, k(0.42), (0, far, 0), e="io"); s.part(p, k(0.5), (0, far, 0)); s.part(p, k(0.95), e="io")
    s.pose(k(0)); s.pose(k(0.4), (0, -0.012, 0.012), (5, 6, 1)); s.pose(k(1.1)); s.part("lifter", k(0.2)); s.part("lifter", k(0.5), rot=(9, 0, 0)); s.part("lifter", k(0.9)); s.cue(k(0.42), "pump-back"); s.cue(k(0.95), "pump-home"); s.bump(k(0.42), 0.008, 0, 1.5, 1); s.bump(k(0.95), -0.010, 0, -1.6, -1); s.casing(k(0.38))


def tilt(s, t0, T, pos, rot, a=0.12, b=0.84, mid=None):
    s.pose(t0); s.pose(t0 + T * a, pos, rot)
    if mid: s.pose(t0 + T * mid[0], mid[1], mid[2])
    s.pose(t0 + T * b, pos, rot); s.pose(t0 + T)


def reload_mag(s, empty):
    """Pull the magazine, fetch a full one, seat it, slap it; from empty, the action too."""
    id, T, t0 = s.id, s.reload_t, s.t; k = lambda x: t0 + T * x; dn, L = Vector(s.at["mag_down"]), {"pip": 100, "mauler": 95, "kite": 60, "longbow": 80, "wasp": 150}.get(id, 130); ak = id in ("lancer", "halberd", "mauler"); up = Vector(s.at["mag_up"])
    s.begin("reload-empty" if empty else "reload"); well = -up; rock = (24, 0, 0) if ak else (0, 0, 0); half = tuple(x * 0.4 for x in rock)
    pos, rot = ((-0.05, -0.04, 0.045), (13, 24, 16)) if id != "gale" else ((-0.10, 0.14, 0.15), (-4, 30, 20))
    if id in ("kite", "longbow"): pos, rot = (-0.045, -0.02, 0.05), (12, 26, 13)
    if id == "pip": pos, rot = (-0.035, -0.03, 0.095), (20, 22, 14)
    if id in ("wasp", "hornet"): pos = (-0.05, -0.02, 0.085)
    if id == "mauler": pos, rot = (-0.05, -0.03, 0.055), (12, 18, 14)
    tilt(s, t0, T, pos, rot, mid=(0.45, tuple(np.array(pos) + (0.004, 0.004, -0.008)), tuple(np.array(rot) + (-2, 3, 2))))
    s.hand("Right", t0 - 0.02, t0, s.R); s.hand("Right", k(0.10), k(0.84), s.Rsafe) if not (ak or id in ("kite", "longbow")) or not empty else s.hand("Right", k(0.10), k(0.72), s.Rsafe)
    s.hand("Left", t0 - 0.02, k(0.01), s.L); away = tuple(well * 60 + Vector((-60, -120, -330 if id not in ("wasp", "hornet") else -260)))
    if id == "pip":  # the magazine drops by itself
        s.part("mag", k(0.09)); s.cue(k(0.10), "mag-out"); s.part("mag", k(0.20), tuple(dn * 95), e="in"); s.part("mag", k(0.36), tuple(dn * 95 + Vector((-10, -20, -420))), (40, 20, 0), "in"); s.part("mag", k(0.37), away, (15, 0, 0))
        s.hand("Left", k(0.37), k(0.70), s.Lm, (-0.02, -0.03, -0.06)); s.part("mag", k(0.42), away, (15, 0, 0))
    else:
        s.hand("Left", k(0.115), k(0.715), s.Lm, (-0.03, -0.01, -0.02)); s.part("mag", k(0.13)); s.cue(k(0.14), "mag-out"); s.part("mag", k(0.17), tuple(well * 14 if not ak else Vector((0, 0, -4))), half, "out"); s.bump(k(0.14), 0.002, -0.003, -1.2, 1)
        s.part("mag", k(0.25), tuple(well * L + Vector((-6, 0, 0))), rock); s.part("mag", k(0.36), away, (18, -14, 0)); s.part("mag", k(0.43), away, (18, -14, 0))
    s.part("mag", k(0.57), tuple(well * L * 0.95 + Vector((-4, 0, 0))), rock); s.part("mag", k(0.64), tuple(well * 26 if not ak else Vector((0, 4, -14))), half); s.part("mag", k(0.685), tuple(up * 1.2), (0, 0, 0), "in"); s.part("mag", k(0.71)); s.cue(k(0.685), "mag-in"); s.bump(k(0.685), 0, 0.007, 1.6, -1.5)
    hits = id not in ("mauler",)
    if hits: s.hand("Left", k(0.775), k(0.785), s.Lslap, (-0.01, 0, -0.035)); s.cue(k(0.775), "mag-slap"); s.bump(k(0.775), 0, 0.008, 1.8, -1.2)
    if not empty: s.hand("Left", k(0.95), k(1), s.L, (-0.03, 0, -0.02)); s.hand("Right", k(0.95), k(1), s.R); s.end(k(1)); return
    # the action, from empty
    e0 = s.shots[-1] + 0.03; locked = {"pip": ("slide", -36), "ranger": ("bolt", -58)}.get(id)
    if locked: p, y = locked; s.part(p, t0 - 0.001); s.part(p, t0, (0, y, 0))
    if id == "pip": s.part("slide", k(0.86), (0, -36, 0)); s.part("slide", k(0.885), e="in"); s.cue(k(0.885), "slide-home"); s.bump(k(0.885), -0.010, 0, -4, 1.5); s.hand("Left", k(0.97), k(1), s.L)  # the thumb drops the slide stop
    elif id == "ranger": s.part("bolt", k(0.862), (0, -58, 0)); s.hand("Left", k(0.86), k(0.87), s.Lh, (-0.02, 0, 0.02)); s.part("bolt", k(0.878), e="in"); s.cue(k(0.875), "bolt-home"); s.bump(k(0.875), -0.007, 0, -1.6, 1.5); s.hand("Left", k(0.99), k(1), s.L, (-0.03, 0, -0.02))
    elif ak or id in ("kite", "longbow"):
        s.hand("Left", k(0.90 if hits else 0.82), k(1), s.L, (-0.03, 0, -0.02)); s.pose(k(0.80), (-0.03, -0.03, 0.03), (8, -14 if ak else 6, 6)) if ak else None
        if ak: far = -72; s.hand("Right", k(0.80), k(0.885), s.Rb, (0.06, -0.02, 0.03)); s.part("bolt", k(0.81)); s.part("bolt", k(0.875), (0, far, 0), e="io"); s.part("bolt", k(0.89), (0, far, 0)); s.part("bolt", k(0.905), e="in"); s.cue(k(0.875), "rack-back"); s.cue(k(0.905), "rack-home"); s.bump(k(0.875), 0.008, 0, 1.5, -2); s.bump(k(0.905), -0.009, 0, -1.8, 2); s.hand("Right", k(1), k(1), s.R, (0.02, 0, 0))
        else: up_, far = -62, {"kite": -66, "longbow": -88}[id]; s.part("bolt", t0 - 0.001); s.part("bolt", t0, (0, far, 0), (0, up_, 0)); s.hand("Right", k(0.82), k(0.93), s.Rb, (0.02, 0, 0.02)); s.part("bolt", k(0.83), (0, far, 0), (0, up_, 0)); s.part("bolt", k(0.89), (0, 0, 0), (0, up_, 0)); s.part("bolt", k(0.93)); s.cue(k(0.89), "bolt-home"); s.bump(k(0.89), -0.008, 0, -1.5, 2); s.hand("Right", k(1), k(1), s.R)
        s.end(k(1)); return
    else:  # a charging handle on the left side
        far = -s.travel; s.hand("Left", k(0.87), k(0.915), s.Lh, (-0.03, 0, 0.02))
        for p in ("handle", "bolt"): s.part(p, k(0.87)); s.part(p, k(0.91), (0, far, 0), e="io"); s.part(p, k(0.918), (0, far, 0)); s.part(p, k(0.932), e="in")
        s.cue(k(0.91), "rack-back"); s.cue(k(0.932), "rack-home"); s.bump(k(0.91), 0.007, 0, 1.2, 1.5); s.bump(k(0.932), -0.008, 0, -1.6, -1.5); s.hand("Left", k(1), k(1), s.L)
    s.hand("Right", k(0.96), k(1), s.R); s.end(k(1))


def reload_shells(s, n=3):
    T, t0 = s.reload_t, s.t; k = lambda x: t0 + T * x; s.begin("reload"); tilt(s, t0, T, (-0.045, 0.03, 0.13), (20, 46, 16), 0.11, 0.80); s.hand("Right", t0 - 0.02, t0, s.R); s.hand("Right", k(0.1), k(0.9), s.Rsafe); s.hand("Left", t0 - 0.02, t0, s.L)
    seat = Vector(s.at["shell_seat"]); low = seat + Vector((-120, -160, -360)); under = seat + Vector((-24, -54, -50)); inside = seat + Vector((0, 42, 2)); gap = 0.60 / n; s.show("shell", 0, False)
    for i in range(n):
        a = 0.10 + i * gap; s.part("shell", k(a), tuple(low), (20, 0, 0)); s.show("shell", k(a), True); s.hand("Left", k(a + 0.01), k(a + gap * 0.54), s.Ls, (-0.05, -0.04, -0.08)); s.hand("Left", k(a + gap * 0.66), k(a + gap * 0.76), s.Lq) ; s.part("shell", k(a + 0.015), tuple(low), (20, 0, 0)); s.part("shell", k(a + gap * 0.52), tuple(under), (6, 0, 0)); s.part("shell", k(a + gap * 0.66), tuple(seat + Vector((0, -6, -8))), (6, 0, 0)); s.part("shell", k(a + gap * 0.80), tuple(inside), e="in"); s.show("shell", k(a + gap * 0.82), False); s.cue(k(a + gap * 0.78), "shell-in"); s.bump(k(a + gap * 0.78), -0.003, 0.004, 1.2, -1.2)
        s.part("lifter", k(a + gap * 0.55)); s.part("lifter", k(a + gap * 0.7), rot=(9, 0, 0)); s.part("lifter", k(a + gap * 0.9)); s.part("shell", k(a + gap * 0.99), tuple(inside))
    s.hand("Left", k(0.80), k(1), s.L, (-0.02, 0, -0.02))
    for p, far in (("pump", -78), ("bolt", -74)): s.part(p, k(0.82)); s.part(p, k(0.885), (0, far, 0)); s.part(p, k(0.90), (0, far, 0)); s.part(p, k(0.955), e="io")
    s.cue(k(0.885), "pump-back"); s.cue(k(0.955), "pump-home"); s.bump(k(0.885), 0.008, 0, 1.5, 1); s.bump(k(0.955), -0.010, 0, -1.6, -1); s.hand("Right", k(1), k(1), s.R); s.end(k(1) + 0.05)


def reload_cylinder(s):
    """Cylinder out, the empties fall, a speedloader in, flicked shut."""
    T, t0 = s.reload_t, s.t; k = lambda x: t0 + T * x; s.begin("reload"); s.pose(t0); s.pose(k(0.12), (-0.04, -0.05, 0.05), (14, 16, 16)); s.pose(k(0.24), (-0.05, -0.05, 0.07), (62, 14, 10)); s.pose(k(0.34), (-0.05, -0.05, 0.06), (58, 14, 10)); s.pose(k(0.46), (-0.04, -0.01, 0.075), (8, 18, 16)); s.pose(k(0.70), (-0.04, -0.01, 0.075), (9, 17, 15)); s.pose(k(0.80), (-0.03, -0.05, 0.04), (8, -10, 10)); s.pose(k(1))
    s.hand("Right", t0 - 0.02, t0, s.R); s.hand("Right", k(0.1), k(0.88), s.Rsafe); s.hand("Right", k(1), k(1), s.R); s.hand("Left", t0 - 0.02, t0, s.L); swing = (0, -82, 0)
    s.hand("Left", k(0.10), k(0.31), s.Lc, (-0.06, 0, 0)); s.part("crane", k(0.10)); s.part("crane", k(0.18), rot=swing, e="out"); s.cue(k(0.17), "cylinder-out"); s.bump(k(0.17), 0, 0, 1, 2)
    s.part("star", k(0.22)); s.part("star", k(0.27), (0, -17, 0), e="in"); s.part("star", k(0.31)); s.cue(k(0.27), "eject"); s.dump = k(0.27); s.show("rounds", 0, True); s.show("rounds", k(0.27), False)
    ax = Vector((0, -200, -300)) + Vector((-90, 0, 0)); s.show("loader", 0, False); s.show("loader", k(0.34), True); s.part("loader", k(0.34), tuple(ax), (20, 0, 0)); s.hand("Left", k(0.40), k(0.65), s.Ll, (-0.08, -0.03, -0.06)); s.part("loader", k(0.41), tuple(ax), (20, 0, 0)); s.part("loader", k(0.55), (0, -46, 0)); s.part("loader", k(0.61), (0, 0, 0), e="in"); s.cue(k(0.61), "rounds-in"); s.bump(k(0.61), -0.006, 0, -2, 0)
    s.show("rounds", k(0.61), True); s.part("loader", k(0.645)); s.part("loader", k(0.72), (-30, -60, -40), (10, 0, 0)); s.part("loader", k(0.80), (-60, -140, -420), (60, 20, 0), "in"); s.show("loader", k(0.80), False)
    s.hand("Left", k(0.71), k(0.79), s.Lc); s.part("crane", k(0.72), rot=swing); s.part("crane", k(0.79), e="in"); s.cue(k(0.79), "cylinder-in"); s.bump(k(0.79), 0, 0.003, 1.5, -4); s.hand("Left", k(0.97), k(1), s.L); s.end(k(1))


def work_holds(s):
    """Where a hand works the action."""
    id, g = s.id, s.g; H = s.at.get("hand_handle")
    if id == "ranger": s.Lh = s.lay("Left", "root", ["root"], (-17, 86, 55), (-0.05, 0.62, 0.78), (1, 0, 0.0), palm=(0.105, 0, 0.012), start=RELAX)
    if id in ("hornet", "wasp", "gale"): s.travel = {"hornet": 96, "wasp": 70, "gale": 96}[id]; s.Lh = s.lay("Left", "handle", ["handle", "root"], (H[0] - 2, H[1], H[2] + 6), (0.50, 0.84, 0.14), (0.80, -0.50, -0.20), palm=(0.112, 0.004, 0.011), thumb=0.2)
    if id in ("lancer", "halberd", "mauler"): s.Rb = s.best([lambda x=x, f=f, p=p: s.lay("Right", "bolt", ["bolt", "root"], (H[0] + x, H[1], H[2] + 5), f, p, palm=(0.112, 0.006, 0.011), thumb=0.2, loose=(20, 28)) for x, f, p in ((8, (-0.05, 0.97, -0.20), (-0.15, -0.20, -0.97)), (12, (-0.30, 0.93, -0.10), (-0.55, -0.25, -0.80)), (10, (-0.45, 0.85, 0.20), (-0.80, -0.50, 0.25)), (12, (-0.35, 0.88, 0.30), (-0.30, -0.42, 0.85)))])
    if id in ("kite", "longbow"): s.Rb = s.lay("Right", "bolt", ["bolt", "root"], H, (-0.20, 0.90, 0.10), (-0.50, -0.10, 0.85), palm=(0.098, 0.004, 0.014), thumb=0.25)
    if id == "brute":
        g.hide("shell", False); sh, home = g.parts["shell"], Vector(g.parts["shell"]["home"]); sh.location = home + mm(Vector(s.at["shell_seat"]) + Vector((0, -10, -10))); sh.rotation_euler.x = R(6); bpy.context.view_layer.update()  # held as it goes in, so the hand is clear of the gun there
        m = g.parts["root"].matrix_world.inverted() @ sh.matrix_world; sh.location.z -= 0.5; bpy.context.view_layer.update(); at = sh.matrix_world.translation * 1000; s.Ls = s.lay("Left", "shell", ["shell"], at - Vector((-0.25, -0.22, 0.94)) * 12, (0.70, 0.62, 0.34), (-0.25, -0.22, 0.94), palm=(0.086, 0.004, 0.010), thumb=0.5, thumb_to=mm((-5, -22, 19)), fore=(-0.45, -0.72, -0.53), loose=(20, 25))  # on the fingers, the thumb over it from the left
        s.Lq = Hold("root", m @ s.Ls.w + mm((-4, 0, -16)), m.to_quaternion() @ s.Ls.q, s.Ls.fingers); sh.location, sh.rotation_euler.x = home, 0; bpy.context.view_layer.update()
    if id == "needle":
        g.part("loader", (0, 32, 49.5), "cyl"); kit_loader(g); s.Lc = s.lay("Left", "cyl", ["cyl"], (-22, 56, 49), (0.10, 0.88, 0.46), (1, 0, -0.1), palm=(0.092, 0, 0.0125), thumb=0.6, fore=FORE["pistol"][1], loose=(15, 25)); g.parts["crane"].rotation_euler.y = R(-82); bpy.context.view_layer.update()
        ld = g.parts["loader"]; was = ld.location.copy(); ld.location.z -= 0.5; bpy.context.view_layer.update(); s.trees.clear(); s.Ll = s.lay("Left", "loader", ["loader"], g.parts["loader"].matrix_world.translation * 1000 + Vector((0, -14, -19)), (0.643, 0.766, 0), (0, 0, 1), palm=(0.080, 0.004, 0.010), thumb=0.5, thumb_to=ld.matrix_world.to_3x3().inverted() @ mm((0, -20, 29))); ld.location = was; g.parts["crane"].rotation_euler.y = 0; bpy.context.view_layer.update(); s.trees.clear()


def kit_loader(g):
    b = [((x), (z)) for x, z in g.at["bores"]]; g.obj("loader_body", [kit.turn([(0, 6), (9, 6), (10, 8), (10, 18), (19, 19), (20.5, 21), (20.5, 30), (0, 30)], 49.5, seg=64)] , "poly", "loader", 0.8); g.obj("loader_knob", [kit.turn([(0, -12), (7, -12), (8, -10), (8, 2), (5, 5), (5, 8), (0, 8)], 49.5, seg=10)], "orange", "loader", 0.8)
    for i, (x, z) in enumerate(b): kit.cartridge("mag", (x, 31, z), "loader", g, f"loader_round_{i}")
    bpy.context.view_layer.update()


def play(id, stills=None):
    s = Show(id); bpy.context.view_layer.update(); holds(s)
    if id != "knife": work_holds(s); actions(s)
    bolt = id in ("kite", "longbow"); gap = 1 / s.rate if s.rate else 0
    if id == "knife": knife(s)
    else:
        draws.draw(s); s.begin("idle"); s.end(s.t + 0.9)
        if DRAFT: return wrap(s, stills)
        def one(name, aimed):
            s.begin(name); t = s.t + 0.1; squeeze(s, [t]); s.fire(t); s.hand("Right", t - 0.09, t + 0.1, s.R); s.hand("Left", t - 0.09, t + 0.1, s.L)
            if bolt: bolt_cycle(s, t + 0.12, min(gap - 0.14, 1.05), aimed); s.end(t + gap + 0.2)
            elif id == "brute": pump_cycle(s, t + 0.24, 0.50); s.end(t + gap + 0.05)
            else: s.end(t + 0.5)
        many = [0.1 + i * gap for i in range(s.many)]
        if id == "ranger": many = [0.1 + i * gap + (i // 3) * 0.22 for i in range(6)]
        name = "burst" if id == "ranger" else "auto" if s.rate >= 8 else "rapid"
        one("fire", False)
        if bolt or id == "brute": one("fire-2", False)
        else: volley(s, name, many)
        s.begin("aim"); t = s.t; s.ads.key(t, (0,)).key(t + (0.34 if s.scoped else 0.26), (1,), "lin"); s.cue(t, "aim"); s.end(t + 0.95)
        one("aim-fire", True)
        if bolt or id == "brute": one("aim-fire-2", True)
        else: volley(s, "aim-" + name, many)
        s.begin("aim-out"); t = s.t; s.ads.key(t, (1,)).key(t + 0.28, (0,), "lin"); s.end(t + 0.5)
        if id == "brute": reload_shells(s)
        elif id == "needle": reload_cylinder(s)
        else:
            reload_mag(s, False); s.t += 0.35; last = s.t; volley(s, "last-shot", [0.1], 0.22); reload_mag(s, True)
        s.t += 0.35; inspect(s)
    wrap(s, stills)
def wrap(s, stills=None):
    s.sc.frame_start, s.sc.frame_end = 1, int(round(s.t * FPS)) + 1
    s.bake(); finish(s)
    if stills: pictures(s, stills)


def inspect(s):
    t = s.t; s.begin("inspect"); s.hand("Right", t - 0.05, t, s.R); s.hand("Right", t + 0.2, t + 3.3, s.Rsafe); s.hand("Right", t + 3.6, 1e9, s.R); s.hand("Left", t - 0.05, t + 1.35, s.L); out = s.free("Left", (-0.30, 0.22, -0.50), (0.35, 0.85, 0.2), (0.7, 0, -0.7)); s.hand("Left", t + 1.75, t + 2.7, out); s.hand("Left", t + 3.3, 1e9, s.L, (-0.03, 0, -0.03))
    if s.kind == "pistol": A, B = ((-0.06, -0.06, 0.07), (6, -14, 58)), ((-0.05, -0.02, 0.09), (14, 14, -46))
    else: A, B = ((0.05, 0.10, 0.05), (4, -16, 40)), ((-0.17, 0.08, 0.09), (14, 16, -38))
    s.pose(t); s.pose(t + 0.55, *A); s.pose(t + 1.35, tuple(np.array(A[0]) + (0.0, 0, 0.006)), tuple(np.array(A[1]) + (3, 5, 5))); s.pose(t + 2.0, *B); s.pose(t + 2.85, tuple(np.array(B[0]) + (0, 0, 0.004)), tuple(np.array(B[1]) + (-3, -6, 4))); s.pose(t + 3.5); s.end(t + 3.8)


def knife(s):
    draws.draw(s); s.begin("idle"); s.end(s.t + 0.8)
    def cut(name, a, b, c, hit=0.20): t = s.t; s.begin(name); s.pose(t); s.pose(t + 0.10, *a); s.pose(t + hit, *b, e="in"); s.pose(t + hit + 0.09, *c, e="out"); s.pose(t + 0.62); s.cue(t + 0.12, "slash"); s.end(t + 0.75)
    cut("slash", ((0.07, -0.03, 0.09), (-4, 35, -28)), ((-0.10, 0.13, 0.03), (-26, 58, 34)), ((-0.16, 0.05, -0.01), (-30, 66, 48)))
    cut("slash-back", ((-0.22, 0.0, 0.05), (-42, -62, 66)), ((-0.05, 0.14, 0.03), (-42, -74, 10)), ((0.12, 0.05, -0.02), (-36, -84, -32)))
    cut("stab", ((0.0, -0.13, 0.02), (-10, 8, 4)), ((-0.09, 0.14, 0.055), (-17, 6, 6)), ((-0.09, 0.13, 0.05), (-15, 8, 7)), 0.19)
    t = s.t; s.begin("inspect"); s.pose(t); s.pose(t + 0.5, (-0.10, 0.02, 0.08), (0, -30, 58)); s.pose(t + 1.2, (-0.10, 0.02, 0.085), (4, 32, 62)); s.pose(t + 1.8, (-0.12, 0.02, 0.09), (12, 60, -34)); s.pose(t + 2.4, (-0.12, 0.02, 0.09), (10, 84, -30)); s.pose(t + 3.0); s.end(t + 3.2)


def finish(s):
    sc = s.sc; r = sc.render; r.fps, r.engine, r.resolution_x, r.resolution_y = FPS, "BLENDER_EEVEE", 1280, 720; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.eevee.taa_render_samples = 16; sc.eevee.taa_samples = 4; sc.sync_mode = "AUDIO_SYNC"; sc.camera = s.cam
    sounds.lay(s, "draw")
    for name, (a, b) in s.clips.items(): sc.timeline_markers.new(name, frame=int(round(a * FPS)) + 1)
    sc["clips"] = json.dumps({k: [round(x, 3) for x in v] for k, v in s.clips.items()}); sc["cues"] = json.dumps(sorted(s.cues)); sc["tris"] = s.g.tris(); sc["title"] = s.g.title; hands.rig.hide_set(True); hands.rig.hide_render = True
    os.makedirs(OUT, exist_ok=True); sc.frame_set(60); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, s.id + ".blend"), compress=True); print("clips", sc["clips"])


def pictures(s, out):
    """A sheet of moments, small, to check every hold."""
    sc, r = s.sc, s.sc.render; os.makedirs(out, exist_ok=True); r.resolution_x, r.resolution_y = 560, 315; sc.eevee.taa_render_samples = 6; C = s.clips; T = s.reload_t; at = []
    def add(name, *xs):
        if name in C: at.extend((name, C[name][0] + x) for x in xs)
    add("draw", 0.3); add("idle", 0.4); add("fire", 0.1 + 1 / FPS, 0.45); add("auto", 0.3); add("burst", 0.25); add("aim", 0.8); add("aim-fire", 0.12); add("reload", *[T * x for x in (0.13, 0.22, 0.56, 0.66, 0.775, 0.93)]); add("reload-empty", *[T * x for x in (0.85, 0.89)]); add("inspect", 0.7, 2.4); add("slash", 0.12, 0.2, 0.28); add("slash-back", 0.1, 0.2); add("stab", 0.1, 0.19)
    for i, (n, t) in enumerate(at[:16]): sc.frame_set(int(round(t * FPS)) + 1); r.filepath = os.path.join(out, f"{s.id}-{i:02d}.png"); bpy.ops.render.render(write_still=True)
    print("stills", [f"{n}+{t - C[n][0]:.2f}" for n, t in at[:16]])


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True); a = sys.argv[sys.argv.index("--") + 1:]; play(a[0], a[1] if len(a) > 1 else None)
