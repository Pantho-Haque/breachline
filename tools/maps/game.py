# The game's detailed model of a map, for computers: maps-src/<id>/06-export/<id>-hd.raw.glb. Called by blend.py (… -- <id> game), which has
# by then placed the same parts as in the Blender file, drawn with fewer sides (hp.GAME).
#   M_<surface>__<n>        what stands once, by surface and 40 m square (so the view can leave out what is behind you)
#   P_<part>__<surface>     a part that stands many times; the scene's extras say where: inst = {part: [[x, y, z, 9 × rotation, r, g, b], …]}
#   V_<vehicle>_<surface>   what moves (client/traffic.ts), around 0, 0 with its nose along +x
# Axes as in the game: y up. Surfaces: apps/web/client/world.ts.
import json
import math
import os
import struct
import subprocess

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import hp

SURFACE = {"steel": "plain", "rubber": "plain", "clay": "plain", "bark": "plain", "glass": None, "pane": "gloss", "carpaint": "gloss"}
LINEAR = {"plain", "gloss", "cloth", "fabric", "paint", "lamp", "foliage", "wall", "net"}  # colours are what the eye sees; elsewhere they tint a texture
# triangles a part may have: bigger ones are thinned out
MOST = {"bus": 20000, "cng": 8000, "microbus": 14000, "covered-van": 18000, "train": 7000, "car": 4200, "jeep": 4200, "truck": 16000, "rickshaw": 4200, "chiller": 400,
        "shop": 5600, "res": 1100, "old": 700, "net": 1500, "ac": 260, "tank": 240, "transformer": 400, "manhole": 500, "rings": 700}
SMALL = {"res": 0.05, "old": 0.05, "shop": 0.045, "net": 0.06, "ac": 0.05, "tank": 0.06, "bus": 0.06, "cng": 0.05, "rickshaw": 0.04}  # loose bits shorter than this are left out
ATLASES = ("signs", "banners", "boards")
kind = lambda n: next((k for k in sorted(MOST, key=len, reverse=True) if n.startswith(k)), None)


def loose(nv, lv, tot):
    """The connected piece each vertex belongs to (its lowest vertex)."""
    st = np.repeat(np.cumsum(tot) - tot, tot)
    a, b, lab = lv, lv[st], np.arange(nv)
    while True:
        m = np.minimum(lab[a], lab[b])
        new = lab.copy()
        np.minimum.at(new, a, m); np.minimum.at(new, b, m)
        new = new[new]
        if (new == lab).all():
            return lab
        lab = new


def prune(g, small, thin=0.0):
    c = g.one()
    V, tot, lv, mi, C, U = c
    lab = loose(len(V), lv, tot)
    lo, hi = np.full((len(V), 3), np.inf), np.full((len(V), 3), -np.inf)
    np.minimum.at(lo, lab, V); np.maximum.at(hi, lab, V)
    e = np.sort(hi - lo, 1)
    bad = (e[:, 2] < small) | (e[:, 1] < thin)
    keep = ~bad[lab[lv[np.cumsum(tot) - tot]]]
    k = np.repeat(keep, tot)
    g.ch = [(V, tot[keep], lv[k], mi[keep], C[k], U[k])]
    return g


def split(g):
    """{surface: G}: materials as the game knows them."""
    out = {}
    V, tot, lv, mi, C, U = g.one()
    textured = ~np.isnan(U[np.cumsum(tot) - tot, 0])
    names = np.array([SURFACE.get(m, m) or "" for m in hp.MATS])[mi]
    leafy = names == "leafy"
    names = np.where(leafy, np.where(textured, "foliage", "fabric"), names)
    for s in set(names.tolist()) - {""}:
        f = names == s
        k = np.repeat(f, tot)
        used, inv = np.unique(lv[k], return_inverse=True)
        q = hp.G()
        q.ch = [(V[used], tot[f], inv, mi[f], C[k], U[k])]
        out[s] = q
    return out


def arrays(g, surface, name="tmp", most=None, ao=None, angle=38, floor=None):
    """(position, normal, colour, uv, index) in the game's axes. ao: a tree to look for what shades it; floor: darker towards this height."""
    V, tot, lv, mi, C, U = g.one()
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(len(lv)); me.loops.foreach_set("vertex_index", lv.astype(np.int32))
    me.polygons.add(len(tot)); me.polygons.foreach_set("loop_start", (np.cumsum(tot) - tot).astype(np.int32))
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.nan_to_num(U).astype(np.float32).ravel())
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    C = np.clip(C, 0, 1)
    ca.data.foreach_set("color", np.c_[C ** 2.2 if surface in LINEAR else C, np.ones(len(C))].astype(np.float32).ravel())
    me.update(calc_edges=True)
    me.validate()
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    if most and n > most:
        o = bpy.data.objects.new("tmp", me)
        bpy.context.scene.collection.objects.link(o)
        w = o.modifiers.new("w", "WELD"); w.merge_threshold = 0.0004
        f = o.modifiers.new("f", "DECIMATE"); f.decimate_type, f.angle_limit, f.delimit = "DISSOLVE", math.radians(4), {"MATERIAL", "UV"}  # flat things first
        flat = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        n = sum(len(p.vertices) - 2 for p in flat.polygons)
        o.to_mesh_clear()
        d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, most / n); d.use_collapse_triangulate = True
        me2 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
        me = me2
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(angle))
    nl, nt = len(me.loops), len(me.loop_triangles)
    get = lambda col, k, w, n=nl, t=np.float32: (lambda a: (col.foreach_get(k, a), a.reshape(-1, w))[1])(np.empty(n * w, t))
    co = get(me.vertices, "co", 3, len(me.vertices))[get(me.loops, "vertex_index", 1, t=np.int32)[:, 0]]
    N = get(me.corner_normals, "vector", 3)
    col = get(me.color_attributes["Col"].data, "color", 4)[:, :3]
    uv = get(me.uv_layers[0].data, "uv", 2)
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    ix = get(me.loop_triangles, "loops", 3, nt, np.int32)
    bpy.data.meshes.remove(me)
    if surface == "foliage":  # lit as one round mass, not as the cards it is made of
        c = co.mean(0)
        N = (co - c) / (np.abs(co - c).max(0) + 1e-6) + [0, 0, 0.35]
        N /= np.linalg.norm(N, axis=1)[:, None]
    key = np.rint(np.c_[co * 2000, N * 60, col * 400, uv * 2000]).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    co, N, col, uv, ix = co[first], N[first], col[first], uv[first], inv.reshape(-1)[ix]
    if ao is not None and surface not in ("foliage", "lamp", "paint", "net", "gloss"):
        k = shade(ao, co, N)
        col = col * (0.45 + 0.55 * k if surface not in LINEAR or surface == "wall" else k)[:, None]
    if floor is not None:
        h = np.clip((co[:, 2] - floor) / 0.7, 0, 1)
        col = col * (0.62 + 0.38 * h * (2 - h))[:, None]
    flip = lambda a: np.c_[a[:, 0], a[:, 2], -a[:, 1]]  # Blender's axes → the game's
    return flip(co), flip(N), col, np.c_[uv[:, 0], 1 - uv[:, 1]] if surface in ATLASES else uv, ix


_r = np.random.default_rng(5)
RAYS = _r.normal(size=(18, 3)); RAYS /= np.linalg.norm(RAYS, axis=1)[:, None]


def shade(tree, P, N, far=0.9):
    """How open each point is: short rays over its face, nearer hits darker."""
    out = np.empty(len(P))
    D = N[:, None] * 1.02 + RAYS[None]
    D /= np.linalg.norm(D, axis=2)[..., None]
    O = P + N * 0.006
    cast = tree.ray_cast
    for i in range(len(P)):
        o, s = Vector(O[i]), 0.0
        for d in D[i]:
            h = cast(o, Vector(d), far)[3]
            if h is not None:
                s += 1 - h / far
        out[i] = s
    return np.clip(1 - out / len(RAYS) * 1.25, 0.2, 1) ** 1.15


def tree_of(g):
    V, tot, lv, *_ = g.one()
    st = np.cumsum(tot) - tot
    return BVHTree.FromPolygons(V.tolist(), [lv[s:s + n].tolist() for s, n in zip(st, tot)])


class Glb:
    def __init__(self):
        self.bins, self.views, self.acc, self.meshes, self.size, self.tris = [], [], [], [], 0, 0

    def add(self, a, ctype, typ, target, norm=False, mm=False):
        d = a.tobytes()
        d += b"\0" * (-len(d) % 4)
        self.views.append({"buffer": 0, "byteOffset": self.size, "byteLength": len(d), "target": target})
        self.bins.append(d); self.size += len(d)
        q = {"bufferView": len(self.views) - 1, "componentType": ctype, "count": len(a), "type": typ}
        if norm: q["normalized"] = True
        if mm: q["min"], q["max"] = a.min(0).tolist(), a.max(0).tolist()
        self.acc.append(q)
        return len(self.acc) - 1

    def mesh(self, name, P, N, C, U, ix):
        if not len(ix):
            return
        f = lambda a: a.astype(np.float32)
        at = {"POSITION": self.add(f(P), 5126, "VEC3", 34962, mm=True), "NORMAL": self.add(f(N), 5126, "VEC3", 34962),
              "COLOR_0": self.add(np.rint(np.c_[np.clip(C, 0, 1), np.ones(len(C))] * 65535).astype(np.uint16), 5123, "VEC4", 34962, norm=True),
              "TEXCOORD_0": self.add(f(U), 5126, "VEC2", 34962)}
        self.meshes.append({"name": name, "primitives": [{"attributes": at, "indices": self.add(ix.astype(np.uint32).reshape(-1), 5125, "SCALAR", 34963)}]})
        self.tris += len(ix)

    def write(self, path, extras):
        blob = b"".join(self.bins)
        js = json.dumps({"asset": {"version": "2.0", "generator": "tokkor game.py"}, "scene": 0, "scenes": [{"nodes": list(range(len(self.meshes))), "extras": extras}],
                         "nodes": [{"mesh": i, "name": m["name"]} for i, m in enumerate(self.meshes)], "meshes": self.meshes, "accessors": self.acc, "bufferViews": self.views,
                         "buffers": [{"byteLength": len(blob)}]}, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        with open(path, "wb") as fh:
            fh.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + blob)


def ground(ns, path):
    """What makes one stretch of ground differ from the next, for the whole field at once (160 × 120 m), laid over the paving by world.ts:
    red: how dark (stains, patches, the shade at the foot of things; 213 = as it is), green: how wet, blue: how dusty."""
    W, H, rows, paved = ns["W"], ns["H"], ns["rows"], ns["ground"]
    K = 2048 // W  # pixels a cell
    w, h, m = W * K, H * K, K / 2  # m: pixels a metre
    rng = np.random.default_rng(23)
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None]
    blur = lambda a, r: np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * (r * m) ** 2 * (fx ** 2 + fy ** 2)), s=(h, w))
    step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

    def noise(beta, size):  # blotches up to size metres
        f = np.sqrt(fx ** 2 + fy ** 2) * m
        a = np.where(f > 1 / size, 1 / np.maximum(f, 1e-6) ** beta, 0)
        x = np.fft.irfft2(a * np.exp(2j * np.pi * rng.random(a.shape)) * rng.rayleigh(1, a.shape), s=(h, w))
        return x / x.std()
    cells = lambda f: np.kron(np.array([[f(r, c) for c in range(W)] for r in range(H)], float), np.ones((K, K)))
    wall, road = cells(lambda r, c: rows[r][c] == "#"), cells(lambda r, c: paved.get((r, c)) == "road")
    props = cells(lambda r, c: rows[r][c] not in ns["FLOOR"] and rows[r][c] != "#")
    k = 1 + 0.045 * np.clip(noise(1.7, 14), -2, 2) + 0.03 * np.clip(noise(1.2, 3), -2, 2)
    yy, xx = np.mgrid[0:h, 0:w] / m
    # stretches dug up and filled again: darker, with a sealed seam round them
    yard = cells(lambda r, c: paved.get((r, c)) == "tile" and rows[r][c] != "#")
    stood = np.maximum(road, yard)
    spots = [(r, c) for r in range(2, H - 2) for c in range(2, W - 2) if paved.get((r, c)) == "road" and rows[r][c] != "#"]
    for i in rng.choice(len(spots), min(len(spots), 46), False):
        r, c = spots[i]
        a, b, t = rng.uniform(0.5, 2.6), rng.uniform(0.4, 1.3), rng.choice([0, math.pi / 2]) + rng.normal(0, 0.05)
        u, v = (xx - c * 2 - 1) * math.cos(t) + (yy - r * 2 - 1) * math.sin(t), -(xx - c * 2 - 1) * math.sin(t) + (yy - r * 2 - 1) * math.cos(t)
        d = np.maximum(np.abs(u) - a, np.abs(v) - b) + 0.03 * np.sin(u * 9 + i) * np.cos(v * 7)
        k *= 1 - road * (rng.uniform(0.1, 0.24) * step(0.02, -0.02, d) + 0.25 * step(0.09, 0.03, np.abs(d)))
    # oil where engines stand, and the tracks of wheels
    spots += 2 * [(r, c) for (r, c), g in paved.items() if g == "tile" and rows[r][c] != "#"]
    for i in rng.choice(len(spots), min(len(spots), 260), False):
        r, c = spots[i]
        d = np.hypot((xx - c * 2 - rng.uniform(0, 2)) * rng.uniform(0.7, 1.4), yy - r * 2 - rng.uniform(0, 2)) / rng.uniform(0.2, 0.8)
        k *= 1 - stood * rng.uniform(0.15, 0.4) * np.exp(-d * d * 1.5)
    blotch, fine = noise(1.5, 6), noise(1.1, 1.5)
    near = np.clip(blur(wall, 0.9) * 2, 0, 1)
    k *= 1 - 0.2 * step(0.6, 1.9, blotch + 0.3 * fine) * (1 - 0.5 * road)
    dust = np.clip(step(0.25, 0.9, near) * (0.55 + 0.25 * fine) + 0.35 * step(0.7, 2.0, noise(1.7, 9)), 0, 1)
    wet = step(1.6, 1.78, noise(1.9, 6) + 0.3 * near) * (0.25 + 0.75 * road)
    k *= 1 - 0.5 * wet
    # the shade at the foot of walls and props
    k *= 1 - 0.3 * np.clip(blur(wall, 0.35) * 2, 0, 1) - 0.5 * np.clip(blur(props, 0.3) * 2, 0, 1) * (1 - wall)
    k *= 1 - 0.22 * np.clip(blur(props, 0.9) * 2, 0, 1)
    rgb = np.clip(np.stack([k / 1.2, wet, dust], -1), 0, 1)
    im = bpy.data.images.new("ground", w, h)
    im.colorspace_settings.name = "Non-Color"
    im.pixels.foreach_set(np.concatenate([rgb, np.ones((h, w, 1))], -1)[::-1].astype(np.float32).ravel())
    im.filepath_raw, im.file_format = path[:-5] + ".png", "PNG"
    im.save()
    subprocess.run(["cwebp", "-quiet", "-q", "86", im.filepath_raw, "-o", path], check=True)
    os.remove(im.filepath_raw)


def write(MAP, ROOT, OBJ, PLACED, MESH, PARTS, DRAW, ns, CAR, say):
    src = os.path.join(ROOT, "maps-src", MAP, "06-export")
    raw = open(os.path.join(src, f"{MAP}.raw.glb"), "rb").read()  # lanes, people and crows: the light model's, drawn just before
    extras = json.loads(raw[20:20 + struct.unpack("<I", raw[12:16])[0]])["scenes"][0]["extras"]
    out, count, done = Glb(), {}, {}

    def part(name):
        """{surface: arrays} of a part, thinned out."""
        if name not in done:
            hp.GAME = 2 if name.endswith("-up") else 1
            g, k = PARTS[name.removesuffix("-up")](), kind(name)
            up = hp.GAME == 2
            if k in SMALL:
                prune(g, 0.16 if up else SMALL[k], 0.014 if up else 0)
            n, most = g.tris(), MOST.get(k, 3000) * (0.45 if up else 1)
            ao = tree_of(g)
            done[name] = {s: arrays(q, s, name, max(60, q.tris() * most / n) if n > most and s not in (*ATLASES, "foliage") else None, ao) for s, q in split(g).items()}
            count[name] = sum(len(a[4]) for a in done[name].values())
        return done[name]

    inst = {}
    for name, M, tint, _, col in PLACED:
        if col == "Traffic" or name in ("train", "plane"):
            continue
        part(name)
        m = np.array(M)
        A = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])  # Blender → game
        R, t = A @ m[:3, :3] @ A.T, A @ m[:3, 3]
        inst.setdefault(name, []).append([round(float(v), 4) for v in (*t, *R.ravel(), *(np.clip(tint or (1, 1, 1), 0, 2) ** 2.2))])
    say("parts thinned out:", len(done), "parts,", sum(len(v) for v in inst.values()), "placed,", f"{sum(count[k] * len(v) for k, v in inst.items()):,} triangles when all are drawn")
    for k in sorted(inst, key=lambda k: -count[k] * len(inst[k]))[:24]:
        print(f"    {k:20s} {count[k]:6d} × {len(inst[k]):4d}")
    for name, by in done.items():
        for s, a in by.items():
            out.mesh(f"P_{name}__{s}", *a)

    ground(ns, os.path.join(ROOT, "apps/web/public/maps", f"{MAP}-ground.webp"))
    say("ground drawn")

    # what stands once
    whole = {}
    for name, (col, g, *M) in OBJ.items():
        if not g.ch or col == "Traffic" or name.startswith(("Crane arm", "Window lift")):
            continue
        far = col in ("Surroundings", "Ground", "Cables")
        ao = None if far else tree_of(g)
        for s, q in split(g).items():
            a = arrays(q, s, name, ao=ao, floor=0.0 if col in ("Buildings", "Street solids", "Props") else None)
            c = a[0][a[4][:, 0]] // 40 if s not in (*ATLASES, "cloth") and col != "Surroundings" else np.zeros((len(a[4]), 3))
            sq = (np.clip(c[:, 0], 0, 3) * 3 + np.clip(c[:, 2], 0, 2)).astype(int)
            for k in np.unique(sq):
                ix = a[4][sq == k]
                used, inv = np.unique(ix, return_inverse=True)
                whole.setdefault((s, "far" if col == "Surroundings" else int(k)), []).append((*(v[used] for v in a[:4]), inv.reshape(-1, 3)))

    def join(parts):
        off = np.cumsum([0] + [len(p[0]) for p in parts])
        return *(np.concatenate([p[i] for p in parts]) for i in range(4)), np.concatenate([p[4] + o for p, o in zip(parts, off)])
    own = 0
    for name, v in sorted(OBJ.items(), key=lambda q: -q[1][1].tris())[:14]:
        print(f"    {name:28s} {v[1].tris():7d}", {s: q.tris() for s, q in split(v[1]).items() if q.tris() > 800})
    for (s, k), parts in sorted(whole.items(), key=str):
        a = join(parts)
        own += len(a[4])
        out.mesh(f"M_{s}__{k}", *a)
    say(f"what stands once: {own:,} triangles,", {s: sum(len(p[4]) for (q, _), v in whole.items() if q == s for p in v) for s in sorted({q for q, _ in whole})})

    # what moves
    names = {k for ln in ns["LANES"] for k in ln["kinds"]}
    for kind_, start in (("jib", "Crane arm"), ("lift", "Window lift")):  # drawn by dress.py itself, the same for both models
        g = next((v[1] for k, v in OBJ.items() if k.startswith(start)), None)
        for s, q in split(g).items() if g else ():
            out.mesh(f"V_{kind_}_{s}", *arrays(q, s, kind_, ao=None))
    for v in sorted(names) + [m for m in ("train", "plane") if m in PARTS]:
        p, tint = CAR[v] if v in CAR else ({"bus": "bus-", "ric": "rickshaw-", "tru": "truck-", "cng": "cng", "tra": "train", "pla": "plane"}[v[:3]] + (v[-1] if v[-1].isdigit() else ""), None)
        for s, a in part(p).items():
            P, N, C, U, ix = a
            out.mesh(f"V_{v}_{s}", P, N, C * (np.array(tint) ** 2.2 if tint and s == "gloss" else 1), U, ix)
    extras["inst"] = inst
    path = os.path.join(src, f"{MAP}-hd.raw.glb")
    out.write(path, extras)
    say(f"HD {MAP}: {out.tris:,} triangles in the file, {os.path.getsize(path) // 1024} KB")
