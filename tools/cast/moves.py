# Every movement of one character, with real holds on real weapons.
#   Blender -b <hero>.blend -P tools/cast/moves.py -- rider - clips.npz work.npz out.blend [grips]
# The body comes from the motion clips; on top of them, solved here for this body: soles on the floor, the stock in the shoulder,
# the eye behind the sight, both hands on the weapon, the weapon's parts moving with the hand that works them.
import bpy, math, os, sys, time
import numpy as np
from bisect import bisect_right
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hands import *
import weapon as G
from bpy_extras import anim_utils
who, guns, clips, work, out = sys.argv[sys.argv.index("--") + 1:][:5]; MODE = (sys.argv[sys.argv.index("--") + 6:] or [""])[0]; t0 = time.time(); FPS = 30
PAIR = {"rider": ("hornet", "pip"), "mama": ("brute", "needle"), "helper": ("gale", "ranger"), "news": ("lancer", "wasp"), "guard": ("longbow", "mauler"), "ammu": ("kite", "halberd")}[who]
BEAR = {"rider": (6, 4, 0), "mama": (-3, 2, 0), "helper": (2, 9, 3), "news": (-3, -2, 0), "guard": (5, 10, 0), "ammu": (5, 2, -1)}[who]  # spine, chest forward; lean (degrees): how each one carries the body
sc = bpy.context.scene; sc.render.fps = FPS; rig = bpy.data.objects[who + "_rig"]
WANT = (*PAIR, "knife") if MODE != "grips" else tuple(sys.argv[sys.argv.index("--") + 7:])
bpy.context.view_layer.update(); C = np.load(clips); W = np.load(work)
Z, X, Y = Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0)); FRONT = Quaternion(Z, math.pi)  # gun forward (+y) → the body's front (-y)
rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}; parent = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}; order = [b.name for b in rig.data.bones if not b.name.endswith("Twist")]
rel = {n: rest[parent[n]].inverted() @ rest[n] if parent[n] else rest[n].copy() for n in order}; rq = {n: rest[n].to_quaternion() for n in order}; head = lambda n: rest[P + n].translation.copy(); FLOOR = -rig.location.z
H = {s: Hand(s, head) for s in ("Right", "Left")}; L = lambda a, b: (head(b) - head(a)).length
ARM = {s: (L(s + "Arm", s + "ForeArm"), L(s + "ForeArm", s + "Hand"), (head(s + "ForeArm") - head(s + "Arm")).normalized(), (head(s + "Hand") - head(s + "ForeArm")).normalized()) for s in H}
LEG = {s: (L(s + "UpLeg", s + "Leg"), L(s + "Leg", s + "Foot"), (head(s + "Leg") - head(s + "UpLeg")).normalized(), (head(s + "Foot") - head(s + "Leg")).normalized()) for s in H}
ANKLE = {s: head(s + "Foot").z - FLOOR for s in H}
eyes = bpy.data.objects[who + "_eyes"]; ev = [eyes.matrix_world @ v.co for v in eyes.data.vertices]; ev = [v - rig.location for v in ev if v.x < 0]; EYE = rest[P + "Head"].inverted() @ (sum(ev, Vector()) / len(ev) + Vector((0, -0.012, 0)))
SKIN = {}  # the hands' own skin, by bone
o = bpy.data.objects[who + "_skin"]; names = {g.index: g.name[len(P):] for g in o.vertex_groups if g.name.startswith(P)}
for v in o.data.vertices:
    b = max(((g.weight, names[g.group]) for g in v.groups if g.group in names), default=(0, ""))[1]
    if "Hand" in b and b[-1] != "4": SKIN.setdefault(b, []).append(o.matrix_world @ v.co - rig.location)
# what can touch the floor: the real shoes and the knees. A point is (bone, place in that bone, weight) for each bone that moves it
SHOE, KNEE = {s: [] for s in H}, {s: [] for s in H}
for o in bpy.data.objects:
    if not o.name.startswith((who + "_shoe", who + "_sandal")): continue
    names = {g.index: g.name for g in o.vertex_groups if g.name in rest}; M = rig.matrix_world.inverted() @ o.matrix_world; v_ = [(M @ v.co, [(names[g.group], g.weight) for g in v.groups if g.group in names and g.weight > 0.01]) for v in o.data.vertices]
    for s in H:
        mine = [x for x in v_ if (x[0].x > 0) == (s == "Left") and x[1]]
        if mine: SHOE[s] += [max(mine, key=lambda x: x[0].dot(d)) for d in {tuple(Vector((math.cos(a), math.sin(a), z)).normalized()) for a in np.arange(0, 6.28, math.pi / 8) for z in (-0.1, -0.5, -1.5, -5, 0.3)} for d in (Vector(d),)]
SHOE = {s: [[(b, rest[b].inverted() @ p, w / sum(x[1] for x in ws)) for b, w in ws] for p, ws in pts] for s, pts in SHOE.items()}
for s in H:
    k = head(s + "Leg"); KNEE[s] = [[(P + s + "Leg", rest[P + s + "Leg"].inverted() @ (k + Vector((0, -0.058, 0))), 1.0)], [(P + s + "UpLeg", rest[P + s + "UpLeg"].inverted() @ (k + Vector((0, -0.050, -0.030))), 1.0)]]
SOLE = [x for s in H for x in SHOE[s] + KNEE[s]]; assert all(SHOE.values())

def smooth(x): x = max(0.0, min(1.0, x)); return x * x * x * (x * (6 * x - 15) + 10)
def ramp(t, a, b): return smooth((t - a) / (b - a))
def bump(t, a, b, c, d): return ramp(t, a, b) * (1 - ramp(t, c, d))
mixf = lambda a, b, k: {n: tuple(u + (v - u) * k for u, v in zip(a[n], b[n])) for n in a}

# ---------- the body from a clip ----------
class Clip:
    def __init__(s, name, stay=True, loop=True):
        s.q, s.h, s.loop = C[name + "/q"], C[name + "/hip"].copy(), loop; s.names = [P + str(n).split(":")[-1] for n in C[name + "/names"]]; s.n = len(s.q); r = C[name + "/hiprest"]
        s.k = (head("Hips").z - FLOOR) / float(r[2]); h = s.h - r
        if stay: x = np.arange(s.n)[:, None] / max(1, s.n - 1); h[:, :2] -= (h[0, :2] + (h[-1, :2] - h[0, :2]) * x)  # walks on the spot: the travel comes from the game
        if loop:  # the end runs into the beginning
            s.q = np.array(s.q, float); e = min(6, s.n // 4)
            for k in range(s.q.shape[1]):
                a, b = Quaternion(s.q[-1][k]), Quaternion(s.q[0][k]); b = -b if a.dot(b) < 0 else b; d = b @ a.inverted()
                for i in range(e): u = (i + 1) / e; s.q[s.n - e + i][k] = Quaternion().slerp(d, u * u * (3 - 2 * u)) @ Quaternion(s.q[s.n - e + i][k])
        s.off = h * s.k; s.ix = {n: i for i, n in enumerate(s.names)}
    def at(s, f):
        f = f % (s.n - 1) if s.loop else min(max(f, 0), s.n - 1.001); i = int(f); u = f - i; j = min(i + 1, s.n - 1); q = {}
        for n in order:
            k = s.ix.get(n)
            if k is not None: a, b = Quaternion(s.q[i][k]), Quaternion(s.q[j][k]); b = -b if a.dot(b) < 0 else b; q[n] = a.slerp(b, u)
            if n.endswith("ToeBase") and n in q and q[n].angle > 0.75 and q[n].angle < 5.53: q[n] = Quaternion(q[n].axis, 0.75 if q[n].angle < math.pi else -0.75)  # toes bend only so far
        return q, head("Hips") + Vector(s.off[i] * (1 - u) + s.off[j] * u)
clip_ = {}
def clip(name, **k):
    if name not in clip_: clip_[name] = Clip(name, **k)
    return clip_[name]

SWING = {}
REACH = 1.05 # a pistol is pushed out in front, both arms long: held close, the wrists have to fold
def trunk():  # chest, belly and what is worn on them, as they stand at rest, so that no elbow or forearm goes through
    from mathutils.bvhtree import BVHTree
    vs, fs = [], []
    for o in rig.children_recursive:
        if o.type != "MESH": continue
        names = {g.index: g.name[len(P):] for g in o.vertex_groups if g.name.startswith(P)}; top = [max(((g.weight, names[g.group]) for g in v.groups if g.group in names), default=(0, ""))[1] for v in o.data.vertices]; n = len(vs); M = rig.matrix_world.inverted() @ o.matrix_world; vs += [M @ v.co for v in o.data.vertices]
        fs += [[n + i for i in f.vertices] for f in o.data.polygons if all(top[i] in ("Spine", "Spine1", "Spine2") for i in f.vertices)]
    return BVHTree.FromPolygons(vs, fs)
TRUNK = trunk(); CORE = head("Spine1")
def inside(p, m):  # how deep (m) a point of the arm is in the trunk
    q = m @ p; near = TRUNK.find_nearest(q, 0.35)[0]
    if near is None: return 0
    out = Vector((q.x, q.y - CORE.y, 0)); d = (near - q).length; return d if Vector((near.x, near.y - CORE.y, 0)).length > out.length else -d
WRIST = ((-32, 10), (-20, 10))  # as in tools/guns/hands.py
class Pose:
    """All bones in armature space. Turning a bone carries what hangs on it."""
    def __init__(s, q, hips): s.b = {n: q.get(n, Quaternion()) for n in order}; s.hips = hips.copy(); s.run()
    def run(s):
        s.m = {}
        for n in order:
            m = (s.m[parent[n]] @ rel[n] if parent[n] else rest[n].copy()) @ s.b[n].to_matrix().to_4x4()
            if not parent[n]: m.translation = s.hips
            s.m[n] = m
    def at(s, n): return s.m[P + n].translation
    def turn(s, n, q, run=True):  # by an armature-space turn
        n = P + n; w = s.m[n].to_quaternion(); s.b[n] = s.b[n] @ (w.inverted() @ q @ w); s.run() if run else None
    def set(s, n, w):  # to an armature-space turn (bone's own axes)
        n = P + n; s.b[n] = ((s.m[parent[n]] @ rel[n]).to_quaternion()).inverted() @ w; s.m[n] = (s.m[parent[n]] @ rel[n]) @ s.b[n].to_matrix().to_4x4()
    def low(s, pts=SOLE): return min(sum((s.m[b] @ p).z * w for b, p, w in x) for x in pts) - FLOOR
    def plant(s):  # standing or kneeling still: a foot that hangs just over the floor comes down to it
        for side in H:
            gap = s.low(SHOE[side]); up = (s.m[P + side + "Foot"].to_quaternion() @ rq[P + side + "Foot"].inverted()) @ Z
            if gap < 0.06: s.foot(side, flat=up.angle(Z) < 0.4, down=gap)
    def ground(s, w=1.0): s.hips.z -= s.low() * w; s.run()
    def arm(s, side, wrist, turn, fingers, pole, ease=False):
        a = s.at(side + "Arm"); pole = s.swivel(side, a, wrist, turn, pole) if ease else pole; u, v, d1, d2 = ARM[side]; q1, q2, mid, end, short = limb(a, wrist, u, v, d1, d2, Vector((0, 0.35, -1)).normalized(), pole)
        s.set(side + "Arm", q1 @ rq[P + side + "Arm"]); s.set(side + "ForeArm", q2 @ rq[P + side + "ForeArm"]); s.set(side + "Hand", turn @ rq[P + side + "Hand"]); h = H[side]
        for n, a_ in fingers.items():
            acc = turn.copy()
            for i, j in enumerate(h.joints(n, a_)): acc = acc @ j; s.set(f"{side}Hand{n}{i + 1}", acc @ rq[f"{P}{side}Hand{n}{i + 1}"])
        return short
    def swivel(s, side, a, wrist, turn, pole):
        """Shoulder and wrist fixed, the elbow can still go round: to where the wrist stays near straight (hands.WRIST), not far from where it hangs, and not into the ribs."""
        u, v, *_ = ARM[side]; h = H[side]; d = wrist - a; n = min(d.length, (u + v) * 0.998); d.normalize(); k = (u * u + n * n - v * v) / (2 * n); r = math.sqrt(max(0, u * u - k * k)); y = (pole - d * pole.dot(d)).normalized(); out = 1 if side == "Left" else -1; sx = Vector(); was = SWING.get(side); best = (1e9, y); legs = [(s.at(l + "UpLeg"), s.at(l + "Leg")) for l in ("Right", "Left")]; m = rest[P + "Spine1"] @ s.m[P + "Spine1"].inverted(); w_ = a + d * n
        for g in range(-90, 91, 6):
            e = Quaternion(d, R(g)) @ y; mid = a + d * k + e * r; w = turn.inverted() @ (a + d * n - mid).normalized(); c = (g / 55) ** 2 + (max(0, 0.02 - (mid.x - a.x) * out) / 0.03) ** 2 + (max(0, mid.z - a.z + 0.06) / 0.05) ** 2
            c += sum((max(0, 0.035 + inside(mid.lerp(w_, x), m)) / 0.02) ** 2 for x in (0, 0.35, 0.7))
            c += sum((max(0, 0.115 - (q - (h_ + (k_ - h_) * max(0, min(1, (q - h_).dot(k_ - h_) / (k_ - h_).length_squared)))).length) / 0.02) ** 2 for q in (mid.lerp(w_, x) for x in (0, 0.3, 0.6, 0.85)) for h_, k_ in legs)  # nor through a thigh
            for t, (lo, hi) in zip((math.atan2(-w.dot(h.p), w.dot(h.f)), math.atan2(-w.dot(h.t), w.dot(h.f))), WRIST): t = math.degrees(t); c += (min(35, max(0, lo - t, t - hi)) / 6) ** 2  # capped: when no elbow helps, it hangs as it was
            if was is not None: c += 1.5 * (1 - was.dot(e))  # of two good places, the one it is in
            best = min(best, (c, e), key=lambda b: b[0]); c = math.exp(-min(c, 60)); sx += e * c
        new = best[1] if was is None or sx.length < 1e-20 else sx.normalized()
        if was is not None:  # it swings round over some frames, by the outside, never at once
            was = (was - d * was.dot(d)).normalized(); t = math.atan2(was.cross(new).dot(d), was.dot(new)); o_ = X * out
            if abs(t) > R(150) and (Quaternion(d, t / 2) @ was).dot(o_) < (Quaternion(d, -t / 2) @ was).dot(o_): t -= math.copysign(2 * math.pi, t)
            new = Quaternion(d, max(-R(22), min(R(22), t * 0.35))) @ was
        SWING[side] = new; return new
    def bend(s, side):  # the wrist, degrees: to the palm (+) or back (-), to the thumb (+) or the little finger (-)
        h = H[side]; t = s.m[P + side + "Hand"].to_quaternion() @ rq[P + side + "Hand"].inverted(); w = t.inverted() @ (s.at(side + "Hand") - s.at(side + "ForeArm")).normalized(); return tuple(round(math.degrees(math.atan2(-w.dot(x), w.dot(h.f)))) for x in (h.p, h.t))
    def fingers(s, side, f):
        turn = s.m[P + side + "Hand"].to_quaternion() @ rq[P + side + "Hand"].inverted()
        for n, a_ in f.items():
            acc = turn.copy()
            for i, j in enumerate(H[side].joints(n, a_)): acc = acc @ j; s.set(f"{side}Hand{n}{i + 1}", acc @ rq[f"{P}{side}Hand{n}{i + 1}"])
    def hand(s, side): m = s.m[P + side + "Hand"]; return Matrix.Translation(m.translation) @ (m.to_quaternion() @ rq[P + side + "Hand"].inverted()).to_matrix().to_4x4()
    def foot(s, side, w=1.0, flat=True, down=0.0):  # flat on the floor, or just lower by "down"; the knee the way it points already
        a, k, f = s.at(side + "UpLeg").copy(), s.at(side + "Leg").copy(), s.at(side + "Foot").copy(); t = Vector((f.x, f.y, f.z + (FLOOR + ANKLE[side] - f.z) * w if flat else f.z - down)); u, v, d1, d2 = LEG[side]
        q1, q2, *_ = limb(a, t, u, v, d1, d2, Vector((0, -1, 0)), k - a); was = s.m[P + side + "Foot"].to_quaternion(); toe = s.b[P + side + "ToeBase"].copy()
        s.set(side + "UpLeg", q1 @ rq[P + side + "UpLeg"]); s.set(side + "Leg", q2 @ rq[P + side + "Leg"]); up = (was @ rq[P + side + "Foot"].inverted()) @ Z
        s.set(side + "Foot", Quaternion().slerp(up.rotation_difference(Z), w if flat else 0) @ was); s.b[P + side + "ToeBase"] = toe.slerp(Quaternion(), w if flat else 0); s.run()

def blend(a, b, k):
    return {n: (a[0][n].slerp(b[0][n] if a[0][n].dot(b[0][n]) >= 0 else -b[0][n], k)) for n in a[0]}, a[1].lerp(b[1], k)
def bear(p, k=1.0):
    for n, a in (("Spine", BEAR[0] * k), ("Spine1", BEAR[1] * k), ("Neck", -(BEAR[0] + BEAR[1]) * 0.45 * k), ("Head", -(BEAR[0] + BEAR[1]) * 0.55 * k)): p.turn(n, Quaternion(X, R(a)), False); p.run()

# ---------- one weapon in the hands ----------
class Weapon:
    def __init__(s, id):
        s.id, s.long, s.knife, s.look, s.ez = id, id not in ("pip", "needle", "knife"), id == "knife", None, None; s.back = 0
        lay = bpy.context.view_layer.layer_collection.children[who]; lay.exclude = True  # the body needs no redrawing while a gun is worked out
        s.rec = G.take(id, head, SKIN, s.fore if s.long and id != "brute" else None); lay.exclude = False; s.root = s.rec.g.parts["root"]; s.measure(s.rec)
    def measure(s, rec):
        s.spot = {"eye": G.S.mm(rec.at["sight"])} if rec.at.get("sight") else {}
        if s.long: v = [o.matrix_basis @ x.co for o in rec.g.parts["root"].children if o.type == "MESH" for x in o.data.vertices]; y = min(x.y for x in v); e = [x.z for x in v if x.y < y + 0.012]; s.spot["butt"] = Vector((0, y, (min(e) + max(e)) / 2 + (max(e) - min(e)) * 0.12))
    def fore(s, rec):  # short arms hold the front further back
        s.measure(rec); p = Pose(*clip("rifle-aim-idle").at(0)); bear(p); g = s.place(p, 1, 0, 0); at = G.S.mm(rec.at["fore"]) + Vector((-0.062, -0.052, -0.02)); full = (ARM["Left"][0] + ARM["Left"][1]) * 0.95
        while (g @ (at - Vector((0, s.back * 0.001, 0))) - p.at("LeftArm")).length > full and s.back < 110: s.back += 5
        return s.back
    def place(s, p, aim, low, tilt, kick=0.0, up=0.0, cock=0.0):
        """The weapon's matrix. aim: up at the eye; low: muzzle down and across (running); tilt: rolled in to work on it; kick, up: recoil."""
        chest = p.m[P + "Spine2"].to_quaternion() @ rq[P + "Spine2"].inverted(); sway = Quaternion().slerp(chest, 0.0); a, l = p.at("RightArm"), p.at("LeftArm"); eye = s.spot["eye"].z if "eye" in s.spot else 0; level = s.ez if s.ez is not None else (p.m[P + "Head"] @ EYE).z - a.z; s.ez = level  # how high the eye is over the shoulder
        if s.long:
            q = Quaternion(Z, R(38) * low + R(16) * tilt) @ FRONT @ Quaternion(X, R(-34) * low + R(13) * tilt + up) @ Quaternion(Y, R(-24) * tilt + cock)
            butt = a + Vector((0.040, -0.078, -0.020 + aim * (max(-0.02, min(0.13, level - 0.034 - (eye - s.spot["butt"].z))) + 0.020) - 0.075 * low - 0.085 * tilt)) + Vector((0, -0.05, 0)) * low + Vector((0, kick, 0)); return Matrix.Translation(butt - q @ s.spot["butt"]) @ q.to_matrix().to_4x4()
        q = Quaternion(Z, R(22) * low + R(10) * tilt) @ FRONT @ Quaternion(X, R(-38) * low + R(24) * tilt + up) @ Quaternion(Y, R(-16) * tilt + cock)
        r = (ARM["Right"][0] + ARM["Right"][1]); m = (a + l) / 2; at = Vector((a.x * 0.32, m.y - r * (REACH - 0.46 * low - 0.24 * tilt), a.z + 0.03 + aim * (level - 0.030 - eye - 0.03) - 0.20 * low - 0.10 * tilt)) + Vector((0, kick, 0)); return Matrix.Translation(at) @ q.to_matrix().to_4x4()
    def sight(s, p, g, w=1.0):
        """Neck and head bring the right eye to the sight line; found once for this body and weapon, then carried through the clips."""
        if s.look is None:
            best, a = 9, [0.0, 0.0, 0.0]; b0 = (p.b[P + "Neck"].copy(), p.b[P + "Head"].copy()); aim = g @ s.spot["eye"]; d = (g.to_quaternion() @ Y).normalized()
            def cost(v):
                p.b[P + "Neck"], p.b[P + "Head"] = b0[0].copy(), b0[1].copy(); p.run(); s.nod(p, v, 1); e = p.m[P + "Head"] @ EYE - aim; e -= d * e.dot(d); f = (p.m[P + "Head"].to_quaternion() @ rq[P + "Head"].inverted()) @ Vector((0, -1, 0)); return e.length + 0.09 * (1 - f.dot(d)) + 0.012 * (abs(v[1]) + abs(v[2]))
            best, step = cost(a), 0.2
            while step > 0.006:
                ok = False
                for i in range(3):
                    for sg in (1, -1):
                        b = list(a); b[i] = max(-0.5, min(0.75, b[i] + sg * step)); c = cost(b)
                        if c < best - 1e-6: a, best, ok = b, c, True
                step = step if ok else step / 2
            s.look = a; p.b[P + "Neck"], p.b[P + "Head"] = b0; p.run(); e = 0
        s.nod(p, s.look, w)
    def nod(s, p, v, w):
        q = Quaternion(X, v[0] * w) @ Quaternion(Y, v[1] * w) @ Quaternion(Z, v[2] * w); p.turn("Neck", Quaternion().slerp(q, 0.62), False); p.run(); face = Quaternion(X, -v[0] * w * 0.45); p.turn("Head", face @ Quaternion().slerp(q, 0.38), False); p.run()

def armed(p, w, aim=1.0, low=0.0, kind="hold", t=0.0, look=1.0):
    """Puts the weapon and both hands on a body pose. Returns the weapon's matrix, its parts, what is hidden, and how far short an arm was."""
    r = w.rec; T = G.when(r, kind, t); parts, off = G.parts(r, T); body = Matrix.Translation(p.at("Hips")) @ (Quaternion().slerp(p.m[P + "Hips"].to_quaternion() @ rq[P + "Hips"].inverted(), 0.6) @ FRONT).to_matrix().to_4x4()
    if w.knife:  # the blade goes where the arm swings it
        hp, hq, f = G.hand(r, "Right", T, G.world(r, Matrix(), parts, Matrix())); g = p.hand("Right") @ (Matrix.Translation(hp) @ hq.to_matrix().to_4x4()).inverted(); p.fingers("Right", f); p.fingers("Left", RELAX); return g, parts, off, 0
    k = r.spring(T); v = r.tilt.at(T); tilt = min(1.0, float(np.abs(v[3:]).max()) / 22) if kind.startswith(("reload", "inspect")) else 0.0; kick, up, cock = -k[1] * 0.6, R(k[3]) * (0.55 if w.long else 0.8), R(k[4]) * 0.6
    if not w.long or r.id == "hornet":  # a pistol (and by half the short Hornet, a fist on its front grip): the shoulders square to it, so that both arms can be long and both wrists straight
        d = p.at("LeftArm") - p.at("RightArm"); sq = -math.atan2(d.y, d.x) * (0.23 if w.long else 0.3) * (1 - 0.6 * tilt)
        for n in ("Spine", "Spine1", "Spine2"): p.turn(n, Quaternion(Z, sq))
    if kind.startswith("fire"): up += R(v[3]) * 0.5; cock += R(v[4]) * 0.5
    args = (aim * (1 - 0.7 * tilt), low, tilt, kick, up, cock)
    if w.look is None: w.sight(p, w.place(p, 1, 0, 0), 0)
    if kick: p.turn("Spine1", Quaternion(X, -kick * 1.6))
    g = w.place(p, *args); w.sight(p, w.place(p, *args[:3]), look * aim * (1 - 0.55 * tilt))
    if tilt or low: p.turn("Neck", Quaternion(X, R(9) * tilt)); p.turn("Head", Quaternion(X, R(8) * tilt - R(4) * low) @ Quaternion(Z, R(7) * tilt))
    wd = G.fetch(r, T, G.world(r, g, parts, body), parts); a = p.arm("Right", *G.hand(r, "Right", T, wd), Vector((-0.62, 0.25, -1)), True); b = p.arm("Left", *G.hand(r, "Left", T, wd), Vector((0.55, 0.10, -1)), True); return g, parts, off, max(a, b)

W_ = {}
def weapon(k):
    if k not in W_: a = time.time(); W_[k] = Weapon(k); print(who, k, "holds", getattr(W_[k].rec, "misses", ""), "front hand back", W_[k].back, "mm", round(time.time() - a, 1), "s", flush=True)
    return W_[k]

# ---------- keys ----------
def curves(ob, name, rows):
    """rows: {(path, index): values}, one per frame from frame 1. Linear keys: the motion is already there."""
    a = bpy.data.actions.new(name); a.use_fake_user = True; ob.animation_data_create(); ob.animation_data.action = a
    slot = a.slots.new(id_type="OBJECT", name=ob.name); ob.animation_data.action_slot = slot; bag = anim_utils.action_ensure_channelbag_for_slot(a, slot)
    for (path, i), (v, start, step) in rows.items():
        v = np.asarray(v, float); f = np.arange(start, start + len(v)); keep = np.ones(len(v), bool)
        if step: keep[1:] = v[1:] != v[:-1]
        elif len(v) > 2: keep[1:-1] = (np.abs(v[1:-1] - v[:-2]) > 1e-6) | (np.abs(v[2:] - v[1:-1]) > 1e-6)
        fc = bag.fcurves.new(path, index=i); fc.keyframe_points.add(int(keep.sum())); fc.keyframe_points.foreach_set("co", np.c_[f[keep], v[keep]].ravel().astype(np.float32)); fc.keyframe_points.foreach_set("interpolation", [0 if step else 1] * int(keep.sum())); fc.update()
    return a
def show(p, g, parts, w, vis=()):  # straight on to the scene, for a picture
    for n in order: rig.pose.bones[n].rotation_mode = "QUATERNION"; rig.pose.bones[n].rotation_quaternion = p.b[n]
    h = P + "Hips"; rig.pose.bones[h].location = rest[h].to_quaternion().inverted() @ (p.hips - rest[h].translation)
    for x in W_.values():
        for k, o in x.rec.mesh.items(): o.hide_render = x is not w or k in vis
    if w:
        w.root.rotation_mode = "QUATERNION"; m = Matrix.Translation(rig.location) @ g; w.root.location, w.root.rotation_quaternion = m.translation, m.to_quaternion()
        for k, m in parts.items(): o = w.rec.g.parts[k]; o.rotation_mode = "QUATERNION"; o.location, o.rotation_quaternion = m.translation, m.to_quaternion()
if MODE != "grips": exec(open(os.path.dirname(os.path.abspath(__file__)) + "/reel.py").read())
