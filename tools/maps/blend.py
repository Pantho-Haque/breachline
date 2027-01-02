# A Dhaka map as an editable, high-poly Blender file: blender-final/maps/<id>.blend.
#   The layout is the game's own: this runs tools/maps/dress.py statement by statement up to where it writes the GLB, with its
#   drawing primitives swapped for detailed parts (tools/maps/hp.py). So every wall, sign and prop stands where it does in the
#   game, on the same collision boxes, and a change to a layout shows up here too. dress.py and the game's own maps stay as they are.
#   In the file: one object per building, prop, bridge and cable run, in named collections; repeated parts (window bays, trees,
#   vehicles) share one mesh, and the scene "Parts" shows each of them once: edit one there and it changes everywhere.
# Run: Blender -b -P tools/maps/blend.py -- <gulshan2|mirpur|uttara> [pictures_dir | compare]
import re
import ast
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import hp
from hp import G, BAY, T, RX, RY, RZ, S, mul, hexc

ARGS = sys.argv[sys.argv.index("--") + 1:]
MAP, SHOTS = ARGS[0], ARGS[1] if len(ARGS) > 1 else None
hp.GAME = int(SHOTS == "game")
OUT = os.path.join(ROOT, "blender-final", "maps", f"{MAP}.blend")
TEX = os.path.join(ROOT, "apps/web/public/textures")
t0 = time.time()
say = lambda *a: print(f"[{time.time() - t0:5.0f}s]", *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.name = MAP
B3 = lambda x, y, z: (x, -z, y)  # the game's axes (y up) → Blender's

# ---------------- materials ----------------
SIZE = {"brick": 1.4, "concrete": 2.5, "tiles": 2.15, "planks": 2, "metal": 1.12, "container": 1.94, "asphalt": 3, "plaster": 2.23, "station": 4, "cement": 4.8, "paver": 3.2, "leaf": 2,
        **{f"facade-{k}": 12.8 for k in ("res", "old", "shop", "glass", "office", "net")}, "signs": 1, "banners": 1, "boards": 1}
TINTED = {"wall", "carpaint", "leafy"}  # these also take an object's own "tint"


def calm():
    """The game's colour grade (apps/web/client/sober.ts) as a node group."""
    g = bpy.data.node_groups.get("Calm colours")
    if g:
        return g
    g = bpy.data.node_groups.new("Calm colours", "ShaderNodeTree")
    g.interface.new_socket("Color", in_out="INPUT", socket_type="NodeSocketColor")
    g.interface.new_socket("Color", in_out="OUTPUT", socket_type="NodeSocketColor")
    N, L = g.nodes, g.links
    i, o, s = N.new("NodeGroupInput"), N.new("NodeGroupOutput"), N.new("ShaderNodeSeparateColor")
    L.new(i.outputs[0], s.inputs[0])

    def m(op, a, b=None):
        n = N.new("ShaderNodeMath")
        n.operation = op
        for k, v in enumerate((a, b)):
            if v is not None:
                L.new(v, n.inputs[k]) if hasattr(v, "links") else setattr(n.inputs[k], "default_value", v)
        return n.outputs[0]

    def ramp(v, a, b, c, d):
        n = N.new("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        L.new(v, n.inputs[0])
        for k, q in zip((1, 2, 3, 4), (a, b, c, d)):
            n.inputs[k].default_value = q
        return n.outputs[0]
    r, gr, b = s.outputs[0], s.outputs[1], s.outputs[2]
    top = m("MAXIMUM", m("MAXIMUM", r, m("MAXIMUM", gr, b)), 1e-4)
    loud = m("DIVIDE", m("SUBTRACT", top, m("MINIMUM", r, m("MINIMUM", gr, b))), top)
    candy = m("DIVIDE", m("SUBTRACT", m("MINIMUM", r, b), gr), top)
    keep = m("MULTIPLY", ramp(loud, 0.25, 0.9, 0.72, 0.36), ramp(candy, 0.02, 0.3, 1, 0.3))
    luma, dust = N.new("ShaderNodeRGBToBW"), N.new("ShaderNodeCombineColor")
    L.new(i.outputs[0], luma.inputs[0])
    for k, v in enumerate((1.08, 0.99, 0.86)):
        L.new(m("MULTIPLY", luma.outputs[0], v), dust.inputs[k])
    mx, li = N.new("ShaderNodeMix"), N.new("ShaderNodeMix")
    for n in (mx, li):
        n.data_type = "RGBA"
    L.new(keep, mx.inputs[0]); L.new(dust.outputs[0], mx.inputs[6]); L.new(i.outputs[0], mx.inputs[7])
    li.blend_type = "MULTIPLY"
    li.inputs[0].default_value = 1
    L.new(mx.outputs[2], li.inputs[6])
    k = N.new("ShaderNodeCombineColor")
    f = ramp(loud, 0.25, 0.9, 1, 0.8)
    for q in range(3):
        L.new(f, k.inputs[q])
    L.new(k.outputs[0], li.inputs[7])
    L.new(li.outputs[2], o.inputs[0])
    return g


def material(name):
    m = bpy.data.materials.get(name)
    if m and m.get("done"):
        return m
    m = m or bpy.data.materials.new(name)
    m["done"] = 1
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    p, out = N["Principled BSDF"], N["Material Output"]
    vc = N.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    col = vc.outputs[0]

    def times(a, b):
        n = N.new("ShaderNodeMix")
        n.data_type, n.blend_type = "RGBA", "MULTIPLY"
        n.inputs[0].default_value = 1
        L.new(a, n.inputs[6]); L.new(b, n.inputs[7])
        return n.outputs[2]
    rough = {"paint": 0.85, "cloth": 0.92, "wall": 0.9, "glass": 0.04, "pane": 0.07, "steel": 0.42, "rubber": 0.75, "carpaint": 0.36, "leafy": 0.55, "net": 0.9, "bark": 0.92, "clay": 0.8}.get(name, 0.62)
    p.inputs["Roughness"].default_value = rough
    if name in SIZE:
        uv, mp = N.new("ShaderNodeUVMap"), N.new("ShaderNodeMapping")
        uv.uv_map = "UVMap"
        mp.inputs["Scale"].default_value = (1 / SIZE[name],) * 3
        L.new(uv.outputs[0], mp.inputs[0])

        def img(k, srgb):
            f = os.path.join(TEX, name, f"{k}.webp")
            if not os.path.exists(f):
                return None
            n = N.new("ShaderNodeTexImage")
            n.image = bpy.data.images.load(f, check_existing=True)
            n.image.name = f"{name}-{k}"
            n.image.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
            L.new(mp.outputs[0], n.inputs[0])
            return n.outputs[0]
        col = times(img("color", True), col)
        arm, nor = img("arm", False), img("normal", False)
        if arm:
            s = N.new("ShaderNodeSeparateColor")
            L.new(arm, s.inputs[0]); L.new(s.outputs[1], p.inputs["Roughness"])
        else:
            p.inputs["Roughness"].default_value = 0.8
        if nor:
            n = N.new("ShaderNodeNormalMap")
            n.uv_map = "UVMap"
            L.new(nor, n.inputs["Color"]); L.new(n.outputs[0], p.inputs["Normal"])
    if name in TINTED:
        t = N.new("ShaderNodeAttribute")
        t.attribute_type, t.attribute_name = "INSTANCER", "tint"
        mx = N.new("ShaderNodeMix")  # nothing set: leave the colour alone
        mx.data_type = "RGBA"
        gt = N.new("ShaderNodeMath")
        gt.operation = "GREATER_THAN"
        gt.inputs[1].default_value = 0.001
        L.new(t.outputs["Fac"], gt.inputs[0]); L.new(gt.outputs[0], mx.inputs[0])
        mx.inputs[6].default_value = (1, 1, 1, 1)
        L.new(t.outputs["Color"], mx.inputs[7])
        col = times(col, mx.outputs[2])
    if name == "wall":  # rain and dust: streaks hanging from every ledge, blotches, a fine grain
        geo, mp = N.new("ShaderNodeNewGeometry"), N.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (3.2, 3.2, 0.16)
        L.new(geo.outputs["Position"], mp.inputs[0])

        def noise(vec, scale, detail, a, b, dark):
            n, r = N.new("ShaderNodeTexNoise"), N.new("ShaderNodeValToRGB")
            n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
            L.new(vec, n.inputs["Vector"]); L.new(n.outputs[0], r.inputs[0])
            r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = a, b
            r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (*dark, 1), (1, 1, 1, 1)
            return n, r.outputs[0]
        col = times(col, noise(mp.outputs[0], 1.6, 6, 0.3, 0.5, (0.58, 0.55, 0.49))[1])
        col = times(col, noise(geo.outputs["Position"], 0.55, 4, 0.3, 0.62, (0.72, 0.69, 0.62))[1])
        fine, _ = noise(geo.outputs["Position"], 28, 5, 0, 1, (1, 1, 1))
        b = N.new("ShaderNodeBump")
        b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = 0.25, 0.01
        L.new(fine.outputs[0], b.inputs["Height"]); L.new(b.outputs[0], p.inputs["Normal"])
    g = N.new("ShaderNodeGroup")
    g.node_tree = calm()
    L.new(col, g.inputs[0])
    L.new(g.outputs[0], p.inputs["Base Color"])
    if name == "steel":
        p.inputs["Metallic"].default_value = 0.35
    if name == "pane":
        p.inputs["Metallic"].default_value = 0.45
    if name == "carpaint":
        p.inputs["Coat Weight"].default_value, p.inputs["Coat Roughness"].default_value = 0.35, 0.12
    if name == "glass":
        p.inputs["Alpha"].default_value = 0.3
        m.surface_render_method = "BLENDED"
        m.use_transparent_shadow = True
    if name == "net":
        p.inputs["Alpha"].default_value = 0.72
        m.surface_render_method = "DITHERED"
    if name == "lamp":
        L.new(col, p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = 4
    if name == "leafy":  # light comes through
        tr, ad = N.new("ShaderNodeBsdfTranslucent"), N.new("ShaderNodeMixShader")
        ad.inputs[0].default_value = 0.3
        L.new(g.outputs[0], tr.inputs[0]); L.new(p.outputs[0], ad.inputs[1]); L.new(tr.outputs[0], ad.inputs[2]); L.new(ad.outputs[0], out.inputs[0])
    return m


# ---------------- what is where: collections, objects, shared parts ----------------
COLS = {}
for n in ("Ground", "Buildings", "Street solids", "Props", "Trees", "Overhead", "Cables", "Traffic", "Surroundings", "Cameras", "Guides"):
    COLS[n] = bpy.data.collections.new(n)
    sc.collection.children.link(COLS[n])
OBJ, PLACED, MESH, CELLS = {}, [], {}, []  # name → (collection, G); (part, matrix, tint, parent, collection); part → mesh; far window bays
cur = ["Ground", "Ground"]


def tag(name, col):
    cur[:] = [name, col]


def here(name=None):
    n = name or cur[0]
    if n not in OBJ:
        OBJ[n] = (cur[1], G())
    return OBJ[n][1]


ATLAS = {}
PARTS = {
    "ac": hp.ac_unit, "tank": hp.tank, "dish": hp.dish, "solar": hp.solar, "chiller": hp.chiller, "transformer": hp.transformer, "manhole": hp.manhole, "drain": hp.drain, "trunk": lambda: hp.trunk("t"),
    "palm-trunk": lambda: hp.palm_trunk(0), "car": hp.car, "jeep": hp.jeep, "microbus": hp.microbus, "rings": hp.rings, "cng": lambda: hp.cng(ATLAS),
    **{f"tree-{i}": (lambda i=i: hp.canopy(f"tree{i}")) for i in range(3)}, **{f"bush-{i}": (lambda i=i: hp.bush(f"bush{i}")) for i in range(3)}, **{f"palm-{i}": (lambda i=i: hp.palm_top(f"palm{i}")) for i in range(2)},
    **{f"litter-{i}": (lambda i=i: hp.litter(f"litter{i}")) for i in range(5)}, **{f"bus-{i}": (lambda i=i: hp.bus(i, ATLAS)) for i in range(4)}, **{f"rickshaw-{i}": (lambda i=i: hp.rickshaw(i, ATLAS)) for i in range(4)},
    **{f"truck-{i}": (lambda i=i: hp.truck(i, ATLAS)) for i in range(4)}, "barrier-orange": lambda: hp.jersey((0.93, 0.45, 0.1)), "barrier-white": lambda: hp.jersey((0.95, 0.95, 0.93)),
    **{f"{k}-{f}{b}": (lambda k=k, f=f, b=b: hp.BAYS[k](f, b)) for k in hp.BAYS for f in range(4) for b in range(4)},
    **{f"{k}-{f}{b}-street": (lambda k=k, f=f, b=b: hp.BAYS[k](f, b, True)) for k in ("res", "old") for f in range(4) for b in range(4)},
}


def part(name):
    if name not in MESH:
        g = PARTS[name]()
        MESH[name] = g.mesh(name, material)
        MESH[name]["tris"] = g.tris()
    return MESH[name]


def place(name, M, tint=None, col=None):
    PLACED.append((name, M, tint, cur[0], col or cur[1]))


hp.AC = hp.ac_unit()

# ---------------- dress.py's primitives, in detail ----------------
rgb = lambda c: tuple(c[:3])
low = lambda n: math.sqrt(sum(v * v for v in n)) or 1


class Bucket:
    """Stands in for dress.py's face lists: puts a face in the current object, facing where it should."""
    def __init__(self, mat):
        self.mat, self.last = mat, None

    def face(self, pts, col, normal=None, uv=None):
        cols = [rgb(c) for c in col] if isinstance(col[0], (tuple, list)) else [rgb(col)] * len(pts)
        if cur[1] == "Buildings" and self.mat == "metal" and len(pts) == 4 and pts[0][1] - pts[2][1] > 0.2 and abs(pts[0][1] - pts[1][1]) < 1e-6 and normal and normal[1]:
            return awning(pts, cols[0]) if normal[1] > 0 else None
        if self.mat == "metal" and normal == (0, 1, 0) and cur[0].endswith("wall"):  # inside a compound wall: its yard, not the game's flat lid
            pts, self = [(x, 0.03, z) for x, _, z in pts], bucket("wall")
            cols = [(0.4, 0.35, 0.25)] * len(pts)
        if self.mat == "plain" and len(pts) == 7 and cols[0] == (0.16, 0.24, 0.24):
            lattice(pts, normal)
        if self.mat == "cement" and normal == (0, 1, 0) and pts[0][1] > 2 and cur[1] in ("Buildings", "Surroundings"):
            cols = [mul(c, 0.5) for c in cols]  # roofs: rain-darkened concrete
        key = tuple(sorted(tuple(round(v, 4) for v in p) for p in pts))
        if self.mat == "cloth" and key == self.last:  # the same rag seen from behind: one face does here
            return
        self.last = key
        P = [Vector(B3(*p)) for p in pts]
        if normal is not None:
            n = Vector((0, 0, 0))
            for i in range(len(P)):
                n += P[i].cross(P[(i + 1) % len(P)])
            if n.dot(Vector(B3(*normal))) < 0:
                P, cols, uv = P[::-1], cols[::-1], uv[::-1] if uv else uv
        own = self.mat.startswith("facade-") or self.mat in ("signs", "banners", "boards")
        if own and not self.mat.startswith("facade-"):
            uv = [(u, 1 - v) for u, v in uv]
        here("Road markings" if cur[0] == "Ground" and self.mat == "paint" else None).add(P, [tuple(range(len(P)))], self.mat, cols, uv if own else None)


def lattice(pts, n):
    """A mosque window: moulding round the arch, a sill and the pierced screen."""
    g, P = here(), [np.array(B3(*p)) for p in pts]  # two feet, up the right side, the point, down the left
    o = np.array(B3(*n))
    ring = [p + o * 0.04 for p in P] + [P[0] + o * 0.04]
    g.tube(ring, 0.07, "plain", (0.95, 0.95, 0.92), 10)
    g.tube([p + o * 0.05 for p in ring], 0.03, "plain", (0.12, 0.44, 0.3), 8)
    a, b, w = P[0], P[1], np.linalg.norm(P[1] - P[0])
    prof = sorted((float(np.dot(p - a, (b - a) / w)) / w, float(p[2] - a[2])) for p in P[2:])
    high = lambda t: float(np.interp(t, *zip(*prof)))
    for i in range(1, 10):
        q = a + (b - a) * i / 10 + o * 0.03
        g.tube([q, q + [0, 0, high(i / 10)]], 0.018, "plain", (0.2, 0.5, 0.36), 6, False)
    top = max(z for _, z in prof)
    for k in range(1, 12):
        z = top * k / 12
        ts = [t for t in np.linspace(0, 1, 60) if high(t) >= z]
        g.tube([a + (b - a) * ts[0] + o * 0.03 + [0, 0, z], a + (b - a) * ts[-1] + o * 0.03 + [0, 0, z]], 0.014, "plain", (0.2, 0.5, 0.36), 6, False)


BUCKETS = {}


def bucket(mat):
    return BUCKETS.setdefault(mat, Bucket(mat))


def box(mat, x0, y0, z0, x1, y1, z1, col, skip=("bottom",), ao=None):
    s = {"top": "t", "bottom": "b", "n": "n", "s": "s", "w": "w", "e": "e"}
    d = sorted((abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)))
    here().box(x0, -z1, y0, x1, -z0, y1, mat, rgb(col), 0.02 if d[0] > 0.6 else 0.01, [s[k] for k in skip if k != "bottom" or y0 < 0.02])


def slab(mat, a, b, y0, y1, n, d, col, skip=("bottom",), d0=0.0):
    c = tuple(round(v, 3) for v in col[:3])
    if c == (0.78, 0.78, 0.75) and d == 0.34:  # an air conditioner
        return place("ac", facing(left(a, b, n), y0, n) @ S(math.dist(a, b) / 0.8, 1, 1))
    if c == (0.2, 0.21, 0.22) and d == 0.355:
        return
    xs, zs = [a[0] + n[0] * d0, a[0] + n[0] * d, b[0] + n[0] * d], [a[1] + n[1] * d0, a[1] + n[1] * d, b[1] + n[1] * d]
    box(mat, min(xs), y0, min(zs), max(xs), y1, max(zs), col, skip)
    if c == (0.25, 0.25, 0.26) and cur[1] == "Buildings":  # a shop's board: two lamps lean over it
        for t in (0.25, 0.75):
            x, z = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            q = lambda o, y: B3(x + n[0] * o, y, z + n[1] * o)
            here().tube([q(0.05, y1 + 0.02), q(0.1, y1 + 0.2), q(0.35, y1 + 0.27), q(0.55, y1 + 0.18)], 0.012, "steel", (0.2, 0.2, 0.2), 8)
            here().lathe([(0.03, 0), (0.09, -0.07), (0.085, -0.07), (0.001, -0.01)], "steel", (0.25, 0.25, 0.25), 18, T(q(0.55, y1 + 0.19)))
            here().ball(*q(0.55, y1 + 0.13), 0.03, "lamp", (1, 0.95, 0.85), 10, 6)


def left(a, b, n):
    """The end of a wall that is on the left of someone facing it."""
    return b if (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0 else a


def facing(a, y, n, sx=1.0):
    """The matrix that hangs a part (x to the viewer's right, the street at −y) at a on a wall looking along n."""
    return Matrix(((n[1] * sx, -n[0], 0, a[0]), (n[0] * sx, n[1], 0, -a[1]), (0, 0, 1, y), (0, 0, 0, 1)))


def awning(pts, col):
    """Ribbed tin or tarpaulin on two brackets; pts: wall left, wall right, street right, street left."""
    p, q, r, s = (np.array(B3(*v)) for v in pts)
    g, n = here(), 9 if hp.GAME else max(8, int(np.linalg.norm(q - p) / 0.02))
    u = np.linspace(0, 1, n + 1)
    tin = sum(pts[0]) * 7 % 1 < 0.6
    lift = 0 * u if hp.GAME else (0.012 * np.sin(u * n * math.pi / 2.0) if tin else 0.0 * u)
    rows = []
    for v in np.linspace(0, 1, 3 if hp.GAME else 7):
        sag = 0 if tin else -0.05 * math.sin(math.pi * v)
        e = (p + (s - p) * v)[None] + (q - p)[None] * u[:, None]
        e[:, 2] += lift + sag * (1 - 0.6 * np.abs(np.cos(u * math.pi * 3)))
        rows.append(e)
    P = np.array(rows)
    nz = np.cross(P[0, -1] - P[0, 0], P[-1, 0] - P[0, 0])[2]
    g.grid(P, "metal" if tin else "cloth", col, flip=nz < 0)
    g.grid(P - [0, 0, 0.008], "metal" if tin else "cloth", mul(col, 0.7), flip=nz > 0)
    if not tin:  # the scalloped edge
        e = rows[-1]
        g.grid(np.array([e, e - np.stack([0 * u, 0 * u, 0.1 + 0.05 * np.abs(np.sin(u * math.pi * 8))], 1)]), "cloth", mul(col, 0.9))
    for t in (0.03, 0.97):
        a, b = p + (q - p) * t, s + (r - s) * t
        g.tube([a - [0, 0, 0.03], b - [0, 0, 0.03]], 0.014, "steel", hp.IRON, 8)
        g.tube([a - [0, 0, 0.45], b - [0, 0, 0.03]], 0.012, "steel", hp.IRON, 8)
    g.tube([s - [0, 0, 0.03], r - [0, 0, 0.03]], 0.014, "steel", hp.IRON, 8)


def cyl(mat, x, z, r, y0, y1, col, seg=8, cap=True):
    if mat == "plain" and 0.55 < r < 0.65 and y1 - y0 > 1.2:
        return place("tank", T(B3(x, y0, z)) @ S(r / 0.62, r / 0.62, (y1 - y0) / 1.4), rgb(col))
    if mat == "plain" and abs(r - 0.34) < 1e-6:
        return place("transformer", T(B3(x, y0, z)))
    b = min(0.03, r * 0.2)
    here().lathe([(r - b, y0), (r, y0 + b), (r, y1 - b), (r - b, y1)] if cap else [(r, y0), (r, y1)], mat, rgb(col), 48 if r > 0.5 else 24, T((x, -z, 0)), cap)


def dome(mat, x, z, r, y0, col, seg=10, rings=4):
    p = [(r * 1.04, y0), (r * 1.06, y0 + r * 0.05), (r * 1.0, y0 + r * 0.09)]
    p += [(r * math.cos(a) + 1e-4, y0 + r * math.sin(a) * 1.02 + r * 0.02) for a in np.linspace(0.08, math.pi / 2, 24)]
    here().lathe(p, mat, rgb(col), 64, T((x, -z, 0)))
    for i in range(16):  # ribs
        a = i * math.pi / 8
        here().tube([(x + r * 1.004 * math.cos(b) * math.cos(a), -z + r * 1.004 * math.cos(b) * math.sin(a), y0 + r * math.sin(b) * 1.02 + r * 0.02) for b in np.linspace(0.08, 1.5, 14)], r * 0.012, mat, mul(col, 1.15), 6)
    here().lathe([(r * 0.07, 0), (r * 0.1, r * 0.05), (r * 0.03, r * 0.1), (r * 0.08, r * 0.17), (r * 0.02, r * 0.25), (0.001, r * 0.4)], "steel", (0.85, 0.68, 0.25), 20, T((x, -z, y0 + r * 1.03)))


def beam(mat, a, c, t, col):
    here().tube([B3(*a), B3(*c)], t * 0.55, "steel" if mat == "plain" else mat, rgb(col), 12)


def wire(a, b, sag, t=0.03, col=(0.07, 0.07, 0.08), n=3):
    P = [B3(*(a[k] + (b[k] - a[k]) * i / 18 - (sag * 4 * (i / 18) * (1 - i / 18) if k == 1 else 0) for k in range(3))) for i in range(19)]
    here().tube(P, t * 1.1, "rubber", rgb(col), 7)


def wheel(x, z, r, w, axis, col=(0.1, 0.1, 0.11), seg=10):
    g = hp.cycle_wheel(r) if w < 0.1 else hp.tyre(r, w)
    here().stamp(g, T((x, -z, r)) @ (RZ(math.pi / 2) if axis == "x" else Matrix()))


def leaf_tint(col):
    return tuple(v / 0.85 for v in rgb(col))


# These three draw as many random numbers as dress.py's own do, so everything after them (signs, boards) comes out as in the game.
def blob(x, y, z, r, col, R, seg=7, ringn=4, flat=0.8):
    a = [R.uniform(0, 6.28) for _ in range((ringn + 1) * seg)]
    place(f"bush-{int(a[0] * 100) % 3}", T(B3(x, y, z)) @ RZ(a[1]) @ S(r, r, r * flat), leaf_tint(col))


def tree(x, z, y0, h, R, s=1.0):
    c = leaf_tint(R.choice([(0.62, 0.85, 0.5), (0.72, 0.9, 0.5), (0.55, 0.78, 0.52)]))
    a, *_ = [R.uniform(0, 6.28) for _ in range(4 * (3 + 35) - 1)]
    place("trunk", T(B3(x, y0, z)) @ RZ(a) @ S(s, s, h), None, "Trees")
    place(f"tree-{int(a * 100) % 3}", T(B3(x, y0 + h - 0.05, z)) @ RZ(a) @ S(s * 1.05), c, "Trees")


def palm(x, z, y0, h, R):
    a, *_ = [R.uniform(0, 6.28) for _ in range(9)]
    place("palm-trunk", T(B3(x, y0, z)) @ S(1, 1, h), None, "Trees")
    place(f"palm-{int(a * 100) % 2}", T(B3(x, y0 + h, z)) @ RZ(a), leaf_tint((0.7, 0.88, 0.5)), "Trees")


WALLS = {"res": ("wall", hp.RES), "old": ("wall", hp.OLD), "shop": ("wall", hexc("#a39d8f")), "glass": ("pane", (0.17, 0.23, 0.26)), "office": ("wall", (0.86, 0.86, 0.85)), "net": ("cement", (0.9, 0.9, 0.86))}


def facade(mat, a, b, y0, y1, n, col, R, foot=1.0):
    """Whole bays, each the detailed twin of the one the game's texture shows there."""
    if hp.GAME and cur[1] == "Surroundings":  # beyond the walls: flat pictures of the bays, as in the light model
        return FLAT["facade"](mat, a, b, y0, y1, n, col, R, foot)
    L, kind = math.dist(a, b), mat[7:]
    bays = max(1, round(L / BAY))
    ub, vb = R.randrange(4), R.randrange(4)
    a = left(a, b, n) if a != left(a, b, n) else a
    far, tint = cur[1] == "Surroundings", rgb(col) if kind in ("res", "old") else (1, 1, 1)
    r = (n[1], -n[0])  # to the viewer's right, in the game's x, z

    def strip(p, q):
        if q - p > 0.02:
            m, c = WALLS[kind]
            V = [B3(a[0] + r[0] * u, y, a[1] + r[1] * u) for u, y in ((0, p), (L, p), (L, q), (0, q))]
            here().add(V, [(0, 1, 2, 3)], m, tuple(x * t for x, t in zip(c, tint)))
    if L < 1.5:
        strip(y0, y1)
        return bays
    if far and cur[0].startswith("Street") and kind != "shop":  # the far side of the street: a roof and a back
        q = [B3(a[0] + r[0] * u - n[0] * v, y1, a[1] + r[1] * u - n[1] * v) for u, v in ((0, 0), (L, 0), (L, 9), (0, 9))]
        lowq = [(x, y, 0) for x, y, z in q]
        here().add(q, [(0, 1, 2, 3)], "cement", (0.7, 0.69, 0.66)).add([q[2], q[3], lowq[3], lowq[2]], [(0, 1, 2, 3)], "wall", tuple(x * 0.9 for x in tint))
    k0, k1 = math.ceil(y0 / BAY - 0.02), math.floor(y1 / BAY + 0.02)
    strip(y0, min(k0 * BAY, y1))
    strip(max(k1 * BAY, y0), y1)
    w = L / bays
    for k in range(k0, k1):
        for j in range(bays):
            name = f"{kind}-{(vb + k) % 4 if kind != 'shop' else vb}{(ub + j) % 4}" + ("-street" if k == 0 and kind in ("res", "old") else "")
            M = facing((a[0] + r[0] * w * j, a[1] + r[1] * w * j), k * BAY, n, w / BAY)
            if far:
                CELLS.append((name, M, tint))
            else:
                place(name + ("-up" if hp.GAME and k > 1 else ""), M, tint)
    return bays


# ---------------- dress.py's props and vehicles ----------------
def on(P, u, v, y=0.0, turn=0.0):
    """Where a part with its nose along +x stands in a prop's own frame."""
    x, z = P.p(u, v)
    return T(B3(x, y, z)) @ RZ((0 if P.ax else -math.pi / 2) + turn)


def bus(P, n):
    place(f"bus-{n}", on(P, P.L / 2, P.D / 2) @ S(P.L / 8.0, P.D / 2.4, 1))


def cng(P, u0, u1, v0, v1):
    place("cng", on(P, (u0 + u1) / 2, (v0 + v1) / 2) @ S((u1 - u0) / 2.5, (v1 - v0) / 1.36, 1))


def rickshaw(P, u0, v0, v1, k, tinsel=True):
    place(f"rickshaw-{k}", on(P, u0 + 1, (v0 + v1) / 2) @ S(1, (v1 - v0) / 1.02, 1))


def sack(P, u, y, v, w, h, d, col):
    (x0, z0), (x1, z1) = P.p(u + 0.005, v + 0.005), P.p(u + w - 0.005, v + d - 0.005)
    R = random.Random(f"{MAP}{u}{y}{v}")
    here().rbox(x0, -z0, y - 0.01, x1, -z1, y + h + 0.01, 0.17, "plaster", rgb(col), 6, None, (0.02, R))
    x, z = P.p(u + w - 0.05, v + d / 2)  # the stitched mouth
    here().rbox(x - 0.05, -z - 0.13, y + h * 0.45, x + 0.05, -z + 0.13, y + h * 0.62, 0.04, "plaster", mul(rgb(col), 0.85), 4, None, (0.012, R))


def heap(P, u, v, y, w, d, h, col):
    R = random.Random(f"{u}{v}{col}")
    r = 0.062
    for k in range(4):
        m, q = int((w - k * 0.17) / (2 * r)), int((d - k * 0.17) / (2 * r))
        for i in range(m):
            for j in range(q):
                if 0 < i < m - 1 and 0 < j < q - 1 and k < 3 and 1 < i < m - 2 and 1 < j < q - 2:
                    continue
                x, z = P.p(u + w / 2 + (i - (m - 1) / 2) * 2 * r, v + d / 2 + (j - (q - 1) / 2) * 2 * r)
                here().ball(x + R.uniform(-0.006, 0.006), -z + R.uniform(-0.006, 0.006), y + r + k * 0.078, r * R.uniform(0.92, 1.05), "plain", mul(rgb(col), R.uniform(0.8, 1.08)), 12, 8, 0.95)


COUNT = {}


def name_it(kind, col):
    COUNT[kind] = COUNT.get(kind, 0) + 1
    tag(f"{kind.replace('-', ' ').capitalize()} {COUNT[kind]:02d}", col)


def prop(k, P, R, L, D):
    """The props that are modelled here outright; the others are drawn by dress.py with the primitives above."""
    name_it(k, "Props")
    P0 = random.Random(f"{MAP}{cur[0]}")
    M = on(P, L / 2, D / 2)
    white = (0.93, 0.93, 0.91)
    if k == "covered-van":
        c, tint = R.choice([(0.9, 0.9, 0.88), (0.16, 0.36, 0.58), (0.86, 0.66, 0.16)]), R.choice(ns["PAINT"])
        n = f"covered-van-{L:.0f}-{int(c[0] * 100)}-{R.randrange(4)}"
        PARTS.setdefault(n, lambda b=f"bill{n[-1]}": hp.covered_van(L, ATLAS, b, c))
        place(n, M, tint)
    elif k == "microbus":
        place("microbus", M @ S((L - 0.06) / 3.95, (D - 0.1) / 1.84, 1), R.choice([white, white, (0.72, 0.74, 0.77)]))
    elif k == "bricks":
        here().stamp(hp.brick_stack(L - 0.1, D - 0.16, 1.05, P0), M)
    elif k == "rings":
        place("rings", M)
    elif k == "barrier":
        for i in range(int(L / 2)):
            for j, v in enumerate((0.52, D - 0.52)):
                place("barrier-white" if (i + j) % 2 else "barrier-orange", on(P, i * 2 + 1, v))
    elif k == "crates":
        for i in range(2):
            for j in range(2):
                c = R.choice([(0.85, 0.2, 0.15), (0.15, 0.35, 0.7), (0.95, 0.75, 0.15)])
                c = None if (i + j) % 2 else c
                here().stamp(hp.crate(P0, c, 1.1 if i ^ j else 1.0), on(P, 0.52 + i * 0.96, 0.52 + j * 0.96))
    elif k == "police-box":
        g, blue, W2 = G(), (0.14, 0.24, 0.44), (0.9, 0.9, 0.88)
        x, y = L / 2, D / 2
        g.box(-x + 0.06, -y + 0.06, 0, x - 0.06, y - 0.06, 1.0, "carpaint", blue, 0.02)
        g.box(-x + 0.1, -y + 0.1, 1.0, x - 0.1, y - 0.1, 2.2, "pane", (0.1, 0.14, 0.17), 0.02)
        for s in (1, -1):
            for q, n in ((x, True), (y, False)):  # posts, sills, bars and a sliding hatch on every side
                o = y if n else x
                for u in np.linspace(-1, 1, 4 if q > 1.2 else 3):
                    c, e = u * (q - 0.12), s * (o - 0.08)
                    g.box(*((c - 0.05, e - 0.03, 1.0, c + 0.05, e + 0.03, 2.2) if n else (e - 0.03, c - 0.05, 1.0, e + 0.03, c + 0.05, 2.2)), "carpaint", W2)
                for z in (1.0, 1.95):
                    g.box(*((-q + 0.06, s * (o - 0.12), z, q - 0.06, s * (o - 0.03), z + (0.1 if z < 1.5 else 0.25)) if n else (s * (o - 0.12), -q + 0.06, z, s * (o - 0.03), q - 0.06, z + (0.1 if z < 1.5 else 0.25))), "carpaint", W2)
                for z in (0.3, 0.42):
                    g.box(*((-q + 0.05, s * (o - 0.055), z, q - 0.05, s * (o - 0.045), z + 0.05) if n else (s * (o - 0.055), -q + 0.05, z, s * (o - 0.045), q - 0.05, z + 0.05)), "plain", W2, 0.002)
        g.rbox(-x, -y, 2.2, x, y, 2.4, 0.04, "carpaint", blue, 3)
        g.box(-0.45, -0.1, 2.4, 0.45, 0.1, 2.43, "steel", (0.3, 0.3, 0.3))
        g.rbox(-0.42, -0.08, 2.42, -0.03, 0.08, 2.5, 0.03, "pane", (0.5, 0.05, 0.04), 4)
        g.rbox(0.03, -0.08, 2.42, 0.42, 0.08, 2.5, 0.03, "pane", (0.05, 0.1, 0.5), 4)
        here().stamp(g, M)
    elif k == "tong":
        here().stamp(hp.tong(L, D, P0), M)
    else:
        return False
    return True


def roof(i, cells, h, st, edge):
    """What Dhaka keeps on its roofs: parapet kept by dress.py; dishes, solar panels, washing, starter bars, plants, cooling units."""
    # the sides at the edge of the playing field: no player sees them, but here you can look from anywhere
    kind = {"res": "facade-res", "old": "facade-old", "market": "facade-old", "glass": "facade-glass", "office": "facade-office", "net": "facade-net"}.get(st)
    for d, e in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        line = sorted(q for q in cells if not (0 <= q[0] + d < ns["H"] and 0 <= q[1] + e < ns["W"]))
        if line and i not in ns["FENCED"]:
            (r0, c0), (r1, c1) = line[0], line[-1]
            a, b = ((c0 * 2, (r0 + (d > 0)) * 2), (c1 * 2 + 2, (r0 + (d > 0)) * 2)) if d else (((c0 + (e > 0)) * 2, r0 * 2), ((c0 + (e > 0)) * 2, r1 * 2 + 2))
            if kind:
                facade(kind, a, b, 0, h, (e, d), ns["tint"](i), random.Random(f"{MAP}back{i}{d}{e}"))
            else:
                bucket("cement").face([(a[0], 0, a[1]), (b[0], 0, b[1]), (b[0], h, b[1]), (a[0], h, a[1])], (0.9, 0.88, 0.84), (e, 0, d))
    if st in ("wall", "mosque", "net"):
        return
    R = random.Random(f"{MAP}roof{i}")
    inner = sorted(q for q in cells if all((q[0] + d, q[1] + e) in cells for d in (-1, 0, 1) for e in (-1, 0, 1)))
    R.shuffle(inner)
    at = lambda q, dx=1.0, dz=1.0: T(B3(q[1] * 2 + dx, h, q[0] * 2 + dz))
    m = max(1, round(len(inner) / 24))  # as many of each as the roof has room for
    if st in ("glass", "office"):
        for q in inner[6 : 6 + m]:
            here().tube([B3(q[1] * 2, h + 0.25, q[0] * 2), B3(q[1] * 2 + 2, h + 0.25, q[0] * 2), B3(q[1] * 2 + 2, h + 0.25, q[0] * 2 + 2)], 0.09, "steel", (0.6, 0.6, 0.58), 12)
            place("dish", at(q) @ RZ(R.uniform(2.2, 3.4)))
        for q in inner[:4]:
            place("chiller", at(q, 0, 1.8) @ RZ(0))
        for q in inner[4:6]:
            here().box(q[1] * 2 + 0.2, -q[0] * 2 - 1.8, h, q[1] * 2 + 1.8, -q[0] * 2 - 0.2, h + 1.9, "cement", (0.95, 0.94, 0.9), 0.02)
        return
    use = iter(inner)
    some = lambda n: [q for _, q in zip(range(n), use)]
    for q in some(2 * m):
        place("dish", at(q) @ RZ(R.uniform(2.2, 3.4)))
    for q in some(m):
        place("solar", at(q, 0.1, 1.8))
    for q in some(2 * m):  # washing between two poles
        x, z = q[1] * 2, q[0] * 2 + 1
        for u in (0, 1.95):
            here().tube([B3(x + u, h, z), B3(x + u, h + 1.9, z)], 0.02, "steel", (0.5, 0.5, 0.48), 8)
        hp.clothes(here(), x, x + 1.95, h + 1.8, -z, R)
    for q in edge[:: max(1, len(edge) // 5)][:5]:
        for d in range(4):  # columns left with their starter bars for the next floor
            u, v = q[1] * 2 + 0.85 + (d % 2) * 0.3, q[0] * 2 + 0.85 + (d // 2) * 0.3
            here().tube([B3(u, h, v), B3(u + R.uniform(-0.05, 0.05), h + R.uniform(0.9, 1.3), v + R.uniform(-0.05, 0.05))], 0.011, "steel", (0.42, 0.25, 0.17), 6)
        here().box(q[1] * 2 + 0.8, -q[0] * 2 - 1.2, h, q[1] * 2 + 1.2, -q[0] * 2 - 0.8, h + 0.45, "cement", (0.95, 0.94, 0.9), 0.012)
    for q in some(m):
        place("tank", at(q) @ S(1, 1, 1), R.choice([(0.12, 0.12, 0.13), (0.15, 0.3, 0.6), (0.12, 0.12, 0.13)]))
    for q in some(3 * m):
        hp.pot(here(), q[1] * 2 + 1, -q[0] * 2 - 1, h, R, 1.8)


# ---------------- run dress.py with all that in place ----------------
DRAW, FLAT = {}, {}
NEW = dict(bucket=bucket, box=box, slab=slab, cyl=cyl, dome=dome, beam=beam, wire=wire, wheel=wheel, blob=blob, tree=tree, palm=palm, facade=facade, bus=bus, cng=cng, rickshaw=rickshaw, sack=sack, heap=heap,
           vehicle=lambda name, L, D, draw: DRAW.__setitem__(name, (L, D, draw)))
src = open(os.path.join(HERE, "dress.py")).read().split("# ---------------- write the GLB")[0]
ns = {"__name__": "dress", "__file__": os.path.join(HERE, "dress.py"), "_tag": tag, "_name": name_it, "_prop": prop, "_roof": roof}
sys.argv = ["dress.py", MAP]
stmts = lambda s: ast.parse(s).body
seen = []


def prepare(node):
    """Names the object each loop draws into, and hooks the props and roofs. Every hook must be found: see the check below."""
    s = ast.unparse(node)
    hit = lambda k: seen.append(k)
    if isinstance(node, ast.For):
        it = ast.unparse(node.iter)
        if it == "by_owner.items()":
            hit("buildings")
            node.body = stmts("_tag(f'Building {i:02d} ' + blds[i]['style'], 'Buildings')") + node.body + stmts("_roof(i, cells, h, st, edge)")
        elif it == "layout['props']":
            hit("props")
            node.body[4:4] = stmts("if _prop(k, P, R, L, D): continue")
        elif it == "DECOR['bridges']":
            hit("bridges")
            node.body[0:0] = stmts("_name('footbridge', 'Overhead')")
        elif it == "DECOR['gantry']":
            node.body[0:0] = stmts("_name('road-sign', 'Overhead')")
        elif it == "anchors":
            hit("cables")
            k = next(i for i, q in enumerate(node.body) if ast.unparse(q) == "spans += 1")
            node.body[k + 1:k + 1] = stmts("_name('cables', 'Cables')")
        elif it == "buildings":
            hit("far")
            k = next(i for i, q in enumerate(node.body) if ast.unparse(q).startswith("mat = "))
            node.body[k:k] = stmts("_name('far-building', 'Surroundings')")
        elif it == "BALCONIES":
            hit("balconies")
            return []  # people and washing: done below
        elif it == "range(2, H - 2)":
            hit("flags")
            return stmts("_tag('Paper flags', 'Cables')") + [node]
    elif isinstance(node, ast.While) and ast.unparse(node.test) == "left":
        hit("solids")
        node.body[1:1] = stmts("_name(kind, 'Street solids')")
    elif isinstance(node, ast.If) and isinstance(node.test, ast.Constant):
        return [q for n in node.body for q in prepare(n)]
    elif isinstance(node, ast.If) and s.startswith("if MAP == 'mirpur':\n    x0"):
        hit("station")
        return stmts("_tag('Metro station', 'Overhead')") + [node]
    elif isinstance(node, ast.If) and re.match(r"if MAP == '\w+':\n    FACES", s):
        return stmts("_tag('Site boards and station trim', 'Overhead')") + [node]
    elif isinstance(node, ast.If) and "vehicle('train'" in s:
        return stmts("_tag('Tower crane', 'Overhead')") + [node]
    elif isinstance(node, ast.Expr) and s.startswith("street("):
        hit("street")
        return stmts("_name('street', 'Surroundings')") + [node]
    elif isinstance(node, ast.Expr) and s.startswith("bucket('cement').face([(-G"):
        hit("plain")
        return stmts("_tag('Far ground', 'Surroundings')") + [node]
    return [node]


for node in [q for n in ast.parse(src).body for q in prepare(n)]:
    exec(compile(ast.fix_missing_locations(ast.Module([node], [])), "dress.py", "exec"), ns)
    if isinstance(node, ast.FunctionDef) and node.name in NEW:
        FLAT[node.name], ns[node.name] = ns[node.name], NEW[node.name]
    if isinstance(node, ast.Assign) and ast.unparse(node.targets[0]) == "ATLAS":
        ATLAS.update(ns["ATLAS"])
missing = {"buildings", "props", "bridges", "cables", "far", "balconies", "flags", "solids", "station", "street", "plain"} - set(seen)
assert not missing, f"dress.py changed: no longer found {missing}"
rows, W, H, layout, ground = ns["rows"], ns["W"], ns["H"], ns["layout"], ns["ground"]
say("layout drawn:", len(OBJ), "objects,", len(PLACED), "placed parts,", len(CELLS), "far bays")



def same_as_game():
    """Every board, billboard and livery of the game's model hangs in the same place here, with the same picture on it."""
    import json
    import struct
    raw = open(os.path.join(ROOT, "maps-src", MAP, "06-export", f"{MAP}.raw.glb"), "rb").read()
    n = struct.unpack("<I", raw[12:16])[0]
    js, blob_ = json.loads(raw[20:20 + n]), raw[28 + n:]

    def read(i):
        a = js["accessors"][i]
        v = js["bufferViews"][a["bufferView"]]
        return np.frombuffer(blob_, np.float32, a["count"] * (3 if a["type"] == "VEC3" else 2), v["byteOffset"]).reshape(a["count"], -1)
    signs = next(m for m in js["meshes"] if m["name"] == "M_signs")["primitives"][0]["attributes"]
    cents = lambda *a: np.rint(np.column_stack(a).astype(float) * 100).astype(int)
    game = cents(read(signs["POSITION"]), read(signs["TEXCOORD_0"]))
    mine, k = set(), hp.MATS.index("signs")
    for _, g, *_ in OBJ.values():
        for V, tot, lv, mi, C, U in g.ch:
            if (mi == k).all():
                P = V[lv]
                for d in np.vstack([np.zeros(5, int), np.eye(5, dtype=int), -np.eye(5, dtype=int)]):  # a cent of rounding either way
                    mine |= {tuple(q) for q in (cents(P[:, 0], P[:, 2], -P[:, 1], U[:, 0], 1 - U[:, 1]) + d).tolist()}
    off = [q for q in game.tolist() if tuple(q) not in mine]
    say(f"signs as in the game: {len(game) - len(off)} of {len(game)} corners", off[:3])


same_as_game()
if SHOTS == "compare":  # only wanted to know
    sys.exit()

# ---------------- what dress.py leaves to the game: life on the balconies, traffic, things that fly ----------------
R = random.Random(MAP + "life")
tag("Balcony life", "Buildings")
for e0, e1, y, n in ns["BALCONIES"]:
    a, L = left(e0, e1, n), math.dist(e0, e1)
    g, M = G(), facing(left(e0, e1, n), y, n)
    if R.random() < 0.55:
        hp.clothes(g, 0.1, L - 0.1, 1.75, -0.3, R, 0.9)
        for x in (0.1, L - 0.1):
            g.tube([(x, 0, 1.75), (x, -0.32, 1.75)], 0.01, "steel", hp.IRON, 6)
    for k in range(R.choice([0, 0, 1, 2, 3])):
        hp.pot(g, R.uniform(0.2, L - 0.2), -0.6, 0, R, R.uniform(0.8, 1.2))
    if g.ch:
        here().stamp(g, M)

tag("Street details", "Ground")
free = [(r, c) for r in range(2, H - 2) for c in range(2, W - 2) if rows[r][c] in ".abTD"]
for r, c in R.sample([q for q in free if ground.get(q) == "road"], 16):
    place("manhole", T(B3(c * 2 + 1, 0.001, r * 2 + 1)) @ RZ(R.uniform(0, 6)))
edges = [(r, c, d, e) for r, c in free for d, e in ((0, 1), (1, 0), (0, -1), (-1, 0)) if rows[r + d][c + e] == "#"]
for r, c, d, e in R.sample(edges, 150):  # rubbish blown against the walls
    place(f"litter-{R.randrange(5)}", T(B3(c * 2 + 1 + e * 0.75, 0.0, r * 2 + 1 + d * 0.75)) @ RZ(0 if d else math.pi / 2))
for r, c, d, e in R.sample([q for q in edges if ground.get(q[:2]) in ("road", "path")], 26):
    place("drain", T(B3(c * 2 + 1 + e * 0.75, 0.0, r * 2 + 1 + d * 0.75)) @ RZ(0 if d else math.pi / 2) @ T((-0.45, -0.18, 0)))

# goods put out at the foot of the shops (within a hand of the wall, so nobody walks through them) and posters on the pillars
tag("Shops' goods outside", "Buildings")
for name, M, *_ in [q for q in PLACED if q[0].startswith("shop-")]:
    g, x = G(), R.uniform(0.15, 0.5)
    while x < 2.7 and R.random() < 0.72:
        k, c = R.randrange(6), R.choice(hp.GOODS)
        if k == 0:  # gas bottles
            for i in range(R.randint(1, 3)):
                g.lathe([(0.13, 0.02), (0.14, 0.06), (0.14, 0.5), (0.08, 0.6), (0.05, 0.61), (0.05, 0.68)], "carpaint", R.choice([(0.62, 0.12, 0.1), (0.15, 0.3, 0.52), (0.7, 0.68, 0.62)]), 14, T((x + i * 0.3, -0.17, 0)))
            x += 0.9
        elif k == 1:  # cartons
            for i in range(R.randint(1, 3)):
                w = R.uniform(0.3, 0.42)
                g.box(x, -0.31, i * 0.26, x + w, -0.03, i * 0.26 + 0.25, "plain", mul((0.66, 0.5, 0.33), R.uniform(0.85, 1.1)))
                g.box(x + w * 0.44, -0.313, i * 0.26, x + w * 0.56, -0.03, i * 0.26 + 0.253, "plain", (0.76, 0.68, 0.5))
            x += 0.55
        elif k == 2:  # buckets, one in another
            for i in range(R.randint(2, 5)):
                g.lathe([(0.1, i * 0.07), (0.14, i * 0.07 + 0.24), (0.15, i * 0.07 + 0.25), (0.13, i * 0.07 + 0.24), (0.09, i * 0.07 + 0.03)], "plain", R.choice(hp.GOODS), 14, T((x + 0.15, -0.17, 0)), False)
            x += 0.4
        elif k == 3:  # rice in open sacks
            for i in range(R.randint(1, 2)):
                g.rbox(x + i * 0.4, -0.33, 0, x + i * 0.4 + 0.36, -0.02, 0.42, 0.1, "plain", (0.72, 0.66, 0.52), 4)
                g.ball(x + i * 0.4 + 0.18, -0.17, 0.4, 0.13, "plain", R.choice([(0.86, 0.82, 0.72), (0.74, 0.5, 0.2), (0.62, 0.26, 0.14)]), 12, 6, 0.5)
            x += 0.85
        elif k == 4:  # a low rack of bottles
            g.box(x, -0.3, 0.16, x + 0.7, -0.04, 0.2, "clay", (0.4, 0.28, 0.18))
            for u in (x + 0.02, x + 0.64):
                g.box(u, -0.28, 0, u + 0.04, -0.06, 0.16, "clay", (0.35, 0.24, 0.16))
            for i in range(6):
                g.lathe([(0.045, 0.2), (0.045, 0.38), (0.018, 0.44), (0.018, 0.49)], "gloss" if hp.GAME else "carpaint", R.choice(hp.GOODS), 10, T((x + 0.08 + i * 0.11, -0.17, 0)))
            x += 0.85
        else:  # a stool
            for u in (0.03, 0.27):
                for v in (-0.28, -0.06):
                    g.box(x + u, v, 0, x + u + 0.03, v + 0.03, 0.4, "plain", mul(c, 0.8))
            g.box(x, -0.31, 0.4, x + 0.33, -0.01, 0.44, "plain", c)
            x += 0.5
    if g.ch:
        here().stamp(g, M @ S(1, 0.84, 1))
tag("Posters", "Buildings")
for (r, c), k in ns["solid"].items():
    if k not in ("pier", "stairs"):
        continue
    for d, e in ((0, 1), (1, 0), (0, -1), (-1, 0)):
        if (r + d, c + e) in ns["solid"] or not ns["open_at"](r + d, c + e) or R.random() < (0.3 if k == "pier" else 0.72):
            continue
        x, z = c * 2 + 1 + e, r * 2 + 1 + d
        for u in (-0.42, 0.42) if k == "pier" else (R.uniform(-0.5, 0.5),):
            if R.random() < 0.75:
                y, h = R.uniform(1.0, 1.35), R.uniform(0.8, 0.95)
                w = h * 180 / 232 / 2
                ns["decal"](f"poster{R.randrange(8)}", (x - d * (w - 0) + d * u * 1.0, z - e * w + e * u), (x + d * w + d * u, z + e * w + e * u), y, y + h, (e, d), 0.06 if k == "stairs" else 0.02, "boards")

tag("Traffic", "Traffic")
CAR = {"car0": ("car", (0.92, 0.92, 0.9)), "car1": ("jeep", (0.09, 0.1, 0.12)), "car2": ("car", (0.5, 0.06, 0.07)), "car3": ("jeep", (0.6, 0.63, 0.66))}
for i, ln in enumerate(ns["LANES"]):
    step = 230 / ln["n"]
    for k in range(ln["n"]):
        kind = ln["kinds"][k % len(ln["kinds"])]
        nm, tint = CAR[kind] if kind in CAR else ({"bus": "bus-", "ric": "rickshaw-", "tru": "truck-", "cng": "cng"}[kind[:3]] + (kind[-1] if kind[-1].isdigit() else ""), None)
        place(nm, T(B3(-35 + (k + 0.5) * step + R.uniform(-3, 3), -0.04, ln["z"])) @ RZ(0 if ln["dir"] > 0 else math.pi), tint)

for i, mv in enumerate(ns["MOVERS"]):  # the crane's arm and the cleaners' lifts
    if mv["kind"] in ("jib", "lift"):
        L, D, draw = DRAW[mv["kind"]]
        tag(f"{'Crane arm' if mv['kind'] == 'jib' else 'Window lift'} {i}", "Overhead")
        draw(ns["Local"](-L / 2, -D / 2, L / 2, D / 2, True))
        a = mv["a"]
        y = a[1] if mv["how"] == "swing" else a[1] + (mv["b"][1] - a[1]) * 0.45
        OBJ[cur[0]] = (*OBJ[cur[0]], T(B3(a[0], y, a[2])) @ RZ(mv.get("yaw", 0.6)))
if MAP == "mirpur":
    PARTS["train"] = lambda: hp.train()
    tag("Metro train", "Overhead")
    place("train", T((80, -140, 11.3)) @ RZ(math.pi / 2))
if MAP == "uttara":
    PARTS["plane"] = lambda: hp.plane()
    tag("Aeroplane", "Overhead")
    place("plane", T((134, 150, 62)) @ RZ(math.pi / 2) @ RY(0.05))

# ---------------- make the objects ----------------
for name in sorted({q[0] for q in PLACED} if SHOTS != "game" else ()):  # first, while the scene is empty: cutting the vehicles' windows is slow in a full one
    part(name)
say("parts modelled")
if SHOTS == "game":  # the game's own model of it, for computers: see tools/maps/game.py
    import game
    game.write(MAP, ROOT, OBJ, PLACED, MESH, PARTS, DRAW, ns, CAR, say)
    sys.exit()


def new(name, data, col):
    o = bpy.data.objects.new(name, data)
    COLS[col].objects.link(o)
    return o


tris, made = 0, {}
for name, (col, g, *M) in OBJ.items():
    if g.ch:
        tris += g.tris()
        o = new(name, g.mesh(name, material), col)
        if M:
            o.matrix_world = M[0]
        else:  # its origin in the middle of its foot, so it can be moved and turned by hand
            co = np.array([v[:] for v in (*o.bound_box,)])
            c = Vector((*((co.min(0) + co.max(0)) / 2)[:2], co.min(0)[2])) if col not in ("Ground",) else Vector()
            o.data.transform(T(-c))
            o.location = c
        made[name] = o
say("objects made,", f"{tris:,} triangles of their own")
bpy.context.view_layer.update()
for name, M, tint, parent, col in PLACED:
    me = part(name)
    tris += me["tris"]
    o = new(f"{name}", me, col)
    o.matrix_world = M
    if tint:
        o["tint"] = [float(v) ** 1.0 for v in tint]
    p = made.get(parent)
    if p and col == cur[1] or p and col not in ("Trees", "Traffic"):
        o.parent, o.matrix_parent_inverse = p, p.matrix_world.inverted()
say("parts placed,", len(MESH), "different ones")


def bays_as_points():
    """The surroundings' window bays: one object of points, each showing a bay from the parts (geometry nodes), so thousands cost nothing."""
    names = sorted({c[0] for c in CELLS})
    lib = bpy.data.collections.new("Bay parts")
    for i, n in enumerate(names):
        o = bpy.data.objects.new(f"{i:03d} {n}", part(n))
        lib.objects.link(o)
    me = bpy.data.meshes.new("Far window bays")
    me.vertices.add(len(CELLS))
    D = [c[1].decompose() for c in CELLS]
    me.vertices.foreach_set("co", np.array([d[0][:] for d in D], np.float32).ravel())
    for k, kind, data in (("bay", "INT", [names.index(c[0]) for c in CELLS]), ("turn", "FLOAT_VECTOR", [d[1].to_euler()[:] for d in D]), ("stretch", "FLOAT_VECTOR", [d[2][:] for d in D]), ("tint", "FLOAT_COLOR", [(*c[2], 1) for c in CELLS])):
        at = me.attributes.new(k, kind, "POINT")
        at.data.foreach_set({"INT": "value", "FLOAT_VECTOR": "vector", "FLOAT_COLOR": "color"}[kind], np.array(data, np.int32 if kind == "INT" else np.float32).ravel())
    o = new("Far window bays", me, "Surroundings")
    t = bpy.data.node_groups.new("Window bays on points", "GeometryNodeTree")
    t.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    t.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N, L = t.nodes, t.links
    i, out, ci, ip = N.new("NodeGroupInput"), N.new("NodeGroupOutput"), N.new("GeometryNodeCollectionInfo"), N.new("GeometryNodeInstanceOnPoints")
    ci.inputs["Collection"].default_value = lib
    ci.inputs["Separate Children"].default_value = True
    ci.inputs["Reset Children"].default_value = True

    def attr(n, kind):
        a = N.new("GeometryNodeInputNamedAttribute")
        a.data_type = kind
        a.inputs["Name"].default_value = n
        return a.outputs["Attribute"]
    e = N.new("FunctionNodeEulerToRotation")
    L.new(attr("turn", "FLOAT_VECTOR"), e.inputs[0])
    L.new(i.outputs[0], ip.inputs["Points"]); L.new(ci.outputs[0], ip.inputs["Instance"])
    ip.inputs["Pick Instance"].default_value = True
    L.new(attr("bay", "INT"), ip.inputs["Instance Index"]); L.new(e.outputs[0], ip.inputs["Rotation"]); L.new(attr("stretch", "FLOAT_VECTOR"), ip.inputs["Scale"])
    L.new(ip.outputs[0], out.inputs[0])
    o.modifiers.new("Bays", "NODES").node_group = t
    return sum(part(c[0])["tris"] for c in CELLS)


tris += bays_as_points()
say(f"{tris:,} triangles in the scene")

# ---------------- guides: the game's collision boxes and the names of the places ----------------
tag("Collision boxes", "Guides")
left_, tops = {(r, c): rows[r][c] for r in range(H) for c in range(W) if rows[r][c] in "#omO"}, {"#": 5.0, "o": 1.1, "m": 1.7, "O": 2.5}
g = G()
while left_:
    (r, c), k = next(iter(left_.items()))
    c1, r1 = c, r
    while left_.get((r, c1 + 1)) == k:
        c1 += 1
    while all(left_.get((r1 + 1, q)) == k for q in range(c, c1 + 1)):
        r1 += 1
    for a in range(r, r1 + 1):
        for q in range(c, c1 + 1):
            del left_[(a, q)]
    x0, x1, y0, y1, h = c * 2, c1 * 2 + 2, -(r1 * 2 + 2), -r * 2, tops[k]
    v = [(x, y, z) for z in (0, h) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    g.add(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], "plain", (0.9, 0.2, 0.2))
o = new("Collision boxes (what stops a player)", g.mesh("collision", material), "Guides")
o.display_type, o.hide_render = "WIRE", True
for name, c, r in layout["callouts"]:
    t = bpy.data.curves.new(name, "FONT")
    t.body, t.size, t.align_x = name, 2.2, "CENTER"
    o = new(f"Place: {name}", t, "Guides")
    o.location, o.hide_render = (c * 2, -r * 2, 5.2), True

# ---------------- light, sky, cameras ----------------
w = bpy.data.worlds.new("Dhaka sky")
sc.world = w
w.use_nodes = True
e, mp, tc = (w.node_tree.nodes.new(k) for k in ("ShaderNodeTexEnvironment", "ShaderNodeMapping", "ShaderNodeTexCoord"))
e.image = bpy.data.images.load(os.path.join(TEX, "sky.hdr"))
w.node_tree.links.new(tc.outputs["Generated"], mp.inputs[0]); w.node_tree.links.new(mp.outputs[0], e.inputs[0]); 
hs, wm = w.node_tree.nodes.new("ShaderNodeHueSaturation"), w.node_tree.nodes.new("ShaderNodeMix")  # Dhaka's haze: a paler, warmer sky
wm.data_type, wm.blend_type = "RGBA", "MULTIPLY"
wm.inputs[0].default_value, wm.inputs[7].default_value = 1, (1.12, 1.0, 0.86, 1)
hs.inputs["Saturation"].default_value = 0.6
w.node_tree.links.new(e.outputs[0], hs.inputs["Color"]); w.node_tree.links.new(hs.outputs[0], wm.inputs[6]); w.node_tree.links.new(wm.outputs[2], w.node_tree.nodes["Background"].inputs[0])
w.node_tree.nodes["Background"].inputs[1].default_value = 1.75
sun = bpy.data.lights.new("Sun", "SUN")
sun.energy, sun.color, sun.angle = 3.6, (1, 0.86, 0.7), 0.012
so = bpy.data.objects.new("Sun", sun)
sc.collection.objects.link(so)
so.location = (4, -10, 150)
so.rotation_euler = Vector((-76, 50, 150)).to_track_quat("Z", "Y").to_euler()


def camera(name, at, look, lens=20):
    c = bpy.data.cameras.new(name)
    c.lens, c.clip_start, c.clip_end = lens, 0.05, 900
    o = new(name, c, "Cameras")
    o.location = at
    o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    return o


camera("Overview", (30, -170, 120), (80, -62, 0), 30)
camera("From above", (80, -60, 165), (80, -59.9, 0), 32)
clear = lambda x, z: 0 <= int(z // 2) < H and 0 <= int(x // 2) < W and rows[int(z // 2)][int(x // 2)] in ".abTD"
for name, c, r in layout["callouts"]:  # a player's eyes at every named place, looking the longest way
    x, z = c * 2, r * 2
    roomy = lambda x, z: all(clear(x + math.cos(t) * 2.4, z + math.sin(t) * 2.4) for t in np.linspace(0, 6.28, 13))
    x, z = min(((q[1] * 2 + 1, q[0] * 2 + 1) for q in free), key=lambda p: math.dist(p, (x, z)) + (0 if roomy(*p) else 8))

    def reach(a):
        d = 0.0
        while d < 70 and clear(x + math.cos(a) * d, z + math.sin(a) * d):
            d += 0.5
        return d
    a = max((i * math.pi / 16 for i in range(32)), key=lambda q: min(reach(q), reach(q - 0.12) * 1.4, reach(q + 0.12) * 1.4))
    d = 0.0  # step back to see more
    while d < 6 and roomy(x - math.cos(a) * (d + 0.5), z - math.sin(a) * (d + 0.5)):
        d += 0.5
    x, z = x - math.cos(a) * d, z - math.sin(a) * d
    camera(f"Eye: {name}", (x, -z, 1.65), (x + math.cos(a) * 10, -z - math.sin(a) * 10, 2.1))
sc.camera = bpy.data.objects["Overview"]

r = sc.render
r.engine, r.resolution_x, r.resolution_y = "BLENDER_EEVEE", 1600, 900
sc.view_settings.view_transform, sc.view_settings.look = os.environ.get("VIEW", "Khronos PBR Neutral"), "None"
sc.view_settings.exposure = 0.0
sc.eevee.taa_render_samples = 24
sc.eevee.taa_samples = 4
sc.eevee.use_raytracing = True
sc.unit_settings.system = "METRIC"

# ---------------- the scene "Parts": every shared piece once, by kind ----------------
ps = bpy.data.scenes.new("Parts")
ps.world = w
ps.render.engine = "BLENDER_EEVEE"
ps.collection.objects.link(so)
y, kinds = 0.0, {}
for n in MESH:
    kinds.setdefault(n.split("-")[0], []).append(n)
for k, ns_ in sorted(kinds.items()):
    x, deep = 0.0, 0.0
    for n in sorted(ns_):
        o = bpy.data.objects.new(f"Part: {n}", MESH[n])
        co = np.array([v[:] for v in o.bound_box])
        lo, hi = co.min(0), co.max(0)
        o.location = (x - lo[0], y - lo[1], 0)
        if n.split("-")[0] in ("tank", "car", "jeep", "microbus", "covered"):
            o["tint"] = [0.6, 0.63, 0.66]
        ps.collection.objects.link(o)
        x, deep = x + hi[0] - lo[0] + 0.8, max(deep, hi[1] - lo[1])
    y += deep + 2.5

# how it opens: the map in material view, guides and the far surroundings' controls out of the way
lc = bpy.context.view_layer.layer_collection.children["Guides"]
lc.hide_viewport = True
for scr in bpy.data.screens:
    for ar in scr.areas:
        if ar.type == "VIEW_3D":
            v = ar.spaces[0]
            v.shading.type, v.clip_end, v.region_3d.view_perspective = "MATERIAL", 1000, "CAMERA"
            v.shading.use_scene_lights = v.shading.use_scene_world = True
sc["triangles"] = tris
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
say("saved", OUT, f"{os.path.getsize(OUT) / 1e6:.0f} MB")

def check():
    """Every free square is clear up to a player's height, every solid one and prop has something standing on it."""
    t = bpy.data.scenes.new("check")  # only what stands near the ground, or this takes minutes
    for o in {o for c in ("Ground", "Buildings", "Street solids", "Props", "Cables") for o in COLS[c].objects}:
        if o.matrix_world.translation.z < 2.6:
            t.collection.objects.link(o)
    with bpy.context.temp_override(scene=t, view_layer=t.view_layers[0]):
        dg = bpy.context.evaluated_depsgraph_get()
    bad, bare = [], []
    for r in range(H):
        for c in range(W):
            k, hits = rows[r][c], []
            for dx, dy in ((1, 1), (0.45, 0.45), (1.55, 1.55), (0.45, 1.55), (1.55, 0.45)):
                top = tops.get(k, 1.9) + 0.05
                ok, p, _, _, ob, _ = t.ray_cast(dg, (c * 2 + dx, -r * 2 - dy, top), (0, 0, -1), distance=top + 0.5)
                hits.append((p.z if ok else -1, ob.name if ok else "-"))
            if k in ".abTD":
                bad += [(r, c, round(z, 2), n) for z, n in hits if z > 0.06]
            elif k in "omO" and max(hits)[0] < 0.3:
                bare.append((r, c, k))
    say(f"check: {len(bad)} things in the way {bad[:6]}, {len(bare)} props missing {bare[:6]}")
    bpy.data.scenes.remove(t)


check()
if SHOTS:
    os.makedirs(SHOTS, exist_ok=True)
    want = os.environ.get("CAMS")
    r.resolution_percentage = int(os.environ.get("PCT", 60))
    for o in [o for o in COLS["Cameras"].objects if not want or any(q in o.name for q in want.split(","))]:
        sc.camera = o
        r.filepath = os.path.join(SHOTS, f"{MAP}-{o.name.replace('Eye: ', '').replace(' ', '-').lower()}.png")
        bpy.ops.render.render(write_still=True, scene=sc.name)
        say("picture", o.name)
