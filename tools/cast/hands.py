# Hands on things, solved against the real surface: the palm is pressed on, then every finger closes joint by joint until it rests.
# Same idea as the Charge's (tools/charge/animate.py), for any rig of the cast.
import math
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
P, FINGERS, R = "mixamorig:", ("Index", "Middle", "Ring", "Pinky"), math.radians
RELAX = {"Index": (0.04, 0.22, 0.30, 0.18), "Middle": (0, 0.30, 0.36, 0.22), "Ring": (-0.03, 0.36, 0.40, 0.25), "Pinky": (-0.08, 0.42, 0.42, 0.26), "Thumb": (0.35, 0.05, 0.15, 0.15)}
OPENED = {"Index": (0.09, 0.02, 0.10, 0.05), "Middle": (0.02, 0.03, 0.10, 0.06), "Ring": (-0.05, 0.05, 0.12, 0.06), "Pinky": (-0.12, 0.08, 0.12, 0.06), "Thumb": (0.15, -0.12, 0.0, 0.05)}
LIMIT = {"Thumb": (0.95, 0.9, 1.1)}

def frame(d, pole): d = d.normalized(); y = (pole - d * pole.dot(d)).normalized(); return Matrix((d, y, d.cross(y))).transposed()
def limb(a, target, l1, l2, d1, d2, rest_pole, pole):
    """Two bones from a to target: their turns from rest, the middle joint, and how far short the target is."""
    v = target - a; dist = min(v.length, (l1 + l2) * 0.998); d = v.normalized(); short = v.length - dist
    k = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist); h = math.sqrt(max(0, l1 * l1 - k * k)); side = (pole - d * pole.dot(d)).normalized()
    mid = a + d * k + side * h; end = a + d * dist; q = lambda now, was: (frame(now, side) @ frame(was, rest_pole).transposed()).to_quaternion()
    return q(mid - a, d1), q(end - mid, d2), mid, end, short

class Hand:
    """One hand's rest shape: fingers point along f, the palm looks along p, t runs to the thumb."""
    def __init__(s, side, head):
        s.side, s.s = side, 1 if side == "Left" else -1; s.f = Vector((s.s, 0, 0)); s.wrist = head(side + "Hand")
        s.t = head(side + "HandIndex1") - head(side + "HandPinky1"); s.t = (s.t - s.f * s.t.dot(s.f)).normalized(); s.p = s.t.cross(s.f) * s.s; s.p = s.p if s.p.z < 0 else -s.p
        s.size = (head(side + "HandMiddle1") - s.wrist).length / 0.0955; s.chain = {n: [head(f"{side}Hand{n}{i}") for i in (1, 2, 3)] for n in (*FINGERS, "Thumb")}
        for n, c in s.chain.items(): c.append(c[2] + (c[2] - c[1]).normalized() * (0.026 if n == "Thumb" else {"Index": 0.021, "Middle": 0.0225, "Ring": 0.0215, "Pinky": 0.018}[n]) * s.size)
        s.rad = {k: v * s.size for k, v in {"Index": 0.0083, "Middle": 0.0085, "Ring": 0.008, "Pinky": 0.007, "Thumb": 0.0098}.items()}
        td = (s.chain["Thumb"][2] - s.chain["Thumb"][1]).normalized(); s.bend = {n: s.f.cross(s.p) for n in FINGERS}; s.bend["Thumb"] = td.cross((s.p * 0.75 - s.t * 0.65).normalized()).normalized()
        c = s.chain; mid = lambda n, k: s.wrist.lerp(c[n][0], k)
        s.pads = [(c["Index"][0] - s.wrist, 0.0135), (c["Middle"][0] - s.wrist, 0.0135), (c["Ring"][0] - s.wrist, 0.013), (c["Pinky"][0] - s.wrist, 0.012), (mid("Index", 0.62) - s.wrist, 0.015), (mid("Pinky", 0.60) - s.wrist, 0.016), (mid("Middle", 0.72) - s.wrist, 0.0125)]
        s.pads = [(v, r * s.size) for v, r in s.pads]
    def turn(s, f, p):
        f = Vector(f).normalized(); p = Vector(p); p = (p - f * p.dot(f)).normalized(); return (Matrix((f, p, f.cross(p))).transposed() @ Matrix((s.f, s.p, s.f.cross(s.p)))).to_quaternion()
    def joints(s, n, a): x = s.bend[n]; return [Quaternion(s.f if n == "Thumb" else s.p, a[0] * s.s) @ Quaternion(x, a[1]), Quaternion(x, a[2]), Quaternion(x, a[3])]
    def points(s, n, ang, q, w):
        c = s.chain[n]; out = [w + q @ (c[0] - s.wrist)]; acc = q.copy()
        for i, j in enumerate(s.joints(n, ang)): acc = acc @ j; out.append(out[-1] + acc @ (c[i + 1] - c[i]))
        return out
    def flesh(s, q, w, fingers):  # the hand as beads, for the other hand to rest on
        vs, fs = [], []
        def bead(c, r):
            k = len(vs); vs.extend(c + Vector(v) * r for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))); fs.extend([(k + a, k + b, k + c_) for a, b, c_ in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5))])
        for n in fingers:
            pt = s.points(n, fingers[n], q, w); [bead(pt[i].lerp(pt[i + 1], k / 5), s.rad[n] * 1.12) for i in range(3) for k in range(6)]
        for v, r in s.pads: bead(w + q @ v, r)
        return vs, fs

def solid(objs, base, extra=()):
    """Mesh objects (and loose shapes) as one tree, in the space of `base`."""
    vs, fs = [], []; inv = base.matrix_world.inverted()
    for o in objs: m = inv @ o.matrix_world; k = len(vs); vs += [m @ v.co for v in o.data.vertices]; fs += [[k + i for i in p.vertices] for p in o.data.polygons]
    for v, f in extra: k = len(vs); vs += v; fs += [[k + i for i in p] for p in f]
    return BVHTree.FromPolygons(vs, fs)

def close(h, tree, q, w, start=OPENED, skip=(), thumb=0.35, gap=0.0):
    out = {}
    for n in (*FINGERS, "Thumb"):
        a = list(start[n])
        if n == "Thumb": a[0] = thumb
        if n in skip: out[n] = tuple(a); continue
        lim = LIMIT.get(n, (1.5, 1.8, 1.15)); rate = (1.0, 0.8, 0.8) if n == "Thumb" else (0.9, 1.0, 0.6); free = [True] * 3; touched = False; r = h.rad[n] + gap
        def hit():
            pts = h.points(n, a, q, w)
            for i in range(max([-1, *[j for j in range(3) if not free[j]]]) + 1 if touched else 0, 3):
                for k in range(1, 6):
                    d = tree.find_nearest(pts[i].lerp(pts[i + 1], k / 5), 0.05)
                    if d[0] is not None and d[3] < r * (0.92 if i == 2 and k == 5 else 1): return i
            return None
        for d in ((0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5, -0.7, 0.7) if n == "Thumb" else (0, -0.06, 0.06, -0.12, 0.12)):  # the nearest spread that is clear
            a[0] = (thumb if n == "Thumb" else start[n][0]) + d
            if hit() is None: break
        for _ in range(170):
            if not any(free): break
            old = list(a)
            for i in range(3):
                if free[i]: a[i + 1] += rate[i] * R(1.2)
                if a[i + 1] >= lim[i]: a[i + 1] = lim[i]; free[i] = False
            k = hit()
            if k is not None:
                a = old; touched = True
                for i in range(k + 1): free[i] = False
        out[n] = tuple(a)
    return out

def press(h, tree, at, f, p, palm=(0.078, 0.0), far=0.05, sink=0.0015):
    """Brings the palm straight on to the solid over `at` until the first pad touches (skin gives `sink`). Returns wrist, turn."""
    q = h.turn(f, p); d = q @ h.p; base = Vector(at) - q @ (h.f * palm[0] * h.size + h.t * palm[1] * h.size); lo, hi = -far - 0.03, far
    def touch(x):
        for v, r in h.pads:
            n = tree.find_nearest(base + d * x + q @ v, 0.08)
            if n[0] is not None and n[3] < r - sink: return True
        return False
    x = lo
    while x < hi and not touch(x): x += 0.002
    for _ in range(6): x -= 0.0004 if touch(x) else 0
    return base + d * x, q

def reach_tip(h, n, tree, q, w, goal, way, start=(0.0, 0.35, 0.45, 0.25)):
    """Bends one finger so that its pad rests on `goal`, from the side `way` looks at, without going into the solid."""
    a = list(start); r = h.rad[n]
    def cost(a):
        pt = h.points(n, a, q, w); c = (pt[3].lerp(pt[2], 0.25) - (goal + way * r * 0.9)).length
        for i in range(3):
            for k in (1, 3, 5):
                d = tree.find_nearest(pt[i].lerp(pt[i + 1], k / 5), 0.05)
                if d[0] is not None and not (i == 2 and k >= 3): c += max(0, r * 0.95 - d[3]) * 1.5
        return c + 0.002 * abs(a[0]) + max(0, a[3] - a[2]) * 0.01
    best, step = cost(a), 0.25
    while step > 0.004:
        moved = False
        for i in range(4):
            for sg in (1, -1):
                b = list(a); b[i] = max((-0.45, -0.15, 0.0, 0.0)[i], min((0.45, 1.5, 1.8, 1.1)[i], b[i] + sg * step)); c = cost(b)
                if c < best - 1e-6: a, best, moved = b, c, True
        if not moved: step /= 2
    return tuple(a), best
