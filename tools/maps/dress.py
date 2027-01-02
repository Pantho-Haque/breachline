# Step 5: generate the look of a Dhaka map from its layout (04-gameplay/layout.json) and the real data (02-clean).
#   Inside the 160×120 m box every solid cell is drawn exactly on its collision box. A building is one owner's cells: its
#   street faces are whole facade runs (bays stretched to fit, never a cut window), shops below, flats or offices above.
#   Props fill their collision box. Anything that overhangs a lane (signs, awnings, wires, bridges, the station) is above
#   head height, so what stops you is what you see. Outside the box: the real footprints, extruded.
# Output: one mesh per surface, "M_<surface>" (world.ts SURFACES). facade-*, signs and banners carry their own UVs
# (facades in metres, atlases 0..1 from the top left); everything else gets metre UVs from the engine.
# Game axes = glTF axes: x = column × 2 m, z = row × 2 m, y up. Writes maps-src/<id>/06-export/<id>.raw.glb.
# Run: python3 tools/maps/dress.py <id>
import json
import math
import os
import random
import struct
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MAP = sys.argv[1]
SRC = os.path.join(ROOT, "maps-src", MAP)
CELL, BAY, WALL = 2.0, 3.2, 5.0
REACH = 110.0  # how far past the box the real buildings are drawn

layout = json.load(open(os.path.join(SRC, "04-gameplay", "layout.json")))
W, H = layout["size"]
X1, Z1 = W * CELL, H * CELL
rows = open(os.path.join(SRC, "04-gameplay", f"{MAP}.txt")).read().split()
load = lambda n: json.load(open(os.path.join(SRC, "02-clean", n)))["features"]
buildings, roads = load("buildings.geojson"), load("roads.geojson")
ATLAS = json.load(open(os.path.join(ROOT, "tools/maps/banners.json")))
BOARDS = json.load(open(os.path.join(ROOT, "tools/maps/boards.json")))
area = layout["area"]
cx, cz, deg = area["centre"]["x"], area["centre"]["z"], area["rotationDeg"]
cs, sn = math.cos(math.radians(deg)), math.sin(math.radians(deg))
rnd = lambda key: random.Random(f"{MAP}:{key}")


def to_game(p):  # local metres (02-clean) → game x, z
    dx, dz = p[0] - cx, p[1] - cz
    return (dx * cs + dz * sn + X1 / 2, -dx * sn + dz * cs + Z1 / 2)


def in_poly(pt, poly):
    x, z, c = pt[0], pt[1], False
    j = len(poly) - 1
    for i in range(len(poly)):
        if (poly[i][1] > z) != (poly[j][1] > z) and x < (poly[j][0] - poly[i][0]) * (z - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]:
            c = not c
        j = i
    return c


# ---------------- geometry buckets: one mesh per surface ----------------
class Bucket:
    def __init__(self):
        self.v, self.f, self.c, self.uv = [], [], [], []

    def face(self, pts, col, normal=None, uv=None):
        """pts in game coords; wound so the face points along `normal` when given. col: one colour, or one per point."""
        cols = list(col) if isinstance(col[0], (tuple, list)) else [col] * len(pts)
        if normal is not None:
            a, b, c = pts[0], pts[1], pts[2]
            u, w = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
            n = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
            if sum(n[i] * normal[i] for i in range(3)) < 0:
                pts, cols, uv = pts[::-1], cols[::-1], uv[::-1] if uv else uv
        base = len(self.v)
        self.v += [tuple(p) for p in pts]
        self.c += cols
        self.uv += uv or [(0.0, 0.0)] * len(pts)
        self.f.append(tuple(range(base, base + len(pts))))


B = {}


def bucket(name):
    return B.setdefault(name, Bucket())


MOVING = {}  # vehicle name → its own buckets, drawn around 0, 0 with its nose along +x (client/traffic.ts moves them)


def vehicle(name, L, D, draw):
    global B
    keep, B = B, {}
    draw(Local(-L / 2, -D / 2, L / 2, D / 2, True))
    MOVING[name], B = B, keep


def box(mat, x0, y0, z0, x1, y1, z1, col, skip=("bottom",), ao=None):
    """ao: brightness at the foot, for the big things that stand on the ground."""
    b, lo = bucket(mat), tuple(c * (ao or 1) for c in col)
    side = [lo, lo, col, col]
    faces = {
        "top": ([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 1, 0), col),
        "bottom": ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0), lo),
        "n": ([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, -1), side),
        "s": ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1), side),
        "w": ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0), side),
        "e": ([(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)], (1, 0, 0), side),
    }
    for k, (pts, n, c) in faces.items():
        if k not in skip:
            b.face(pts, c, n)


def cyl(mat, x, z, r, y0, y1, col, seg=8, cap=True):
    b = bucket(mat)
    ring = [(x + r * math.cos(2 * math.pi * i / seg), z + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    for i in range(seg):
        (ax, az), (bx, bz) = ring[i], ring[(i + 1) % seg]
        mx, mz = (ax + bx) / 2 - x, (az + bz) / 2 - z
        b.face([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], col, (mx, 0, mz))
    if cap:
        b.face([(px, y1, pz) for px, pz in ring], col, (0, 1, 0))


def dome(mat, x, z, r, y0, col, seg=10, rings=4):
    b = bucket(mat)
    for j in range(rings):
        a0, a1 = math.pi / 2 * j / rings, math.pi / 2 * (j + 1) / rings
        for i in range(seg):
            t0, t1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            p = lambda a, t: (x + r * math.cos(a) * math.cos(t), y0 + r * math.sin(a), z + r * math.cos(a) * math.sin(t))
            q = [p(a0, t0), p(a0, t1), p(a1, t1), p(a1, t0)]
            m = p((a0 + a1) / 2, (t0 + t1) / 2)
            b.face(q, col, (m[0] - x, m[1] - y0, m[2] - z))


def strip(mat, line, w, y, col):  # a flat ribbon along a polyline (roads), game coords
    b = bucket(mat)
    for (ax, az), (bx, bz) in zip(line, line[1:]):
        dx, dz = bx - ax, bz - az
        L = math.hypot(dx, dz) or 1
        nx, nz = -dz / L * w / 2, dx / L * w / 2
        b.face([(ax + nx, y, az + nz), (bx + nx, y, bz + nz), (bx - nx, y, bz - nz), (ax - nx, y, az - nz)], col, (0, 1, 0))


def beam(mat, a, c, t, col):  # thin square bar between two 3D points (wires, rails)
    dx, dy, dz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
    L = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
    ux, uz = -dz / L, dx / L  # horizontal side vector
    s = t / 2
    corners = lambda p: [(p[0] + ux * s, p[1] + s, p[2] + uz * s), (p[0] - ux * s, p[1] + s, p[2] - uz * s), (p[0] - ux * s, p[1] - s, p[2] - uz * s), (p[0] + ux * s, p[1] - s, p[2] + uz * s)]
    A, C = corners(a), corners(c)
    b = bucket(mat)
    for i in range(4):
        j = (i + 1) % 4
        b.face([A[i], A[j], C[j], C[i]], col)


def touches_box(ring):
    if any(-2 <= x <= 2 * W + 2 and -2 <= z <= 2 * H + 2 for x, z in ring):
        return True
    return any(in_poly(p, ring) for p in ((0, 0), (2 * W, 0), (0, 2 * H), (2 * W, 2 * H)))


def clip(poly, inside, cut):
    """Sutherland–Hodgman against one half-plane: inside(p) → bool, cut(p, q) → the crossing point."""
    out = []
    for i in range(len(poly)):
        p, q = poly[i - 1], poly[i]
        if inside(q):
            if not inside(p):
                out.append(cut(p, q))
            out.append(q)
        elif inside(p):
            out.append(cut(p, q))
    return out


def at_x(x0):
    return lambda p, q: (x0, p[1] + (q[1] - p[1]) * (x0 - p[0]) / (q[0] - p[0]))


def at_z(z0):
    return lambda p, q: (p[0] + (q[0] - p[0]) * (z0 - p[1]) / (q[1] - p[1]), z0)


def outside_pieces(ring):
    """The parts of a footprint outside the box: west, east, and the north/south strips between them."""
    X, Z = 2 * W, 2 * H
    west = clip(ring, lambda p: p[0] <= 0, at_x(0))
    east = clip(ring, lambda p: p[0] >= X, at_x(X))
    mid = clip(clip(ring, lambda p: p[0] >= 0, at_x(0)), lambda p: p[0] <= X, at_x(X))
    north = clip(mid, lambda p: p[1] <= 0, at_z(0))
    south = clip(mid, lambda p: p[1] >= Z, at_z(Z))
    area = lambda r: abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))) / 2
    return [r for r in (west, east, north, south) if len(r) >= 3 and area(r) > 1.0]

WHITE, CONCRETE, DARK = (1, 1, 1), (0.86, 0.85, 0.82), (0.1, 0.1, 0.11)
PLASTER = [(0.98, 0.94, 0.84), (0.96, 0.86, 0.7), (0.95, 0.82, 0.78), (0.84, 0.92, 0.86), (0.82, 0.88, 0.96), (0.98, 0.98, 0.96), (0.92, 0.76, 0.64), (0.96, 0.92, 0.7)]
OCHRE = [(1, 0.9, 0.66), (0.98, 0.84, 0.62), (0.92, 0.9, 0.8), (0.98, 0.8, 0.68)]
GLASS = [(0.95, 0.96, 0.92), (0.72, 0.84, 0.78), (1, 0.9, 0.78), (0.7, 0.78, 0.86)]
PANEL = [(1, 0.97, 0.92), (0.94, 0.86, 0.74), (0.86, 0.74, 0.64), (0.9, 0.94, 0.95)]
PAINT = [(0.78, 0.16, 0.13), (0.12, 0.42, 0.26), (0.14, 0.3, 0.62), (0.9, 0.68, 0.14), (0.86, 0.42, 0.14), (0.45, 0.2, 0.5)]
TIN = [(0.42, 0.52, 0.62), (0.36, 0.52, 0.42), (0.62, 0.42, 0.3), (0.66, 0.66, 0.64)]
GREEN, STEEL = (0.1, 0.45, 0.28), (0.34, 0.35, 0.37)
mul = lambda c, k: tuple(v * k for v in c)

# Per map, in cells (r0, c0, r1, c1): paint on the road, bridges and gantries over it (y ≥ 5.4 m: nobody can touch them).
DECOR = {
    "gulshan2": {"hatch": [(23, 32, 27, 47), (32, 32, 36, 47)], "zebra": [(37, 33, 38, 39), (21, 41, 22, 46), (22, 30, 25, 31)],
                 "lanes": [("h", 7.5, 11, 69), ("h", 48, 12, 68), ("v", 36.5, 39, 46), ("v", 44, 10, 21), ("v", 53, 10, 28), ("v", 15, 36, 46), ("v", 65, 37, 46)],
                 "bridges": [], "gantry": [("h", 45, 33, 40, "dir0"), ("h", 11, 41, 47, "dir1")], "palms": 0},
    "mirpur": {"hatch": [(44, 30, 50, 37), (44, 42, 50, 50)], "zebra": [(41, 32, 42, 47), (43, 25, 47, 26), (43, 53, 47, 54)],
               "lanes": [("h", 45.5, 10, 25), ("h", 45.5, 55, 70), ("v", 35.4, 11, 40), ("v", 44.6, 11, 40)],
               "bridges": [("h", 50.6, 27, 53), ("h", 42.2, 27, 53), ("v", 27.7, 41, 52), ("v", 52.3, 41, 52)], "gantry": [("v", 24, 43, 48, "dir2")], "palms": 0},
    "uttara": {"hatch": [(46, 60, 50, 71)], "zebra": [(44, 58, 45, 73), (12, 62, 13, 70)],
               "lanes": [("h", 7.5, 12, 74), ("h", 48.5, 10, 73), ("v", 62.8, 14, 44), ("v", 69, 14, 44), ("v", 12.5, 34, 46)],
               "bridges": [("h", 42.5, 58, 74)], "gantry": [("h", 14.5, 58, 74, "dir1")], "palms": 1},
}[MAP]

ground = {(r, c): k for r, c, k in layout["ground"]}
solid = {(r, c): k for r, c, k in layout["solid"]}
owner = {(r, c): i for r, c, i in layout["owner"]}
blds = layout["blds"]
FENCED = {"gulshan2": (3, 26), "mirpur": (3, 16), "uttara": (3, 17)}[MAP]  # what closes the two spawns, drawn as railings: the only way a street outside is ever seen
for i in FENCED:
    blds[i]["style"] = "wall"
FLOOR = set(".abTD")
inside = lambda r, c: 0 <= r < H and 0 <= c < W
floor_at = lambda r, c: inside(r, c) and rows[r][c] in FLOOR
open_at = lambda r, c: inside(r, c) and rows[r][c] != "#"  # a street: floor, or a prop standing on it


def b_height(i):
    b = blds[i]
    return WALL if b["style"] == "wall" else max(2, b["floors"]) * BAY + 0.6


def atlas(name, mat="banners"):
    if mat == "signs":
        return ((name % 4) / 4, (name // 4) / 10, (name % 4 + 1) / 4, (name // 4 + 1) / 10)
    return (BOARDS if mat == "boards" else ATLAS)[name]


def decal(cell, a, b, y0, y1, n, out=0.0, mat="banners", col=WHITE):
    """An atlas cell on an upright rectangle a→b (x, z), reading left to right for someone who faces it (n points at them)."""
    a, b = (a[0] + n[0] * out, a[1] + n[1] * out), (b[0] + n[0] * out, b[1] + n[1] * out)
    if (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0:  # the reader's right, facing −n, is (n.z, −n.x)
        a, b = b, a
    u0, v0, u1, v1 = atlas(cell, mat)
    bucket(mat).face([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], col, (n[0], 0, n[1]), [(u0, v1), (u1, v1), (u1, v0), (u0, v0)])


def slab(mat, a, b, y0, y1, n, d, col, skip=("bottom",), d0=0.0):
    """A box on a wall: from a to b along it, d0..d out of it."""
    xs, zs = [a[0] + n[0] * d0, a[0] + n[0] * d, b[0] + n[0] * d], [a[1] + n[1] * d0, a[1] + n[1] * d, b[1] + n[1] * d]
    box(mat, min(xs), y0, min(zs), max(xs), y1, max(zs), col, skip)


def wire(a, b, sag, t=0.03, col=(0.07, 0.07, 0.08), n=3):
    """A hanging cable: a three-sided bar in n pieces. Its uv is how far the wind takes it: u for the whole hang (none at the hooks), v for a flutter."""
    W = [(min(1, sag * 1.4) * 4 * i / n * (1 - i / n), 0.0) for i in range(n + 1)]
    P = [tuple(a[k] + (b[k] - a[k]) * i / n - (sag * 4 * (i / n) * (1 - i / n) if k == 1 else 0) for k in range(3)) for i in range(n + 1)]
    L = math.hypot(b[0] - a[0], b[2] - a[2]) or 1
    ux, uz = -(b[2] - a[2]) / L * t, (b[0] - a[0]) / L * t
    off = [(ux, 0, uz), (-ux, 0, -uz), (0, t * 1.7, 0)]
    for p, q, wp, wq in zip(P, P[1:], W, W[1:]):
        for i in range(3):
            o, k = off[i], off[(i + 1) % 3]
            m = [(o[j] + k[j]) / 2 - sum(v[j] for v in off) / 3 for j in range(3)]
            bucket("cloth").face([(p[0] + o[0], p[1] + o[1], p[2] + o[2]), (q[0] + o[0], q[1] + o[1], q[2] + o[2]), (q[0] + k[0], q[1] + k[1], q[2] + k[2]), (p[0] + k[0], p[1] + k[1], p[2] + k[2])], col, m, [wp, wq, wq, wp])


def wheel(x, z, r, w, axis, col=DARK, seg=10):
    """axis: the axle's direction, "x" or "z"."""
    b = bucket("plain")
    ring = [(r * math.cos(2 * math.pi * i / seg), r + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    P = (lambda u, y, s: (x + s * w / 2, y, z + u)) if axis == "x" else (lambda u, y, s: (x + u, y, z + s * w / 2))
    ax = (1, 0, 0) if axis == "x" else (0, 0, 1)
    for s in (1, -1):
        b.face([P(u, y, s) for u, y in ring], col, mul(ax, s))
        b.face([P(u * 0.45, r + (y - r) * 0.45, s * 1.04) for u, y in ring], (0.6, 0.6, 0.6), mul(ax, s))
    for i in range(seg):
        (u0, y0), (u1, y1) = ring[i], ring[(i + 1) % seg]
        m = ((u0 + u1) / 2, (y0 + y1) / 2 - r)
        b.face([P(u0, y0, 1), P(u1, y1, 1), P(u1, y1, -1), P(u0, y0, -1)], mul(col, 0.8), (0, m[1], m[0]) if axis == "x" else (m[0], m[1], 0))


def blob(x, y, z, r, col, R, seg=7, ringn=4, flat=0.8):
    """A lumpy ball of leaves, lit from above."""
    b = bucket("leaf")
    pts = []
    for j in range(ringn + 1):
        a = -math.pi / 2 + math.pi * j / ringn
        ring = []
        for i in range(seg):
            t, k = 2 * math.pi * (i + j * 0.5) / seg, r * R.uniform(0.82, 1.14)
            ring.append((x + k * math.cos(a) * math.cos(t), y + k * flat * math.sin(a), z + k * math.cos(a) * math.sin(t)))
        pts.append(ring)
    sh = lambda p: mul(col, 0.55 + 0.5 * max(0, min(1, (p[1] - y) / (r * flat) * 0.5 + 0.5)))
    for j in range(ringn):
        for i in range(seg):
            q = [pts[j][i], pts[j][(i + 1) % seg], pts[j + 1][(i + 1) % seg], pts[j + 1][i]]
            for tri in ((q[0], q[1], q[2]), (q[0], q[2], q[3])):
                m = [sum(p[k] for p in tri) / 3 - (x, y, z)[k] for k in range(3)]
                bucket("leaf").face(list(tri), [sh(p) for p in tri], m)


LEAF = [(0.62, 0.85, 0.5), (0.72, 0.9, 0.5), (0.55, 0.78, 0.52)]


def tree(x, z, y0, h, R, s=1.0):
    cyl("planks", x, z, 0.16 * s, y0, y0 + h, (0.5, 0.42, 0.34), seg=6, cap=False)
    col = R.choice(LEAF)
    for i in range(4):
        a = R.uniform(0, 6.28)
        d = 0 if i == 0 else R.uniform(0.7, 1.2) * s
        blob(x + d * math.cos(a), y0 + h + R.uniform(-0.2, 0.9) * s, z + d * math.sin(a), R.uniform(1.1, 1.6) * s, col, R)


def palm(x, z, y0, h, R):
    cyl("planks", x, z, 0.15, y0, y0 + h, (0.62, 0.55, 0.46), seg=6, cap=False)
    for i in range(9):
        a = 2 * math.pi * i / 9 + R.uniform(-0.2, 0.2)
        dx, dz = math.cos(a), math.sin(a)
        P = [(x, y0 + h, z), (x + dx * 1.3, y0 + h + 0.55, z + dz * 1.3), (x + dx * 2.6, y0 + h - 0.5, z + dz * 2.6)]
        w = 0.38
        for (p, q, w0, w1) in ((P[0], P[1], 0.1, w), (P[1], P[2], w, 0.04)):
            quad = [(p[0] - dz * w0, p[1], p[2] + dx * w0), (q[0] - dz * w1, q[1], q[2] + dx * w1), (q[0] + dz * w1, q[1], q[2] - dx * w1), (p[0] + dz * w0, p[1], p[2] - dx * w0)]
            for n in ((0, 1, 0), (0, -1, 0)):
                bucket("leaf").face(quad, (0.6, 0.85, 0.45) if n[1] > 0 else (0.35, 0.5, 0.28), n)


# ---------------- ground: paved per zone, dark where it meets a wall ----------------
PAVE = {"road": ("asphalt", (0.92, 0.92, 0.94)), "path": ("paver", (0.95, 0.93, 0.9)), "tile": ("tiles", (0.96, 0.95, 0.92)), "market": ("cement", (0.74, 0.7, 0.64))}


def ao_at(x, z):
    k = 1.0
    r, c = int(z // CELL), int(x // CELL)
    for rr in range(r - 1, r + 2):
        for cc in range(c - 1, c + 2):
            if inside(rr, cc) and rows[rr][cc] not in FLOOR:
                d = math.hypot(max(cc * CELL - x, 0, x - (cc + 1) * CELL), max(rr * CELL - z, 0, z - (rr + 1) * CELL))
                k = min(k, 0.58 + 0.42 * min(1, d / 1.3))
    return k


SITES = {}
for s in "ab":
    q = [(r, c) for r in range(H) for c in range(W) if rows[r][c] == s]
    SITES[s] = (min(r for r, _ in q), min(c for _, c in q), max(r for r, _ in q), max(c for _, c in q))
in_site = lambda s, r, c: SITES[s][0] - 1 <= r <= SITES[s][2] + 1 and SITES[s][1] - 1 <= c <= SITES[s][3] + 1
for r in range(H):
    for c in range(W):
        if rows[r][c] == "#":
            continue
        mat, col = PAVE[ground[(r, c)]]
        if MAP == "mirpur" and mat == "tiles":  # site A is the fire station's concrete yard, site B the hospital's tiled one
            mat, col = ("cement", (0.62, 0.61, 0.6)) if c < W // 2 else (mat, (0.72, 0.78, 0.78))
        if MAP != "mirpur" and in_site("a", r, c):  # the bank's grey granite, the mosque's pale marble
            mat, col = "cement", (0.7, 0.75, 0.83) if MAP == "gulshan2" else (0.98, 1, 0.96)
        x, z = c * CELL, r * CELL
        k = {(i, j): mul(col, ao_at(min(max(x + i, x + 1e-3), x + 2 - 1e-3), min(max(z + j, z + 1e-3), z + 2 - 1e-3))) for i in range(3) for j in range(3)}
        flat = len({round(v[0], 3) for v in k.values()}) == 1
        for i, j, s in ([(0, 0, 2)] if flat else [(i, j, 1) for i in (0, 1) for j in (0, 1)]):
            q = [(i, j), (i + s, j), (i + s, j + s), (i, j + s)]
            bucket(mat).face([(x + a, 0, z + b) for a, b in q], [k[p] for p in q], (0, 1, 0))
        # a painted kerb line where the carriageway ends
        if ground[(r, c)] == "road":
            for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                if ground.get((r + dr, c + dc), "road") != "road" and open_at(r + dr, c + dc):
                    for t in (0, 1):
                        w = 0.22
                        x0, x1 = (x + t, x + t + 1) if dr else ((x, x + w) if dc < 0 else (x + 2 - w, x + 2))
                        z0, z1 = (z + t, z + t + 1) if dc else ((z, z + w) if dr < 0 else (z + 2 - w, z + 2))
                        bucket("paint").face([(x0, 0.012, z0), (x1, 0.012, z0), (x1, 0.012, z1), (x0, 0.012, z1)], (0.92, 0.72, 0.14) if t else (0.16, 0.16, 0.17), (0, 1, 0))

road_at = lambda r, c: inside(r, c) and rows[r][c] == "." and ground.get((r, c)) == "road"
WORN, YELLOW = (0.7, 0.69, 0.66), (0.84, 0.64, 0.14)


def flat_quad(q, col):
    bucket("paint").face([(x, 0.012, z) for x, z in q], col, (0, 1, 0))


for r0, c0, r1, c1 in DECOR["hatch"]:
    for r in range(r0, r1 + 1):
        for c in range(c0, c1 + 1):
            if road_at(r, c):
                x, z, w = c * CELL, r * CELL, 0.09
                flat_quad([(x, z), (x + w, z), (x + 2, z + 2 - w), (x + 2, z + 2), (x + 2 - w, z + 2), (x, z + w)], YELLOW)
                flat_quad([(x + 2, z), (x + 2, z + w), (x + w, z + 2), (x, z + 2), (x, z + 2 - w), (x + 2 - w, z)], YELLOW)
for r0, c0, r1, c1 in DECOR["zebra"]:
    across = (c1 - c0) >= (r1 - r0)  # stripes run along the traffic, across the band
    for r in range(r0, r1 + 1):
        for c in range(c0, c1 + 1):
            if road_at(r, c):
                x, z = c * CELL, r * CELL
                for t in (0.25, 1.25):
                    q = (x + t, z, x + t + 0.55, z + 2) if across else (x, z + t, x + 2, z + t + 0.55)
                    flat_quad([(q[0], q[1]), (q[2], q[1]), (q[2], q[3]), (q[0], q[3])], WORN)
for d, at, a, b in DECOR["lanes"]:
    for k in range(a, b):
        r, c = (int(at), k) if d == "h" else (k, int(at))
        if k % 2 == 0 and road_at(r, c):
            p, q = at * CELL + (1 if at == int(at) else 0), k * CELL
            x0, z0, x1, z1 = (q, p - 0.08, q + 2, p + 0.08) if d == "h" else (p - 0.08, q, p + 0.08, q + 2)
            flat_quad([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], WORN)

# ---------------- buildings: whole facade runs ----------------
UPPER = {"res": "facade-res", "old": "facade-old", "market": "facade-old", "glass": "facade-glass", "office": "facade-office", "net": "facade-net"}


def tint(i):
    R, st = rnd(f"b{i}"), blds[i]["style"]
    if st == "res":
        return mul(R.choice(PLASTER), R.uniform(0.86, 1))
    return R.choice({"old": OCHRE, "market": OCHRE, "glass": GLASS, "office": PANEL}.get(st, [WHITE]))


def facade(mat, a, b, y0, y1, n, col, R, foot=1.0):
    """a→b as a whole number of bays; y in storeys, so windows line up on every side of the building."""
    L = math.dist(a, b)
    bays = max(1, round(L / BAY))
    u0, v0 = R.randrange(4) * BAY, R.randrange(4) * BAY - (y0 if mat == "facade-shop" else 0)
    if (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0:
        a, b = b, a
    lo = mul(col, foot)
    bucket(mat).face([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], [lo, lo, col, col], (n[0], 0, n[1]),
                     [(u0, v0 + y0), (u0 + bays * BAY, v0 + y0), (u0 + bays * BAY, v0 + y1), (u0, v0 + y1)])
    return bays


def neighbour(r, c):  # what stands past an edge: ("open",) | ("b", owner) | ("s", kind)
    if not inside(r, c):
        return None
    if rows[r][c] != "#":
        return ("open",)
    return ("b", owner[(r, c)]) if (r, c) in owner else ("s", solid[(r, c)])


def runs_of(cells):
    """The outline of a set of cells as straight runs: (a, b, n, what's past it), each with one neighbour."""
    out = []
    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        edges = {}
        for r, c in cells:
            if (r + dr, c + dc) not in cells:
                nb = neighbour(r + dr, c + dc)
                if nb:
                    edges.setdefault(((r, c)[0 if dr else 1], nb), []).append(c if dr else r)
        for (line, nb), ks in edges.items():
            ks.sort()
            s = 0
            for i in range(len(ks)):
                if i + 1 == len(ks) or ks[i + 1] != ks[i] + 1:
                    p, q, at = ks[s] * CELL, (ks[i] + 1) * CELL, (line + (1 if dr + dc > 0 else 0)) * CELL
                    out.append(((p, at), (q, at), (0, dr), nb) if dr else ((at, p), (at, q), (dc, 0), nb))
                    s = i + 1
    return out


RAIL = (0.09, 0.25, 0.19)
LIFTS = []  # glass towers' street sides a window cleaner can hang on: (middle, way out, height)
BALCONIES = []  # (one end, other end, floor height, way out)
anchors = []  # points on street walls where cables and signs can hang: (x, z, n)


def split(a, b, step):
    n = max(1, round(math.dist(a, b) / step))
    P = [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
    return list(zip(P, P[1:]))


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def street_front(i, a, b, n, R):
    """Everything on a building's street side: shopfronts, boards, awnings, balconies, blade signs."""
    st, h, col = blds[i]["style"], b_height(i), tint(i)
    main = ground.get((int((a[1] + b[1]) / 2 + n[1]) // 2, int((a[0] + b[0]) / 2 + n[0]) // 2), "road")
    if i in FENCED:  # railings with the live street behind; the collision is still the 5 m wall
        slab("cement", a, b, 0, 1.1, n, 0, CONCRETE, (), -0.3)
        for y in (1.35, 3.1, 4.86):
            slab("plain", a, b, y, y + 0.09, n, -0.02, RAIL, (), -0.1)
        for p, q in split(a, b, 0.5):
            slab("plain", lerp(p, q, 0.46), lerp(p, q, 0.54), 1.1, 5.0, n, -0.04, RAIL, ("top", "bottom"), -0.08)
        for p, q in split(a, b, 4):
            slab("plain", p, lerp(p, q, 0.05), 1.1, 5.15, n, 0, RAIL, ("bottom",), -0.16)
        deep = Z1 - a[1] if n[1] < 0 else a[1]  # the neighbours' flanks, which the old wall hid
        for (x, z), s in ((min(a, b), 1), (max(a, b), -1)):
            nb = owner.get((int((z - n[1]) // 2), int((x - s) // 2)))
            if not nb == i:
                top = b_height(nb) if nb is not None else WALL
                bucket("cement").face([(x, 0, z), (x, 0, z - n[1] * deep), (x, top, z - n[1] * deep), (x, top, z)], [mul(CONCRETE, 0.7)] * 2 + [CONCRETE] * 2, (s, 0, 0))
        return
    if st == "wall":  # a compound wall: rendered brick with posters, tin sheet above, trees behind
        slabcol = R.choice([(0.92, 0.88, 0.78), (0.8, 0.86, 0.82), (0.9, 0.82, 0.74)])
        bucket("cement").face([(a[0], 0, a[1]), (b[0], 0, b[1]), (b[0], 3, b[1]), (a[0], 3, a[1])], [mul(slabcol, 0.6)] * 2 + [slabcol] * 2, (n[0], 0, n[1]))
        bucket("metal").face([(a[0], 3, a[1]), (b[0], 3, b[1]), (b[0], WALL, b[1]), (a[0], WALL, a[1])], R.choice(TIN), (n[0], 0, n[1]))
        slab("cement", a, b, 2.92, 3.08, n, 0.08, CONCRETE, ())
        for p, q in split(a, b, 7):
            if math.dist(p, q) >= 3.4 and R.random() < 0.6:
                decal("posters", lerp(p, q, 0.25), lerp(p, q, 0.25 + 3 / math.dist(p, q)), 0.9, 1.95, n, 0.02)
        return
    if st == "mosque":
        bucket("plain").face([(a[0], 0, a[1]), (b[0], 0, b[1]), (b[0], h, b[1]), (a[0], h, a[1])], [(0.7, 0.7, 0.68)] * 2 + [(0.97, 0.97, 0.94)] * 2, (n[0], 0, n[1]))
        for y0, sc in ((0.0, 1.0), (5.4, 0.8)):
            for p, q in split(a, b, 3.2):
                m, L = lerp(p, q, 0.5), math.dist(p, q)
                ux, uz = (q[0] - p[0]) / L, (q[1] - p[1]) / L
                for grow, c2, out in ((1.16, (0.12, 0.44, 0.3), 0.015), (1.0, (0.16, 0.24, 0.24), 0.03)):
                    arch = [(-0.95, 0.0), (0.95, 0.0), (0.95, 2.4), (0.62, 3.1), (0, 3.7), (-0.62, 3.1), (-0.95, 2.4)]
                    bucket("plain").face([(m[0] + ux * u * sc * grow + n[0] * out, y0 + 0.05 + v * sc * (1.05 if grow > 1 else 1), m[1] + uz * u * sc * grow + n[1] * out) for u, v in arch], c2, (n[0], 0, n[1]))
        for y in (4.7, h - 0.5):
            slab("plain", a, b, y, y + 0.35, n, 0.16, (0.12, 0.44, 0.3), ())
        return
    shop = st in ("market", "old") or (st == "res" and main != "tile") or (st == "glass" and R.random() < 0.35)
    if st == "net":
        facade("facade-net", a, b, 0, h, n, WHITE, R, 0.7)
        slab("planks", a, b, 4.6, 4.75, n, 0.5, (0.8, 0.75, 0.68), ())
        return
    facade("facade-shop" if shop else UPPER[st], a, b, 0, BAY, n, WHITE if shop else col, R, 0.72)
    facade(UPPER[st], a, b, BAY, h, n, col, R)
    slab("cement", a, b, h - 0.35, h + 0.25, n, 0.25, mul(CONCRETE, 0.95), ())
    if st in ("glass", "office") and h > 22 and math.dist(a, b) >= 12:
        LIFTS.append((lerp(a, b, 0.5), n, h, main))
    bays = max(1, round(math.dist(a, b) / BAY))
    P = [lerp(a, b, k / bays) for k in range(bays + 1)]
    for p, q in zip(P, P[1:]):
        L = math.dist(p, q)
        if shop:
            if R.random() < 0.85:  # the shop's board
                m0, m1 = lerp(p, q, 0.02), lerp(p, q, 0.98)
                y = 2.78
                hgt = min(1.24, L / 2.5)
                slab("plain", m0, m1, y, y + hgt, n, 0.12, (0.25, 0.25, 0.26), ())
                decal(R.randrange(40), m0, m1, y, y + hgt, n, 0.13, "signs")
            if R.random() < (0.5 if main == "market" else 0.28):  # tarpaulin or tin awning
                c2, d, y0, y1 = R.choice(PAINT + [(0.2, 0.42, 0.66)] * 2), R.uniform(0.9, 1.3), 2.32, 2.78
                q4 = [(p[0], y1, p[1]), (q[0], y1, q[1]), (q[0] + n[0] * d, y0, q[1] + n[1] * d), (p[0] + n[0] * d, y0, p[1] + n[1] * d)]
                bucket("metal").face(q4, c2, (0, 1, 0))
                bucket("metal").face(q4, mul(c2, 0.55), (0, -1, 0))
        if st in ("res", "old", "market"):
            for k in range(1, min(blds[i]["floors"], 7)):
                y, x = BAY * k, R.random()
                if x < 0.26 and y > 3.3 + (1 if shop else 0):
                    e0, e1 = lerp(p, q, 0.08), lerp(p, q, 0.92)
                    slab("cement", e0, e1, y - 0.1, y + 0.05, n, 0.8, CONCRETE, ())  # slab, then a grille or a parapet
                    if R.random() < 0.5:
                        slab("plain", e0, e1, y + 0.05, y + 0.95, n, 0.78, mul(col, 0.8), (), 0.7)
                    else:
                        c3 = R.choice([(0.16, 0.2, 0.24), (0.14, 0.32, 0.26), (0.4, 0.2, 0.14)])
                        slab("plain", e0, e1, y + 0.9, y + 0.98, n, 0.78, c3, (), 0.7)
                        for g in range(9):
                            slab("plain", lerp(e0, e1, g / 8.2), lerp(e0, e1, g / 8.2 + 0.022), y + 0.05, y + 0.9, n, 0.76, c3, ("bottom", "top"), 0.72)
                    BALCONIES.append((e0, e1, y + 0.05, n))
                    if R.random() < 0.35:  # somebody's plants
                        m = lerp(e0, e1, R.uniform(0.2, 0.8))
                        blob(m[0] + n[0] * 0.7, y + 0.95, m[1] + n[1] * 0.7, R.uniform(0.35, 0.6), R.choice(LEAF), R, 6, 3)
                elif x < 0.4:
                    t = R.uniform(0.1, 0.6)
                    e0, e1 = lerp(p, q, t), lerp(p, q, t + 0.8 / L)
                    slab("plain", e0, e1, y + 0.5 + (1 if shop and k == 1 else 0), y + 1.1 + (1 if shop and k == 1 else 0), n, 0.34, (0.78, 0.78, 0.75), ())
                    ya = y + 0.56 + (1 if shop and k == 1 else 0)  # its fan grille
                    slab("plain", lerp(e0, e1, 0.12), lerp(e0, e1, 0.62), ya, ya + 0.48, n, 0.355, (0.2, 0.21, 0.22), ("bottom", "top"), 0.33)
        elif not shop and R.random() < 0.4:  # a bank's or showroom's board over the ground floor
            slab("plain", lerp(p, q, 0.02), lerp(p, q, 0.98), 2.9, 4.14, n, 0.12, (0.25, 0.25, 0.26), ())
            decal(R.randrange(40), lerp(p, q, 0.02), lerp(p, q, 0.98), 2.9, 4.14, n, 0.13, "signs")
    for p in P[1:-1]:
        x = R.random()
        if st in ("res", "old", "market", "glass") and x < (0.42 if shop else 0.12):  # blade sign, clear of heads and jumps
            y = R.choice([5.2, 5.2, 8.2]) if h > 11 else 5.2
            s0, s1 = (p[0] + n[0] * 0.15, p[1] + n[1] * 0.15), (p[0] + n[0] * 1.2, p[1] + n[1] * 1.2)
            t = (n[1], n[0])  # along the wall
            v = f"v{R.randrange(12)}"
            for s in (1, -1):
                decal(v, s0, s1, y, y + 2.5, (t[0] * s, t[1] * s), 0.05)
            box("plain", min(s0[0], s1[0]) - abs(t[0]) * 0.05, y - 0.04, min(s0[1], s1[1]) - abs(t[1]) * 0.05, max(s0[0], s1[0]) + abs(t[0]) * 0.05, y + 2.54, max(s0[1], s1[1]) + abs(t[1]) * 0.05, STEEL, ("n", "s") if t[1] else ("e", "w"))
        elif x > 0.55:
            anchors.append((p[0], p[1], n))
    if math.dist(a, b) >= 14 and main == "road" and h > 10 and R.random() < 0.55 and st != "office":  # a billboard on the main road
        m = R.uniform(0.3, 0.7)
        L = math.dist(a, b)
        e0, e1 = lerp(a, b, m - 3.9 / L), lerp(a, b, m + 3.9 / L)
        y = max(5.6, h - 6 if h < 14 else 8.6)
        slab("plain", e0, e1, y, y + 3.9, n, 1.28, STEEL, (), 1.05)
        decal(f"bill{R.randrange(4)}", e0, e1, y + 0.1, y + 3.8, n, 1.3)


by_owner = {}
for q, i in owner.items():
    by_owner.setdefault(i, set()).add(q)
for i, cells in by_owner.items():
    h, st, col = b_height(i), blds[i]["style"], tint(i)
    for a, b, n, nb in runs_of(cells):
        R = rnd(f"run{i},{a},{n}")
        if nb[0] == "open":
            street_front(i, a, b, n, R)
        else:
            lo = b_height(nb[1]) if nb[0] == "b" else WALL
            if h > lo + 0.1:
                if st in UPPER:
                    facade(UPPER[st], a, b, lo, h, n, col, R)
                else:
                    bucket("plain").face([(a[0], lo, a[1]), (b[0], lo, b[1]), (b[0], h, b[1]), (a[0], h, a[1])], (0.95, 0.95, 0.92), (n[0], 0, n[1]))
    # roof, one quad per row of cells
    top = "cement" if st != "wall" else "metal"
    for r in sorted({q[0] for q in cells} if i not in FENCED else ()):
        cs_ = sorted(q[1] for q in cells if q[0] == r)
        s = 0
        for k in range(len(cs_)):
            if k + 1 == len(cs_) or cs_[k + 1] != cs_[k] + 1:
                bucket(top).face([(cs_[s] * 2, h, r * 2), (cs_[k] * 2 + 2, h, r * 2), (cs_[k] * 2 + 2, h, r * 2 + 2), (cs_[s] * 2, h, r * 2 + 2)], mul(CONCRETE, 0.8), (0, 1, 0))
                s = k + 1
    # roof life and trees behind compound walls, near a street edge where they show
    R = rnd(f"roof{i}")
    edge = sorted(q for q in cells if any(open_at(q[0] + d, q[1] + e) for d, e in ((0, 1), (1, 0), (0, -1), (-1, 0))))
    inner = sorted(q for q in cells if q not in edge and any((q[0] + d, q[1] + e) in edge for d, e in ((0, 1), (1, 0), (0, -1), (-1, 0)))) or edge
    if st == "wall":
        for r, c in inner[::4] if i not in FENCED else ():
            if DECOR["palms"] and R.random() < 0.6:
                palm(c * 2 + 1, r * 2 + 1, 0, R.uniform(6.5, 9), R)
            else:
                tree(c * 2 + 1, r * 2 + 1, 0, R.uniform(4.6, 6.4), R, R.uniform(1.0, 1.5))
    elif st == "mosque":
        r, c = inner[len(inner) // 2]
        dome("plain", c * 2 + 1, r * 2 + 1, 3.4, h, (0.16, 0.5, 0.36), seg=14, rings=6)
        cyl("plain", c * 2 + 1, r * 2 + 1, 0.1, h + 3.3, h + 4.8, (0.9, 0.78, 0.3), seg=6)
        r, c = edge[0]
        cyl("plain", c * 2 + 1, r * 2 + 1, 0.95, h, h + 13, (0.96, 0.96, 0.93), seg=10)
        for y in (5, 10):
            cyl("plain", c * 2 + 1, r * 2 + 1, 1.4, h + y, h + y + 0.4, (0.16, 0.5, 0.36), seg=10)
        dome("plain", c * 2 + 1, r * 2 + 1, 1.1, h + 13, (0.16, 0.5, 0.36), seg=10)
        cyl("plain", c * 2 + 1, r * 2 + 1, 0.05, h + 14, h + 15.3, (0.9, 0.78, 0.3), seg=6)
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):  # the loudspeakers, four ways
            for k, s in enumerate((0.12, 0.2, 0.3)):
                u = 1.0 + k * 0.22
                box("plain", c * 2 + 1 + dx * u - s * (abs(dz) or 0.5), h + 11.4 - s, r * 2 + 1 + dz * u - s * (abs(dx) or 0.5), c * 2 + 1 + dx * u + s * (abs(dz) or 0.5), h + 11.4 + s, r * 2 + 1 + dz * u + s * (abs(dx) or 0.5), (0.62, 0.64, 0.66), ())
    elif edge:
        for r, c in R.sample(edge, min(len(edge), 3)):
            k = R.random()
            if st in ("res", "old", "market") and k < 0.7:  # the black (or blue) roof tank on its stand
                box("cement", c * 2 + 0.3, h, r * 2 + 0.3, c * 2 + 1.7, h + 0.9, r * 2 + 1.7, CONCRETE)
                cyl("plain", c * 2 + 1, r * 2 + 1, 0.62, h + 0.9, h + 2.3, R.choice([DARK, DARK, (0.15, 0.3, 0.6)]), seg=9)
            elif st == "net":
                for d in (0.3, 0.8, 1.3, 1.8):
                    box("plain", c * 2 + d, h, r * 2 + 0.4, c * 2 + d + 0.06, h + 1.6, r * 2 + 0.46, (0.45, 0.28, 0.2))
            else:
                box("cement", c * 2, h, r * 2, c * 2 + 2, h + 2.4, r * 2 + 2, CONCRETE)

# ---------------- free-standing solids (5 m boxes on the street) ----------------
left = dict(solid)
while left:  # flood one connected solid at a time
    q0, kind = next(iter(left.items()))
    comp, todo = set(), [q0]
    while todo:
        q = todo.pop()
        if left.get(q) == kind:
            comp.add(q)
            del left[q]
            todo += [(q[0] + 1, q[1]), (q[0] - 1, q[1]), (q[0], q[1] + 1), (q[0], q[1] - 1)]
    r0, r1, c0, c1 = min(q[0] for q in comp), max(q[0] for q in comp), min(q[1] for q in comp), max(q[1] for q in comp)
    x0, z0, x1, z1 = c0 * 2, r0 * 2, c1 * 2 + 2, r1 * 2 + 2
    R = rnd(f"solid{q0}")
    sides = [((x0, z0), (x1, z0), (0, -1)), ((x0, z1), (x1, z1), (0, 1)), ((x0, z0), (x0, z1), (-1, 0)), ((x1, z0), (x1, z1), (1, 0))]
    mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
    if kind == "pier":  # cast concrete column with a flared head; bills pasted at eye level
        top = 7.4 if MAP == "mirpur" else 9
        box("cement", x0, 0, z0, x1, top - 1.4, z1, WHITE, ("top", "bottom"), 0.7)
        w = 0.9
        for a, b, n in sides:
            t = (abs(n[1]), abs(n[0]))
            bucket("cement").face([(a[0], top - 1.4, a[1]), (b[0], top - 1.4, b[1]), (b[0] + t[0] * w + n[0] * w, top, b[1] + t[1] * w + n[1] * w), (a[0] - t[0] * w + n[0] * w, top, a[1] - t[1] * w + n[1] * w)], CONCRETE, (n[0], -0.4, n[1]))
            slab("paint", a, b, 0.0, 0.35, n, 0.02, (0.92, 0.72, 0.14))
            if R.random() < 0.6:
                decal("posters", lerp(a, b, 0.03), lerp(a, b, 0.97), 1.1, 1.8, n, 0.015)
    elif kind == "stairs":  # station stair house: brick-red tile, green barrel roof
        box("station", x0, 0, z0, x1, 4.2, z1, WHITE, ("bottom", "top"), 0.75)
        long_x = (x1 - x0) >= (z1 - z0)
        for a, b, n in sides:
            slab("plain", a, b, 3.0, 3.55, n, 0.03, (0.95, 0.93, 0.88), ())
            if math.dist(a, b) >= 4 and (n[1] if long_x else n[0]):
                m, L = lerp(a, b, 0.5), math.dist(a, b)
                decal("station", lerp(a, b, 0.5 - min(4, L * 0.48) / 2 / L), lerp(a, b, 0.5 + min(4, L * 0.48) / 2 / L), 2.98, 3.57, n, 0.045)
                at = lambda u: lerp(a, b, 0.5 + u / L)  # the way up: a framed opening, steps in the dark, the line's map beside it
                slab("plain", at(-1.45), at(1.45), 0, 2.85, n, 0.05, (0.9, 0.88, 0.82))
                slab("plain", at(-1.25), at(1.25), 0, 2.65, n, 0.06, (0.05, 0.05, 0.055))
                for k in range(7):
                    slab("plain", at(-1.25), at(1.25), k * 0.2, k * 0.2 + 0.05, n, 0.07, mul((0.62, 0.6, 0.56), 1 - k * 0.12))
                for u in (-1.2, 0, 1.2):
                    slab("plain", at(u - 0.03), at(u + 0.03), 0.9, 1.0, n, 0.08, (0.75, 0.75, 0.72))
                slab("plain", at(-1.25), at(1.25), 0.93, 0.98, n, 0.085, (0.75, 0.75, 0.72))
                if L > 7:
                    for u in (-3.1, 3.1):
                        decal("route", at(u - 1.3), at(u + 1.3), 1.45, 1.87, n, 0.03, "boards")
        seg = 8
        for k in range(seg):
            t0, t1 = math.pi * k / seg, math.pi * (k + 1) / seg
            hw = (z1 - z0 if long_x else x1 - x0) / 2 + 0.15
            f = lambda t: (-hw * math.cos(t), 4.2 + 1.5 * math.sin(t))
            (u0, y0), (u1, y1) = f(t0), f(t1)
            nm = (0, math.sin((t0 + t1) / 2), -math.cos((t0 + t1) / 2))
            if long_x:
                bucket("metal").face([(x0 - 0.2, y0, mz + u0), (x1 + 0.2, y0, mz + u0), (x1 + 0.2, y1, mz + u1), (x0 - 0.2, y1, mz + u1)], (0.2, 0.62, 0.4), (0, nm[1], nm[2]))
            else:
                bucket("metal").face([(mx + u0, y0, z0 - 0.2), (mx + u0, y0, z1 + 0.2), (mx + u1, y1, z1 + 0.2), (mx + u1, y1, z0 - 0.2)], (0.2, 0.62, 0.4), (nm[2], nm[1], 0))
        for e in (0, 1):
            ring = [(-((z1 - z0 if long_x else x1 - x0) / 2) * math.cos(math.pi * k / seg), 4.2 + 1.5 * math.sin(math.pi * k / seg)) for k in range(seg + 1)]
            if long_x:
                bucket("plain").face([((x0, x1)[e], y, mz + u) for u, y in ring], (0.24, 0.3, 0.32), (-1 if e == 0 else 1, 0, 0))
            else:
                bucket("plain").face([(mx + u, y, (z0, z1)[e]) for u, y in ring], (0.24, 0.3, 0.32), (0, 0, -1 if e == 0 else 1))
    elif kind in ("island", "fountain"):  # the circle's plinth, wrapped in hoardings, trees growing out of it
        box("station" if MAP == "mirpur" else "cement", x0, 0, z0, x1, 1.3, z1, WHITE, ("bottom", "top"), 0.75)
        box("plain", x0, 1.3, z0, x1, WALL, z1, (0.3, 0.32, 0.34), ("bottom",))
        k = R.randrange(4)
        for a, b, n in sides:
            slab("plain", a, b, 1.22, 1.38, n, 0.06, (0.95, 0.93, 0.88), ())
            for p, q in split(a, b, 7.2):
                decal(f"bill{k % 4}" if kind == "island" else ("arcade" if k % 2 else "bill1"), lerp(p, q, 0.02), lerp(p, q, 0.98), 1.45 if kind == "island" else 2.2, 4.9 if kind == "island" else 3.9, n, 0.03)
                k += 1
        for k in range(max(2, int((x1 - x0) * (z1 - z0) / 26)) if kind == "island" else 0):
            x, z = R.uniform(x0 + 1.5, x1 - 1.5), R.uniform(z0 + 1.5, z1 - 1.5)
            if MAP == "gulshan2":  # both ends: the water lily stands in the middle
                x = x0 + 1.6 if k % 2 else x1 - 1.6
            tree(x, z, 4.6, R.uniform(1.6, 2.8), R, 1.15)
    elif kind == "brt":  # unfinished busway pier: raw concrete, formwork, starter bars
        box("cement", x0, 0, z0, x1, WALL, z1, WHITE, ("bottom",), 0.7)
        for a, b, n in sides:
            slab("planks", a, b, 4.1, 4.35, n, 0.35, (0.85, 0.8, 0.72), ())
            slab("paint", a, b, 0.0, 0.4, n, 0.02, (0.92, 0.72, 0.14))
            for p, q in split(a, b, 4):
                decal("posters" if R.random() < 0.5 else f"bill{R.randrange(4)}", lerp(p, q, 0.06), lerp(p, q, 0.94), 1.0, 1.0 + 0.88 * math.dist(p, q) * 0.48, n, 0.02) if R.random() < 0.45 else None
        for a in range(int((x1 - x0) / 0.7)):
            for z in (z0 + 0.3, z1 - 0.3):
                box("plain", x0 + 0.3 + a * 0.7, WALL, z, x0 + 0.36 + a * 0.7, WALL + 1.8, z + 0.06, (0.45, 0.28, 0.2))
    else:  # kiosk: a corner shop with a flat tin roof
        for a, b, n in sides:
            facade("facade-shop", a, b, 0, BAY, n, WHITE, R, 0.75)
            bucket("cement").face([(a[0], BAY, a[1]), (b[0], BAY, b[1]), (b[0], WALL, b[1]), (a[0], WALL, a[1])], R.choice(OCHRE), (n[0], 0, n[1]))
            decal(R.randrange(40), lerp(a, b, 0.05), lerp(a, b, 0.95), 3.25, 4.65, n, 0.03, "signs")
        box("metal", x0 - 0.35, WALL - 0.1, z0 - 0.35, x1 + 0.35, WALL + 0.05, z1 + 0.35, R.choice(TIN), ())
        cyl("plain", mx + 0.8, mz, 0.6, WALL + 0.05, WALL + 1.4, DARK, seg=9)

# ---------------- cover props: each fills its collision box ----------------
SAFETY = [(0.93, 0.45, 0.1), (0.95, 0.95, 0.93)]


class Local:
    """Draws in a prop's own frame: u along it (0..L), v across it (0..D), so every prop is written once."""
    def __init__(self, x0, z0, x1, z1, along_x):
        self.o, self.ax = (x0, z0), along_x
        self.L, self.D = (x1 - x0, z1 - z0) if along_x else (z1 - z0, x1 - x0)

    def p(self, u, v):
        return (self.o[0] + u, self.o[1] + v) if self.ax else (self.o[0] + v, self.o[1] + u)

    def box(self, mat, u0, y0, v0, u1, y1, v1, col, skip=("bottom",), ao=None):
        a, b = self.p(u0, v0), self.p(u1, v1)
        box(mat, a[0], y0, a[1], b[0], y1, b[1], col, skip, ao)

    def face(self, mat, pts, col, n, uv=None):
        self_p = [(*self.p(u, v),) for u, y, v in pts]
        nn = (n[0], n[1], n[2]) if self.ax else (n[2], n[1], n[0])
        bucket(mat).face([(q[0], y, q[1]) for q, (u, y, v) in zip(self_p, pts)], col, nn, uv)

    def wheel(self, u, v, r, w=0.18):  # axle across the prop
        x, z = self.p(u, v)
        wheel(x, z, r, w, "z" if self.ax else "x")

    def decal(self, cell, u0, u1, y0, y1, v, s, out=0.01, mat="banners"):
        self_n = (0, s) if self.ax else (s, 0)
        decal(cell, self.p(u0, v), self.p(u1, v), y0, y1, self_n, out, mat)

    def end(self, cell, v0, v1, y0, y1, u, s, out=0.01, mat="banners"):
        self_n = (s, 0) if self.ax else (0, s)
        decal(cell, self.p(u, v0), self.p(u, v1), y0, y1, self_n, out, mat)


def cng(P, u0, u1, v0, v1):  # green three-wheeler: cage body, black hood, sloped nose
    G, L = (0.1, 0.5, 0.27), u1 - u0
    P.box("plain", u0 + 0.1, 0.28, v0 + 0.06, u1 - 0.35, 0.95, v1 - 0.06, G, ao=0.7)
    P.box("plain", u0 + 0.12, 0.95, v0 + 0.09, u1 - 0.55, 1.5, v1 - 0.09, (0.13, 0.15, 0.16))
    P.box("plain", u0 + 0.05, 1.45, v0 + 0.03, u1 - 0.4, 1.7, v1 - 0.03, (0.16, 0.2, 0.18))
    P.face("plain", [(u1 - 0.4, 1.6, v0 + 0.05), (u1 - 0.4, 1.6, v1 - 0.05), (u1 - 0.05, 0.85, v1 - 0.12), (u1 - 0.05, 0.85, v0 + 0.12)], (0.2, 0.28, 0.32), (1, 0.4, 0))
    P.box("plain", u1 - 0.42, 0.3, v0 + 0.12, u1 - 0.05, 0.87, v1 - 0.12, G, ao=0.8)
    for v, s in ((v0 + 0.09, -1), (v1 - 0.09, 1)):  # cage bars across the passenger's window, triangular cheeks
        for u in (0.35, 0.65, 0.95):
            if u0 + u < u1 - 0.7:
                P.box("plain", u0 + u, 0.95, v + (0 if s > 0 else -0.04), u0 + u + 0.05, 1.46, v + (0.04 if s > 0 else 0), G, ())
        P.face("plain", [(u1 - 0.55, 0.9, v), (u1 - 0.1, 0.87, v), (u1 - 0.42, 1.55, v), (u1 - 0.55, 1.55, v)], G, (0, 0, s))
    P.end("cng", v0 + 0.08, v1 - 0.08, 0.32, 1.45, u0 + 0.1, -1, 0.015)
    for v in (v0 + 0.14, v1 - 0.14):
        P.wheel(u0 + 0.45, v, 0.26)
    P.wheel(u1 - 0.3, (v0 + v1) / 2, 0.26)


def rickshaw(P, u0, v0, v1, k, tinsel=True):  # painted hood and tailboard, seat, three wheels: 2 m long
    m = (v0 + v1) / 2
    P.box("plain", u0 + 0.12, 0.5, v0 + 0.08, u0 + 1.0, 0.92, v1 - 0.08, R.choice(PAINT), ao=0.8)
    P.box("plain", u0 + 0.3, 0.92, v0 + 0.12, u0 + 1.02, 1.04, v1 - 0.12, (0.7, 0.12, 0.16))
    P.end(f"rick{k}", v0 + 0.08, v1 - 0.08, 0.3, 0.98, u0 + 0.12, -1, 0.012)
    arc = [(0.1, 0.92), (0.08, 1.35), (0.3, 1.62), (0.62, 1.7), (0.95, 1.6), (1.1, 1.38)]
    c = ATLAS[f"hood{k}"]
    for (ua, ya), (ub, yb), t in zip(arc, arc[1:], range(5)):
        uv = [(c[0], c[1] + (c[3] - c[1]) * t / 5), (c[2], c[1] + (c[3] - c[1]) * t / 5), (c[2], c[1] + (c[3] - c[1]) * (t + 1) / 5), (c[0], c[1] + (c[3] - c[1]) * (t + 1) / 5)]
        q = [(u0 + ua, ya, v0 + 0.05), (u0 + ua, ya, v1 - 0.05), (u0 + ub, yb, v1 - 0.05), (u0 + ub, yb, v0 + 0.05)]
        nm = (ya - yb, ub - ua, 0)
        P.face("banners", q, WHITE, nm, uv)
        P.face("plain", q, (0.2, 0.12, 0.1), (-nm[0], -nm[1], 0))
    for v, s in ((v0 + 0.05, -1), (v1 - 0.05, 1)):
        for s2 in (s, -s):
            P.face("banners", [(u0 + a, y, v) for a, y in arc] + [(u0 + 1.0, 0.95, v)], WHITE, (0, 0, s2), [(c[0] + (c[2] - c[0]) * a / 1.1, c[1] + (c[3] - c[1]) * (1.7 - y)) for a, y in arc] + [(c[2], c[3])])
    for t in range(7):  # tinsel along the hood's front edge
        v = v0 + 0.08 + (v1 - v0 - 0.16) * t / 6
        for s in (1, -1):
            P.face("cloth" if tinsel else "plain", [(u0 + 1.1, 1.38, v - 0.05), (u0 + 1.1, 1.38, v + 0.05), (u0 + 1.12, 1.16, v)], PAINT[(t + k) % 4], (s, 0, 0), [(0, 0), (0, 0), (0, 1)])
    for v in (v0 + 0.1, v1 - 0.1):
        P.wheel(u0 + 0.62, v, 0.34, 0.05)
    P.wheel(u0 + 1.66, m, 0.32, 0.05)
    P.box("plain", u0 + 1.0, 0.42, m - 0.03, u0 + 1.62, 0.48, m + 0.03, DARK, ())
    P.box("plain", u0 + 1.25, 0.45, m - 0.03, u0 + 1.31, 0.98, m + 0.03, DARK, ())
    P.box("plain", u0 + 1.16, 0.96, m - 0.09, u0 + 1.42, 1.04, m + 0.09, (0.3, 0.15, 0.1), ())
    P.box("plain", u0 + 1.58, 0.35, m - 0.025, u0 + 1.63, 1.1, m + 0.025, DARK, ())
    P.box("plain", u0 + 1.52, 1.08, m - 0.27, u0 + 1.57, 1.13, m + 0.27, (0.7, 0.7, 0.72), ())


def sack(P, u, y, v, w, h, d, col):  # a stuffed bag: a box with its top edges pulled in
    a, b = [(u, v), (u + w, v), (u + w, v + d), (u, v + d)], 0.09
    lo, mid, hi = [(p[0], y, p[1]) for p in a], [(p[0], y + h * 0.6, p[1]) for p in a], [(u + (b if i in (0, 3) else w - b), y + h, v + (b if i < 2 else d - b)) for i in range(4)]
    N = [(0, 0, -1), (1, 0, 0), (0, 0, 1), (-1, 0, 0)]
    for i in range(4):
        j = (i + 1) % 4
        P.face("plaster", [lo[i], lo[j], mid[j], mid[i]], [mul(col, 0.65)] * 2 + [col] * 2, N[i])
        P.face("plaster", [mid[i], mid[j], hi[j], hi[i]], col, (N[i][0], 0.5, N[i][2]))
    P.face("plaster", hi, mul(col, 1.05), (0, 1, 0))


JUTE = [(0.86, 0.72, 0.48), (0.92, 0.9, 0.84), (0.8, 0.66, 0.44)]
FRUIT = [(0.95, 0.5, 0.1), (0.85, 0.15, 0.12), (0.55, 0.75, 0.15), (0.95, 0.8, 0.2), (0.4, 0.6, 0.2)]


def heap(P, u, v, y, w, d, h, col):  # a pile of fruit: a low pyramid
    c, q = (u + w / 2, y + h, v + d / 2), [(u, y, v), (u + w, y, v), (u + w, y, v + d), (u, y, v + d)]
    for i, n in enumerate([(0, 0.6, -1), (1, 0.6, 0), (0, 0.6, 1), (-1, 0.6, 0)]):
        P.face("plain", [q[i], q[(i + 1) % 4], c], [mul(col, 0.8), mul(col, 0.8), col], n)


def bus(P, n):
    L, D = P.L, P.D
    P.box("plain", 0.02, 0.32, 0.04, L - 0.02, 2.44, D - 0.04, [(0.7, 0.2, 0.15), (0.15, 0.45, 0.25), (0.15, 0.32, 0.6), (0.42, 0.2, 0.5)][n], ("top", "bottom"))
    P.box("plain", 0.02, 2.44, 0.04, L - 0.02, 2.5, D - 0.04, (0.9, 0.9, 0.88), ())
    P.box("plain", 0.2, 0.1, 0.2, L - 0.2, 0.34, D - 0.2, DARK)
    for v, s in ((0.04, -1), (D - 0.04, 1)):
        P.decal(f"bus{n}", 0.02, L - 0.02, 0.32, 2.44, v, s)
        for u in (1.7, L - 2.0):
            P.wheel(u, v + s * -0.04, 0.46, 0.16)
    for u, s in ((0.02, -1), (L - 0.02, 1)):
        P.end(f"busend{n}", 0.04, D - 0.04, 0.32, 2.44, u, s)


for p in layout["props"]:
    k, cells = p["kind"], p["cells"]
    r0, r1, c0, c1 = min(q[0] for q in cells), max(q[0] for q in cells), min(q[1] for q in cells), max(q[1] for q in cells)
    P = Local(c0 * 2, r0 * 2, c1 * 2 + 2, r1 * 2 + 2, p["dir"] == "h")
    R, L, D = rnd(f"prop{cells[0]}"), P.L, P.D
    if k == "bus":
        n = R.randrange(4)
        sign = R.choice([0, 1])
        bus(P, n)
    elif k == "covered-van":
        col = R.choice([(0.9, 0.9, 0.88), (0.16, 0.36, 0.58), (0.86, 0.66, 0.16)])
        P.box("container", 0.02, 0.62, 0.04, L - 1.75, 2.5, D - 0.04, col)
        P.box("plain", 0.1, 0.2, 0.25, L - 0.2, 0.62, D - 0.25, DARK)
        P.box("plain", L - 1.7, 0.42, 0.08, L - 0.02, 1.35, D - 0.08, mul(R.choice(PAINT), 1), ao=0.8)
        P.box("plain", L - 1.66, 1.35, 0.14, L - 0.12, 2.1, D - 0.14, (0.14, 0.19, 0.22))
        P.box("plain", L - 1.7, 2.1, 0.08, L - 0.05, 2.32, D - 0.08, (0.85, 0.85, 0.83), ())
        P.box("plain", L - 0.06, 0.62, 0.3, L, 0.8, 0.6, (0.95, 0.92, 0.75), ())
        P.box("plain", L - 0.06, 0.62, D - 0.6, L, 0.8, D - 0.3, (0.95, 0.92, 0.75), ())
        P.decal(f"bill{R.randrange(4)}", 0.3, L - 2.0, 0.85, 0.85 + (L - 2.3) / 2.0 * 0.78, 0.04, -1)
        P.decal(f"bill{R.randrange(4)}", 0.3, L - 2.0, 0.85, 0.85 + (L - 2.3) / 2.0 * 0.78, D - 0.04, 1)
        for v in (0.12, D - 0.12):
            for u in (0.9, 1.75, L - 0.85):
                P.wheel(u, v, 0.42, 0.2)
    elif k == "microbus":
        col = R.choice([(0.93, 0.93, 0.91), (0.93, 0.93, 0.91), (0.72, 0.74, 0.77)])
        P.box("plain", 0.05, 0.28, 0.08, L - 0.12, 0.98, D - 0.08, col, ao=0.75)
        P.box("plain", 0.1, 0.98, 0.13, L - 0.75, 1.5, D - 0.13, (0.12, 0.16, 0.19))
        P.box("plain", 0.1, 1.5, 0.12, L - 0.85, 1.7, D - 0.12, col)
        P.face("plain", [(L - 0.85, 1.6, 0.13), (L - 0.85, 1.6, D - 0.13), (L - 0.14, 0.98, D - 0.1), (L - 0.14, 0.98, 0.1)], (0.16, 0.22, 0.27), (1, 0.8, 0))
        for v, s in ((0.13, -1), (D - 0.13, 1)):
            P.face("plain", [(L - 0.85, 0.98, v), (L - 0.14, 0.98, v), (L - 0.85, 1.6, v)], col, (0, 0, s))
            for u in (0.1, 1.2, 2.3):
                P.box("plain", u, 0.98, v + (-0.02 if s < 0 else 0), u + 0.1, 1.5, v + (0 if s < 0 else 0.02), col, ())
        for u, c2, s in ((L - 0.13, (0.97, 0.95, 0.8), 1), (0.04, (0.75, 0.1, 0.08), -1)):
            for v in (0.2, D - 0.5):
                P.box("plain", u - 0.02, 0.66, v, u + 0.03, 0.86, v + 0.3, c2, ())
        P.box("plain", L - 0.13, 0.3, 0.1, L - 0.03, 0.5, D - 0.1, (0.3, 0.3, 0.31), ())
        P.box("plain", L - 0.13, 0.62, 0.56, L - 0.095, 0.86, D - 0.56, (0.15, 0.15, 0.16), ())
        P.box("plain", L - 0.04, 0.34, D / 2 - 0.26, L - 0.02, 0.46, D / 2 + 0.26, (0.9, 0.9, 0.86), ())
        P.box("plain", 0.03, 0.55, D / 2 - 0.26, 0.05, 0.68, D / 2 + 0.26, (0.85, 0.75, 0.2), ())
        for v, s in ((0.08, -1), (D - 0.08, 1)):  # door seams and a waist line
            for u in (1.25, 2.35):
                P.box("plain", u, 0.35, v - 0.004, u + 0.025, 0.96, v + 0.004, (0.45, 0.45, 0.46), ("top", "bottom"))
        for v in (0.13, D - 0.13):
            for u in (0.8, L - 0.75):
                P.wheel(u, v, 0.33)
    elif k == "cng":
        if L >= 4:
            cng(P, 0.0, 1.98, 0.15, D - 0.15)
            cng(P, 2.02, L, 0.15, D - 0.15)
    elif k == "rickshaws":
        n = R.randrange(4)
        rickshaw(P, 0, 0.0, 1.0, n)
        rickshaw(P, 0, 1.0, 2.0, (n + 1) % 4)
    elif k == "rickshaw-van":  # flatbed tricycle stacked with sacks
        P.box("planks", 0.05, 0.42, 0.12, L - 0.9, 0.52, D - 0.12, (0.9, 0.8, 0.65), ())
        for i in range(4):
            for j in range(2):
                sack(P, 0.08 + i * 0.75, 0.52, 0.12 + j * 0.88, 0.73, 0.56 if (i + j) % 2 else 0.5, 0.86, R.choice(JUTE))
        for v in (0.14, D - 0.14):
            P.wheel(0.9, v, 0.36, 0.06)
        P.wheel(L - 0.4, D / 2, 0.36, 0.06)
        P.box("plain", L - 0.92, 0.5, D / 2 - 0.04, L - 0.4, 0.58, D / 2 + 0.04, DARK, ())
        P.box("plain", L - 0.5, 0.4, D / 2 - 0.03, L - 0.44, 1.08, D / 2 + 0.03, DARK, ())
        P.box("plain", L - 0.52, 1.03, D / 2 - 0.35, L - 0.46, 1.08, D / 2 + 0.35, (0.7, 0.7, 0.72), ())
        P.box("plain", L - 0.85, 0.85, D / 2 - 0.1, L - 0.6, 0.93, D / 2 + 0.1, (0.3, 0.15, 0.1), ())
    elif k == "fruit-cart":
        P.box("planks", 0.05, 0.3, 0.1, L - 0.05, 0.74, D - 0.1, (0.62, 0.78, 0.85), ao=0.75)
        P.box("planks", 0.0, 0.74, 0.04, L, 0.82, D - 0.04, (0.95, 0.85, 0.7), ())
        for i in range(5):
            for j in range(2):
                heap(P, 0.06 + i * 0.78, 0.1 + j * 0.92, 0.82, 0.74, 0.86, 0.28, FRUIT[(i * 2 + j) % 5])
        for v in (0.12, D - 0.12):
            for u in (0.6, L - 0.6):
                P.wheel(u, v, 0.32, 0.06)
    elif k == "sacks":
        for y, n in ((0, 2), (0.55, 2)):
            for i in range(n):
                for j in range(2):
                    sack(P, 0.05 + i * 0.96, y, 0.05 + j * 0.96, 0.93, 0.55, 0.93, R.choice(JUTE))
    elif k == "bricks":
        P.box("brick", 0.05, 0, 0.08, L - 0.05, 1.0, D - 0.08, (1, 0.86, 0.78), ao=0.7)
        P.box("brick", 0.4, 1.0, 0.3, L - 1.1, 1.1, D - 0.3, (1, 0.86, 0.78))
    elif k in ("barrier", "median"):
        if k == "median":  # kerbed planter with a low fence, as under the metro line
            P.box("cement", 0, 0, 0.1, L, 0.5, D - 0.1, WHITE, ao=0.75)
            for i in range(int(L)):
                P.box("paint", i, 0.0, 0.085, i + 0.5, 0.42, D - 0.085, YELLOW, ("bottom", "top", "e", "w") if P.ax else ("bottom", "top", "n", "s"))
            for i in range(int(L / 0.9)):
                x, z = P.p(0.45 + i * 0.9, D / 2)
                blob(x, 0.72, z, 0.55, R.choice(LEAF), R, seg=6, ringn=3, flat=0.72)
            for v in (0.16, D - 0.2):
                P.box("plain", 0, 0.92, v, L, 0.97, v + 0.04, GREEN, ())
                for i in range(int(L / 1) + 1):
                    P.box("plain", min(i, L - 0.05), 0.5, v, min(i, L - 0.05) + 0.05, 1.08, v + 0.04, GREEN, ())
        else:  # two rows of jersey barriers
            for i in range(int(L / 2)):
                for v0, v1 in ((0.06, 0.98), (1.02, D - 0.06)):
                    u0, u1, m = i * 2 + 0.03, i * 2 + 1.97, (v0 + v1) / 2
                    prof = [(v0, 0.0), (v0, 0.3), (m - 0.17, 0.55), (m - 0.14, 1.1), (m + 0.14, 1.1), (m + 0.17, 0.55), (v1, 0.3), (v1, 0.0)]
                    c2 = SAFETY[(i + (v0 > 1)) % 2]
                    for (a, ya), (b, yb) in zip(prof, prof[1:]):
                        P.face("cement", [(u0, ya, a), (u1, ya, a), (u1, yb, b), (u0, yb, b)], c2 if ya > 0.2 and yb > 0.2 else mul(c2, 0.75), (0, (b - a), -(yb - ya)))
                    for u, s in ((u0, -1), (u1, 1)):
                        P.face("cement", [(u, y, v) for v, y in prof], mul(c2, 0.85), (s, 0, 0))
    elif k == "planter":
        P.box("cement", 0.04, 0, 0.1, L - 0.04, 0.62, D - 0.1, WHITE, ao=0.75)
        P.box("station", 0.0, 0.62, 0.05, L, 0.72, D - 0.05, WHITE, ())
        for i in range(4):
            x, z = P.p(0.5 + i, D / 2)
            blob(x, 0.78, z, 0.66, R.choice(LEAF), R, seg=7, ringn=3, flat=0.55)
    elif k == "rings":  # stacked concrete manhole rings
        for y in (0, 0.55):
            x, z = P.p(L / 2, D / 2)
            cyl("cement", x, z, 0.97, y, y + 0.52, WHITE, seg=14, cap=False)
            cyl("cement", x, z, 0.9, y + 0.5, y + 0.56, mul(CONCRETE, 0.7), seg=14, cap=False)
        x, z = P.p(L / 2, D / 2)
        cyl("plain", x, z, 0.72, 0.9, 1.0, (0.15, 0.14, 0.13), seg=12)
        bucket("cement").face([(x + 0.97 * math.cos(2 * math.pi * i / 14), 1.07, z + 0.97 * math.sin(2 * math.pi * i / 14)) for i in range(14)], CONCRETE, (0, 1, 0))
        cyl("plain", x, z, 0.7, 1.06, 1.075, (0.13, 0.12, 0.11), seg=12)
    elif k == "crates":
        for i in range(2):
            for j in range(2):
                c2 = R.choice([(0.85, 0.2, 0.15), (0.15, 0.35, 0.7), (0.95, 0.75, 0.15)])
                P.box("planks" if (i + j) % 2 else "plain", 0.05 + i * 0.96, 0, 0.05 + j * 0.96, 0.98 + i * 0.96, 1.1 if (i ^ j) else 1.0, 0.98 + j * 0.96, WHITE if (i + j) % 2 else c2, ao=0.75)
                for y in (0.25, 0.55, 0.85) if not (i + j) % 2 else ():
                    P.box("plain", 0.04 + i * 0.96, y, 0.04 + j * 0.96, 0.99 + i * 0.96, y + 0.05, 0.99 + j * 0.96, mul(c2, 0.55), ("top", "bottom"))
    elif k == "tong":  # tea stall: painted timber counter, strings of snacks, tarpaulin roof
        c2 = R.choice(PAINT[1:4])
        P.box("planks", 0.05, 0, 0.1, L - 0.05, 1.0, D - 0.1, mul(c2, 1.25), ao=0.7)
        P.box("planks", 0, 1.0, 0.02, L, 1.08, D - 0.02, (0.95, 0.85, 0.7), ())
        P.box("plain", 0.12, 1.08, 0.35, L - 0.12, 2.2, D - 0.35, (0.2, 0.15, 0.12))
        for v, s in ((0.33, -1), (D - 0.33, 1)):
            for i in range(9):
                for j in range(3):
                    u = 0.22 + i * 0.4
                    c3 = R.choice(PAINT + FRUIT)
                    P.box("plain", u, 1.12 + j * 0.36, v - 0.04, u + 0.3, 1.38 + j * 0.36, v + 0.04, c3, ("bottom", "top"))
        for u in (0.04, L - 0.12):
            for v in (0.04, D - 0.12):
                P.box("planks", u, 0, v, u + 0.08, 2.3, v + 0.08, (0.7, 0.6, 0.45), ())
        tarp = R.choice([(0.15, 0.4, 0.68), (0.85, 0.5, 0.12), (0.16, 0.5, 0.3)])
        for v, s in ((0, -1), (D, 1)):
            for up in (1, -1):
                P.face("plain", [(-0.05, 2.22, v), (L + 0.05, 2.22, v), (L + 0.05, 2.5, D / 2), (-0.05, 2.5, D / 2)], tarp if up > 0 else mul(tarp, 0.5), (0, up, s * 0.3 * up))
    elif k == "police-box":
        for y0, y1, c2 in ((0, 1.0, (0.14, 0.26, 0.5)), (1.0, 2.2, (0.94, 0.94, 0.92))):
            P.box("plain", 0.06, y0, 0.06, L - 0.06, y1, D - 0.06, c2, ao=0.75 if y0 == 0 else None)
        for v, s in ((0.06, -1), (D - 0.06, 1)):
            P.box("plain", 0.4, 1.15, v - 0.02, L - 0.4, 1.95, v + 0.02, (0.14, 0.2, 0.24), ())
        for u in (0.06, L - 0.06):
            P.box("plain", u - 0.02, 1.15, 0.4, u + 0.02, 1.95, D - 0.4, (0.14, 0.2, 0.24), ())
        P.box("plain", 0, 2.2, 0, L, 2.5, D, (0.14, 0.26, 0.5), ())
    elif k == "generator":
        P.box("metal", 0.05, 0.12, 0.08, L - 0.05, 2.35, D - 0.08, (0.72, 0.76, 0.6), ao=0.75)
        P.box("cement", 0, 0, 0, L, 0.14, D, CONCRETE)
        P.box("plain", 0.0, 2.35, 0.04, L, 2.5, D - 0.04, (0.4, 0.43, 0.38), ())
        for v, s in ((0.08, -1), (D - 0.08, 1)):
            for i in range(7):
                P.box("plain", 0.35, 0.6 + i * 0.2, v - 0.03, 1.7, 0.7 + i * 0.2, v + 0.03, (0.2, 0.22, 0.2), ())
            P.box("plain", 2.3, 1.2, v - 0.02, 3.2, 1.75, v + 0.02, YELLOW, ())
    else:
        raise SystemExit(f"no model for prop {k}")

# ---------------- over the street: bridges, gantries, the metro, cables ----------------
def bridge(a, b, w, y, col, gaps=()):  # footbridge deck with railings; a→b along one axis; gaps: where another one joins, from a
    along_x = abs(b[0] - a[0]) > abs(b[1] - a[1])
    P = Local(min(a[0], b[0]) - (0 if along_x else w / 2), min(a[1], b[1]) - (w / 2 if along_x else 0), max(a[0], b[0]) + (0 if along_x else w / 2), max(a[1], b[1]) + (w / 2 if along_x else 0), along_x)
    P.box("cement", 0, y, 0, P.L, y + 0.3, P.D, CONCRETE, ())
    for v in (0, P.D - 0.1):
        cuts = [0, *(x for g in gaps for x in g), P.L]
        for u0, u1 in zip(cuts[::2], cuts[1::2]):
            if u1 - u0 > 0.2:
                P.box("plain", u0, y + 0.05, v, u1, y + 0.55, v + 0.1, col, ())
                P.box("plain", u0, y + 1.35, v, u1, y + 1.43, v + 0.08, col, ())
        for i in range(int(P.L / 1.5) + 1):
            if any(g0 < i * 1.5 < g1 for g0, g1 in gaps):
                continue
            P.box("plain", min(i * 1.5, P.L - 0.06), y + 0.55, v, min(i * 1.5, P.L - 0.06) + 0.06, y + 1.38, v + 0.06, col, ())
    return P


for d, at, a, b in DECOR["bridges"]:
    joins = sorted((max(0.0, x * 2 - a * 2 - 1.2), x * 2 - a * 2 + 1.2) for e, x, p, q in DECOR["bridges"] if e != d and p <= at <= q and a <= x <= b)
    P = bridge((a * 2, at * 2), (b * 2, at * 2), 2.6, 5.5, GREEN, joins) if d == "h" else bridge((at * 2, a * 2), (at * 2, b * 2), 2.6, 5.5, GREEN, joins)
    if MAP == "uttara":  # the Rajlakshmi footbridge is roofed
        for i in range(int(P.L / 3) + 1):
            for v in (0.05, P.D - 0.12):
                P.box("plain", min(i * 3, P.L - 0.08), 6.9, v, min(i * 3, P.L - 0.08) + 0.08, 8.4, v + 0.08, GREEN, ())
        P.box("metal", -0.2, 8.4, -0.3, P.L + 0.2, 8.52, P.D + 0.3, (0.7, 0.3, 0.22), ())
        for v, s in ((0, -1), (P.D, 1)):
            P.decal("dir1", 3, 9.6, 6.0, 7.9, v, s, 0.06)
            P.decal("bill2", 13, 19, 5.7, 8.3, v, s, 0.06)
            P.decal("arcade", 22, 30, 6.1, 7.3, v, s, 0.06)
for d, at, a, b, cell in DECOR["gantry"]:  # the green road signs, on a truss wall to wall
    P = Local(a * 2, at * 2, b * 2, at * 2 + 0.3, True) if d == "h" else Local(at * 2, a * 2, at * 2 + 0.3, b * 2, False)
    for y in (6.2, 7.0):
        P.box("plain", 0, y, 0.1, P.L, y + 0.12, 0.2, (0.55, 0.57, 0.6), ())
    m, hw = P.L / 2, min(3.4, P.L / 2 - 0.3)
    P.box("plain", m - hw, 5.5, 0.05, m + hw, 5.5 + hw * 0.59, 0.25, STEEL, ())
    for v, s in ((0.05, -1), (0.25, 1)):
        P.decal(cell, m - hw, m + hw, 5.5, 5.5 + hw * 0.59, v, s, 0.015)

if MAP == "mirpur":  # Mirpur 10 station over the middle lane, and the viaduct each side of it
    x0, x1, z0, z1, xm = 65.0, 95.0, 20.0, 80.0, 80.0
    Y = [7.6, 9.2, 10.9, 13.4]
    bucket("cement").face([(x0, Y[0], z0), (x1, Y[0], z0), (x1, Y[0], z1), (x0, Y[0], z1)], (0.8, 0.8, 0.78), (0, -1, 0))
    z = z0 + 1
    while z < z1:  # crossheads and strip lights under the deck
        box("cement", x0 + 0.5, Y[0] - 0.35, z, x1 - 0.5, Y[0], z + 0.8, mul(CONCRETE, 0.85), ("top",))
        for x in (71, 79.5, 88):
            box("plain", x, Y[0] - 0.12, z + 3.0, x + 1.4, Y[0] - 0.04, z + 3.25, (1, 1, 0.95), ("top",))
        z += 6
    for a, b, n in (((x0, z0), (x1, z0), (0, -1)), ((x0, z1), (x1, z1), (0, 1)), ((x0, z0), (x0, z1), (-1, 0)), ((x1, z0), (x1, z1), (1, 0))):
        for y0, y1, mat, col in ((Y[0], Y[1], "station", WHITE), (Y[1], Y[2], "plain", (0.95, 0.95, 0.93)), (Y[2], Y[3], "station", WHITE)):
            bucket(mat).face([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], col, (n[0], 0, n[1]))
        for y in (Y[1], Y[2], Y[3]):
            slab("plain", a, b, y - 0.1, y + 0.14, n, 0.18, (0.93, 0.9, 0.84), ())
        for p, q in split(a, b, 15):
            decal("station", lerp(p, q, 0.12), lerp(p, q, 0.88), Y[1] + 0.1, Y[2] - 0.05, n, 0.02)
    seg, top = 12, []
    for k in range(seg + 1):
        t = math.pi * k / seg
        top.append((xm - 15.6 * math.cos(t), Y[3] + 1.2 + 6.2 * math.sin(t)))
    for (xa, ya), (xb, yb) in zip(top, top[1:]):
        nm = (-(yb - ya), xb - xa, 0)
        bucket("metal").face([(xa, ya, z0 - 1.5), (xb, yb, z0 - 1.5), (xb, yb, z1 + 1.5), (xa, ya, z1 + 1.5)], (0.8, 0.84, 0.84), nm)
        bucket("metal").face([(xa, ya, z0 - 1.5), (xb, yb, z0 - 1.5), (xb, yb, z1 + 1.5), (xa, ya, z1 + 1.5)], (0.4, 0.44, 0.44), (-nm[0], -nm[1], 0))
        for ze in (z0 - 1.5, z1 + 1.5):
            beam("plain", (xa, ya, ze), (xb, yb, ze), 0.5, (0.12, 0.5, 0.3))
    for ze, s in ((z0 - 0.6, -1), (z1 + 0.6, 1)):
        bucket("facade-glass").face([(x, y - 0.2, ze) for x, y in top], (0.8, 0.95, 0.95), (0, 0, s), [(x, y) for x, y in top])
    for ze, s in ((z0 - 0.66, -1), (z1 + 0.66, 1)):  # the dark mouth the trains go through
        bucket("plain").face([(xm - 4.3, 11.3, ze), (xm + 4.3, 11.3, ze), (xm + 4.3, 15.6, ze), (xm - 4.3, 15.6, ze)], (0.07, 0.08, 0.09), (0, 0, s))
    # box-girder viaduct
    for za, zb in ((-REACH - 60, z0), (z1, Z1 + REACH + 60)):
        prof = [(-4.6, 10.2), (-4.4, 9.9), (-2.4, 9.5), (-1.9, 7.9), (1.9, 7.9), (2.4, 9.5), (4.4, 9.9), (4.6, 10.2), (4.6, 11.3), (-4.6, 11.3)]
        for i, (a, ya) in enumerate(prof):
            b_, yb = prof[(i + 1) % len(prof)]
            bucket("cement").face([(xm + a, ya, za), (xm + b_, yb, za), (xm + b_, yb, zb), (xm + a, ya, zb)], CONCRETE, (yb - ya, -(b_ - a), 0))
        z = za
        while z < zb:
            if not -2 < z < Z1 + 2:
                box("cement", xm - 1.2, 0, z, xm + 1.2, 7.9, z + 2, WHITE, ("top", "bottom"), 0.7)
            z += 30


def yard(a, b, n, board, col, y, out=0.12):  # a compound wall: its painted foot, the board above
    slab("plain", a, b, 0, 1.15, n, 0.03, col, ())
    slab("plain", a, b, 1.15, 1.27, n, 0.035, (0.92, 0.91, 0.86), ())
    big(lerp(a, b, 0.5), n, board, y, 6.4, out)

def big(m, n, board, y, half, out=0.12):
    a, b = (m[0] - n[1] * half, m[1] - n[0] * half), (m[0] + n[1] * half, m[1] + n[0] * half)
    h = half * 2 / 7.5
    slab("plain", a, b, y - 0.06, y + h + 0.06, n, out, (0.2, 0.2, 0.2), ())
    decal(board, a, b, y, y + h, n, out + 0.012, "boards")


def kerbs(a, b):
    """A two-coloured kerb along the walls of both sites: one colour for A, another for B."""
    for s, col in (("a", a), ("b", b)):
        r0, c0, r1, c1 = SITES[s]
        for r in range(r0 - 1, r1 + 2):
            for c in range(c0 - 1, c1 + 2):
                if rows[r][c] == "#":
                    continue
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    if not open_at(r + dr, c + dc):
                        x, z, w = c * 2, r * 2, 0.24
                        u0, u1 = (x, x + 2) if dr else ((x, x + w) if dc < 0 else (x + 2 - w, x + 2))
                        v0, v1 = (z, z + 2) if dc else ((z, z + w) if dr < 0 else (z + 2 - w, z + 2))
                        flat_quad([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], (0.88, 0.87, 0.82) if (r + c) % 2 else col)


if MAP == "mirpur":
    FACES = "the two sites' own faces, and the station's finer parts"
    RED, GREEN = (0.56, 0.13, 0.11), (0.13, 0.42, 0.29)
    yard((18, 28), (18, 56), (1, 0), "fire", RED, 3.2)
    for i in range(4):  # the engines' doors
        m = 33 + i * 6
        slab("plain", (18, m - 2.1), (18, m + 2.1), 0, 2.95, (1, 0), 0.05, (0.9, 0.89, 0.84))
        slab("metal", (18, m - 1.9), (18, m + 1.9), 0, 2.78, (1, 0), 0.07, (0.62, 0.13, 0.11))
        for k in range(1, 5):
            slab("plain", (18, m - 1.9), (18, m + 1.9), k * 0.56, k * 0.56 + 0.03, (1, 0), 0.085, (0.34, 0.07, 0.06))
        decal(f"bay{i}", (18, m - 0.62), (18, m + 0.62), 1.32, 2.28, (1, 0), 0.09, "boards")
        for s in (-2.3, 2.3):
            flat_quad([(18.3, m + s - 0.06), (21.6, m + s - 0.06), (21.6, m + s + 0.06), (18.3, m + s + 0.06)], WORN)
    big((23, 28), (0, 1), "fire", 6.75, 4.6)
    yard((142, 32), (142, 58), (-1, 0), "hospital", GREEN, 3.2)
    slab("plain", (142, 41.6), (142, 48.4), 2.72, 2.95, (-1, 0), 1.3, (0.9, 0.9, 0.86), ())  # the porch, over everyone's heads
    slab("plain", (142, 41.6), (142, 48.4), 2.76, 2.9, (-1, 0), 1.32, (0.56, 0.13, 0.11), (), 1.3)
    slab("plain", (142, 42.4), (142, 47.6), 0, 2.6, (-1, 0), 0.05, (0.92, 0.92, 0.88))
    for k in range(4):
        slab("gloss", (142, 42.6 + k * 1.22), (142, 43.74 + k * 1.22), 0.12, 2.45, (-1, 0), 0.06, (0.16, 0.24, 0.27))
        slab("plain", (142, 42.66 + k * 1.22), (142, 43.68 + k * 1.22), 1.0, 1.08, (-1, 0), 0.075, (0.13, 0.5, 0.34))
    big((130, 32), (0, 1), "hospital", 6.75, 5.6)
    for r in range(H):  # the sites' kerbs: red and white round the one, green and white round the other
        for c in range(W):
            if ground.get((r, c)) == "tile" and rows[r][c] != "#":
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    if not open_at(r + dr, c + dc):
                        x, z, w = c * 2, r * 2, 0.24
                        u0, u1 = (x, x + 2) if dr else ((x, x + w) if dc < 0 else (x + 2 - w, x + 2))
                        v0, v1 = (z, z + 2) if dc else ((z, z + w) if dr < 0 else (z + 2 - w, z + 2))
                        flat_quad([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], (0.88, 0.87, 0.82) if (r + c) % 2 else RED if c < W // 2 else GREEN)
    # the station: way signs under the deck, louvres and fins on its sides, ribs on its roof
    for z in (23.4, 47.4, 76.6):
        for s in (-1, 1):
            decal("exit", (76.6, z), (83.4, z), 6.0, 7.07, (0, s), 0.06, "boards")
        box("plain", 76.5, 5.95, z - 0.055, 83.5, 7.12, z + 0.055, (0.1, 0.2, 0.16), ())
        for x in (77.4, 82.6):
            box("plain", x - 0.03, 7.1, z - 0.03, x + 0.03, 7.6, z + 0.03, STEEL, ())
    for x, nx in ((x0, -1), (x1, 1)):
        for k in range(5):
            slab("plain", (x, z0), (x, z1), Y[2] + 0.35 + k * 0.42, Y[2] + 0.5 + k * 0.42, (nx, 0), 0.14, (0.78, 0.79, 0.77), (), 0.02)
        for p, q in split((x, z0), (x, z1), 3.75):
            slab("plain", (p[0], p[1] - 0.09), (p[0], p[1] + 0.09), Y[0] - 0.1, Y[3] + 0.3, (nx, 0), 0.3, (0.12, 0.42, 0.28), ())
    for k in range(11):
        z = z0 - 1.5 + 6.3 * k
        for (xa, ya), (xb, yb) in zip(top, top[1:]):
            beam("plain", (xa, ya + 0.08, z), (xb, yb + 0.08, z), 0.22, (0.12, 0.46, 0.29))
    for ze in (z0 - 0.75, z1 + 0.75):
        for x in range(68, 94, 3):
            t = math.sqrt(max(0, 1 - ((x - xm) / 15.6) ** 2)) * 6.2 + Y[3] + 1.1
            if abs(x - xm) > 4.4 or t > 15.7:
                box("plain", x - 0.06, 15.6 if abs(x - xm) < 4.4 else Y[3], ze - 0.06, x + 0.06, t, ze + 0.06, (0.85, 0.87, 0.85), ())

if MAP == "gulshan2":
    FACES = "A, the bank's plaza; B, the kitchen market; the steel water lily over the circle"
    NAVY, ORANGE, BRASS = (0.09, 0.16, 0.34), (0.74, 0.33, 0.09), (0.72, 0.56, 0.27)
    kerbs(NAVY, ORANGE)
    yard((18, 28), (18, 54), (1, 0), "bank", NAVY, 3.35, 0.62)
    for m in (33, 49):  # the banking hall's doors under a steel canopy
        slab("plain", (18, m - 3.2), (18, m + 3.2), 2.78, 2.96, (1, 0), 1.25, (0.82, 0.84, 0.86), ())
        slab("plain", (18, m - 3.2), (18, m + 3.2), 2.82, 2.92, (1, 0), 1.27, BRASS, (), 1.25)
        slab("plain", (18, m - 2.6), (18, m + 2.6), 0, 2.7, (1, 0), 0.05, (0.86, 0.87, 0.88))
        for k in range(4):
            slab("gloss", (18, m - 2.45 + k * 1.24), (18, m - 1.27 + k * 1.24), 0.1, 2.58, (1, 0), 0.06, (0.12, 0.2, 0.27))
            slab("plain", (18, m - 1.5 + k * 1.24), (18, m - 1.44 + k * 1.24), 0.85, 1.6, (1, 0), 0.1, BRASS)
    for k in range(3):  # cash machines
        m = 39.2 + k * 1.9
        slab("plain", (18, m - 0.85), (18, m + 0.85), 0, 2.5, (1, 0), 0.06, (0.16, 0.26, 0.5))
        slab("plain", (18, m - 0.7), (18, m + 0.7), 0.15, 1.95, (1, 0), 0.08, (0.8, 0.82, 0.84))
        slab("gloss", (18, m - 0.42), (18, m + 0.42), 1.15, 1.72, (1, 0), 0.1, (0.1, 0.34, 0.5))
        slab("plain", (18, m - 0.42), (18, m + 0.42), 0.86, 1.02, (1, 0), 0.16, (0.25, 0.27, 0.3))
        decal("atm", (18, m - 0.62), (18, m + 0.62), 1.98, 2.48, (1, 0), 0.075, "boards")
    big((26, 28), (0, 1), "bank", 6.75, 5.6, 0.66)
    yard((142, 28), (142, 54), (-1, 0), "bazaar", ORANGE, 3.5, 0.62)
    for k in range(9):  # the market's stalls: a striped cloth over each, and what it sells on the board behind
        m = 30.4 + k * 2.7
        a, b = (0.9, 0.88, 0.8), ((0.78, 0.3, 0.1), (0.12, 0.42, 0.26), (0.14, 0.3, 0.52))[k % 3]
        for i in range(8):
            z = m - 1.2 + i * 0.3
            q = [(142, 3.2, z), (142, 3.2, z + 0.3), (140.65, 2.62, z + 0.3), (140.65, 2.62, z)]
            for up in (1, -1):
                bucket("plain").face(q, a if i % 2 else b, (-0.39 * up, 0.92 * up, 0))
                bucket("plain").face([(140.65, 2.62, z), (140.65, 2.62, z + 0.3), (140.65, 2.36, z + 0.3), (140.65, 2.36, z)], mul(a if i % 2 else b, 0.95), (-up, 0, 0))
        slab("plain", (142, m - 1.15), (142, m + 1.15), 0, 2.5, (-1, 0), 0.045, (0.25, 0.19, 0.14))
        for y in (0.95, 1.5, 2.05):  # shelves of fruit, vegetables and spice, no deeper than a hand
            slab("plain", (142, m - 1.1), (142, m + 1.1), y - 0.05, y, (-1, 0), 0.24, (0.5, 0.36, 0.22), ())
            for i in range(7):
                c = ((0.78, 0.2, 0.1), (0.9, 0.6, 0.12), (0.3, 0.5, 0.16), (0.55, 0.16, 0.3), (0.86, 0.78, 0.5))[(i * 2 + k + int(y * 2)) % 5]
                slab("plain", (142, m - 1.05 + i * 0.3), (142, m - 0.79 + i * 0.3), y, y + 0.13 + 0.07 * ((i + k) % 3), (-1, 0), 0.2, c, (), 0.04)
        if k % 2:
            decal("rates", (142, m - 0.6), (142, m + 0.6), 0.02, 0.86, (-1, 0), 0.06, "boards")
    big((134, 28), (0, 1), "bazaar", 6.75, 5.6, 0.66)
    # the circle's landmark: the national flower in steel, open over the island
    sx, sz, pink, pale = 80, 60, (0.86, 0.5, 0.58), (0.95, 0.9, 0.88)
    cyl("plain", sx, sz, 2.6, WALL, WALL + 0.5, (0.8, 0.79, 0.76), seg=24)
    cyl("plain", sx, sz, 0.75, WALL + 0.5, WALL + 4.6, (0.3, 0.5, 0.4), seg=16)
    for tier, (n, R0, lean, tall, col) in enumerate(((11, 0.7, 1.5, 4.6, pink), (9, 0.6, 1.12, 4.5, pale), (8, 0.5, 0.74, 4.2, pink), (6, 0.3, 0.36, 3.7, pale))):
        for i in range(n):
            t = 2 * math.pi * (i + tier * 0.5) / n
            at, rows_, out, up = (math.cos(t), math.sin(t)), [], R0, WALL + 4.4 + tier * 0.12
            for v, half in ((0, 0.3), (0.25, 0.8), (0.5, 1.0), (0.72, 0.86), (0.88, 0.5), (1, 0.03)):
                if rows_:  # a petal leaves the stem lying down and lifts towards its tip
                    a = lean * (1 - 0.5 * v)
                    out, up = out + tall * (v - was) * math.sin(a), up + tall * (v - was) * math.cos(a)
                was, w = v, half * 8.6 / n
                rows_.append([(sx + at[0] * out - at[1] * u * w, up + 0.35 * abs(u) * half, sz + at[1] * out + at[0] * u * w) for u in (-1, 0, 1)])
            for p, q in zip(rows_, rows_[1:]):
                for u in (0, 1):
                    for s in (1, -1):
                        bucket("plain").face([p[u], p[u + 1], q[u + 1], q[u]], mul(col, 1 if s > 0 else 0.86), (-at[0] * math.cos(lean) * s, math.sin(lean) * s, -at[1] * math.cos(lean) * s))
    dome("plain", sx, sz, 0.8, WALL + 4.6, (0.9, 0.7, 0.2), seg=14, rings=4)

if MAP == "uttara":
    FACES = "A, the mosque's square; B, the bus terminal"
    GREEN, YELLOW = (0.12, 0.44, 0.3), (0.86, 0.62, 0.1)
    kerbs(GREEN, YELLOW)
    for m, n in (((16, 40), (1, 0)), ((25, 28), (0, 1))):  # the name between its two rows of arches
        big(m, n, "mosque", 3.86, 3.0, 0.1)
    for z in (30.4, 49.6):
        decal("prayer", (16, z - 0.42), (16, z + 0.42), 1.25, 1.9, (1, 0), 0.12, "boards")
    yard((148, 28), (148, 56), (-1, 0), "terminal", YELLOW, 3.4, 0.62)
    for i in range(14):  # hazard stripes along its foot
        slab("plain", (148, 28.4 + i * 2), (148, 29.2 + i * 2), 0.3, 0.85, (-1, 0), 0.04, (0.09, 0.09, 0.1), ())
    slab("plain", (148, 31), (148, 53), 2.78, 2.98, (-1, 0), 1.35, (0.86, 0.86, 0.83), ())  # the porch over the counters
    slab("plain", (148, 31), (148, 53), 2.82, 2.94, (-1, 0), 1.37, YELLOW, (), 1.35)
    for k in range(4):
        m = 33.6 + k * 5.6
        slab("plain", (148, m - 1.5), (148, m + 1.5), 0, 2.6, (-1, 0), 0.06, (0.17, 0.3, 0.5))
        slab("gloss", (148, m - 1.25), (148, m + 0.35), 1.05, 2.0, (-1, 0), 0.08, (0.14, 0.2, 0.24))
        slab("plain", (148, m - 1.35), (148, m + 0.45), 0.93, 1.03, (-1, 0), 0.24, (0.72, 0.72, 0.7), ())
        decal("ticket", (148, m - 1.05), (148, m + 0.15), 2.05, 2.56, (-1, 0), 0.08, "boards")
        decal(f"bay{k}", (148, m + 0.55), (148, m + 1.35), 1.35, 1.97, (-1, 0), 0.075, "boards")

# cables: bundles across the lanes, black tangles where they meet the walls
R = rnd("wires")
R.shuffle(anchors)
used, spans = [], 0
for x, z, n in anchors:
    if any(math.dist((x, z), u) < 5 for u in used) or spans >= 46:
        continue
    d, hit = 1.0, None
    while d < 34:
        px, pz = x + n[0] * d, z + n[1] * d
        r, c = int(pz // 2), int(px // 2)
        if not inside(r, c):
            break
        if rows[r][c] == "#":
            hit = (px, pz) if (r, c) in owner and b_height(owner[(r, c)]) > 8 else None
            break
        d += 0.25
    if not hit or d < 6 or (MAP == "mirpur" and 19 < z < 82 and 60 < x < 100):
        continue
    used += [(x, z), hit]
    spans += 1
    y = R.uniform(6.2, 7.4)
    skew = R.uniform(-2.5, 2.5)
    for k in range(R.randint(4, 8)):
        o = R.uniform(-0.25, 0.25)
        a = (x + n[1] * o, y - k * 0.09, z + n[0] * o)
        b = (hit[0] + n[1] * (skew * (k % 3) / 2 + o), y + R.uniform(-0.5, 0.5) - k * 0.07, hit[1] + n[0] * (skew * (k % 3) / 2 + o))
        wire(a, b, R.uniform(0.25, 0.9), R.uniform(0.014, 0.028))
    box("plain", x - 0.22, y - 0.6, z - 0.22, x + 0.22, y + 0.1, z + 0.22, (0.09, 0.09, 0.1), ())
    px, pz = x + n[0] * 0.12, z + n[1] * 0.12  # the pole they hang on, tight to the wall (its collision)
    cyl("cement", px, pz, 0.13, 0, y + 1.6, CONCRETE, seg=7)
    for dy in (0.3, 1.0):
        slab("plain", (x - n[1] * 0.9, z - n[0] * 0.9), (x + n[1] * 0.9, z + n[0] * 0.9), y + dy, y + dy + 0.09, n, 0.3, STEEL, (), 0.2)
    if R.random() < 0.4:  # a transformer
        cyl("plain", x + n[0] * 0.55, z + n[1] * 0.55, 0.34, y - 0.6, y + 0.5, (0.5, 0.53, 0.55), seg=9)
    for k in range(3):  # and a slack loop along the wall to the next hook
        L = R.uniform(4, 9)
        r, c = int((z - n[1] + n[0] * L) // 2), int((x - n[0] + n[1] * L) // 2)
        if (r, c) in owner and open_at(int((z + n[1] + n[0] * L) // 2), int((x + n[0] + n[1] * L) // 2)):
            wire((x + n[0] * 0.2, y - k * 0.1, z + n[1] * 0.2), (x + n[0] * 0.2 + n[1] * L, y - k * 0.12, z + n[1] * 0.2 + n[0] * L), R.uniform(0.3, 0.8), 0.02)

# people and washing on the balconies, and where people walk (client/crowd.ts moves them; the points travel as the scene's extras)
R, STANDS = rnd("people"), []
for e0, e1, y, n in BALCONIES:
    if y < 17 and R.random() < 0.62:
        for t in ((0.5,) if R.random() < 0.6 else (0.3, 0.68)):
            m = lerp(e0, e1, t + R.uniform(-0.08, 0.08))
            STANDS.append([round(v, 2) for v in (m[0] + n[0] * 0.56, y, m[1] + n[1] * 0.56, *n)])
    elif R.random() < 0.75:
        for i in range(4):
            w, drop, c2 = R.uniform(0.09, 0.14), R.uniform(0.45, 0.85), R.choice(PAINT + PLASTER)
            p, q = lerp(e0, e1, 0.14 + i * 0.22 - w * 0.6), lerp(e0, e1, 0.14 + i * 0.22 + w * 0.6)
            for s in (1, -1):
                bucket("cloth").face([(p[0] + n[0] * 0.84, y + 0.92, p[1] + n[1] * 0.84), (q[0] + n[0] * 0.84, y + 0.92, q[1] + n[1] * 0.84), (q[0] + n[0] * 0.86, y + 0.92 - drop, q[1] + n[1] * 0.86), (p[0] + n[0] * 0.86, y + 0.92 - drop, p[1] + n[1] * 0.86)],
                                     [c2, c2, mul(c2, 0.85), mul(c2, 0.85)], (s * n[0], 0, s * n[1]), [(0, 0), (0, 0), (0, 1), (0, 1)])
R.shuffle(STANDS)
FAR = [{"every": 9, "p": [-10, 0, -18.3, 170, 0, -18.3]}, {"every": 9, "p": [-10, 0, 133.4, 170, 0, 133.4]}]  # the far pavements
WAYS = {"gulshan2": FAR, "uttara": FAR + [{"every": 3.2, "p": [115, 5.8, 85, 149, 5.8, 85]}], "mirpur": FAR + [{"every": 3.6, "p": [55.4, 5.8, 84.4, 104.6, 5.8, 84.4, 104.6, 5.8, 101.2, 55.4, 5.8, 101.2, 55.4, 5.8, 84.4]}]}[MAP]  # round the footbridges

# paper flags over the market lanes
R = rnd("flags")
for r in range(2, H - 2):
    for c in range(2, W - 2):
        if ground.get((r, c)) != "market" or not open_at(r, c):
            continue
        for dr, dc in ((0, 1), (1, 0)):
            if (r * dr + c * dc) and rows[r - dr][c - dc] == "#" and (r if dc else c) % 4 == 1:
                k = 0
                while open_at(r + dr * k, c + dc * k):
                    k += 1
                end = (r + dr * k, c + dc * k)
                if not 2 <= k <= 7 or (r - dr, c - dc) not in owner or end not in owner:
                    continue
                y, a, b = R.uniform(5.3, 6.2), (c * 2 + dr, r * 2 + dc), (end[1] * 2 + dr, end[0] * 2 + dc)
                wire((a[0], y, a[1]), (b[0], y, b[1]), 0.35, 0.01, (0.8, 0.8, 0.75), 4)
                m = int(math.dist(a, b) / 0.5)
                for i in range(1, m):
                    t = i / m
                    p, y0, c2 = lerp(a, b, t), y - 1.4 * t * (1 - t), PAINT[i % 4]
                    blow = 0.49 * 4 * t * (1 - t)
                    for s in (1, -1):
                        bucket("cloth").face([(p[0] - 0.17 * dc, y0, p[1] - 0.17 * dr), (p[0] + 0.17 * dc, y0, p[1] + 0.17 * dr), (p[0], y0 - 0.38, p[1])], c2, (s * dr, 0, s * dc), [(blow, 0), (blow, 0), (blow, 1)])

# ---------------- outside the box: the real footprints ----------------
backdrop = 0
for f in buildings:
    p = f["properties"]
    if p["use"] == "metro":
        continue
    ring = [to_game(q) for q in f["geometry"]["coordinates"][0]]
    xm_, zm_ = sum(q[0] for q in ring) / len(ring), sum(q[1] for q in ring) / len(ring)
    out = math.hypot(max(-xm_, 0, xm_ - X1), max(-zm_, 0, zm_ - Z1))
    h = max(p["height"], 3.4)
    if out > REACH or h < 6 + out * 0.09:  # too far, or hidden behind the box's own outer row
        continue
    touches = any(-2 <= x <= X1 + 2 and -2 <= z <= Z1 + 2 for x, z in ring) or any(in_poly(q, ring) for q in ((0, 0), (X1, 0), (0, Z1), (X1, Z1)))
    if any(-19 < z < 0 and 20 < x < 140 for x, z in ring) or (abs(xm_ - 80) < 12 if MAP == "mirpur" else min(z for _, z in ring) < 136 and max(z for _, z in ring) > 119.5 and any(-30 < x < 190 for x, _ in ring)):
        continue  # the viaduct runs here; so does the street behind the railings
    R = rnd(p["key"] + f"{xm_:.0f}")
    mat = {"office-glass": R.choice(["facade-glass", "facade-office"]), "under-construction": "facade-net", "market": "facade-old", "mixed": R.choice(["facade-res", "facade-old"])}.get(p["use"], "facade-res")
    col = mul(R.choice(PLASTER), R.uniform(0.85, 1)) if mat in ("facade-res", "facade-old") else WHITE
    for rg in (outside_pieces(ring) if touches else [ring]):
        if sum(rg[i][0] * rg[(i + 1) % len(rg)][1] - rg[(i + 1) % len(rg)][0] * rg[i][1] for i in range(len(rg))) < 0:
            rg = rg[::-1]
        for i in range(len(rg)):
            a, b = rg[i], rg[(i + 1) % len(rg)]
            if math.dist(a, b) > 0.4:
                L = math.dist(a, b)
                facade(mat, a, b, 0, h, ((b[1] - a[1]) / L, -(b[0] - a[0]) / L), col, R)
        bucket("cement").face([(q[0], h, q[1]) for q in rg], mul(CONCRETE, 0.8), (0, 1, 0))
        backdrop += 1
if True:  # a street behind each spawn's railings: carriageway, a far side of shops, and what drives on it
    def street(z0, z1, spans, s):  # spans: where the far side needs buildings; s: which way they look
        bucket("asphalt").face([(-90, -0.04, z0), (250, -0.04, z0), (250, -0.04, z1), (-90, -0.04, z1)], (0.8, 0.8, 0.8), (0, 1, 0))
        for i in range(56):
            bucket("paint").face([(i * 6 - 88, -0.02, (z0 + z1) / 2 - 0.08), (i * 6 - 85, -0.02, (z0 + z1) / 2 - 0.08), (i * 6 - 85, -0.02, (z0 + z1) / 2 + 0.08), (i * 6 - 88, -0.02, (z0 + z1) / 2 + 0.08)], (0.85, 0.85, 0.8), (0, 1, 0))
        R, z = rnd(f"street{z0}"), (z0 - 2.5 if s > 0 else z1 + 2.5)
        for xa, xb in spans:
            for p, q in split((xa, z), (xb, z), 12):
                h, mat, col = R.randint(3, 6) * BAY + 0.6, R.choice(["facade-res", "facade-old", "facade-office"]), mul(R.choice(PLASTER), 0.9)
                facade("facade-shop", p, q, 0, BAY, (0, s), WHITE, R, 0.75)
                facade(mat, p, q, BAY, h, (0, s), col, R)
                decal(R.randrange(40), lerp(p, q, 0.08), lerp(p, q, 0.92), 3.2, 4.5, (0, s), 0.05, "signs")
                for x, e in ((p[0], -1), (q[0], 1)):
                    bucket("cement").face([(x, 0, z), (x, 0, z - s * 9), (x, h, z - s * 9), (x, h, z)], col, (e, 0, 0))
    street(-17, -3, [(-40, 77), (83, 200)] if MAP == "mirpur" else [(-40, 200)], 1)
    street(121, 132, [(69.5, 77), (83, 102)] if MAP == "mirpur" else [(-40, 200)], -1)

    def rider(P, u, v, y, shirt, legs):  # someone sitting: enough at 15 m, behind railings
        P.box("plain", u - 0.12, y, v - 0.17, u + 0.1, y + 0.5, v + 0.17, shirt)
        P.box("plain", u - 0.09, y + 0.54, v - 0.08, u + 0.09, y + 0.76, v + 0.08, (0.36, 0.22, 0.15))
        P.box("plain", u - 0.11, y + 0.7, v - 0.095, u + 0.05, y + 0.8, v + 0.095, (0.06, 0.05, 0.05))
        P.box("plain", u, y - 0.12, v - 0.17, u + 0.42, y + 0.04, v + 0.17, legs, ())
        P.box("plain", u + 0.3, y - 0.5, v - 0.17, u + 0.42, y - 0.1, v + 0.17, legs, ())

    def pedalled(P, k):
        rickshaw(P, 0, 0, 1, k, False)
        rider(P, 1.22, 0.5, 1.06, (0.78, 0.76, 0.7), (0.24, 0.3, 0.45))
        rider(P, 0.5, 0.5, 1.02, PAINT[(k + 1) % 6], PAINT[(k + 4) % 6])

    def train(P):  # six silver cars with the line's green and red
        car = P.L / 6
        for i in range(6):
            a, b = i * car + 0.25, (i + 1) * car - 0.25
            P.box("plain", a, 0.25, 0, b, 3.5, P.D, (0.8, 0.82, 0.84), ())
            P.box("plain", a + 0.4, 3.5, 0.5, b - 0.4, 3.72, P.D - 0.5, (0.5, 0.52, 0.54))
            for y0, y1, col in ((0.75, 0.95, (0.75, 0.1, 0.12)), (0.95, 1.25, (0.03, 0.42, 0.28)), (1.6, 2.65, (0.08, 0.11, 0.14))):
                P.box("plain", a - 0.01, y0, -0.02, b + 0.01, y1, P.D + 0.02, col, ("top", "bottom"))
            for d in range(4):
                u = a + (b - a) * (d + 0.5) / 4
                P.box("plain", u - 0.75, 0.4, -0.04, u + 0.75, 3.0, P.D + 0.04, (0.66, 0.69, 0.72), ("top", "bottom"))
                P.box("plain", u - 0.6, 1.6, -0.05, u + 0.6, 2.6, P.D + 0.05, (0.08, 0.11, 0.14), ("top", "bottom"))

    def car(P, col, tall):  # a saloon or a jeep
        L, D, w = P.L, P.D, 0.62 + 0.14 * tall
        P.box("plain", 0.05, 0.26, 0.04, L - 0.05, w + 0.2, D - 0.04, col, ao=0.75)
        a, b, top = (0.12, L - 1.35, 1.72) if tall else (0.75, L - 1.5, 1.42)
        P.box("plain", a + 0.2, w + 0.2, 0.14, b, top, D - 0.14, (0.08, 0.1, 0.12), ("bottom",))
        P.box("plain", a + 0.25, top, 0.16, b - 0.1, top + 0.05, D - 0.16, col, ())
        for u0, u1, s in ((a + 0.2, a - 0.15, -1), (b, b + 0.55, 1)):  # the sloping glass
            P.face("plain", [(u0, top, 0.16), (u0, top, D - 0.16), (u1, w + 0.2, D - 0.1), (u1, w + 0.2, 0.1)], (0.12, 0.16, 0.19), (s, 0.6, 0))
            for v, t in ((0.13, -1), (D - 0.13, 1)):
                P.face("plain", [(u0, top, v), (u1, w + 0.2, v), (u0, w + 0.2, v)], (0.08, 0.1, 0.12), (0, 0, t))
        for u, c2 in ((L - 0.06, (0.98, 0.96, 0.84)), (0.03, (0.7, 0.06, 0.05))):
            for v in (0.12, D - 0.46):
                P.box("plain", u, 0.55, v, u + 0.04, 0.7, v + 0.34, c2, ())
        for v in (0.1, D - 0.1):
            for u in (0.8, L - 0.85):
                P.wheel(u, v, 0.34 if tall else 0.3)

    def truck(P, k):  # painted wooden sides, a yellow cab
        L, D = P.L, P.D
        P.box("plain", 0.1, 0.5, 0.3, L - 0.3, 0.75, D - 0.3, DARK)
        P.box("plain", 0.02, 0.75, 0.04, L - 1.9, 2.3, D - 0.04, (0.72, 0.18, 0.12), ("bottom",))
        for v, s in ((0.04, -1), (D - 0.04, 1)):
            for i in range(3):
                w = (L - 2.1) / 3
                P.decal(f"rick{(k + i) % 4}", 0.1 + i * w, 0.02 + (i + 1) * w, 0.9, 2.15, v, s, 0.02)
        P.end(f"rick{k}", 0.15, D - 0.15, 0.9, 2.15, 0.02, -1, 0.02)
        P.box("plain", L - 1.85, 0.55, 0.05, L - 0.05, 1.45, D - 0.05, (0.9, 0.62, 0.1), ao=0.8)
        P.box("plain", L - 1.8, 1.45, 0.1, L - 0.15, 2.15, D - 0.1, (0.1, 0.13, 0.15))
        P.box("plain", L - 1.88, 2.15, 0.02, L - 0.02, 2.55, D - 0.02, (0.9, 0.62, 0.1), ())
        P.end(f"rick{(k + 1) % 4}", 0.3, D - 0.3, 2.17, 2.53, L - 0.02, 1, 0.02)
        for v in (0.12, D - 0.12):
            for u in (0.95, 1.95, L - 0.95):
                P.wheel(u, v, 0.48, 0.24)

    def plane(P):  # a jet on its way down to the airport, wheels out
        L, m, W2 = P.L, P.D / 2, (0.94, 0.95, 0.96)
        for i in range(10):  # the body: a ten-sided tube with a tapered nose and tail
            t0, t1 = 2 * math.pi * i / 10, 2 * math.pi * (i + 1) / 10
            rings = [(0, 0.35, 1.2), (7, 2.0, 0), (L - 4, 2.0, 0), (L - 1.2, 1.2, -0.3), (L, 0.2, -0.6)]
            for (ua, ra, ya), (ub, rb, yb) in zip(rings, rings[1:]):
                q = [(ua, 3 + ya + ra * math.sin(t0), m + ra * math.cos(t0)), (ub, 3 + yb + rb * math.sin(t0), m + rb * math.cos(t0)), (ub, 3 + yb + rb * math.sin(t1), m + rb * math.cos(t1)), (ua, 3 + ya + ra * math.sin(t1), m + ra * math.cos(t1))]
                P.face("plain", q, (0.1, 0.42, 0.3) if ua == 0 else W2, (0, math.sin((t0 + t1) / 2), math.cos((t0 + t1) / 2)))
        for s in (1, -1):
            for n in (1, -1):
                P.face("plain", [(L * 0.62, 2.0, m + s * 1.6), (L * 0.42, 2.9, m + s * 16), (L * 0.38, 2.9, m + s * 16), (L * 0.42, 2.0, m + s * 1.6)], (0.72, 0.74, 0.77), (0, n, 0))
                P.face("plain", [(5.5, 3.9, m + s * 0.8), (2.6, 4.2, m + s * 6), (1.4, 4.2, m + s * 6), (1.6, 3.9, m + s * 0.8)], (0.72, 0.74, 0.77), (0, n, 0))
            P.box("plain", L * 0.5, 0.7, m + s * 5.5 - 0.8, L * 0.62, 2.1, m + s * 5.5 + 0.8, (0.3, 0.32, 0.36), ())
            P.box("plain", L * 0.47, -0.2, m + s * 2.2 - 0.4, L * 0.5, 1.8, m + s * 2.2 + 0.4, DARK, ())
            P.face("plain", [(7.5, 4.9, m + s * 0.05), (2.2, 10, m + s * 0.05), (0.4, 10, m + s * 0.05), (1.2, 4.6, m + s * 0.05)], (0.1, 0.42, 0.3), (0, 0, s))
            P.box("plain", 8, 3.5, m + s * 1.98 - 0.03, L - 5, 3.85, m + s * 1.98 + 0.03, (0.12, 0.16, 0.2), ())
        P.box("plain", L - 6, -0.2, m - 0.25, L - 5.4, 1.4, m + 0.25, DARK, ())

    def jib(P):  # a tower crane's arm: turns about its middle, a load on the hook
        m, Y3 = P.D / 2, (0.9, 0.62, 0.08)
        for (u0, u1) in ((P.L / 2 - 9, P.L - 0.5),):
            for y, v in ((0, 0.1), (0, P.D - 0.1), (1.3, m)):
                P.box("plain", u0, y, v - 0.07, u1, y + 0.14, v + 0.07, Y3, ())
            for i in range(int((u1 - u0) / 1.6)):
                for v in (0.1, P.D - 0.1):
                    a, b = P.p(u0 + i * 1.6, v), P.p(u0 + (i + 0.5) * 1.6, m)
                    beam("plain", (a[0], 0.07, a[1]), (b[0], 1.37, b[1]), 0.09, Y3)
                    a = P.p(u0 + (i + 1) * 1.6, v)
                    beam("plain", (b[0], 1.37, b[1]), (a[0], 0.07, a[1]), 0.09, Y3)
        P.box("plain", P.L / 2 - 9, -1.6, 0.1, P.L / 2 - 6.5, 0.1, P.D - 0.1, (0.45, 0.46, 0.47), ())
        P.box("plain", P.L / 2 - 1, -0.4, -0.2, P.L / 2 + 1, 2.2, P.D + 0.2, (0.85, 0.87, 0.88), ())
        for u in (P.L / 2 - 8.5, P.L / 2 + 18):
            a, b = P.p(P.L / 2, m), P.p(u, m)
            beam("plain", (a[0], 5.4, a[1]), (b[0], 1.4, b[1]), 0.08, DARK)
        P.box("plain", P.L / 2 - 0.2, 2.2, m - 0.2, P.L / 2 + 0.2, 5.5, m + 0.2, Y3, ())
        P.box("plain", P.L / 2 + 16, -11, m - 0.04, P.L / 2 + 16.08, 0, m + 0.04, DARK, ())
        P.box("plain", P.L / 2 + 14.6, -12.2, m - 0.7, P.L / 2 + 17.4, -11.4, m + 0.7, (0.62, 0.42, 0.24), ())

    def lift(P):  # two window cleaners on their hanging platform, facing the glass (−z)
        L, D = P.L, P.D
        P.box("plain", 0, 0, 0, L, 0.1, D, STEEL, ())
        for y in (0.55, 1.0):
            for v in (0, D - 0.05):
                P.box("plain", 0, y, v, L, y + 0.06, v + 0.05, (0.85, 0.35, 0.08), ())
        for u in (0, L / 2, L - 0.06):
            for v in (0, D - 0.05):
                P.box("plain", u, 0.1, v, u + 0.06, 1.05, v + 0.05, (0.85, 0.35, 0.08), ())
        for u, up in ((L * 0.27, 0.5), (L * 0.72, 0.15)):
            m = D / 2
            for du in (-0.13, 0.03):
                P.box("plain", u + du, 0.1, m - 0.07, u + du + 0.11, 0.92, m + 0.07, (0.16, 0.24, 0.4), ())
            P.box("plain", u - 0.2, 0.9, m - 0.12, u + 0.2, 1.48, m + 0.12, (0.95, 0.5, 0.08), ())
            P.box("plain", u - 0.09, 1.52, m - 0.1, u + 0.09, 1.74, m + 0.09, (0.4, 0.24, 0.15), ())
            P.box("plain", u - 0.13, 1.68, m - 0.14, u + 0.13, 1.82, m + 0.13, (0.95, 0.85, 0.1), ())
            P.box("plain", u + 0.2, 1.3, m - 0.62, u + 0.29, 1.4 + up * 0.5, m + 0.02, (0.95, 0.5, 0.08), ())
            P.box("plain", u - 0.29, 1.0, m - 0.3, u - 0.2, 1.42, m + 0.05, (0.95, 0.5, 0.08), ())

    CARS = {"car0": ((0.92, 0.92, 0.9), 0), "car1": ((0.09, 0.1, 0.12), 1), "car2": ((0.5, 0.06, 0.07), 0), "car3": ((0.6, 0.63, 0.66), 1)}
    LANES = {
        "mirpur": [["rick0", "rick1", "rick2", "rick3"], ["bus0", "cng", "cng", "bus1", "bus2", "cng", "cng", "bus3"], ["cng", "bus3", "bus1", "cng", "cng", "bus0", "bus2", "cng"]],
        "gulshan2": [["rick0", "car0", "rick2", "car3"], ["car1", "cng", "car2", "car0", "car3", "bus1", "car0", "cng"], ["car0", "car3", "cng", "car1", "bus2", "car2", "car1", "car0"]],
        "uttara": [["rick1", "cng", "rick3", "cng"], ["bus0", "truck0", "car0", "bus2", "truck1", "cng", "car3", "bus3"], ["truck2", "bus1", "cng", "car1", "bus0", "car2", "truck3", "bus2"]],
    }[MAP]
    lane = lambda z, dr, v, n, kinds: {"z": z, "dir": dr, "speed": v, "n": n, "kinds": kinds}
    LANES = [lane(-5.2, -1, 2.8, 10, LANES[0]), lane(-8.7, -1, 6.5, 8, LANES[1]), lane(-13.4, 1, 5.5, 8, LANES[2]),
             lane(122.6, 1, 2.8, 10, LANES[0][::-1]), lane(125.6, 1, 6, 8, LANES[1][::-1]), lane(129.6, -1, 5, 8, LANES[2][::-1])]
    for k in sorted({k for ln in LANES for k in ln["kinds"]}):
        n = int(k[-1]) if k[-1].isdigit() else 0
        if k.startswith("bus"):
            vehicle(k, 8.0, 2.4, lambda P: bus(P, n))
        elif k.startswith("rick"):
            vehicle(k, 2.0, 1.0, lambda P: pedalled(P, n))
        elif k.startswith("car"):
            vehicle(k, 4.3, 1.75, lambda P: car(P, *CARS[k]))
        elif k.startswith("truck"):
            vehicle(k, 7.2, 2.3, lambda P: truck(P, n))
        else:
            vehicle(k, 2.6, 1.4, lambda P: cng(P, 0, P.L, 0, P.D))

    # each neighbourhood's own: how = "pass" (a → b, then nothing until the next), "shuttle" (a ⇄ b), "swing" (turns about a)
    MOVERS, side = [], [(x, 5.1, 3.9 if i % 2 else {"gulshan2": 108.1, "mirpur": 112.1, "uttara": 110.1}[MAP]) for i, x in enumerate((73, 75.5, 76.6, 86, 82.4, 79))]
    PERCHES = side + {"mirpur": [(75.5, 11.35, 9), (84.5, 11.35, 13), (75.5, 11.35, 92), (84.5, 11.35, 97), (84.5, 11.35, 98.2), (64.9, 13.6, 34), (64.9, 13.6, 61), (95.1, 13.6, 42), (95.1, 13.6, 43.5), (95.1, 13.6, 70)],
                      "gulshan2": [], "uttara": [(x, 7.28, 83.72) for x in (120, 121.2, 131, 140)]}[MAP]
    if MAP == "mirpur":
        vehicle("train", 118.0, 2.8, train)
    elif MAP == "gulshan2":
        top, x, z = b_height(2), 57.0, 7.0  # the tower crane on the glass block beside the north spawn
        for dx in (-0.7, 0.7):
            for dz in (-0.7, 0.7):
                box("plain", x + dx - 0.09, top, z + dz - 0.09, x + dx + 0.09, top + 12, z + dz + 0.09, (0.9, 0.62, 0.08), ("top", "bottom"))
        for i in range(8):
            for s in (-0.7, 0.7):
                y0, y1 = top + i * 1.5, top + (i + 1) * 1.5
                e = 0.7 if i % 2 else -0.7
                beam("plain", (x - e, y0, z + s), (x + e, y1, z + s), 0.1, (0.9, 0.62, 0.08))
                beam("plain", (x + s, y0, z - e), (x + s, y1, z + e), 0.1, (0.9, 0.62, 0.08))
        vehicle("jib", 60.0, 1.4, jib)
        MOVERS.append({"kind": "jib", "how": "swing", "a": [x, top + 12.4, z], "every": 95, "turn": 2.2})
        vehicle("lift", 3.6, 0.9, lift)
        R = rnd("lifts")
        R.shuffle(LIFTS)
        seen = []
        for m, n, h, main in sorted(LIFTS, key=lambda q: q[3] != "road"):
            if len(seen) < 4 and all(math.dist(m, s) > 24 for s in seen):
                seen.append(m)
                x, z = m[0] + n[0] * 0.75, m[1] + n[1] * 0.75
                for t in (-1.7, 1.7):
                    beam("plain", (x + n[1] * t, 7.2, z + n[0] * t), (x + n[1] * t, h + 0.4, z + n[0] * t + 0.001), 0.03, DARK)
                MOVERS.append({"kind": "lift", "how": "shuttle", "a": [x, 7.4, z], "b": [x, min(h - 3, 24), z], "every": 60 + 13 * len(seen), "yaw": round(math.atan2(n[0], n[1]), 3)})
    else:
        vehicle("plane", 38.0, 33.0, plane)
        MOVERS.append({"kind": "plane", "how": "pass", "a": [128, 88, 420], "b": [136, 50, -330], "every": 34, "secs": 11})
G = REACH + 160
bucket("cement").face([(-G, -0.06, -G), (X1 + G, -0.06, -G), (X1 + G, -0.06, Z1 + G), (-G, -0.06, Z1 + G)], (0.6, 0.58, 0.54), (0, 1, 0))

# ---------------- write the GLB ----------------
def triangulate(pts):
    """Ear clipping in the face's plane (footprint roofs can be concave); a fan when no ear is found."""
    n = [0.0, 0.0, 0.0]
    for i, a in enumerate(pts):  # Newell normal
        b = pts[(i + 1) % len(pts)]
        n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1])
    k = max(range(3), key=lambda i: abs(n[i]))
    ax = [i for i in range(3) if i != k]
    s = 1 if n[k] > 0 else -1
    P = [(p[ax[0]], p[ax[1]]) for p in pts]
    cross = lambda o, a, b: ((a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])) * s * (1 if k != 1 else -1)
    unit = [x / (math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) or 1) for x in n]
    idx, tris = list(range(len(pts))), []
    while len(idx) > 3:
        for j in range(len(idx)):
            i0, i1, i2 = idx[j - 1], idx[j], idx[(j + 1) % len(idx)]
            if cross(P[i0], P[i1], P[i2]) <= 0:
                continue
            if any(cross(P[i0], P[i1], P[q]) >= 0 and cross(P[i1], P[i2], P[q]) >= 0 and cross(P[i2], P[i0], P[q]) >= 0
                   for q in idx if q not in (i0, i1, i2)):
                continue
            tris.append((i0, i1, i2)); idx.pop(j)
            break
        else:
            return tris + [(idx[0], idx[q], idx[q + 1]) for q in range(1, len(idx) - 1)], unit
    return tris + [tuple(idx)], unit


bins, views, accessors, meshes, tris = [], [], [], [], 0


def add(fmt, rows, ctype, typ, target, norm=False, minmax=False):
    off = sum(len(b) for b in bins)
    data = b"".join(struct.pack("<" + fmt, *r) for r in rows)
    bins.append(data + b"\0" * (-len(data) % 4))
    views.append({"buffer": 0, "byteOffset": off, "byteLength": len(data), "target": target})
    acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(rows), "type": typ}
    if norm:
        acc["normalized"] = True
    if minmax:
        acc["min"] = [min(r[i] for r in rows) for i in range(3)]
        acc["max"] = [max(r[i] for r in rows) for i in range(3)]
    accessors.append(acc)
    return len(accessors) - 1


out = {f"M_{k}": b for k, b in sorted(B.items())} | {f"V_{v}_{k}": b for v, bs in MOVING.items() for k, b in sorted(bs.items())}
for name, b in out.items():
    if name.split("_")[-1] in ("plain", "paint", "cloth", "gloss"):  # untextured: the colours above are what the eye sees, the engine wants them linear
        b.c = [tuple(max(0, v) ** 2.2 for v in c) for c in b.c]
for name, b in out.items():
    nrm, ind = [], []
    for f in b.f:
        t, nm = triangulate([b.v[i] for i in f])
        nrm += [nm] * len(f)
        ind += [(f[x],) for tri in t for x in tri]
    tris += len(ind) // 3
    attrs = {"POSITION": add("3f", b.v, 5126, "VEC3", 34962, minmax=True), "NORMAL": add("3f", nrm, 5126, "VEC3", 34962),
             "COLOR_0": add("4H", [tuple(round(max(0, min(1, x)) * 65535) for x in c[:3]) + (65535,) for c in b.c], 5123, "VEC4", 34962, norm=True)}
    if any(u != (0.0, 0.0) for u in b.uv):
        attrs["TEXCOORD_0"] = add("2f", b.uv, 5126, "VEC2", 34962)
    big = len(b.v) > 65535
    meshes.append({"name": name, "primitives": [{"attributes": attrs, "indices": add("I" if big else "H", ind, 5125 if big else 5123, "SCALAR", 34963)}]})

blob = b"".join(bins)
gltf = {"asset": {"version": "2.0", "generator": "tokkor dress.py"}, "scene": 0, "scenes": [{"nodes": list(range(len(meshes))), "extras": {"lanes": LANES, "movers": MOVERS, "perches": PERCHES, "ways": WAYS, "stands": [v for s in STANDS[:130] for v in s]}}],
        "nodes": [{"mesh": i, "name": m["name"]} for i, m in enumerate(meshes)], "meshes": meshes,
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
js = json.dumps(gltf, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
os.makedirs(os.path.join(SRC, "06-export"), exist_ok=True)
glb = os.path.join(SRC, "06-export", f"{MAP}.raw.glb")
with open(glb, "wb") as fh:
    fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)))
    fh.write(struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob)
print(f"{len(STANDS)} people on {len(BALCONIES)} balconies")
print(f"DRESS {MAP}: {len(out)} surfaces, {tris} triangles, {backdrop} real buildings outside, glb {os.path.getsize(glb) // 1024} KB")