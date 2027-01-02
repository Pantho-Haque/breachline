# High-poly geometry for the Dhaka maps' Blender files (tools/maps/blend.py): G collects faces, the functions below draw
# one part each. Runs inside Blender. Units are metres, z up. Parts are drawn once and placed many times (linked meshes).
#   facade bays  x 0..3.2 to the viewer's right, z 0..3.2 up, the street at −y, the wall's face at y = 0. The sixteen bays of
#                each kind are the sixteen drawn on the game's facade textures (tools/maps/textures.mjs), in the same places
#   vehicles     nose along +x, centred on x and y, wheels on z = 0
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

BAY = 3.2
GAME = 0  # 1: the game's own model (blend.py … game), the same parts with plain edges and fewer sides; 2: and seen from afar
few = lambda seg, r: seg if not GAME else 3 if r < 0.012 else 4 if r < 0.032 else 6 if r < 0.09 else min(seg, 8 if r < 0.2 else 14 if r < 0.7 else 24)
MATS = []  # surface names; a face keeps an index into this
UNTEXTURED = {"plain", "paint", "cloth", "wall", "glass", "pane", "steel", "rubber", "carpaint", "lamp", "leafy", "net", "bark", "clay"}


def mat_id(name):
    name = "pane" if name == "gloss" and not GAME else name
    if name not in MATS:
        MATS.append(name)
    return MATS.index(name)


def hexc(s):
    return tuple(int(s[i:i + 2], 16) / 255 for i in (1, 3, 5))


mul = lambda c, k: tuple(v * k for v in c)
T = Matrix.Translation
RX, RY, RZ = (lambda a: Matrix.Rotation(a, 4, "X")), (lambda a: Matrix.Rotation(a, 4, "Y")), (lambda a: Matrix.Rotation(a, 4, "Z"))
S = lambda x, y=None, z=None: Matrix.Diagonal((x, x if y is None else y, x if z is None else z, 1))


class G:
    """Faces in chunks: (vertices, corners per face, corner → vertex, material per face, colour per corner, uv per corner or nan)."""
    def __init__(self):
        self.ch = []

    def add(self, V, F, mat, col=(1, 1, 1), uv=None):
        """F: a list of tuples, or an (m, k) array. col: one, one per face corner in face order, or one per vertex (as an array)."""
        V = np.asarray(V, float).reshape(-1, 3)
        if isinstance(F, np.ndarray):
            tot, lv = np.full(len(F), F.shape[1]), F.reshape(-1)
        else:
            tot, lv = np.array([len(f) for f in F]), np.array([i for f in F for i in f])
        n = len(lv)
        C = np.asarray(col, float)
        C = np.broadcast_to(C, (n, 3)) if C.ndim == 1 else C[lv] if len(C) == len(V) and len(C) != n else C
        U = np.full((n, 2), np.nan) if uv is None else np.asarray(uv, float).reshape(-1, 2)
        if len(U) != n:
            U = U[lv]
        self.ch.append((V, tot, lv, np.full(len(tot), mat_id(mat)), C, U))
        return self

    def one(self):
        if len(self.ch) > 1:
            off, lv = 0, []
            for c in self.ch:
                lv.append(c[2] + off)
                off += len(c[0])
            self.ch = [tuple(np.concatenate([c[i] for c in self.ch]) if i != 2 else np.concatenate(lv) for i in range(6))]
        return self.ch[0] if self.ch else None

    def stamp(self, g, M=None, tint=None):
        c = g.one()
        if c is None:
            return self
        V = c[0]
        lv, tot, mi, C, U = c[2], c[1], c[3], c[4], c[5]
        if M is not None:
            A = np.array(M)
            V = V @ A[:3, :3].T + A[:3, 3]
            if np.linalg.det(A[:3, :3]) < 0:  # mirrored: turn the faces round
                e = np.cumsum(tot)
                k = np.repeat(e - tot, tot) + np.repeat(e, tot) - 1 - np.arange(len(lv))
                lv, C, U = lv[k], C[k], U[k]
        self.ch.append((V, tot, lv, mi, C if tint is None else C * np.asarray(tint), U))
        return self

    def faces(self):
        return sum(len(c[1]) for c in self.ch)

    def tris(self):
        return int(sum((c[1] - 2).sum() for c in self.ch))

    def mesh(self, name, material, angle=38):
        V, tot, lv, mi, C, U = self.one()
        me = bpy.data.meshes.new(name)
        st = np.cumsum(tot) - tot
        # flat normal of every face (Newell), for the metre UVs of whatever brought none
        nx = lv.copy()
        nx[:-1] = lv[1:]
        nx[st + tot - 1] = lv[st]
        a, b = V[lv], V[nx]
        N = np.add.reduceat(np.cross(a, b), st)
        U = U.copy()
        k = np.repeat(np.abs(N).argmax(1), tot)
        miss = np.isnan(U[:, 0])
        box = np.where((k == 0)[:, None], a[:, [1, 2]], np.where((k == 1)[:, None], a[:, [0, 2]], a[:, [0, 1]]))
        U[miss] = box[miss]
        me.vertices.add(len(V)); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
        me.loops.add(len(lv)); me.loops.foreach_set("vertex_index", lv.astype(np.int32))
        me.polygons.add(len(tot)); me.polygons.foreach_set("loop_start", st.astype(np.int32))
        used = sorted(set(mi.tolist()))
        for i in used:
            me.materials.append(material(MATS[i]))
        me.polygons.foreach_set("material_index", np.searchsorted(used, mi).astype(np.int32))
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", U.astype(np.float32).ravel())
        flat = np.array([MATS[i] in UNTEXTURED for i in range(len(MATS))])[np.repeat(mi, tot)]
        C = np.clip(C, 0, 1)
        C = np.where(flat[:, None], C ** 2.2, C)  # as the game reads them: untextured colours are what the eye sees
        ca = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        ca.data.foreach_set("color", np.c_[C, np.ones(len(C))].astype(np.float32).ravel())
        me.update(calc_edges=True)
        me.validate()
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(angle))
        return me

    # ---- primitives ----
    def quad(self, a, b, c, d, mat, col=(1, 1, 1), uv=None):
        return self.add([a, b, c, d], [(0, 1, 2, 3)], mat, col, uv)

    def box(self, x0, y0, z0, x1, y1, z1, mat, col=(1, 1, 1), bev=None, skip=()):
        """A box with chamfered edges. skip: big faces left out, of w e (−x +x), s n (−y +y), b t (−z +z)."""
        x0, x1, y0, y1, z0, z1 = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1), min(z0, z1), max(z0, z1)
        d = min(x1 - x0, y1 - y0, z1 - z0)
        b = min(0.012 if bev is None else bev, d * 0.3)
        V = [(sx, sy, sz) for sx in (0, 1) for sy in (0, 1) for sz in (0, 1)]
        if GAME:
            F = dict(w=(0, 1, 3, 2), e=(4, 6, 7, 5), s=(0, 4, 5, 1), n=(2, 3, 7, 6), b=(0, 2, 6, 4), t=(1, 5, 7, 3))
            return self.add([((x0, x1)[i], (y0, y1)[j], (z0, z1)[k]) for i, j, k in V], [f for k, f in F.items() if k not in skip], mat, col)
        lo, hi = np.array([x0, y0, z0]), np.array([x1, y1, z1])
        P = []
        for v in V:  # three points a corner: each touches the face of axis k
            c, s = np.where(v, hi, lo), np.where(v, -b, b)
            for k in range(3):
                q = c + s
                q[k] = c[k]
                P.append(q)
        I = lambda sx, sy, sz, k: (sx * 4 + sy * 2 + sz) * 3 + k
        F = []
        for name, k, s in (("w", 0, 0), ("e", 0, 1), ("s", 1, 0), ("n", 1, 1), ("b", 2, 0), ("t", 2, 1)):
            if name in skip:
                continue
            o = [(0, 0), (1, 0), (1, 1), (0, 1)]
            c = []
            for i, j in o:
                v = [0, 0, 0]
                v[k], v[(k + 1) % 3], v[(k + 2) % 3] = s, i, j
                c.append(I(*v, k))
            F.append(tuple(c if s else c[::-1]))
        for k in range(3):  # the twelve edges, along axis k
            i, j = (k + 1) % 3, (k + 2) % 3
            for si in (0, 1):
                for sj in (0, 1):
                    v0, v1 = [0, 0, 0], [0, 0, 0]
                    v0[i] = v1[i] = si
                    v0[j] = v1[j] = sj
                    v1[k] = 1
                    q = (I(*v0, i), I(*v0, j), I(*v1, j), I(*v1, i))
                    F.append(q if si != sj else q[::-1])
        for sx, sy, sz in V:
            q = tuple(I(sx, sy, sz, k) for k in range(3))
            F.append(q if (sx + sy + sz) % 2 else q[::-1])
        return self.add(P, F, mat, col)

    def rbox(self, x0, y0, z0, x1, y1, z1, r, mat, col=(1, 1, 1), seg=4, M=None, lump=None):
        """A box rounded like soap. lump: (amount, Random) dents it."""
        c, h = np.array([x0 + x1, y0 + y1, z0 + z1]) / 2, np.abs(np.array([x1 - x0, y1 - y0, z1 - z0])) / 2
        r = min(r, *h)
        seg = min(seg, 2 if r > 0.05 else 1) if GAME else seg
        q = [math.pi / 2 * i / seg for i in range(seg + 1)]
        lon = [(a + math.pi / 2 * k, k) for k in range(4) for a in q]
        lat = [(a - math.pi / 2, -1) for a in q] + [(a, 1) for a in q]
        sg = {0: (1, 1), 1: (-1, 1), 2: (-1, -1), 3: (1, -1)}
        P = np.array([[(sg[k][0] * (h[0] - r) + r * math.cos(b) * math.cos(a), sg[k][1] * (h[1] - r) + r * math.cos(b) * math.sin(a), s * (h[2] - r) + r * math.sin(b)) for a, k in lon] for b, s in lat])
        if lump:
            amt, R = lump
            w = [(R.uniform(3, 7), R.uniform(0, 6), R.uniform(3, 7), R.uniform(0, 6)) for _ in range(3)]
            for k in range(3):
                f, p, f2, p2 = w[k]
                P[..., k] += amt * np.sin(P[..., (k + 1) % 3] * f + p) * np.sin(P[..., (k + 2) % 3] * f2 + p2)
        P = P + c
        if M is not None:
            A = np.array(M)
            P = P @ A[:3, :3].T + A[:3, 3]
        return self.grid(P, mat, col, wrap=True, caps=True)

    def grid(self, P, mat, col=(1, 1, 1), wrap=False, caps=False, uv=None, flip=False):
        """Quads over an (m, n, 3) array of points. wrap: the rows close on themselves; caps: and the first and last row are filled."""
        P = np.asarray(P, float)
        m, n = P.shape[:2]
        i, j = np.meshgrid(np.arange(m - 1), np.arange(n if wrap else n - 1), indexing="ij")
        a, b = (i * n + j).ravel(), (i * n + (j + 1) % n).ravel()
        F = np.stack([a, b, b + n, a + n], 1)
        if flip:
            F = F[:, ::-1]
        self.add(P, F, mat, col, uv)
        if caps:
            for row, rev in ((0, not flip), (m - 1, flip)):
                f = tuple(range(n))
                self.add(P[row], [f[::-1] if rev else f], mat, col if np.ndim(col) == 1 else np.asarray(col).reshape(m, n, 3)[row])
        return self

    def tube(self, pts, r, mat, col=(1, 1, 1), seg=8, caps=True):
        """A round bar along points. r: one radius, or one per point."""
        P = [Vector(p) for p in pts]
        if GAME:
            big = max(r) if np.ndim(r) else r
            if big < 0.006:
                return self
            seg, caps = few(seg, big), caps and big > 0.03
            if len(P) > 6 and np.ndim(r) == 0:  # a long soft curve needs fewer points; its corners stay
                Q = P[:1]
                for a, b in zip(P[1:-1], P[2:]):
                    if (a - Q[-1]).angle(b - a, 0) > 0.16 or (a - Q[-1]).length > 2.5:
                        Q.append(a)
                P = Q + P[-1:]
        r = [r] * len(P) if np.ndim(r) == 0 else r
        t = [(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized() for i in range(len(P))]
        u = t[0].orthogonal().normalized()
        rows = []
        for p, d, k in zip(P, t, r):
            u = (u - d * u.dot(d)).normalized()
            w = d.cross(u)
            rows.append([p + (u * math.cos(2 * math.pi * i / seg) + w * math.sin(2 * math.pi * i / seg)) * k for i in range(seg)])
        return self.grid(np.array([[tuple(q) for q in row] for row in rows]), mat, col, wrap=True, caps=caps)

    def lathe(self, prof, mat, col=(1, 1, 1), seg=24, M=None, caps=True):
        """prof: (radius, z) from the bottom up."""
        seg = few(seg, max(q[0] for q in prof))
        a = np.arange(seg) * 2 * math.pi / seg
        P = np.array([np.c_[r * np.cos(a), r * np.sin(a), np.full(seg, z)] for r, z in prof])
        if M is not None:
            A = np.array(M)
            P = P @ A[:3, :3].T + A[:3, 3]
        return self.grid(P, mat, col, wrap=True, caps=caps)

    def ring(self, R, r, mat, col=(1, 1, 1), seg=24, M=None, n=6):
        seg, n = (few(seg, R), 4 if r > 0.02 else 3) if GAME else (seg, n)
        a, b = np.arange(seg + 1) * 2 * math.pi / seg, np.arange(n) * 2 * math.pi / n
        P = np.stack([(R + r * np.cos(b)) * np.cos(a)[:, None], (R + r * np.cos(b)) * np.sin(a)[:, None], np.broadcast_to(r * np.sin(b), (seg + 1, n))], -1)
        if M is not None:
            A = np.array(M)
            P = P @ A[:3, :3].T + A[:3, 3]
        return self.grid(P, mat, col, wrap=True, flip=True)

    def ball(self, x, y, z, r, mat, col=(1, 1, 1), seg=12, rings=8, flat=1.0):
        rings = (2 if r < 0.032 else 3 if r < 0.07 else 4) if GAME else rings
        seg = min(seg, 6) if GAME and r < 0.07 else seg
        p = [(r * math.sin(math.pi * i / rings) + 1e-4, z - r * flat * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
        return self.lathe(p, mat, col, seg, T((x, y, 0)))

    def prism(self, poly, a, b, axis="y", mat="plain", col=(1, 1, 1)):
        """A flat outline pushed from a to b. axis y: poly is (x, z); axis x: (y, z); axis z: (x, y)."""
        n = len(poly)
        area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
        poly = poly if area > 0 else poly[::-1]
        a, b = min(a, b), max(a, b)
        put = {"y": lambda p, t: (p[0], t, p[1]), "x": lambda p, t: (t, p[0], p[1]), "z": lambda p, t: (p[0], p[1], t)}[axis]
        V = [put(p, a) for p in poly] + [put(p, b) for p in poly]
        F = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        return self.add(V, [f[::-1] for f in F] if axis == "y" else F, mat, col)


def wavy(g, x0, x1, z0, z1, y, mat, col, R, folds=4, deep=0.03, nx=20, nz=8):
    """A hanging cloth: folds that open downwards."""
    nx, nz = (8, 3) if GAME else (nx, nz)
    ph, u = R.uniform(0, 6), np.linspace(0, 1, nx)
    v = np.linspace(0, 1, nz)[:, None]
    X = x0 + (x1 - x0) * u + 0.012 * np.sin(v * 5 + ph)
    Y = y + deep * (1.1 - 0.5 * v) * np.sin(u * folds * 2 * math.pi + ph + v * 0.8)
    Z = z0 + (z1 - z0) * v + 0.012 * np.sin(u * 7 + ph) * (1 - v)
    P = np.stack([X + 0 * Y, Y, Z + 0 * X], -1)
    k = (0.72 + 0.28 * (0.5 - 0.5 * np.sin(u * folds * 2 * math.pi + ph)))[None, :, None] * np.ones((nz, 1, 1))
    return g.grid(P, mat, (np.array(col) * k).reshape(-1, 3))


# ---------------- boolean cuts, for vehicle bodies ----------------
def cut(body, tools, paint=None):
    """The body without the tools. paint(centre, normal, corners) → (surface, colour, uvs or None) for every face; else it keeps its own."""
    def ob(g, n):
        o = bpy.data.objects.new(n, g.mesh(n, lambda m: bpy.data.materials.get(m) or bpy.data.materials.new(m)))
        b = bmesh.new()  # caps share their rim's points: closed solids
        b.from_mesh(o.data)
        bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5)
        b.to_mesh(o.data)
        b.free()
        bpy.context.scene.collection.objects.link(o)
        return o
    allt = G()
    for t in tools:
        allt.stamp(t)
    a, b = ob(body, "cut-a"), ob(allt, "cut-b")
    m = a.modifiers.new("b", "BOOLEAN")
    m.object, m.operation, m.solver = b, "DIFFERENCE", "MANIFOLD"  # quick; every tool and body is closed
    bpy.context.view_layer.update()
    ev = a.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    if not me.polygons:
        print("cut: slow way", flush=True)
        ev.to_mesh_clear()
        m.solver, m.use_self = "EXACT", True
        bpy.context.view_layer.update()
        ev = a.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
    out = G()
    V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", V); V = V.reshape(-1, 3)
    names = [x.name if x else "plain" for x in me.materials]
    cl = me.color_attributes.get("Col")
    col = np.empty(len(me.loops) * 4, np.float32)
    cl.data.foreach_get("color", col)
    col = np.maximum(col.reshape(-1, 4)[:, :3], 0) ** (1 / 2.2)
    group = {}
    for p in me.polygons:
        li = list(p.loop_indices)
        pts = V[[me.loops[i].vertex_index for i in li]]
        mt, c, uv = (names[p.material_index], None, None) if paint is None else paint(p.center, p.normal, pts)
        group.setdefault(mt, []).append(([me.loops[i].vertex_index for i in li], col[li] if c is None else np.broadcast_to(c, (len(li), 3)), np.full((len(li), 2), np.nan) if uv is None else uv))
    for mt, fs in group.items():
        used, inv = np.unique(np.concatenate([f[0] for f in fs]), return_inverse=True)
        k, F = 0, []
        for f in fs:
            F.append(tuple(inv[k:k + len(f[0])])); k += len(f[0])
        out.add(V[used], F, mt, np.concatenate([f[1] for f in fs]), np.concatenate([f[2] for f in fs]))
    ev.to_mesh_clear()
    for o in (a, b):
        me_ = o.data
        bpy.data.objects.remove(o); bpy.data.meshes.remove(me_)
    return out


# ================ facade bays ================
CLOTH = [hexc(c) for c in ("#b3262d", "#1f5fa8", "#d9a21b", "#2d7d46", "#8a3b8f", "#e07a2e", "#f0ede4", "#26a3a3", "#d8558a")]
GOODS = [hexc(c) for c in ("#d33a2c", "#f0b323", "#2a8f4f", "#2566b0", "#f3efe2", "#e8772e", "#8e44ad", "#17a2a2", "#c2185b")]
ALU, IRON, SLAB = (0.62, 0.61, 0.58), (0.14, 0.13, 0.12), (0.68, 0.66, 0.61)
RES, OLD = hexc("#e9e6de"), hexc("#d2ad5c")


def wall(g, w, h, holes, mat, col, reveal=0.16, z0=0.0, inner=None):
    """An upright wall with rectangular holes (x, z, w, h), and the holes' sides."""
    xs = sorted({0, w, *(x for q in holes for x in (q[0], q[0] + q[2]))})
    zs = sorted({z0, z0 + h, *(z for q in holes for z in (q[1], q[1] + q[3]))})
    for x0, x1 in zip(xs, xs[1:]):
        for a, b in zip(zs, zs[1:]):
            mx, mz = (x0 + x1) / 2, (a + b) / 2
            if not any(q[0] < mx < q[0] + q[2] and q[1] < mz < q[1] + q[3] for q in holes):
                g.quad((x0, 0, a), (x1, 0, a), (x1, 0, b), (x0, 0, b), mat, col)
    for x, z, ww, hh in holes:
        c, d = inner or mul(col, 0.9), reveal
        g.quad((x, 0, z), (x + ww, 0, z), (x + ww, d, z), (x, d, z), mat, c)
        g.quad((x, d, z + hh), (x + ww, d, z + hh), (x + ww, 0, z + hh), (x, 0, z + hh), mat, c)
        g.quad((x, 0, z), (x, d, z), (x, d, z + hh), (x, 0, z + hh), mat, c)
        g.quad((x + ww, d, z), (x + ww, 0, z), (x + ww, 0, z + hh), (x + ww, d, z + hh), mat, c)


def room(g, x, z, w, h, y0, y1, col, floor=None):
    """What is behind an opening: back, sides, ceiling, floor."""
    q = lambda *p, c=col: g.quad(*p, "plain", c)
    q((x, y1, z), (x + w, y1, z), (x + w, y1, z + h), (x, y1, z + h))
    q((x, y0, z), (x, y1, z), (x, y1, z + h), (x, y0, z + h), c=mul(col, 0.8))
    q((x + w, y1, z), (x + w, y0, z), (x + w, y0, z + h), (x + w, y1, z + h), c=mul(col, 0.8))
    q((x, y1, z + h), (x + w, y1, z + h), (x + w, y0, z + h), (x, y0, z + h), c=mul(col, 0.7))
    q((x, y0, z), (x + w, y0, z), (x + w, y1, z), (x, y1, z), c=floor or mul(col, 0.6))


def grille(g, x, z, w, h, R):
    """A window grille as every Dhaka flat has: round bars, three flats, and a pattern in the middle."""
    n = round(w / 0.13)
    for i in range(1, n):
        u = x + w * i / n
        g.tube([(u, 0.035, z), (u, 0.035, z + h)], 0.0075, "steel", IRON, 6, False)
    for f in (0.02, 0.18, 0.5, 0.82, 0.98):
        g.box(x, 0.022, z + h * f - 0.011, x + w, 0.03, z + h * f + 0.011, "steel", IRON, 0.002)
    kind = R.randrange(3)
    for i in range(1, n, 2) if GAME < 2 else ():
        u = x + w * i / n
        for f in ((0.34, 0.66) if kind else (0.5,)):
            c = z + h * f
            if kind == 2:
                g.ring(0.055, 0.006, "steel", IRON, 4, T((u, 0.027, c)) @ RX(math.pi / 2), 4)
            else:
                g.ring(0.06, 0.006, "steel", IRON, 16, T((u, 0.027, c)) @ RX(math.pi / 2), 5)


def window(g, x, z, w, h, R, bars=True, curtain=0.65):
    a = R.choice([ALU, ALU, (0.42, 0.27, 0.17), (0.8, 0.8, 0.78)])
    for p in ((x, z, x + 0.05, z + h), (x + w - 0.05, z, x + w, z + h), (x + 0.05, z, x + w - 0.05, z + 0.05), (x + 0.05, z + h - 0.05, x + w - 0.05, z + h)):
        g.box(p[0], 0.07, p[1], p[2], 0.15, p[3], "steel", a, 0.006)
    n = 3 if w > 1.8 else 2
    slid = R.random() < 0.3  # one sash pushed open
    for i in range(n):
        s0 = x + 0.05 + (w - 0.1) * i / n - (0.02 if i else 0) - (0.35 if slid and i == n - 1 else 0)
        s1, y = s0 + (w - 0.1) / n + 0.02, 0.085 + 0.028 * (i % 2)
        for p in ((s0, z + 0.05, s0 + 0.04, z + h - 0.05), (s1 - 0.04, z + 0.05, s1, z + h - 0.05), (s0 + 0.04, z + 0.05, s1 - 0.04, z + 0.1), (s0 + 0.04, z + h - 0.09, s1 - 0.04, z + h - 0.05)):
            g.box(p[0], y, p[1], p[2], y + 0.025, p[3], "steel", mul(a, 0.92), 0.004)
        g.quad((s0 + 0.04, y + 0.013, z + 0.1), (s1 - 0.04, y + 0.013, z + 0.1), (s1 - 0.04, y + 0.013, z + h - 0.09), (s0 + 0.04, y + 0.013, z + h - 0.09), "glass", (0.55, 0.68, 0.72))
    room(g, x, z, w, h, 0.16, 0.6, R.choice([(0.16, 0.14, 0.12), (0.1, 0.1, 0.11), (0.2, 0.18, 0.13)]))
    if R.random() < curtain:
        c = R.choice(CLOTH)
        g.tube([(x, 0.2, z + h - 0.06), (x + w, 0.2, z + h - 0.06)], 0.01, "steel", ALU, 6)
        for s0, s1 in ([(0.0, 0.34), (0.66, 1.0)] if R.random() < 0.6 else [(0.0, 0.5)]):
            wavy(g, x + w * s0, x + w * s1, z + 0.02, z + h - 0.06, 0.24, "cloth", mul(c, 0.8), R, 4, 0.03)
    if bars:
        grille(g, x, z, w, h, R)
    g.box(x - 0.06, -0.05, z - 0.07, x + w + 0.06, 0.07, z, "wall", SLAB, 0.01)  # sill


def chajja(g, x, z, w, d=0.34):  # the concrete sunshade over a window, its top falling outwards
    g.prism([(0.0, z + 0.12), (0.0, z), (-d, z), (-d, z + 0.07)], x - 0.15, x + w + 0.15, "x", "wall", SLAB)
    g.box(x - 0.15, -d - 0.004, z - 0.015, x + w + 0.15, -d + 0.03, z + 0.02, "wall", mul(SLAB, 0.9), 0.006)


def ac_unit():
    """An outdoor unit on its brackets: x 0..0.8, back at y = 0."""
    g, c = G(), (0.8, 0.79, 0.74)
    g.rbox(0, -0.32, 0.03, 0.8, -0.04, 0.57, 0.02, "carpaint", c, 2)
    M = T((0.31, -0.322, 0.3)) @ RX(math.pi / 2)
    g.lathe([(0.215, 0), (0.215, 0.004), (0.001, 0.004)], "plain", (0.05, 0.05, 0.05), 28, M)
    for i in range(7):
        g.ring(0.03 + 0.03 * i, 0.0035, "steel", (0.24, 0.24, 0.24), 28, M @ T((0, 0, 0.022)), 5)
    for i in range(8):
        a = i * math.pi / 4
        g.tube([M @ Vector((0.03 * math.cos(a), 0.03 * math.sin(a), 0.018)), M @ Vector((0.215 * math.cos(a), 0.215 * math.sin(a), 0.018))], 0.004, "steel", (0.24, 0.24, 0.24), 5)
    for i in range(3):  # the fan behind
        a = i * 2.094
        P = [[M @ Vector((r * math.cos(a + t), r * math.sin(a + t), 0.006 + 0.008 * k)) for r in (0.03, 0.12, 0.19)] for k, t in enumerate((0, 0.45, 0.9))]
        g.grid(np.array([[tuple(p) for p in q] for q in P]), "plain", (0.16, 0.16, 0.17), flip=True)
    for i in range(12):
        g.box(0.58, -0.324, 0.12 + i * 0.034, 0.76, -0.318, 0.136 + i * 0.034, "plain", (0.35, 0.35, 0.33), 0.002)
    g.box(0.1, -0.323, 0.52, 0.28, -0.32, 0.55, "plain", (0.2, 0.3, 0.55), 0.001)
    for x in (0.1, 0.68):
        g.box(x, -0.34, 0.0, x + 0.035, 0.0, 0.03, "steel", IRON, 0.003)
        g.box(x, -0.02, -0.26, x + 0.035, 0.0, 0.0, "steel", IRON, 0.003)
        g.tube([(x + 0.017, -0.3, 0.0), (x + 0.017, -0.01, -0.24)], 0.009, "steel", IRON, 6)
    for k, r in ((0, 0.016), (0.035, 0.011)):
        g.tube([(0.8, -0.16, 0.18 + k), (0.86, -0.15, 0.17 + k), (0.88, -0.1, 0.1), (0.88 + k, -0.03, -0.05), (0.88 + k, -0.02, -0.5), (0.86 + k, 0.03, -0.55)], r, "rubber", (0.75, 0.74, 0.7) if k else (0.12, 0.12, 0.12), 7)
    return g


AC = None


def clothes(g, x0, x1, z, y, R, big=1.0):
    """Washing on a line: shirts, saris, towels."""
    g.tube([(x0 + (x1 - x0) * i / 8, y, z - 0.03 * math.sin(math.pi * i / 8)) for i in range(9)], 0.003, "plain", (0.85, 0.85, 0.8), 4)
    x = x0 + 0.08
    while x < x1 - 0.25:
        w, h, c = R.uniform(0.22, 0.5) * big, R.uniform(0.45, 0.95) * big, R.choice(CLOTH)
        w = min(w, x1 - x)
        if w > 0.32 and R.random() < 0.45:  # a shirt: body and two sleeves
            wavy(g, x + w * 0.2, x + w * 0.8, z - h * 0.75, z - 0.02, y, "cloth", c, R, 2, 0.02, 14, 8)
            for s in (-1, 1):
                a, b = x + w * (0.5 + s * 0.28), x + w * (0.5 + s * 0.52)
                g.quad((a, y - 0.01, z - 0.05), (b, y - 0.015, z - 0.28), (b - s * 0.13, y - 0.015, z - 0.33), (a, y - 0.01, z - 0.24), "cloth", mul(c, 0.85))
        else:
            wavy(g, x, x + w, z - h, z, y, "cloth", c, R, 3, 0.022, 16, 8)
            wavy(g, x, x + w, z - h * 0.5, z, y + 0.03, "cloth", mul(c, 0.8), R, 3, 0.015, 12, 4)
        for q in (x + 0.04, x + w - 0.04):
            g.box(q - 0.006, y - 0.02, z - 0.04, q + 0.006, y + 0.02, z + 0.025, "plain", R.choice(GOODS), 0.002)
        x += w + R.uniform(0.03, 0.2)


def pot(g, x, y, z, R, s=1.0):
    c = R.choice([(0.62, 0.32, 0.2), (0.5, 0.26, 0.17), (0.2, 0.3, 0.5)])
    g.lathe([(0.08 * s, 0), (0.12 * s, 0.2 * s), (0.135 * s, 0.2 * s), (0.135 * s, 0.24 * s), (0.115 * s, 0.24 * s), (0.11 * s, 0.2 * s)], "clay", c, 16, T((x, y, z)))
    leaves(g, [(x, y, z + 0.42 * s, 0.2 * s)], 60, 0.09 * s, R)


def leaves(g, balls, n, size, R, col=None, down=0.3):
    """n folded leaves on each ball (x, y, z, r): six points a leaf."""
    rng = np.random.default_rng(R.randrange(1 << 30))
    if GAME:
        return cards(g, balls, n, size, rng, np.array(col or (0.24, 0.4, 0.15)))
    for x, y, z, r in balls:
        d = rng.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1)[:, None]
        d[:, 2] = np.where(d[:, 2] < -0.3, -d[:, 2], d[:, 2])
        c = np.array([x, y, z]) + d * r * rng.uniform(0.6, 1.05, (n, 1)) * [1, 1, 0.82]
        t = np.cross(d, rng.normal(size=(n, 3))); t /= np.linalg.norm(t, axis=1)[:, None]
        t = t - [0, 0, down] + d * 0.35; t /= np.linalg.norm(t, axis=1)[:, None]
        s = np.cross(d, t); s /= np.linalg.norm(s, axis=1)[:, None]
        up = np.cross(t, s)
        L = size * rng.uniform(0.7, 1.35, (n, 1))
        w = L * 0.3
        P = np.stack([c, c + t * L * 0.45 + s * w + up * w * 0.35, c + t * L * 0.5, c + t * L * 0.45 - s * w + up * w * 0.35, c + t * L - up * L * 0.12], 1)
        b = np.arange(n)[:, None] * 5
        F = np.concatenate([b + [0, 1, 4, 2], b + [0, 2, 4, 3]])
        base = np.array(col or (0.24, 0.4, 0.15))
        k = (0.55 + 0.55 * np.clip((c[:, 2] - z) / (r + 1e-6) * 0.5 + 0.5, 0, 1)) * rng.uniform(0.75, 1.2, n)
        C = base * k[:, None] * np.stack([rng.uniform(0.85, 1.25, n), np.ones(n), rng.uniform(0.7, 1.1, n)], 1)
        g.add(P.reshape(-1, 3), F, "leafy", np.repeat(C, 5, 0))


def cards(g, balls, n, size, rng, base):
    """The same foliage as pictures of twigs (textures/leafcard, 2 × 2 of them), turned every way."""
    for x, y, z, r in balls:
        a = min(max(r * 1.25, 0.12), 0.95)
        m = int(np.clip(n * size * size * 0.9 / (a * a), 3, 46))
        d = rng.normal(size=(m, 3)); d /= np.linalg.norm(d, axis=1)[:, None]
        d[:, 2] = np.where(d[:, 2] < -0.3, -d[:, 2], d[:, 2])
        c = np.array([x, y, z]) + d * r * rng.uniform(0.35, 0.85, (m, 1)) * [1, 1, 0.82]
        q = d + rng.normal(size=(m, 3)) * 0.55; q /= np.linalg.norm(q, axis=1)[:, None]
        t = np.cross(q, rng.normal(size=(m, 3))); t /= np.linalg.norm(t, axis=1)[:, None]
        s = np.cross(q, t)
        h = a / 2 * rng.uniform(0.75, 1.15, (m, 1))
        P = np.stack([c - t * h - s * h, c + t * h - s * h, c + t * h + s * h, c - t * h + s * h], 1)
        u, v = rng.integers(0, 2, m) / 2, rng.integers(0, 2, m) / 2
        U = np.stack([np.stack([u + i, v + j], 1) for i, j in ((0, 0), (0.5, 0), (0.5, 0.5), (0, 0.5))], 1)
        k = (0.5 + 0.6 * np.clip((c[:, 2] - z) / (r + 1e-6) * 0.5 + 0.5, 0, 1)) * rng.uniform(0.8, 1.15, m)
        C = base * 2.2 * k[:, None] * np.stack([rng.uniform(0.85, 1.25, m), np.ones(m), rng.uniform(0.7, 1.1, m)], 1)
        b = np.arange(m)[:, None] * 4
        g.add(P.reshape(-1, 3), b + [0, 1, 2, 3], "leafy", np.repeat(C, 4, 0), U.reshape(-1, 2))


def band(g, z, h, out, col):
    g.box(0, -out, z, BAY, 0.02, z + h, "wall", col, 0.012, ("w", "e"))


def res_bay(f, b, ground=False):
    g, R = G(), random.Random(f"res{f}{b}")
    k = ["wbaw", "awbs", "bwsa", "wsab"][f][b]
    if k == "b":
        h = (0.3, 0.14, 2.6, 2.58)
        wall(g, BAY, BAY, [h], "wall", RES, 0.02)
        room(g, 0.3, 0.14, 2.6, 2.58, 0.02, 0.95, (0.74, 0.7, 0.6), (0.45, 0.4, 0.36))
        dc = R.choice([hexc("#5d4630"), hexc("#7a6248"), hexc("#3f5a54")])
        g.box(0.6, 0.88, 0.14, 1.47, 0.95, 2.2, "clay", dc, 0.01)  # the door, its frame, four panels, a bolt
        for x in (0.68, 1.06):
            for z, zz in ((0.28, 1.0), (1.12, 2.05)):
                g.box(x, 0.865, z, x + 0.32, 0.885, zz, "clay", mul(dc, 0.85), 0.012)
        g.tube([(1.38, 0.84, 1.1), (1.38, 0.84, 1.28)], 0.012, "steel", (0.7, 0.6, 0.3), 8)
        g.box(1.75, 0.9, 1.0, 2.65, 0.95, 2.1, "steel", ALU, 0.01)
        g.quad((1.8, 0.895, 1.05), (2.6, 0.895, 1.05), (2.6, 0.895, 2.05), (1.8, 0.895, 2.05), "pane", (0.2, 0.28, 0.32))
        g.box(2.18, 0.885, 1.05, 2.22, 0.9, 2.05, "steel", ALU, 0.004)
        clothes(g, 0.36, 2.84, 2.2, 0.2, R)
        out = 0.03 if ground else 0.1
        g.box(0.2, -out, 0.0, 3.0, 0.03, 0.15, "wall", SLAB, 0.012)
        for i in range(24):  # railing
            u = 0.25 + 2.7 * i / 23
            g.tube([(u, -out + 0.03, 0.15), (u, -out + 0.03, 1.06)], 0.009, "steel", (0.2, 0.19, 0.17), 6, False)
        for z in (0.3, 1.06):
            g.tube([(0.2, -out + 0.03, z), (3.0, -out + 0.03, z)], 0.018 if z > 1 else 0.011, "steel", (0.24, 0.22, 0.2), 8)
        for i in range(R.randrange(3)):
            pot(g, 0.55 + i * 0.4 + R.uniform(0, 0.9), 0.25, 0.14, R, 0.9)
        if R.random() < 0.5:  # a plastic chair's back and a bucket
            g.lathe([(0.11, 0), (0.15, 0.28), (0.16, 0.28), (0.155, 0.3), (0.14, 0.29)], "plain", R.choice(GOODS), 20, T((2.6, 0.5, 0.14)))
    elif k == "s":
        wall(g, BAY, BAY, [(0.5, 0.95, 2.2, 1.45)], "wall", RES)
        window(g, 0.5, 0.95, 2.2, 1.45, R, False, 0.8)
        chajja(g, 0.5, 2.5, 2.2)
    else:
        x = 0.35 if k == "a" and not ground else 0.88
        wall(g, BAY, BAY, [(x, 0.9, 1.45, 1.5)], "wall", RES)
        window(g, x, 0.9, 1.45, 1.5, R)
        chajja(g, x, 2.5, 1.45)
        if k == "a" and not ground:
            g.stamp(AC, T((2.12, 0, R.uniform(0.8, 1.4))))
    band(g, 3.02, 0.18, 0.045, mul(hexc("#c4c0b4"), 1.05))
    if b in (0, 2):  # the drainpipe and its clamps
        x = 3.14 if b == 0 else 3.18
        g.tube([(x, -0.07, 0), (x, -0.07, BAY)], 0.045, "plain", hexc("#7f7b72"), 12, False)
        for z in (0.5, 1.9):
            g.lathe([(0.055, 0), (0.055, 0.06)], "plain", hexc("#57534b"), 12, T((x, -0.07, z)))
            g.box(x - 0.08, -0.03, z + 0.01, x + 0.08, 0.0, z + 0.05, "steel", IRON, 0.004)
    return g


def old_bay(f, b, ground=False):
    g, R = G(), random.Random(f"old{f}{b}")
    if (b + f * 3) % 5 == 1:  # a painted notice
        wall(g, BAY, BAY, [], "wall", OLD)
        g.quad((0.4, -0.004, 0.4), (2.8, -0.004, 0.4), (2.8, -0.004, 2.0), (0.4, -0.004, 2.0), "wall", hexc("#efe9d6"))
        g.quad((0.4, -0.004, 2.0), (2.8, -0.004, 2.0), (2.8, -0.004, 2.3), (0.4, -0.004, 2.3), "wall", R.choice([hexc("#b3262d"), hexc("#1f5fa8"), hexc("#1d7a43")]))
        for i in range(5):
            w = R.uniform(1.1, 2)
            g.quad((0.6, -0.007, 0.65 + i * 0.25), (0.6 + w, -0.007, 0.65 + i * 0.25), (0.6 + w, -0.007, 0.73 + i * 0.25), (0.6, -0.007, 0.73 + i * 0.25), "wall", hexc("#5a5348"))
    else:
        x, w = 0.95, 1.3
        wall(g, BAY, BAY, [(x, 0.83, w, 1.5)], "wall", OLD, 0.22)
        fr = hexc("#7a6846")
        for p in ((x - 0.08, 0.75, x, 2.41), (x + w, 0.75, x + w + 0.08, 2.41), (x, 0.75, x + w, 0.83), (x, 2.33, x + w, 2.41)):
            g.box(p[0], -0.03, p[1], p[2], 0.05, p[3], "clay", fr, 0.008)
        room(g, x, 0.83, w, 1.5, 0.22, 0.7, (0.12, 0.09, 0.07))
        for i in range(1, 9):
            u = x + w * i / 9
            g.tube([(u, 0.16, 0.83), (u, 0.16, 2.33)], 0.008, "steel", (0.2, 0.15, 0.11), 6, False)
        wood = R.choice([hexc("#4e6a55"), hexc("#6b4a30"), hexc("#3f5a68")])
        for s in (0, 1):  # louvred shutters: shut, ajar or missing
            if R.random() < 0.85:
                q, a = G(), R.choice([0, 0, 0.12, 0.5, 1.9])
                L = w / 2 - 0.01
                for p in ((0, 0, 0.07, 1.5), (L - 0.07, 0, L, 1.5), (0.07, 0, L - 0.07, 0.08), (0.07, 0.71, L - 0.07, 0.79), (0.07, 1.42, L - 0.07, 1.5)):
                    q.box(p[0], 0, p[1], p[2], 0.035, p[3], "clay", wood, 0.005)
                for i in range(15):
                    for z in (0.1 + i * 0.041, 0.81 + i * 0.041):
                        q.prism([(0.004, z), (0.012, z), (0.032, z + 0.04), (0.024, z + 0.04)], 0.07, L - 0.07, "x", "clay", mul(wood, 0.9))
                M = T((x, 0.0, 0.83)) @ RZ(-a) if s == 0 else T((x + w, 0.0, 0.83)) @ RZ(a) @ T((-L, 0, 0))
                g.stamp(q, M)
        chajja(g, x, 2.45, w, 0.3)
        if R.random() < 0.5:  # bricks where the render fell off
            px, pz = R.choice([(0.15, 0.3), (2.45, 1.0), (0.1, 1.9), (2.4, 0.35)])
            for j in range(R.randint(4, 8)):
                for i in range(R.randint(1, 3)):
                    u = px + i * 0.25 + (j % 2) * 0.12
                    if u + 0.23 < BAY - 0.03:
                        g.box(u, -0.012, pz + j * 0.085, u + 0.235, 0.01, pz + j * 0.085 + 0.073, "brick", (1, 0.9, 0.82), 0.008)
    c = mul(hexc("#8f7f5c"), 1.15)
    band(g, 2.95, 0.12, 0.06, c)
    band(g, 3.07, 0.13, 0.12, c)
    return g


def goods(g, R, kind, x0=0.2, x1=3.0, zs=(0.55, 0.97, 1.39, 1.81, 2.23), y=0.5):
    """Shelves full of packets, tins, jars and bottles."""
    for s, z in enumerate(zs):
        g.box(x0 - 0.05, y, z - 0.03, x1 + 0.05, y + 0.36, z, "planks", (0.95, 0.85, 0.65), 0.006)
        x = x0
        while x < x1 - 0.08:
            t, w = R.random(), R.uniform(0.07, 0.17)
            c = R.choice([(0.95, 0.95, 0.93), (0.86, 0.92, 0.95), (0.95, 0.95, 0.93), hexc("#2a8f4f"), hexc("#d33a2c"), hexc("#2566b0")] if kind == "medicine" else GOODS)
            h = R.uniform(0.14, 0.32)
            yy = y + R.uniform(0.01, 0.06)
            if t < 0.5:
                for d in range(2):
                    g.box(x, yy + d * 0.15, z, x + w, yy + d * 0.15 + 0.1, z + h, "plain", c, 0.004)
                g.box(x + w * 0.15, yy - 0.002, z + h * 0.35, x + w * 0.85, yy + 0.002, z + h * 0.65, "plain", R.choice([(0.96, 0.95, 0.9), hexc("#f0b323"), (0.12, 0.12, 0.14)]), 0.001)
            elif t < 0.8:  # bottle
                r = min(w, 0.1) / 2
                g.lathe([(r * 0.9, 0), (r, 0.01), (r, h * 0.62), (r * 0.4, h * 0.82), (r * 0.36, h * 0.92)], "plain", c, 12, T((x + r, yy + r, z)))
                g.lathe([(r * 0.44, h * 0.9), (r * 0.44, h)], "plain", R.choice(GOODS), 10, T((x + r, yy + r, z)))
                w = 2 * r
            else:  # jar of sweets
                r = 0.065
                g.lathe([(r, 0), (r, 0.17), (r * 0.8, 0.19)], "plain", mul(c, 0.9), 14, T((x + r, yy + r, z)))
                g.lathe([(r * 0.88, 0.185), (r * 0.88, 0.22)], "plain", R.choice([hexc("#d33a2c"), hexc("#2566b0"), (0.9, 0.9, 0.86)]), 14, T((x + r, yy + r, z)))
                w = 2 * r
            x += w + R.uniform(0.004, 0.03)


def garments(g, R, rows=2):
    for r in range(rows):
        top = 2.6 - r * 1.15
        g.tube([(0.15, 0.4 + r * 0.12, top + 0.03), (3.05, 0.4 + r * 0.12, top + 0.03)], 0.012, "steel", ALU, 8)
        x = 0.2
        while x < 2.8:
            w, h = R.uniform(0.2, 0.42), R.uniform(0.7, 1.05)
            wavy(g, x, min(x + w, 3.0), top - h, top, 0.4 + r * 0.12 + R.uniform(-0.03, 0.03), "cloth", R.choice(CLOTH), R, 3, 0.03, 14, 8)
            x += w + 0.015


def shutter(g, c, open_=0.0):
    z0, h = open_ * 2.75, 2.75 * (1 - open_)
    n = int(h / 0.085)
    z = np.linspace(0, 1, n * 6 + 1)
    prof = np.abs(np.sin(z * n * math.pi)) ** 0.6
    P = np.stack([np.stack([np.full_like(z, x), 0.06 - 0.022 * prof, z0 + 0.09 + z * (h - 0.09)], -1) for x in (0.17, 3.03)], 1)
    k = (0.75 + 0.25 * prof)[:, None, None] * np.ones((1, 2, 1))
    g.grid(P, "carpaint", (np.array(c) * k).reshape(-1, 3), flip=False)
    g.box(0.16, 0.02, z0, 3.04, 0.07, z0 + 0.1, "steel", mul(c, 0.8), 0.008)
    for x in (0.14, 3.02):
        g.box(x, 0.0, 0, x + 0.05, 0.09, 2.75, "steel", (0.38, 0.38, 0.38), 0.006)
    for x in (0.95, 2.1):
        g.tube([(x, 0.02, z0 + 0.05), (x, -0.03, z0 + 0.05), (x + 0.15, -0.03, z0 + 0.05), (x + 0.15, 0.02, z0 + 0.05)], 0.008, "steel", ALU, 6)
    if not open_:
        g.rbox(1.55, -0.035, 0.0, 1.62, 0.01, 0.07, 0.012, "steel", (0.75, 0.6, 0.25), 2)
        g.ring(0.022, 0.005, "steel", ALU, 14, T((1.585, -0.012, 0.075)) @ RX(math.pi / 2), 6)


def gate(g):
    """The collapsible gate: uprights and crossed flats on rivets."""
    n = 20
    for i in range(n + 1):
        x = 0.17 + 2.86 * i / n
        g.box(x - 0.01, 0.0, 0.02, x + 0.01, 0.02, 2.72, "steel", (0.66, 0.65, 0.6), 0.002)
    for i in range(n - 1):
        x0, x1 = 0.17 + 2.86 * i / n, 0.17 + 2.86 * (i + 2) / n
        for j in range(5):
            z = 0.08 + j * 0.53
            for a, b in ((z, z + 0.5), (z + 0.5, z)):
                y = 0.022 if a < b else -0.004
                g.quad((x0, y, a - 0.011), (x1, y, b - 0.011), (x1, y, b + 0.011), (x0, y, a + 0.011), "steel", (0.6, 0.59, 0.54))
    for z in (0.0, 2.7):
        g.box(0.14, -0.015, z, 3.06, 0.06, z + 0.04, "steel", IRON, 0.004)
    g.box(1.56, -0.05, 1.0, 1.66, 0.0, 1.14, "steel", (0.75, 0.6, 0.25), 0.01)


def counter(g, c, R):
    g.box(0.2, 0.05, 0, 2.7, 0.42, 0.9, "carpaint", c, 0.015)
    g.box(0.35, 0.03, 0.2, 2.55, 0.05, 0.75, "steel", ALU, 0.006)
    g.quad((0.39, 0.026, 0.24), (2.51, 0.026, 0.24), (2.51, 0.026, 0.71), (0.39, 0.026, 0.71), "pane", (0.5, 0.6, 0.62))
    g.box(0.16, 0.0, 0.9, 2.74, 0.46, 0.95, "plain", (0.9, 0.88, 0.82), 0.01)
    for i in range(7):  # jars on the counter
        x = 0.35 + i * 0.33 + R.uniform(-0.04, 0.04)
        g.lathe([(0.07, 0), (0.075, 0.18), (0.055, 0.21)], "plain", R.choice(GOODS), 16, T((x, 0.17, 0.95)))
        g.lathe([(0.062, 0.2), (0.062, 0.235), (0.02, 0.25)], "plain", R.choice(GOODS), 16, T((x, 0.17, 0.95)))


def shop_bay(f, b):
    g, R = G(), random.Random(f"shop{f}{b}")
    i, c = f * 4 + b, hexc("#a39d8f")
    wall(g, BAY, BAY, [(0.14, 0, 2.92, 2.75)], "wall", c, 0.1)
    g.box(-0.01, -0.04, 0, 0.14, 0.02, 2.75, "wall", c, 0.01)
    g.box(3.06, -0.04, 0, 3.21, 0.02, 2.75, "wall", c, 0.01)
    band(g, 2.75, 0.45, 0.05, mul(hexc("#8d877a"), 1.05))
    shut = {0: "#3f6b52", 5: "#7c3b2c", 7: "#5b6e80", 9: "#8a8578", 14: "#2f5876"}
    dark = i in (0, 5, 9, 14)
    if not dark:
        room(g, 0.14, 0.0, 2.92, 2.75, 0.1, 0.92, (0.6, 0.5, 0.36) if i != 15 else (0.12, 0.1, 0.09), (0.4, 0.35, 0.3))
        if i != 15:
            g.box(0.5, 0.45, 2.66, 2.7, 0.5, 2.7, "lamp", (1, 0.95, 0.82), 0.008)
    if i in shut:
        shutter(g, hexc(shut[i]), 0.45 if i == 7 else 0)
    if i in (1, 3, 6, 7, 8, 13):
        goods(g, R, "medicine" if i in (3, 6) else "grocery", zs=(0.55, 0.97) if i == 7 else (0.55, 0.97, 1.39, 1.81, 2.23))
    if i in (2, 4, 10, 11, 12):
        garments(g, R)
        for r in range(2):  # folded piles below
            x = 0.25
            while x < 2.7:
                for k in range(R.randint(3, 6)):
                    g.rbox(x, 0.55, 0.05 + k * 0.06, x + 0.32, 0.85, 0.105 + k * 0.06, 0.02, "cloth", R.choice(CLOTH), 2)
                x += 0.37
    if i in (1, 3, 10, 13):
        counter(g, hexc({1: "#a8662e", 3: "#e9eef0", 10: "#6d2f3a", 13: "#2f5d7a"}[i]), R)
    if i in (2, 11):
        gate(g)
    if i == 8:  # fruit in sloping trays
        g.box(0.17, 0.02, 0, 3.03, 0.4, 0.4, "planks", (0.8, 0.62, 0.42), 0.012)
        for k in range(5):
            x, c2 = 0.2 + k * 0.565, [hexc(q) for q in ("#e8a31c", "#d8412c", "#7fae35", "#f3cf3a", "#c9542a")][k]
            for r in range(5):
                for q in range(6):
                    g.ball(x + 0.05 + q * 0.09, 0.07 + r * 0.07, 0.45 + r * 0.05, 0.047, "plain", mul(c2, R.uniform(0.8, 1.1)), 10, 6)
    if i in (6, 12):
        for x in (0.14, 1.05, 1.98, 2.99):
            g.box(x, 0.0, 0, x + 0.07, 0.07, 2.75, "steel", (0.8, 0.81, 0.82), 0.006)
        for z in (0.0, 2.45):
            g.box(0.14, 0.0, z, 3.06, 0.07, z + (0.3 if z else 0.1), "steel", (0.26, 0.28, 0.3) if z else (0.8, 0.81, 0.82), 0.006)
        for x0, x1 in ((0.21, 1.05), (1.12, 1.98), (2.05, 2.99)):
            g.quad((x0, 0.035, 0.1), (x1, 0.035, 0.1), (x1, 0.035, 2.45), (x0, 0.035, 2.45), "glass", (0.6, 0.75, 0.78))
        g.tube([(1.9, -0.0, 0.95), (1.9, -0.05, 0.98), (1.9, -0.05, 1.45), (1.9, 0.0, 1.48)], 0.012, "steel", (0.9, 0.9, 0.9), 10)
    if i == 15:  # the stairs up to the flats
        for k in range(5):
            g.box(0.7, 0.1 + k * 0.16, 0, 2.5, 0.92, 0.17 * (k + 1), "cement", (0.75, 0.74, 0.7), 0.012)
        for x in (0.7, 2.5):
            g.tube([(x, 0.12, 0.95), (x, 0.9, 1.75)], 0.02, "steel", (0.5, 0.2, 0.15), 8)
            for k in range(4):
                g.tube([(x, 0.18 + k * 0.2, 0.2 + k * 0.2), (x, 0.18 + k * 0.2, 1.02 + k * 0.2)], 0.01, "steel", (0.5, 0.2, 0.15), 6)
        for k in range(3):
            g.box(0.2 + k * 0.16, 0.86, 1.3, 0.33 + k * 0.16, 0.92, 1.5, "plain", (0.35, 0.36, 0.36), 0.008)  # the meters
    return g


def glass_bay(f, b):
    g, R = G(), random.Random(f"glass{f}{b}")
    for k in range(2):
        x = k * 1.6
        tone = R.uniform(0.75, 1.15)
        c = (0.24 * tone, 0.40 * tone, 0.47 * tone)
        for z0, z1 in ((0.77, 1.95), (1.98, 3.2)):  # no two panes hang quite straight: their skies differ
            t = [R.uniform(-0.007, 0.007) for _ in range(4)]
            g.quad((x + 0.03, t[0], z0), (x + 1.57, t[1], z0), (x + 1.57, t[2], z1), (x + 0.03, t[3], z1), "pane", c)
        if R.random() < 0.28:
            z = R.uniform(1.4, 2.3)
            for i in range(int((3.15 - z) / 0.05)):
                g.box(x + 0.07, -0.012, z + i * 0.05, x + 1.53, -0.008, z + i * 0.05 + 0.034, "pane", (0.4, 0.43, 0.43), 0.001)
        g.box(x + 0.03, -0.012, 0.0, x + 1.57, 0.02, 0.72, "pane", (0.17, 0.23, 0.26), 0.008)
        g.box(x - 0.03, -0.09, 0, x + 0.03, 0.03, BAY, "steel", (0.7, 0.74, 0.76), 0.006, ("b", "t"))
        g.box(x + 0.03, -0.05, 0.72, x + 1.57, 0.03, 0.77, "steel", (0.7, 0.74, 0.76), 0.006)
        g.box(x + 0.03, -0.03, 1.95, x + 1.57, 0.03, 1.98, "steel", (0.6, 0.65, 0.67), 0.005)
    return g


def office_bay(f, b):
    g, R = G(), random.Random(f"office{f}{b}")
    if b == 3:
        g.quad((0, 0.2, 0), (BAY, 0.2, 0), (BAY, 0.2, BAY), (0, 0.2, BAY), "plain", (0.08, 0.09, 0.1))
        for i in range(18):
            z = i * 0.17 + 0.02
            g.prism([(0.02, z), (0.035, z), (0.16, z + 0.11), (0.145, z + 0.11)], 0.16, 3.04, "x", "steel", (0.26, 0.29, 0.31))
        for x in (0, 3.04):
            g.box(x, -0.06, 0, x + 0.16, 0.2, BAY, "wall", hexc("#c9c7bb"), 0.012, ("b", "t"))
        band(g, 3.0, 0.2, 0.08, hexc("#c9c7bb"))
        return g
    g.quad((0, 0.03, 0), (BAY, 0.03, 0), (BAY, 0.03, BAY), (0, 0.03, BAY), "plain", (0.3, 0.31, 0.31)) if b == 0 else None
    for i in range(4):
        for j in range(2):
            v = R.uniform(0.82, 0.89)
            z0, z1 = i * 0.8 + 0.008, i * 0.8 + 0.792
            if b:  # panels stop at the ribbon window
                if z0 >= 0.95 and z1 <= 2.3:
                    continue
                if z0 < 0.95 < z1:
                    z1 = 0.95
                elif z0 < 2.3 < z1:
                    z0 = 2.38
            g.box(j * 1.6 + 0.008, 0.0, z0, j * 1.6 + 1.592, 0.03, z1, "wall", (v, v, v - 0.01), 0.008)
    if b:
        for z in (0.95, 2.3):
            g.quad((0, 0, z), (BAY, 0, z), (BAY, 0.2, z), (0, 0.2, z), "steel", (0.7, 0.71, 0.7))
        for i in range(4):
            x, t = i * 0.8, [R.uniform(-0.004, 0.004) for _ in range(4)]
            k = R.uniform(0.8, 1.2)
            g.quad((x, 0.16 + t[0], 0.95), (x + 0.8, 0.16 + t[1], 0.95), (x + 0.8, 0.16 + t[2], 2.3), (x, 0.16 + t[3], 2.3), "pane", (0.2 * k, 0.29 * k, 0.34 * k))
            g.box(x - 0.025, 0.08, 0.95, x + 0.025, 0.18, 2.3, "steel", (0.66, 0.7, 0.71), 0.005)
            if R.random() < 0.35:
                for s in range(13):
                    g.box(x + 0.05, 0.145, 1.62 + s * 0.052, x + 0.75, 0.15, 1.655 + s * 0.052, "plain", (0.72, 0.7, 0.64), 0.001)
        g.box(0, -0.28, 2.3, BAY, 0.05, 2.38, "steel", (0.88, 0.89, 0.87), 0.008, ("w", "e"))
        g.box(0, -0.05, 0.9, BAY, 0.05, 0.95, "steel", (0.8, 0.81, 0.79), 0.006, ("w", "e"))
    return g


def net_bay(f, b):
    g, R = G(), random.Random(f"net{f}{b}")
    g.box(0, 0.55, 0, 0.4, 0.95, BAY, "cement", (0.95, 0.94, 0.9), 0.015)
    g.box(0, 0.3, 2.9, BAY, 1.2, 3.2, "cement", (1, 1, 0.97), 0.015, ("w", "e"))
    g.quad((0, 1.2, 0), (BAY, 1.2, 0), (BAY, 1.2, 2.9), (0, 1.2, 2.9), "plain", (0.1, 0.1, 0.09))
    if R.random() < 0.5:
        h, z = R.uniform(1, 2.9), 0.0
        while z < h:
            x = 0.4
            while x < BAY - 0.05:
                w = min(0.24, BAY - x)
                g.box(x + 0.005, 0.62, z, x + w - 0.005, 0.74, z + 0.075, "brick", mul((1, 0.9, 0.82), R.uniform(0.85, 1.05)), 0.006)
                x += w
            z += 0.085
    bam = lambda a, c: g.tube([tuple(a[k] + (c[k] - a[k]) * i / 6 + (R.uniform(-0.02, 0.02) if k < 2 and 0 < i < 6 else 0) for k in range(3)) for i in range(7)], [R.uniform(0.034, 0.046) for _ in range(7)], "bark", hexc("#b0935c"), 8)
    for x in (0.1, 1.7):
        bam((x, 0.12, 0), (x, 0.12, BAY))
    for z in (0.4, 2.0):
        bam((0, 0.05, z), (BAY, 0.05, z))
        for x in (0.1, 1.7):
            g.ring(0.055, 0.012, "bark", (0.55, 0.45, 0.3), 12, T((x, 0.09, z)) @ RX(0.8), 5)
    u, v = (np.linspace(0, 1, 13), np.linspace(0, 1, 9)[:, None]) if GAME else (np.linspace(0, 1, 25), np.linspace(0, 1, 25)[:, None])
    Y = -0.05 + 0.05 * np.sin(v * math.pi * 2) ** 2 * np.cos(u * math.pi * 4) + 0.03 * np.sin(u * math.pi * 2 + f)  * np.sin(v * math.pi)
    k = 0.8 + 0.25 * np.sin(u * 14 + b * 2) * np.sin(v * 3 + f)
    g.grid(np.stack([u * BAY + 0 * v, Y, v * BAY + 0 * u], -1), "net", (np.array([0.24, 0.42, 0.32] if GAME else [0.16, 0.5, 0.3]) * (0.9 + 0.1 * k if GAME else k)[..., None]).reshape(-1, 3))
    return g


BAYS = {"res": res_bay, "old": old_bay, "shop": shop_bay, "glass": glass_bay, "office": office_bay, "net": net_bay}


# ================ plants ================
def canopy(seed, n=7000):
    """Branches and leaves of a street tree: the trunk's top is at 0, about 2.2 m round."""
    g, R, tips = G(), random.Random(seed), []

    def grow(p, d, L, r, lvl):
        q, pts = Vector(p), [tuple(p)]
        for i in range(4):
            d = (d + Vector((R.gauss(0, 0.16), R.gauss(0, 0.16), 0.1))).normalized()
            q = q + d * L / 4
            pts.append(tuple(q))
            if lvl >= 1:
                tips.append((*q, 0.34))
        g.tube(pts, [r * (1 - 0.13 * i) for i in range(5)], "bark", (0.36, 0.3, 0.24), 8 if lvl < 2 else 5, lvl == 3)
        if lvl < 3:
            for i in range(R.randint(3, 4)):
                a = R.uniform(0, 6.28)
                s = d.orthogonal().normalized()
                s = (Matrix.Rotation(a, 3, d) @ s).normalized()
                grow(pts[R.choice([3, 4, 4])], (d * R.uniform(0.5, 0.9) + s * R.uniform(0.6, 1.0)).normalized(), L * R.uniform(0.62, 0.8), r * 0.55, lvl + 1)
    for i in range(5):
        a = i * 1.256 + R.uniform(-0.3, 0.3)
        grow((0, 0, -0.05), Vector((math.cos(a) * 0.8, math.sin(a) * 0.8, R.uniform(0.5, 1.1))).normalized(), R.uniform(0.75, 1.0), 0.085, 0)
    k = max(4, n * 2 // len(tips))
    leaves(g, tips, k, 0.115, R, (0.25, 0.4, 0.14))
    return g


def trunk(seed):
    """One metre high, stretched to the tree's height."""
    g, R = G(), random.Random(seed)
    a = np.arange(16) * 2 * math.pi / 16
    P = []
    for i in range(13):
        z = i / 12
        r = 0.15 * (1.0 + 0.55 * math.exp(-z * 9)) * (1 + 0.07 * np.sin(a * 5 + z * 4) + 0.05 * np.sin(a * 3 + z * 9 + 1))
        P.append(np.c_[r * np.cos(a) + 0.05 * math.sin(z * 4), r * np.sin(a) + 0.04 * math.sin(z * 3), np.full(16, z)])
    return g.grid(np.array(P) - [0.05 * math.sin(4), 0.04 * math.sin(3), 0], "bark", (0.4, 0.33, 0.26), wrap=True)


def bush(seed, col=(0.23, 0.4, 0.14)):
    """A clipped shrub of radius 1."""
    g, R = G(), random.Random(seed)
    g.ball(0, 0, 0, 0.72, "leafy", mul(col, 0.35), 14, 9)
    leaves(g, [(0, 0, 0, 1.0)] + [(R.uniform(-0.45, 0.45), R.uniform(-0.45, 0.45), R.uniform(0, 0.4), 0.62) for _ in range(4)], 1000, 0.15, R, col, 0.1)
    return g


def palm_top(seed):
    g, R = G(), random.Random(seed)
    for i in range(16):
        a, up, L = i * 2.4, R.uniform(-0.1, 1.0), R.uniform(2.2, 2.9)
        P = []
        for k in range(15):
            t = k / 14
            P.append(Vector((math.cos(a) * L * t * (1 - 0.18 * t), math.sin(a) * L * t * (1 - 0.18 * t), up * 1.3 * t - (1.3 + up * 0.9) * t * t)))
        g.tube(P, [0.035 * (1 - 0.85 * k / 14) for k in range(15)], "bark", (0.45, 0.5, 0.25), 5)
        V, F, C = [], [], []
        for k in range(2, 58):
            t = k / 58 * 14
            j = int(t)
            p = P[j].lerp(P[min(j + 1, 14)], t - j)
            d = (P[min(j + 1, 14)] - P[j]).normalized() if j < 14 else d
            for s in (-1, 1):
                side = d.cross(Vector((0, 0, 1))).normalized() * s
                l = 0.62 * math.sin(math.pi * min(1, 0.18 + 0.8 * k / 58)) * R.uniform(0.85, 1.1)
                e = p + side * l * 0.85 + d * l * 0.45 - Vector((0, 0, l * 0.55))
                b = len(V)
                m = p.lerp(e, 0.4) + Vector((0, 0, 0.03))
                V += [tuple(p), tuple(m + d * 0.022), tuple(e), tuple(m - d * 0.022)]
                F.append((b, b + 1, b + 2, b + 3))
                C += [mul((0.26, 0.42, 0.14), R.uniform(0.75, 1.2))] * 4
        g.add(V, F, "leafy", C)
    for i in range(7):
        g.ball(0.17 * math.cos(i * 0.9), 0.17 * math.sin(i * 0.9), -0.16, 0.1, "plain", (0.4, 0.45, 0.16), 12, 8, 1.2)
    return g


def palm_trunk(seed):
    prof = []
    for i in range(60):
        z = i / 60
        r = 0.15 * (1 - 0.25 * z + 0.5 * math.exp(-z * 14))
        prof += [(r * 1.05, z), (r * 0.94, z + 0.012)]
    return G().lathe(prof, "bark", (0.5, 0.45, 0.38), 16)


# ================ street furniture and roofs ================
def tank():
    """A ribbed roof tank, 1.24 m across and 1.4 m high, as drawn by the tint."""
    p = [(0.55, 0), (0.6, 0.03)]
    for i in range(7):
        z = 0.08 + i * 0.145
        p += [(0.62, z), (0.62, z + 0.09), (0.585, z + 0.105), (0.585, z + 0.13)]
    p += [(0.6, 1.12), (0.52, 1.24), (0.27, 1.31), (0.27, 1.34)]
    g = G().lathe(p, "carpaint", (1, 1, 1), 40)
    g.lathe([(0.3, 1.32), (0.3, 1.37), (0.24, 1.4), (0.001, 1.41)], "carpaint", (0.8, 0.8, 0.8), 28)
    g.tube([(0.6, 0, 0.12), (0.75, 0, 0.12), (0.78, 0, 0.08), (0.78, 0, -0.9)], 0.025, "plain", (0.75, 0.75, 0.72), 8)
    g.ring(0.05, 0.01, "steel", (0.7, 0.15, 0.1), 14, T((0.7, 0, 0.2)), 6)
    return g


def dish():
    """A satellite dish on a pole."""
    g = G()
    M = T((0, 0, 1.0)) @ RY(0.85)
    g.lathe([(0.001, 0), (0.15, 0.012), (0.3, 0.05), (0.45, 0.115), (0.455, 0.12), (0.45, 0.125), (0.3, 0.06), (0.15, 0.022), (0.001, 0.01)], "carpaint", (0.78, 0.78, 0.76), 32, M)
    g.tube([(0, 0, 0), (0, 0, 1.0)], 0.025, "steel", (0.5, 0.5, 0.5), 10)
    for a in (0, 2.1, 4.2):
        g.tube([M @ Vector((0.44 * math.cos(a), 0.44 * math.sin(a), 0.12)), M @ Vector((0, 0, 0.5))], 0.006, "steel", (0.5, 0.5, 0.5), 5)
    g.lathe([(0.03, 0.46), (0.035, 0.56)], "plain", (0.9, 0.9, 0.86), 12, M)
    g.box(-0.18, -0.18, 0, 0.18, 0.18, 0.05, "cement", (0.9, 0.9, 0.86))
    return g


def solar():
    """A row of three panels, 3 m long."""
    g = G()
    M = RX(0.42)
    for i in range(3):
        q = G()
        q.box(i * 1.02, 0, 0, i * 1.02 + 0.99, 1.65, 0.035, "steel", (0.75, 0.76, 0.78), 0.004)
        q.box(i * 1.02 + 0.025, 0.025, 0.03, i * 1.02 + 0.965, 1.625, 0.037, "pane", (0.05, 0.08, 0.17), 0.001)
        for k in range(1, 6):
            q.box(i * 1.02 + 0.025 + k * 0.157, 0.025, 0.037, i * 1.02 + 0.028 + k * 0.157, 1.625, 0.0385, "steel", (0.7, 0.72, 0.75), 0.0004)
        for k in range(1, 10):
            q.box(i * 1.02 + 0.025, 0.025 + k * 0.16, 0.037, i * 1.02 + 0.965, 0.028 + k * 0.16, 0.0385, "steel", (0.7, 0.72, 0.75), 0.0004)
        g.stamp(q, T((0, 0, 0.35)) @ M)
    for x in (0.2, 1.5, 2.85):
        g.tube([(x, 0.05, 0), (x, 0.05, 0.37)], 0.02, "steel", ALU, 8)
        g.tube([(x, 1.45, 0), (x, 1.45, 0.98)], 0.02, "steel", ALU, 8)
        g.tube([(x, 0.05, 0.05), (x, 1.45, 0.9)], 0.014, "steel", ALU, 6)
    return g


def chiller():
    """An office tower's roof unit with two fans: 2 × 1.6 × 1.7 m."""
    g = G()
    g.rbox(0, 0, 0.15, 2, 1.6, 1.7, 0.03, "carpaint", (0.72, 0.73, 0.7), 2)
    for i in range(20):
        for y in (-0.01, 1.6):
            g.box(0.1, y, 0.3 + i * 0.062, 1.9, y + 0.01, 0.335 + i * 0.062, "steel", (0.4, 0.41, 0.41), 0.002)
    for x in (0.5, 1.5):
        M = T((x, 0.8, 1.7))
        g.lathe([(0.44, 0), (0.44, 0.16), (0.4, 0.16), (0.4, 0.01), (0.001, 0.01)], "plain", (0.2, 0.2, 0.2), 36, M)
        for k in range(8):
            g.ring(0.05 + 0.05 * k, 0.004, "steel", (0.6, 0.6, 0.6), 32, M @ T((0, 0, 0.17)), 5)
        for k in range(5):
            a = k * 1.2566
            g.grid(np.array([[tuple(M @ Vector((r * math.cos(a + t), r * math.sin(a + t), 0.05 + 0.05 * t))) for r in (0.05, 0.2, 0.38)] for t in (0, 0.4, 0.8)]), "plain", (0.1, 0.1, 0.1), flip=True)
    for x in (0.1, 1.8):
        g.box(x, 0, 0, x + 0.1, 1.6, 0.15, "steel", IRON)
    return g


def transformer():
    """A pole-top transformer with fins and bushings: 0.68 m across, 1.1 m high."""
    g, c = G(), (0.5, 0.53, 0.55)
    g.lathe([(0.24, 0), (0.25, 0.02), (0.25, 0.78), (0.27, 0.8), (0.27, 0.84), (0.18, 0.88)], "carpaint", c, 28)
    for i in range(20):
        a = i * math.pi / 10
        g.stamp(G().box(0.24, -0.006, 0.12, 0.34, 0.006, 0.7, "carpaint", mul(c, 0.95), 0.003), RZ(a))
    for a in (0, 2.1, 4.2):
        g.lathe([(0.03, 0.86), (0.045, 0.89), (0.03, 0.92), (0.045, 0.95), (0.03, 0.98), (0.045, 1.01), (0.025, 1.04), (0.012, 1.1)], "carpaint", (0.45, 0.22, 0.14), 14, T((0.12 * math.cos(a), 0.12 * math.sin(a), 0)))
    g.box(-0.1, -0.262, 0.4, 0.1, -0.25, 0.58, "plain", (0.9, 0.72, 0.14), 0.002)
    return g


def manhole():
    g = G()
    g.lathe([(0.38, 0), (0.38, 0.008), (0.345, 0.01), (0.34, 0.006), (0.335, 0.006), (0.33, 0.01), (0.001, 0.01)], "steel", (0.24, 0.23, 0.22), 40)
    for i in range(-6, 7):
        for j in range(-6, 7):
            if math.hypot(i, j) < 6.2:
                g.box(i * 0.048 - 0.015, j * 0.048 - 0.006 - 0.009 * (i % 2), 0.009, i * 0.048 + 0.015, j * 0.048 + 0.006 + 0.009 * (i % 2), 0.0135, "steel", (0.3, 0.29, 0.27), 0.002)
    return g


def drain():
    g = G()
    g.box(0, 0, 0, 0.9, 0.36, 0.006, "steel", (0.03, 0.03, 0.03), 0.001)
    for i in range(19):
        g.box(i * 0.048, 0, 0.0, i * 0.048 + 0.022, 0.36, 0.012, "steel", (0.26, 0.25, 0.23), 0.002)
    for y in (0, 0.33):
        g.box(0, y, 0, 0.9, y + 0.03, 0.013, "steel", (0.26, 0.25, 0.23), 0.002)
    return g


def litter(seed):
    """What the wind leaves along a kerb: leaves, a cup, paper, a flat packet. Lies within 1.2 m."""
    g, R = G(), random.Random(seed)
    for _ in range(26):
        x, y, a, s = R.gauss(0, 0.35), R.gauss(0, 0.12), R.uniform(0, 6.28), R.uniform(0.03, 0.07)
        c = mul(R.choice([(0.4, 0.3, 0.12), (0.5, 0.4, 0.16), (0.3, 0.34, 0.13)]), R.uniform(0.7, 1.1))
        dx, dy = math.cos(a) * s, math.sin(a) * s
        g.add([(x - dx, y - dy, 0.004), (x - dy * 0.4, y + dx * 0.4, 0.014), (x + dx, y + dy, 0.006), (x + dy * 0.4, y - dx * 0.4, 0.014)], [(0, 3, 2, 1)], "leafy", c)
    for _ in range(3):
        x, y, a = R.gauss(0, 0.4), R.gauss(0, 0.12), R.uniform(0, 6.28)
        P = [[(u * 0.1 - 0.05, v * 0.14 - 0.07, 0.008 + 0.012 * R.random()) for u in np.linspace(0, 1, 5)] for v in np.linspace(0, 1, 5)]
        A = T((x, y, 0)) @ RZ(a)
        g.grid(np.array([[tuple(A @ Vector(p)) for p in q] for q in P]), "plain", R.choice([(0.8, 0.78, 0.7), hexc("#d33a2c"), hexc("#2566b0"), (0.75, 0.72, 0.6)]))
    g.lathe([(0.022, 0), (0.032, 0.075), (0.034, 0.075), (0.03, 0.07)], "plain", (0.85, 0.83, 0.78), 14, T((R.uniform(-0.4, 0.4), 0.05, 0.032)) @ RZ(R.uniform(0, 6)) @ RY(math.pi / 2))
    return g


# ================ vehicles ================
def tyre(r, w, col=(0.55, 0.56, 0.58), hub=0.6):
    """A road wheel, axle along y, centred."""
    g, h, M = G(), w / 2, RX(math.pi / 2)
    g.lathe([(r * hub, -h * 0.9), (r * 0.8, -h), (r * 0.94, -h * 0.94), (r, -h * 0.7), (r, -h * 0.35), (r * 0.985, -h * 0.33), (r * 0.985, -h * 0.27), (r, -h * 0.25), (r, h * 0.25), (r * 0.985, h * 0.27), (r * 0.985, h * 0.33), (r, h * 0.35), (r, h * 0.7), (r * 0.94, h * 0.94), (r * 0.8, h), (r * hub, h * 0.9)], "rubber", (0.07, 0.07, 0.07), 48, M, False)
    for s in (1, -1):
        A = M @ (S(1, 1, s) if s > 0 else RX(math.pi))
        g.lathe([(r * hub * 1.02, h * 0.95), (r * hub * 0.97, h * 0.98), (r * hub * 0.9, h * 0.55), (r * 0.3, h * 0.42), (r * 0.22, h * 0.8), (r * 0.18, h * 0.86), (0.001, h * 0.86)], "steel", col, 40, A, False)
        for i in range(6):
            a = i * math.pi / 3
            g.lathe([(r * 0.026, 0), (r * 0.026, h * 0.14), (0.001, h * 0.15)], "steel", (0.75, 0.75, 0.76), 6, A @ T((r * 0.235 * math.cos(a), r * 0.235 * math.sin(a), h * 0.45)))
            a += 0.52
            g.lathe([(r * 0.075, 0), (0.001, 0.001)], "plain", (0.02, 0.02, 0.02), 14, A @ T((r * 0.42 * math.cos(a), r * 0.42 * math.sin(a), h * 0.53)))
    return g


def cycle_wheel(r, w=0.045):
    """A rickshaw or van wheel: tyre, rim, 28 spokes, hub. Axle along y."""
    g, M = G(), RX(math.pi / 2)
    g.ring(r - w * 0.42, w * 0.42, "rubber", (0.06, 0.06, 0.06), 48, M, 10)
    g.lathe([(r - w * 0.8, -w * 0.36), (r - w * 1.3, -w * 0.2), (r - w * 1.3, w * 0.2), (r - w * 0.8, w * 0.36)], "steel", (0.72, 0.73, 0.75), 48, M, False)
    g.lathe([(0.028, -0.05), (0.028, -0.035), (0.014, -0.03), (0.014, 0.03), (0.028, 0.035), (0.028, 0.05)], "steel", (0.6, 0.6, 0.62), 16, M)
    for i in range(28):
        a, s = i * 2 * math.pi / 28, 0.032 * (1 if i % 2 else -1)
        b = a + (0.5 if i % 4 < 2 else -0.5)
        g.tube([(0.024 * math.cos(b), s, 0.024 * math.sin(b)), ((r - w * 1.2) * math.cos(a), 0, (r - w * 1.2) * math.sin(a))], 0.0018, "steel", (0.75, 0.76, 0.78), 4, False)
    return g


def loft(st, nx=70, inset=0.0, col=(1, 1, 1), mat="carpaint", soft=2):
    """A closed car body. st: (x, underside, waist, top, half width, half width at the top), back to front."""
    st = np.array(st, float)
    x = np.unique(np.concatenate([np.linspace(st[0, 0], st[-1, 0], nx), st[[0, -1], 0]]))
    D = np.array([np.interp(x, st[:, 0], st[:, k]) for k in range(1, 6)])
    for _ in range(soft):
        D[:, 1:-1] = (D[:, :-2] + 2 * D[:, 1:-1] + D[:, 2:]) / 4
    zb, zs, zt, w, wt = D
    zb, zt, w, wt = zb + inset, zt - inset, w - inset, wt - inset
    zs = np.minimum(zs, zt - 0.02)
    x = x.copy()
    x[0] += inset; x[-1] -= inset
    rows = []
    for i in range(len(x)):
        p = [(0, zb[i]), (w[i] * 0.86, zb[i]), (w[i] * 0.985, zb[i] + 0.05), (w[i], zb[i] * 0.55 + zs[i] * 0.45), (w[i] * 0.985, zs[i]), (wt[i] * 1.01, zt[i] - min(0.07, (zt[i] - zs[i]) * 0.5)), (wt[i] * 0.86, zt[i]), (wt[i] * 0.4, zt[i] + 0.012), (0, zt[i] + 0.016)]
        for _ in range(3):  # round it off
            q = [p[0]]
            for a, b in zip(p, p[1:]):
                q += [(a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25), (a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75)]
            p = q + [p[-1]]
        rows.append([(x[i], -y, z) for y, z in p] + [(x[i], y, z) for y, z in p[::-1][1:-1]])
    return G().grid(np.array(rows), mat, col, wrap=True, caps=True, flip=True)


def arch(x, r, w, out, col=(0.03, 0.03, 0.03)):
    """The tool that cuts a wheel arch on both sides, and its black liner."""
    M = lambda s: T((x, s * (w - 0.3), r - 0.02)) @ RX(-s * math.pi / 2)
    tool = [G().lathe([(r + 0.055, 0), (r + 0.055, out)], "plain", col, 40, M(s)) for s in (1, -1)]
    liner = G()
    for s in (1, -1):
        g = G().lathe([(0.001, 0.004), (r + 0.052, 0.004), (r + 0.052, 0.29)], "plain", col, 40, M(s), False)
        c = g.one()
        liner.stamp(g)
        liner.add(c[0], [tuple(c[2][i * 4:i * 4 + 4][::-1]) for i in range(len(c[1]))], "plain", col)
    return tool, liner


def lamp_box(g, x, y0, y1, z0, z1, col, d=0.03, s=1):
    g.rbox(x - d, y0, z0, x + d, y1, z1, 0.02, "plain", (0.12, 0.12, 0.13), 3)
    g.rbox(x - d + s * 0.008, y0 + 0.012, z0 + 0.012, x + d + s * 0.008, y1 - 0.012, z1 - 0.012, 0.018, "pane", mul(col, 0.8), 3)


def carbody(st, windows, screens, seams, wheels, r, tw=0.2, col=(1, 1, 1), soft=2):
    """Body, dark glass underneath the openings, arches and wheels. windows: side outlines (x, z); screens: (outline, half width)."""
    w = max(s[4] for s in st)
    tools, g = [], G()
    for p in windows:
        tools += [G().prism(p, -w - 0.1, -0.15), G().prism(p, 0.15, w + 0.1)]
    for p, hw in screens:
        tools.append(G().prism(p, -hw, hw))
    for x, z0, z1 in seams:
        for s in (1, -1):
            tools.append(G().box(x - 0.004, s * (w - 0.1), z0, x + 0.004, s * (w + 0.1), z1, "plain", (0, 0, 0), 0.0005))
    liners = []
    for x in wheels:
        t, l = arch(x, r, w, 0.5)
        tools += t
        liners += [(x, t, l)]
    g.stamp(cut(loft(st, col=col, soft=soft), tools))
    g.stamp(cut(loft(st, inset=0.014, col=(0.05, 0.07, 0.08), mat="pane", soft=soft), [t for l in liners for t in l[1]]))
    for x, _, l in liners:
        g.stamp(l)
        for s in (1, -1):
            g.stamp(tyre(r, tw), T((x, s * (w - tw / 2 - 0.015), r)))
    return g


def car():
    """A saloon, 4.3 × 1.7 m, painted by the tint."""
    st = [(-2.1, 0.42, 0.62, 0.8, 0.66, 0.6), (-2.06, 0.32, 0.72, 0.93, 0.76, 0.66), (-1.9, 0.27, 0.8, 0.98, 0.82, 0.68), (-1.45, 0.22, 0.86, 1.03, 0.85, 0.68), (-1.35, 0.22, 0.86, 1.08, 0.85, 0.67), (-0.75, 0.22, 0.88, 1.4, 0.86, 0.58), (-0.2, 0.22, 0.87, 1.45, 0.86, 0.58), (0.25, 0.22, 0.86, 1.41, 0.86, 0.59), (0.98, 0.22, 0.84, 0.98, 0.85, 0.7), (1.6, 0.24, 0.78, 0.9, 0.82, 0.68), (1.95, 0.27, 0.7, 0.8, 0.76, 0.62), (2.08, 0.34, 0.6, 0.7, 0.66, 0.55)]
    win = [[(-0.98, 0.94), (-0.7, 1.3), (-0.12, 1.36), (-0.12, 0.94)], [(-0.06, 0.94), (-0.06, 1.36), (0.2, 1.34), (0.72, 0.94)]]
    g = carbody(st, win, [([(0.98, 0.99), (0.95, 1.06), (0.32, 1.44), (0.33, 1.3), (0.88, 0.93)], 0.6), ([(-1.36, 1.05), (-1.3, 1.17), (-0.8, 1.45), (-0.82, 1.3), (-1.24, 1.03)], 0.58)], [(-0.09, 0.32, 0.9), (0.78, 0.4, 0.86), (-0.95, 0.5, 0.9)], [-1.3, 1.28], 0.31)
    for s in (1, -1):
        for x in (0.05, -0.85):
            g.rbox(x, s * 0.862, 0.78, x + 0.16, s * 0.882, 0.805, 0.008, "steel", (0.75, 0.76, 0.78), 2)
        g.rbox(0.62, s * 0.86, 0.95, 0.74, s * 1.02, 1.07, 0.04, "carpaint", (1, 1, 1), 3)
        lamp_box(g, 2.0, s * 0.4, s * 0.68, 0.56, 0.7, (0.9, 0.9, 0.85), 0.05)
        lamp_box(g, -2.03, s * 0.42, s * 0.72, 0.68, 0.84, (0.55, 0.03, 0.03), s=-1)
    for x, s in ((2.03, 1), (-2.05, -1)):
        g.rbox(x - 0.09, -0.74, 0.32, x + 0.06, 0.74, 0.5, 0.05, "carpaint", (0.9, 0.9, 0.9), 3)
        g.box(x + 0.055 * s, -0.26, 0.38, x + 0.075 * s, 0.26, 0.48, "plain", (0.92, 0.92, 0.9) if s > 0 else (0.85, 0.75, 0.25), 0.003)
    for i in range(5):
        g.box(2.0, -0.38, 0.55 + i * 0.026, 2.1, 0.38, 0.565 + i * 0.026, "steel", (0.12, 0.12, 0.13), 0.003)
    return g


def jeep():
    """A tall station wagon, 4.3 × 1.75 m."""
    st = [(-2.1, 0.45, 0.8, 1.3, 0.72, 0.62), (-2.06, 0.36, 0.95, 1.62, 0.8, 0.66), (-1.9, 0.3, 1.0, 1.74, 0.86, 0.68), (-0.6, 0.3, 1.02, 1.8, 0.88, 0.7), (0.25, 0.3, 1.02, 1.74, 0.88, 0.69), (0.95, 0.3, 1.0, 1.16, 0.88, 0.76), (1.65, 0.32, 0.97, 1.1, 0.86, 0.74), (1.98, 0.35, 0.88, 1.02, 0.82, 0.7), (2.1, 0.42, 0.75, 0.88, 0.74, 0.64)]
    win = [[(-1.9, 1.12), (-1.85, 1.58), (-1.2, 1.62), (-1.2, 1.12)], [(-1.12, 1.12), (-1.12, 1.62), (-0.22, 1.65), (-0.22, 1.12)], [(-0.14, 1.12), (-0.14, 1.64), (0.16, 1.62), (0.66, 1.12)]]
    g = carbody(st, win, [([(0.96, 1.17), (0.9, 1.26), (0.3, 1.8), (0.28, 1.6), (0.86, 1.1)], 0.66), ([(-2.2, 1.15), (-2.2, 1.58), (-1.98, 1.6), (-1.98, 1.15)], 0.58)], [(-0.18, 0.42, 1.06), (0.74, 0.5, 1.02), (-1.16, 0.5, 1.06)], [-1.32, 1.3], 0.36, 0.23)
    for s in (1, -1):
        for x in (0.0, -0.95):
            g.rbox(x, s * 0.882, 0.93, x + 0.17, s * 0.904, 0.96, 0.008, "steel", (0.75, 0.76, 0.78), 2)
        g.rbox(0.6, s * 0.88, 1.1, 0.72, s * 1.06, 1.27, 0.04, "carpaint", (1, 1, 1), 3)
        lamp_box(g, 2.05, s * 0.44, s * 0.72, 0.74, 0.9, (0.9, 0.9, 0.85), 0.06)
        lamp_box(g, -2.05, s * 0.6, s * 0.76, 0.9, 1.25, (0.55, 0.03, 0.03), s=-1)
        g.tube([(-1.6, s * 0.6, 1.8), (-1.5, s * 0.6, 1.86), (0.0, s * 0.6, 1.88), (0.1, s * 0.6, 1.8)], 0.016, "steel", (0.6, 0.61, 0.63), 8)
        g.rbox(-0.9, s * 0.84, 0.3, 0.85, s * 0.98, 0.35, 0.02, "steel", (0.35, 0.35, 0.36), 2)
    for x, s in ((2.05, 1), (-2.08, -1)):
        g.rbox(x - 0.1, -0.82, 0.4, x + 0.06, 0.82, 0.62, 0.05, "plain", (0.12, 0.12, 0.13), 3)
        g.box(x + 0.055 * s, -0.26, 0.45, x + 0.075 * s, 0.26, 0.56, "plain", (0.92, 0.92, 0.9) if s > 0 else (0.85, 0.75, 0.25), 0.003)
    for i in range(6):
        g.box(2.03, -0.42, 0.7 + i * 0.033, 2.125, 0.42, 0.716 + i * 0.033, "steel", (0.16, 0.16, 0.17), 0.003)
    g.stamp(tyre(0.33, 0.2), T((-2.16, 0.12, 0.92)) @ RZ(math.pi / 2))
    return g


def microbus(L=4.0):
    """The white Hiace everybody hires: 3.95 × 1.84 m."""
    st = [(-1.95, 0.4, 0.9, 1.5, 0.76, 0.66), (-1.9, 0.32, 0.95, 1.66, 0.84, 0.7), (-1.7, 0.28, 0.98, 1.7, 0.88, 0.72), (0.9, 0.28, 0.98, 1.7, 0.89, 0.72), (1.2, 0.28, 0.98, 1.6, 0.89, 0.72), (1.72, 0.28, 0.96, 1.06, 0.87, 0.74), (1.86, 0.32, 0.85, 0.96, 0.83, 0.7), (1.92, 0.4, 0.7, 0.85, 0.74, 0.64)]
    win = [[(-1.75, 1.06), (-1.75, 1.52), (-0.85, 1.52), (-0.85, 1.06)], [(-0.78, 1.06), (-0.78, 1.52), (0.25, 1.52), (0.25, 1.06)], [(0.42, 1.06), (0.42, 1.52), (1.05, 1.5), (1.42, 1.06)]]
    g = carbody(st, win, [([(1.76, 1.08), (1.6, 1.28), (1.24, 1.66), (1.16, 1.5), (1.62, 1.02)], 0.68), ([(-2.1, 1.05), (-2.1, 1.5), (-1.84, 1.52), (-1.84, 1.05)], 0.62)], [(0.32, 0.36, 1.58), (-0.82, 0.36, 1.58), (1.44, 0.6, 1.0)], [-1.2, 1.22], 0.32)
    for s in (1, -1):
        g.box(-0.82, s * 0.885, 0.78, 0.9, s * 0.9, 0.795, "steel", (0.4, 0.4, 0.41), 0.003)
        for x in (0.42, 0.12):
            g.rbox(x, s * 0.885, 0.88, x + 0.13, s * 0.905, 0.91, 0.008, "steel", (0.3, 0.3, 0.3), 2)
        g.tube([(1.5, s * 0.84, 1.0), (1.62, s * 0.98, 1.08), (1.6, s * 0.98, 1.2)], 0.012, "steel", IRON, 6)
        g.rbox(1.56, s * 0.93, 1.14, 1.62, s * 1.04, 1.4, 0.02, "plain", (0.1, 0.1, 0.1), 3)
        lamp_box(g, 1.88, s * 0.46, s * 0.75, 0.62, 0.8, (0.9, 0.9, 0.85), 0.05)
        lamp_box(g, -1.92, s * 0.64, s * 0.8, 0.75, 1.1, (0.55, 0.03, 0.03), s=-1)
    for x, s in ((1.88, 1), (-1.93, -1)):
        g.rbox(x - 0.08, -0.84, 0.32, x + 0.07, 0.84, 0.52, 0.04, "plain", (0.3, 0.3, 0.31), 3)
        g.box(x + 0.065 * s, -0.26, 0.36, x + 0.082 * s, 0.26, 0.47, "plain", (0.92, 0.92, 0.9) if s > 0 else (0.85, 0.75, 0.25), 0.003)
    for i in range(4):
        g.box(1.86, -0.44, 0.6 + i * 0.045, 1.94, 0.44, 0.625 + i * 0.045, "steel", (0.2, 0.2, 0.21), 0.003)
    for s in (-0.3, 0.3):
        g.tube([(1.74, s, 1.07), (1.5, s + 0.3, 1.36)], 0.006, "rubber", (0.04, 0.04, 0.04), 5)
    return g


def bus(n, atlas):
    """A Dhaka city bus, 8 × 2.4 m, wearing the livery of the game's atlas; its windows are cut where the art has them."""
    L, D, y0, z0, z1 = 7.96, 2.32, 1.16, 0.32, 2.44
    side, end = atlas[f"bus{n}"], atlas[f"busend{n}"]
    st = [(-3.98, 0.4, 1.2, 2.3, 1.08, 1.02), (-3.9, 0.32, 1.2, 2.46, 1.15, 1.1), (-3.6, 0.32, 1.2, 2.5, 1.16, 1.12), (3.6, 0.32, 1.2, 2.5, 1.16, 1.12), (3.88, 0.32, 1.2, 2.46, 1.14, 1.08), (3.98, 0.4, 1.2, 2.3, 1.06, 1.0)]
    zz = lambda v: z1 - v * (z1 - z0)
    tools, g = [], G()
    for s in (1, -1):  # s = −1: the side seen from −y reads towards +x
        ux = lambda px: (-L / 2 + px / 1024 * L) * (-s)
        for k in range(9):
            X = 60 + k * 104
            a, b = sorted((ux(X + 2), ux(X + 90)))
            tools.append(G().box(a, s * 0.95, zz(0.485), b, s * 1.4, zz(0.135), "plain", (0, 0, 0), 0.03))
            m = (a + b) / 2
            g.box(m - 0.02, s * 1.105, zz(0.485), m + 0.02, s * 1.135, zz(0.135), "steel", (0.78, 0.77, 0.73), 0.004)  # sliding sashes, two bars
            for v in (0.36, 0.43):
                g.tube([(a, s * 1.12, zz(v)), (b, s * 1.12, zz(v))], 0.011, "steel", (0.8, 0.79, 0.75), 6)
        a, b = sorted((ux(8), ux(50)))
        tools.append(G().box(a, s * 0.95, zz(0.5), b, s * 1.4, zz(0.15), "plain", (0, 0, 0), 0.02))
        for x in (a - 0.03, b + 0.03):
            tools.append(G().box(x - 0.006, s * 1.0, zz(0.9), x + 0.006, s * 1.4, zz(0.12), "plain", (0, 0, 0), 0.001))
        g.tube([(b + 0.12, s * 1.16, 0.95), (b + 0.12, s * 1.22, 1.0), (b + 0.12, s * 1.22, 1.7), (b + 0.12, s * 1.16, 1.75)], 0.014, "steel", (0.8, 0.79, 0.75), 8)
    for s in (1, -1):
        tools.append(G().box(s * 3.75, -0.98, zz(0.56), s * 4.2, 0.98, zz(0.18), "plain", (0, 0, 0), 0.05))
    arches = [arch(x, 0.46, 1.16, 0.5) for x in (-L / 2 + 1.7, L / 2 - 2.0)]
    for t, l in arches:
        tools += t
    body = [hexc(c) for c in ("#c23a2b", "#2b8f56", "#2f6fb5", "#7a4a9c")][n]

    def paint(c, nm, P):
        if abs(nm.y) > 0.6 and c.z > z0 and c.z < z1 and abs(c.y) > 1.0:
            u = (P[:, 0] / L + 0.5) if nm.y < 0 else (0.5 - P[:, 0] / L)
            u, v = np.clip(u, 0, 1), np.clip((z1 - P[:, 2]) / (z1 - z0), 0.004, 0.996)
            return "banners", (1, 1, 1), np.c_[side[0] + (side[2] - side[0]) * u, 1 - (side[1] + (side[3] - side[1]) * v)]
        if abs(nm.x) > 0.6 and abs(c.x) > 3.6:
            u = (P[:, 1] / 2.32 + 0.5) if nm.x > 0 else (0.5 - P[:, 1] / 2.32)
            u, v = np.clip(u, 0.004, 0.996), np.clip((z1 - P[:, 2]) / (z1 - z0), 0.004, 0.996)
            return "banners", (1, 1, 1), np.c_[end[0] + (end[2] - end[0]) * u, 1 - (end[1] + (end[3] - end[1]) * v)]
        return ("carpaint", (0.86, 0.85, 0.8), None) if c.z > 2.2 else ("carpaint", body, None)
    g.stamp(cut(loft(st, 90, soft=1), tools, paint))
    g.stamp(cut(loft(st, 40, inset=0.03, col=(0.07, 0.09, 0.1), mat="pane", soft=1), [t for a in arches for t in a[0]]))
    for x, (_, l) in zip((-L / 2 + 1.7, L / 2 - 2.0), arches):
        g.stamp(l)
        for s in (1, -1):
            g.stamp(tyre(0.46, 0.26, (0.7, 0.55, 0.2)), T((x, s * 1.0, 0.46)))
            g.tube([(x + 0.525 * math.cos(t), s * 1.16, 0.44 + 0.525 * math.sin(t)) for t in np.linspace(-0.2, math.pi + 0.2, 25)], 0.018, "carpaint", mul(body, 0.7), 8)  # the arch's lip, down to the skirt
    for s in (1, -1):
        x = s * 4.0
        g.rbox(x - 0.09, -1.12, 0.3, x + 0.05, 1.12, 0.52, 0.04, "steel", (0.55, 0.55, 0.56), 3)
        for y in (1, -1):
            lamp_box(g, s * 3.96, y * 0.62, y * 0.98, 0.62, 0.84, (0.9, 0.88, 0.75) if s > 0 else (0.55, 0.03, 0.03), 0.035, s)
        g.box(x + s * 0.04, -0.28, 0.36, x + s * 0.06, 0.28, 0.48, "plain", (0.92, 0.92, 0.9), 0.003)
    for i in range(6):
        g.box(3.97, -0.45, 0.6 + i * 0.05, 4.01, 0.45, 0.625 + i * 0.05, "steel", (0.7, 0.7, 0.7), 0.004)
    for y in (1, -1):
        g.tube([(3.85, y * 1.1, 2.2), (4.1, y * 1.24, 2.15), (4.12, y * 1.24, 1.9)], 0.016, "steel", IRON, 8)
        g.rbox(4.08, y * 1.16, 1.5, 4.14, y * 1.32, 1.92, 0.025, "plain", (0.08, 0.08, 0.08), 3)
        g.tube([(4.0, y * 0.1, 1.3), (3.98, y * 0.75, 1.9)], 0.009, "rubber", (0.04, 0.04, 0.04), 5)
    for y in (-0.95, 0.95):  # roof rack
        g.tube([(-3.2, y, 2.6), (2.0, y, 2.6)], 0.016, "steel", (0.62, 0.62, 0.6), 8)
        for i in range(9):
            g.tube([(-3.2 + i * 0.65, y, 2.48), (-3.2 + i * 0.65, y, 2.6)], 0.012, "steel", (0.62, 0.62, 0.6), 6)
    for i in range(9):
        g.tube([(-3.2 + i * 0.65, -0.95, 2.545), (-3.2 + i * 0.65, 0.95, 2.545)], 0.012, "steel", (0.62, 0.62, 0.6), 6)
    for y in (-0.5, -0.15):
        g.tube([(-4.03, y, 0.6), (-4.03, y, 2.4), (-3.8, y, 2.6)], 0.014, "steel", (0.62, 0.62, 0.6), 8)
    for i in range(6):
        g.tube([(-4.03, -0.5, 0.75 + i * 0.3), (-4.03, -0.15, 0.75 + i * 0.3)], 0.011, "steel", (0.62, 0.62, 0.6), 6)
    return g


def cng(atlas):
    """The green CNG three-wheeler, 2.45 × 1.35 m: cage doors, tarpaulin hood, bench, one round lamp."""
    g, E = G(), (0.1, 0.42, 0.24)
    st = [(-1.22, 0.42, 0.75, 1.0, 0.56, 0.52), (-1.17, 0.3, 0.78, 1.02, 0.63, 0.58), (-0.7, 0.27, 0.72, 0.98, 0.66, 0.63), (-0.55, 0.26, 0.5, 0.6, 0.66, 0.63), (0.45, 0.26, 0.4, 0.5, 0.64, 0.6), (0.56, 0.27, 0.6, 0.94, 0.56, 0.5), (0.95, 0.3, 0.6, 0.92, 0.42, 0.36), (1.14, 0.36, 0.6, 0.84, 0.28, 0.22), (1.2, 0.45, 0.6, 0.74, 0.18, 0.14)]
    tl, ll = arch(-0.62, 0.25, 0.66, 0.5)
    g.stamp(cut(loft(st, 70, col=E, soft=1), tl)).stamp(ll)
    # hood: one tarpaulin over four hoops
    P = []
    for x, h, w in ((-1.2, 1.0, 0.6), (-1.16, 1.4, 0.63), (-1.0, 1.6, 0.64), (-0.6, 1.68, 0.64), (0.1, 1.7, 0.62), (0.5, 1.66, 0.58), (0.56, 1.58, 0.56)):
        q = [(-w, 1.0 if x < -0.75 else 1.42), (-w, h - 0.12), (-w * 0.93, h - 0.03), (-w * 0.55, h + 0.0), (0, h + 0.02), (w * 0.55, h + 0.0), (w * 0.93, h - 0.03), (w, h - 0.12), (w, 1.0 if x < -0.75 else 1.42)]
        P.append([(x, y, z) for y, z in q])
    P = np.array(P)
    for _ in range(2):  # smooth it
        P = np.concatenate([P[:1], np.stack([P[:-1] * 0.75 + P[1:] * 0.25, P[:-1] * 0.25 + P[1:] * 0.75], 1).reshape(-1, *P.shape[1:]), P[-1:]])
        P = np.concatenate([P[:, :1], np.stack([P[:, :-1] * 0.75 + P[:, 1:] * 0.25, P[:, :-1] * 0.25 + P[:, 1:] * 0.75], 2).reshape(P.shape[0], -1, 3), P[:, -1:]], 1)
    g.grid(P, "cloth", (0.1, 0.24, 0.17), flip=True)
    g.grid(P * [0.985, 0.97, 0.99], "cloth", (0.16, 0.15, 0.13))
    c = atlas["cng"]
    g.quad((-1.235, 0.5, 0.42), (-1.235, -0.5, 0.42), (-1.235, -0.5, 0.98), (-1.235, 0.5, 0.98), "banners", (1, 1, 1), [(c[0], 1 - c[3]), (c[2], 1 - c[3]), (c[2], 1 - c[1] - (c[3] - c[1]) * 0.42), (c[0], 1 - c[1] - (c[3] - c[1]) * 0.42)])
    g.rbox(-0.98, -0.52, 1.12, -1.21, 0.52, 1.42, 0.05, "pane", (0.12, 0.15, 0.16), 3)  # back window
    for s in (1, -1):  # cage doors, posts, bars
        y = s * 0.645
        for x in (-0.72, 0.42):
            g.tube([(x, y, 0.35), (x, y, 1.5)], 0.02, "steel", E, 8)
        for z in (0.98, 1.2, 1.46):
            g.tube([(-0.72, y, z), (0.42, y, z)], 0.012, "steel", E, 8)
        for i in range(12):
            x = -0.62 + i * 0.086
            g.tube([(x, y, 0.42), (x, y, 1.46)], 0.0065, "steel", E, 6, False)
        g.box(-0.7, y - 0.008, 0.36, 0.4, y + 0.008, 0.78, "carpaint", E, 0.004)
        g.tube([(0.42, y, 1.44), (0.6, s * 0.56, 1.5), (0.98, s * 0.42, 0.93)], 0.02, "steel", E, 8)
        g.tube([(0.7, s * 0.52, 1.3), (0.72, s * 0.7, 1.33)], 0.008, "steel", IRON, 6)
        g.rbox(0.7, s * 0.66, 1.26, 0.74, s * 0.8, 1.4, 0.02, "plain", (0.06, 0.06, 0.06), 3)
        g.stamp(tyre(0.25, 0.13), T((-0.62, s * 0.57, 0.25)))
        lamp_box(g, -1.215, s * 0.42, s * 0.54, 0.6, 0.82, (0.6, 0.04, 0.03), 0.02, -1)
    g.quad((0.58, 0.55, 1.52), (0.58, -0.55, 1.52), (0.99, -0.42, 0.95), (0.99, 0.42, 0.95), "glass", (0.6, 0.7, 0.72))
    g.quad((0.58, -0.55, 1.52), (0.58, 0.55, 1.52), (0.99, 0.42, 0.95), (0.99, -0.42, 0.95), "glass", (0.6, 0.7, 0.72))
    g.tube([(0.58, -0.56, 1.53), (0.58, 0.56, 1.53)], 0.022, "steel", E, 8)
    g.tube([(0.99, -0.42, 0.94), (0.99, 0.42, 0.94)], 0.02, "steel", E, 8)
    g.rbox(-1.05, -0.58, 0.72, -0.5, 0.58, 0.84, 0.05, "cloth", (0.35, 0.1, 0.09), 4)
    g.rbox(-1.1, -0.58, 0.84, -0.95, 0.58, 1.3, 0.05, "cloth", (0.35, 0.1, 0.09), 4)
    g.rbox(0.1, -0.24, 0.72, 0.42, 0.24, 0.82, 0.04, "cloth", (0.1, 0.1, 0.1), 4)
    g.box(0.12, -0.2, 0.4, 0.4, 0.2, 0.72, "steel", IRON)
    g.tube([(0.78, 0, 0.6), (0.62, 0, 1.0)], 0.02, "steel", (0.6, 0.6, 0.6), 8)
    g.tube([(0.56, 0.3, 1.04), (0.62, 0.12, 1.0), (0.62, -0.12, 1.0), (0.56, -0.3, 1.04)], 0.014, "steel", (0.15, 0.15, 0.15), 8)
    g.stamp(tyre(0.24, 0.11), T((0.93, 0, 0.24)))
    P = [[(0.93 + r * math.cos(a), y, 0.24 + r * math.sin(a)) for y in (-0.1, -0.06, 0.06, 0.1)] for a in np.linspace(0.1, 2.9, 14) for r in (0.29,)]
    g.grid(np.array(P), "carpaint", E, flip=False)
    M = T((1.17, 0, 0.72)) @ RY(math.pi / 2)
    g.lathe([(0.08, 0), (0.1, 0.05), (0.105, 0.08), (0.09, 0.085), (0.001, 0.1)], "pane", (0.88, 0.87, 0.78), 28, M)
    g.ring(0.1, 0.012, "steel", (0.75, 0.76, 0.78), 28, M @ T((0, 0, 0.075)), 8)
    g.rbox(-1.28, -0.62, 0.28, -1.2, 0.62, 0.36, 0.02, "steel", (0.55, 0.55, 0.56), 2)
    return g


def rickshaw(n, atlas):
    """A Dhaka rickshaw, 2 × 1 m as in the game: painted tail and hood, tinsel, chain, bell. Axle at x −0.38."""
    g, R = G(), random.Random(f"rick{n}")
    TR, PK = (0.75, 0.76, 0.78), GOODS[(n * 2) % 9]
    A = lambda k, u, v: (atlas[k][0] + (atlas[k][2] - atlas[k][0]) * u, 1 - (atlas[k][1] + (atlas[k][3] - atlas[k][1]) * v))
    for s in (1, -1):
        g.stamp(cycle_wheel(0.34), T((-0.38, s * 0.46, 0.34)))
        P = [[(-0.38 + 0.37 * math.cos(a), s * 0.46 + y, 0.34 + 0.37 * math.sin(a)) for y in (-0.045, -0.03, 0.03, 0.045)] for a in np.linspace(0.35, 2.8, 20)]
        g.grid(np.array(P), "carpaint", PK)
        g.tube([(-0.9, s * 0.3, 0.5), (0.05, s * 0.3, 0.46)], 0.016, "steel", IRON, 8)
        g.tube([(-0.38, s * 0.4, 0.34), (-0.5, s * 0.36, 0.5)], 0.014, "steel", IRON, 6)
        for k in range(6):  # leaf spring
            g.tube([(-0.38 + (0.3 - k * 0.04) * t, s * 0.34, 0.42 - k * 0.009 - 0.03 * (1 - t * t)) for t in (-1, -0.5, 0, 0.5, 1)], 0.006, "steel", IRON, 5)
    g.tube([(-0.38, -0.5, 0.34), (-0.38, 0.5, 0.34)], 0.014, "steel", (0.4, 0.4, 0.4), 8)
    g.stamp(cycle_wheel(0.32), T((0.66, 0, 0.32)))
    # the box the passengers sit in, its art, the seat
    g.box(-0.88, -0.42, 0.5, -0.0, 0.42, 0.56, "planks", (0.8, 0.62, 0.45))
    g.prism([(-0.88, 0.5), (-0.2, 0.5), (-0.14, 0.88), (-0.9, 0.95)], -0.42, -0.4, "y", "carpaint", PK)
    g.prism([(-0.88, 0.5), (-0.2, 0.5), (-0.14, 0.88), (-0.9, 0.95)], 0.4, 0.42, "y", "carpaint", PK)
    g.box(-0.9, -0.42, 0.32, -0.88, 0.42, 1.0, "carpaint", PK, 0.005)
    g.quad((-0.904, 0.41, 0.33), (-0.904, -0.41, 0.33), (-0.904, -0.41, 0.99), (-0.904, 0.41, 0.99), "banners", (1, 1, 1), [A(f"rick{n}", 0, 1), A(f"rick{n}", 1, 1), A(f"rick{n}", 1, 0), A(f"rick{n}", 0, 0)])
    for s in (1, -1):
        q = [(-0.84, s * 0.424, 0.54), (-0.24, s * 0.424, 0.54), (-0.2, s * 0.424, 0.84), (-0.86, s * 0.424, 0.9)]
        uv = [A(f"hood{n}", *p) for p in ((0, 1), (1, 1), (1, 0.4), (0, 0.4))]
        g.add(q if s < 0 else q[::-1], [(0, 1, 2, 3)], "banners", (1, 1, 1), uv if s < 0 else uv[::-1])
        for i in range(12):  # brass studs along the edge
            g.ball(-0.86 + i * 0.058, s * 0.428, 0.9 - i * 0.0045, 0.009, "steel", (0.85, 0.65, 0.25), 8, 5)
        g.tube([(-0.86, s * 0.43, 0.96), (-0.5, s * 0.45, 0.98), (-0.12, s * 0.43, 0.92), (-0.08, s * 0.42, 0.6)], 0.012, "steel", TR, 8)
    g.rbox(-0.78, -0.4, 0.86, -0.16, 0.4, 0.98, 0.045, "cloth", (0.62, 0.1, 0.14), 4)
    g.rbox(-0.88, -0.4, 0.95, -0.76, 0.4, 1.32, 0.045, "cloth", (0.62, 0.1, 0.14), 4)
    # hood: five ribs under a painted cover
    arc = [(-0.9, 0.94), (-0.93, 1.15), (-0.92, 1.35), (-0.82, 1.52), (-0.7, 1.62), (-0.55, 1.68), (-0.38, 1.7), (-0.2, 1.67), (-0.05, 1.6), (0.05, 1.5), (0.1, 1.38)]
    m = len(arc)
    ys = np.linspace(-1, 1, 15)
    P = np.array([[(x, 0.45 * y, z - 0.05 * abs(y) ** 4 + 0.012 * math.cos(y * math.pi * 3)) for y in ys] for x, z in arc])
    uv = np.array([[A(f"hood{n}", (y + 1) / 2, i / (m - 1)) for y in ys] for i in range(m)]).reshape(-1, 2)
    g.grid(P, "banners", (1, 1, 1), uv=uv, flip=True)
    g.grid(P * [1, 0.99, 1] - [-0.004, 0, 0.012], "cloth", (0.2, 0.12, 0.1))
    for s in (1, -1):  # the folded cheeks
        hub = (-0.45, s * 0.44, 0.96)
        for i in range(m - 1):
            a, b = arc[i], arc[i + 1]
            q = [hub, (a[0], s * 0.45, a[1] - 0.05), (b[0], s * 0.45, b[1] - 0.05)]
            uv = [A(f"hood{n}", 0.5, 1), A(f"hood{n}", i / m, 0.2), A(f"hood{n}", (i + 1) / m, 0.2)]
            q[1] = (q[1][0], q[1][1] - s * 0.02 * (i % 2), q[1][2]); q[2] = (q[2][0], q[2][1] - s * 0.02 * ((i + 1) % 2), q[2][2])
            for o in (1, -1):
                g.add(q[::o], [(0, 1, 2)], "banners", (1, 1, 1), uv[::o])
        for i in range(0, m, 2):
            g.tube([hub, (arc[i][0], s * 0.45, arc[i][1] - 0.05)], 0.007, "bark", (0.6, 0.48, 0.28), 6)
    for i in range(0, m, 2):
        g.tube([(arc[i][0], y * 0.445, arc[i][1] - 0.02 - 0.05 * abs(y) ** 4) for y in np.linspace(-1, 1, 11)], 0.009, "bark", (0.6, 0.48, 0.28), 6)
    for i in range(23):  # tinsel
        y = -0.44 + 0.88 * i / 22
        c = [hexc("#d9a21b"), hexc("#b3262d"), hexc("#2d7d46"), hexc("#d8558a")][(i + n) % 4]
        q = [(0.1, y - 0.019, 1.37), (0.1, y + 0.019, 1.37), (0.125 + R.uniform(-0.01, 0.01), y + 0.005, 1.2), (0.125, y - 0.005, 1.2)]
        for o in (1, -1):
            g.add(q[::o], [(0, 1, 2, 3)], "cloth", c)
        g.ball(0.125, y, 1.19, 0.011, "steel", (0.85, 0.7, 0.3), 6, 4)
    # the bicycle half
    F = mul(PK, 0.55)
    head, seat, bb = (0.56, 0, 0.86), (0.18, 0, 0.88), (0.24, 0, 0.36)
    for a, b, r in ((head, seat, 0.018), (head, bb, 0.02), (seat, bb, 0.018), (bb, (-0.38, 0.06, 0.36), 0.013), (bb, (-0.38, -0.06, 0.36), 0.013), (seat, (-0.05, 0.3, 0.48), 0.013), (seat, (-0.05, -0.3, 0.48), 0.013), (seat, (0.16, 0, 1.0), 0.013)):
        g.tube([a, b], r, "carpaint", F, 10)
    for s in (1, -1):
        g.tube([(0.56, 0, 0.9), (0.585, s * 0.04, 0.74), (0.66, s * 0.045, 0.32)], 0.012, "steel", TR, 8)
        g.tube([(0.56, 0, 1.03), (0.56, s * 0.1, 1.06), (0.52, s * 0.24, 1.06), (0.42, s * 0.27, 1.04)], 0.011, "steel", TR, 8)
        g.tube([(0.43, s * 0.27, 1.042), (0.33, s * 0.275, 1.03)], 0.016, "rubber", (0.55, 0.1, 0.1), 10)
        g.tube([(0.24, 0, 0.36), (0.24, s * 0.08, 0.36), (0.24 + s * 0.12, s * 0.09, 0.36 - s * 0.1)], 0.009, "steel", TR, 6)
        g.box(0.2 + s * 0.12, s * 0.1, 0.35 - s * 0.1, 0.29 + s * 0.12, s * 0.2, 0.37 - s * 0.1, "rubber", (0.08, 0.08, 0.08))
    g.tube([(0.56, 0, 0.84), (0.56, 0, 1.05)], 0.014, "steel", TR, 10)
    g.rbox(0.04, -0.09, 0.98, 0.28, 0.09, 1.06, 0.035, "cloth", (0.24, 0.12, 0.08), 4)
    for r, y in ((0.09, 0.05),):
        g.ring(r, 0.007, "steel", (0.35, 0.33, 0.3), 32, T((0.24, y, 0.36)) @ RX(math.pi / 2), 6)
        for a in range(5):
            g.tube([(0.24, y, 0.36), (0.24 + r * math.cos(a * 1.257), y, 0.36 + r * math.sin(a * 1.257))], 0.006, "steel", (0.35, 0.33, 0.3), 5)
    for z in (0.45, 0.27):
        for i in range(24):  # chain links
            x = 0.24 - 0.62 * i / 23
            zz = 0.36 + (z - 0.36) * (1 - 0.55 * i / 23)
            g.box(x - 0.011, 0.046, zz - 0.006, x + 0.011, 0.054, zz + 0.006, "steel", (0.25, 0.23, 0.21), 0.002)
    g.ball(0.5, 0.16, 1.09, 0.03, "steel", (0.85, 0.86, 0.88), 16, 8, 0.7)
    g.lathe([(0.05, 0), (0.06, 0.03), (0.055, 0.035), (0.001, 0.045)], "pane", (0.9, 0.88, 0.78), 20, T((0.6, 0, 0.95)) @ RY(math.pi / 2))
    for i in range(7):  # paper flowers on the handlebar
        a = i * 0.9
        g.ball(0.6 + 0.03 * math.cos(a), 0.05 * math.sin(a) * 1.4, 1.08 + 0.02 * math.cos(a * 2), 0.02, "cloth", GOODS[(i + n) % 9], 8, 5)
    return g


def cab(col=(1, 1, 1), y=0.96):
    """A lorry's flat-nosed cab, x 0..1.75, painted by the tint."""
    st = [(0.0, 0.5, 1.2, 2.2, y - 0.03, y - 0.09), (0.05, 0.45, 1.2, 2.28, y, y - 0.06), (1.2, 0.45, 1.2, 2.3, y, y - 0.06), (1.42, 0.45, 1.2, 2.2, y, y - 0.07), (1.68, 0.45, 1.15, 1.26, y - 0.01, y - 0.05), (1.74, 0.5, 1.0, 1.12, y - 0.05, y - 0.1)]
    win = [[(0.32, 1.3), (0.32, 2.05), (1.2, 2.05), (1.42, 1.68), (1.5, 1.3)]]
    tools = [t for p in win for t in (G().prism(p, -1.4, -0.2), G().prism(p, 0.2, 1.4))]
    tools += [G().prism([(1.72, 1.24), (1.68, 1.4), (1.44, 2.18), (1.34, 2.05), (1.56, 1.24)], -(y - 0.14), y - 0.14)]
    for s in (1, -1):
        tools += [G().box(x - 0.004, s * (y - 0.1), 0.6, x + 0.004, s * 1.2, 2.14, "plain", (0, 0, 0), 0.0005) for x in (0.24, 1.56)]
    g = cut(loft(st, 40, col=col, soft=1), tools)
    g.stamp(loft(st, 40, inset=0.014, col=(0.05, 0.07, 0.08), mat="pane", soft=1))
    for s in (1, -1):
        g.rbox(0.32, s * y, 1.12, 0.5, s * (y + 0.02), 1.16, 0.008, "steel", (0.7, 0.7, 0.7), 2)
        lamp_box(g, 1.72, s * 0.52, s * 0.84, 0.72, 0.92, (0.9, 0.88, 0.75))
        g.tube([(1.5, s * (y - 0.05), 2.05), (1.72, s * (y + 0.06), 2.0), (1.72, s * (y + 0.06), 1.85)], 0.013, "steel", IRON, 8)
        g.rbox(1.68, s * (y - 0.02), 1.45, 1.74, s * (y + 0.13), 1.86, 0.02, "plain", (0.08, 0.08, 0.08), 3)
        g.tube([(1.75, s * 0.05, 1.3), (1.62, s * 0.55, 1.66)], 0.008, "rubber", (0.04, 0.04, 0.04), 5)
        g.box(0.4, s * (y - 0.12), 0.34, 0.9, s * (y + 0.02), 0.38, "steel", IRON)
    for i in range(6):
        g.box(1.7, -0.45, 0.7 + i * 0.055, 1.77, 0.45, 0.728 + i * 0.055, "steel", (0.2, 0.2, 0.21), 0.004)
    g.rbox(1.68, -y, 0.42, 1.8, y, 0.6, 0.03, "steel", (0.6, 0.6, 0.6), 3)
    g.box(1.8, -0.26, 0.45, 1.812, 0.26, 0.56, "plain", (0.92, 0.92, 0.9), 0.002)
    return g


def covered_van(L, atlas, bill, c0=(0.84, 0.84, 0.81)):
    """A box lorry of length L, 1.96 m wide; the cab takes the tint."""
    g, x0, x1 = G(), -L / 2 + 0.02, L / 2 - 1.78
    g.stamp(cab(y=0.94), T((L / 2 - 1.77, 0, -0.02)))
    n = 60
    for s in (1, -1):  # ribbed steel sides
        xs = np.linspace(x0, x1, n * 4 + 1)
        d = 0.018 * np.clip(np.sin(np.linspace(0, n * math.pi / 2, n * 4 + 1)) * 2.5, -1, 1)
        g.grid(np.stack([np.stack([xs, s * (0.93 + d), np.full_like(xs, z)], -1) for z in (0.66, 2.46)]), "plain", c0, flip=s > 0)
        c = atlas[bill]
        a, b, h = x0 + 0.28, x1 - 0.25, (x1 - x0 - 0.53) / 2 * 0.78
        q = [(a, s * 0.956, 0.88), (b, s * 0.956, 0.88), (b, s * 0.956, 0.88 + h), (a, s * 0.956, 0.88 + h)]
        uv = [(c[0], 1 - c[3]), (c[2], 1 - c[3]), (c[2], 1 - c[1]), (c[0], 1 - c[1])]
        g.add(q if s < 0 else [q[1], q[0], q[3], q[2]], [(0, 1, 2, 3)], "banners", (1, 1, 1), uv)
        for z in (0.64, 2.44):
            g.box(x0, s * 0.9, z - 0.03, x1, s * 0.962, z + 0.05, "steel", (0.66, 0.67, 0.67), 0.008)
        for i in range(5):
            g.ball(x0 + 0.4 + i * (x1 - x0 - 0.8) / 4, s * 0.965, 0.63, 0.018, "pane", (0.8, 0.4, 0.05), 8, 5)
        g.tube([(x0 + 0.2, s * 0.9, 0.42), (x1 - 0.1, s * 0.9, 0.42)], 0.02, "steel", (0.6, 0.6, 0.6), 8)
    for z, k in ((2.48, 1), (0.62, -1)):
        q = [(x0, -0.94, z), (x1, -0.94, z), (x1, 0.94, z), (x0, 0.94, z)]
        g.add(q[::k], [(0, 1, 2, 3)], "plain", c0)
    g.quad((x1, -0.94, 0.62), (x1, 0.94, 0.62), (x1, 0.94, 2.48), (x1, -0.94, 2.48), "plain", c0)
    for s in (1, -1):  # two doors, hinges, lock rods
        g.box(x0 - 0.01, s * 0.01, 0.68, x0 + 0.03, s * 0.92, 2.43, "plain", mul(c0, 0.95), 0.012)
        for z in (0.9, 1.5, 2.2):
            g.box(x0 - 0.02, s * 0.8, z, x0, s * 0.96, z + 0.07, "steel", (0.4, 0.4, 0.4), 0.005)
        g.tube([(x0 - 0.03, s * 0.16, 0.66), (x0 - 0.03, s * 0.16, 2.44)], 0.013, "steel", (0.72, 0.72, 0.72), 8)
        g.box(x0 - 0.05, s * 0.1, 1.35, x0 - 0.03, s * 0.34, 1.39, "steel", (0.72, 0.72, 0.72), 0.004)
        lamp_box(g, x0 - 0.01, s * 0.6, s * 0.85, 0.42, 0.54, (0.55, 0.03, 0.03), 0.02, -1)
    chassis(g, x0, x1 + 0.3, 0.92, [x0 + 0.88, x0 + 1.73], L / 2 - 0.85, 0.42)
    return g


def chassis(g, x0, x1, w, back, front, r):
    for s in (1, -1):
        g.box(x0 + 0.1, s * 0.36, r + 0.02, x1, s * 0.46, r + 0.18, "steel", (0.1, 0.1, 0.1))
        for x in back:
            g.stamp(tyre(r, 0.24, (0.6, 0.6, 0.58)), T((x, s * (w - 0.13), r)))
            g.stamp(tyre(r, 0.2, (0.6, 0.6, 0.58)), T((x, s * (w - 0.38), r)))
            g.rbox(x - r, s * (w - 0.26), 2 * r + 0.02, x + r, s * w, 2 * r + 0.05, 0.012, "rubber", (0.06, 0.06, 0.06), 2)
        g.stamp(tyre(r, 0.22, (0.6, 0.6, 0.58)), T((front, s * (w - 0.13), r)))
        g.box(x0 + 0.05, s * (w - 0.3), 0.16, x0 + 0.07, s * w, r + 0.15, "rubber", (0.05, 0.05, 0.05), 0.003)  # mud flaps
    for x in [*back, front]:
        g.tube([(x, -w + 0.2, r), (x, w - 0.2, r)], 0.05, "steel", (0.12, 0.12, 0.12), 10)
    g.lathe([(0.16, -0.35), (0.18, -0.33), (0.18, 0.33), (0.16, 0.35)], "steel", (0.35, 0.35, 0.36), 20, T(((back[-1] + front) / 2, 0.62, r + 0.05)) @ RY(math.pi / 2))
    g.box((back[-1] + front) / 2 - 0.3, -0.8, r - 0.12, (back[-1] + front) / 2 + 0.2, -0.48, r + 0.16, "steel", (0.14, 0.14, 0.15))


def truck(n, atlas):
    """A painted Bangladeshi lorry, 7.2 × 2.3 m: plank sides with panels of rickshaw art, crowned yellow cab."""
    L, w, g, R = 7.2, 1.11, G(), random.Random(f"truck{n}")
    x0, x1, Y = -L / 2 + 0.02, L / 2 - 1.9, (0.86, 0.6, 0.12)
    g.stamp(cab(Y, 1.08), T((L / 2 - 1.85, 0, 0.04)) @ S(1, 1, 1.02))
    A = lambda k, u, v: (atlas[k][0] + (atlas[k][2] - atlas[k][0]) * u, 1 - (atlas[k][1] + (atlas[k][3] - atlas[k][1]) * v))
    g.box(x0, -w, 0.95, x1, w, 1.05, "planks", (0.8, 0.65, 0.5))
    for s in (1, -1):
        for i in range(9):
            g.box(x0, s * (w - 0.05), 0.98 + i * 0.148, x1, s * w, 1.12 + i * 0.148, "planks", mul((0.85, 0.3, 0.22), R.uniform(0.85, 1.1)), 0.008)
        for i in range(8):
            x = x0 + 0.04 + i * (x1 - x0 - 0.12) / 7
            g.box(x, s * w, 0.9, x + 0.07, s * (w + 0.035), 2.36, "planks", (0.95, 0.75, 0.2), 0.008)
        for i in range(3):
            a, b = x0 + 0.16 + i * 1.72, x0 + 1.72 + i * 1.72
            q = [(a, s * (w + 0.004), 1.1), (b, s * (w + 0.004), 1.1), (b, s * (w + 0.004), 2.2), (a, s * (w + 0.004), 2.2)]
            k = f"rick{(n + i) % 4}"
            g.add(q if s < 0 else [q[1], q[0], q[3], q[2]], [(0, 1, 2, 3)], "banners", (1, 1, 1), [A(k, 0, 0.92), A(k, 1, 0.92), A(k, 1, 0.08), A(k, 0, 0.08)])
    g.box(x0 - 0.03, -w, 0.95, x0 + 0.02, w, 2.3, "planks", (0.85, 0.3, 0.22))
    g.quad((x0 - 0.035, 0.95, 1.05), (x0 - 0.035, -0.95, 1.05), (x0 - 0.035, -0.95, 2.2), (x0 - 0.035, 0.95, 2.2), "banners", (1, 1, 1), [A(f"rick{n}", 0, 1), A(f"rick{n}", 1, 1), A(f"rick{n}", 1, 0), A(f"rick{n}", 0, 0)])
    g.prism([(-1.0, 2.36), (1.0, 2.36), (0.95, 2.62), (0.5, 2.7), (0, 2.8), (-0.5, 2.7), (-0.95, 2.62)], L / 2 - 0.75, L / 2 - 0.68, "x", "carpaint", (0.8, 0.2, 0.14))
    k = f"rick{(n + 1) % 4}"
    g.quad((L / 2 - 0.675, -0.75, 2.4), (L / 2 - 0.675, 0.75, 2.4), (L / 2 - 0.675, 0.75, 2.66), (L / 2 - 0.675, -0.75, 2.66), "banners", (1, 1, 1), [A(k, 0, 0.7), A(k, 1, 0.7), A(k, 1, 0.3), A(k, 0, 0.3)])
    for i in range(16):
        R2 = R.uniform(0.3, 0.42)
        g.rbox(-0.45, -0.3, 0, 0.45, 0.3, 0.34, 0.14, "plaster", mul((0.86, 0.72, 0.48), R.uniform(0.85, 1.05)), 5, T((x0 + 0.55 + (i % 4) * 1.02, -0.75 + (i // 4) * 0.5, 1.3 + R2)) @ RZ(R.uniform(-0.1, 0.1)), (0.015, R))
    chassis(g, x0, x1 + 0.4, 1.1, [x0 + 0.93, x0 + 1.93], L / 2 - 0.95, 0.48)
    return g


# ================ cover on the street, each filling its collision box ================
def tong(L, D, R):
    """A tea stall: kettle on the stove, glasses, jars, strings of snack packets, a bench and a tarpaulin."""
    g, c = G(), R.choice([hexc("#3b6ea8"), hexc("#3d7f5a"), hexc("#b0483a")])
    x0, x1, y0, y1 = -L / 2, L / 2, -D / 2, D / 2
    for i in range(int(L / 0.14)):  # upright boards round the counter
        x = x0 + 0.06 + i * (L - 0.12) / int(L / 0.14)
        for s in (1, -1):
            g.box(x + 0.004, s * (D / 2 - 0.12), 0.02, x + (L - 0.12) / int(L / 0.14) - 0.004, s * (D / 2 - 0.09), 0.98 + R.uniform(-0.01, 0.01), "clay", mul(c, R.uniform(0.85, 1.05)), 0.005)
    for s in (1, -1):
        for i in range(int((D - 0.24) / 0.14)):
            y = y0 + 0.12 + i * (D - 0.24) / int((D - 0.24) / 0.14)
            g.box(s * (L / 2 - 0.07), y + 0.004, 0.02, s * (L / 2 - 0.04), y + 0.13, 0.98, "clay", mul(c, R.uniform(0.85, 1.05)), 0.005)
    g.box(x0, y0 + 0.02, 1.0, x1, y1 - 0.02, 1.08, "planks", (1, 0.88, 0.72), 0.012)
    for x in (x0 + 0.08, x1 - 0.08):
        for y in (y0 + 0.08, y1 - 0.08):
            g.tube([(x, y, 0), (x + 0.01, y, 1.2), (x, y, 2.3)], 0.038, "bark", hexc("#a5895a"), 10)
    # shelves between the counter and the roof
    for z in (1.5, 1.95):
        g.box(x0 + 0.2, -0.28, z - 0.03, x1 - 0.2, 0.28, z, "planks", (0.9, 0.75, 0.55), 0.006)
    for x in (x0 + 0.2, x1 - 0.24):
        g.box(x, -0.28, 1.08, x + 0.04, 0.28, 2.25, "planks", (0.8, 0.66, 0.48), 0.006)
    g.box(x0 + 0.24, -0.01, 1.08, x1 - 0.24, 0.01, 2.25, "planks", (0.5, 0.4, 0.32), 0.003)
    for s in (1, -1):
        q = G()
        goods(q, R, "grocery", 0.0, L - 0.6, (1.09, 1.5, 1.95), 0.0)
        g.stamp(q, T((x0 + 0.3, -0.28, 0)) if s < 0 else T((x1 - 0.3, 0.28, 0)) @ RZ(math.pi))
        for i in range(int((L - 0.5) / 0.17)):  # strings of packets hanging at the front
            x, yy = x0 + 0.3 + i * 0.17, s * (D / 2 - 0.12)
            pc = R.choice(GOODS)
            for k in range(4):
                z = 2.2 - k * 0.13
                q4 = [(x, yy, z), (x + 0.11, yy, z), (x + 0.115, yy + 0.012 * s, z - 0.06), (x + 0.11, yy, z - 0.12), (x, yy, z - 0.12), (x - 0.005, yy + 0.012 * s, z - 0.06)]
                for o in (1, -1):
                    g.add(q4[::o], [(0, 1, 2, 3, 4, 5)], "plain", pc if k % 2 else mul(pc, 0.8))
    # the stove, the kettle, glasses on a tray
    kx = x0 + 0.5
    for s in (1, -1):
        g.lathe([(0.15, 0), (0.17, 0.1), (0.15, 0.14), (0.12, 0.14)], "clay", (0.45, 0.28, 0.2), 24, T((kx * s, s * -(D / 2 - 0.3), 1.08)))
        M = T((kx * s, s * -(D / 2 - 0.3), 1.22))
        g.lathe([(0.1, 0), (0.135, 0.03), (0.14, 0.09), (0.1, 0.16), (0.06, 0.18), (0.055, 0.19), (0.015, 0.205), (0.018, 0.23), (0.001, 0.235)], "steel", (0.62, 0.62, 0.64), 28, M)
        g.tube([M @ Vector(p) for p in ((0.12, 0, 0.06), (0.19, 0, 0.1), (0.21, 0, 0.17))], [0.022, 0.016, 0.012], "steel", (0.62, 0.62, 0.64), 10)
        g.tube([M @ Vector(p) for p in ((-0.11, 0, 0.13), (-0.13, 0, 0.26), (0, 0, 0.32), (0.13, 0, 0.26), (0.11, 0, 0.13))], 0.008, "steel", (0.4, 0.3, 0.2), 8)
        for i in range(8):
            A = T((s * (0.1 + (i % 4) * 0.1), -s * (D / 2 - 0.35 + 0.1 * (i // 4)), 1.09))
            g.lathe([(0.025, 0), (0.033, 0.09), (0.03, 0.09), (0.024, 0.01), (0.001, 0.01)], "pane", (0.62, 0.36, 0.16) if i % 3 else (0.75, 0.8, 0.8), 16, A)
        g.box(s * 0.04, -s * (D / 2 - 0.5), 1.08, s * 0.46, -s * (D / 2 - 0.2), 1.092, "steel", (0.7, 0.7, 0.72), 0.004)
    t = R.choice([(0.18, 0.4, 0.62), (0.75, 0.48, 0.18), (0.2, 0.46, 0.3)])  # tarpaulin
    u, v = np.linspace(-1, 1, 25), np.linspace(-1, 1, 21)[:, None]
    Z = 2.5 - 0.27 * np.abs(v) ** 1.15 - 0.03 * (1 - np.abs(np.cos(u * math.pi * 1.5))) * (1 - np.abs(v)) + 0.012 * np.sin(u * 17 + v * 5)
    P = np.stack([u * (L / 2 + 0.05) + 0 * v, v * (D / 2) + 0 * u, Z], -1)
    g.grid(P, "cloth", t)
    g.grid(P - [0, 0, 0.008], "cloth", mul(t, 0.6), flip=True)
    for s in (1, -1):
        g.tube([(x0 - 0.05, s * D / 2, 2.24), (x1 + 0.05, s * D / 2, 2.24)], 0.02, "bark", hexc("#a5895a"), 8)
    g.tube([(x0 - 0.05, 0, 2.48), (x1 + 0.05, 0, 2.48)], 0.022, "bark", hexc("#a5895a"), 8)
    return g


def crate(R, c=None, h=1.0):
    """A slatted crate on a 0.93 m base."""
    g, w = G(), 0.465
    col = (1, 0.92, 0.8) if c is None else c
    mt = "planks" if c is None else "carpaint"
    for z in np.arange(0.03, h - 0.1, 0.155 if c is None else 0.12):
        d = 0.13 if c is None else 0.085
        for s in (1, -1):
            k = R.uniform(0.85, 1.08)
            g.box(-w, s * (w - 0.025), z, w, s * w, z + d, mt, mul(col, k), 0.006)
            g.box(s * (w - 0.025), -w + 0.03, z, s * w, w - 0.03, z + d, mt, mul(col, k), 0.006)
    for x in (1, -1):
        for y in (1, -1):
            g.box(x * (w - 0.08), y * (w - 0.08), 0, x * (w - 0.02), y * (w - 0.02), h, mt, mul(col, 0.8), 0.006)
    if c is None:
        for s in (1, -1):
            g.box(-w, s * w, 0.02, w, s * (w + 0.018), 0.11, mt, mul(col, 0.9), 0.006)
            g.box(-w, s * w, h - 0.12, w, s * (w + 0.018), h - 0.03, mt, mul(col, 0.9), 0.006)
        for i in range(6):
            g.box(-w + i * 0.156, -w, h - 0.03, -w + i * 0.156 + 0.145, w, h, mt, mul(col, R.uniform(0.85, 1.08)), 0.006)
    else:  # bottles standing in it
        g.box(-w + 0.03, -w + 0.03, h - 0.22, w - 0.03, w - 0.03, h - 0.2, "plain", mul(col, 0.4))
        for i in range(8):
            for j in range(8):
                A = T((-0.385 + i * 0.11, -0.385 + j * 0.11, h - 0.2))
                g.lathe([(0.036, 0), (0.038, 0.1), (0.016, 0.16), (0.014, 0.18)], "pane", (0.12, 0.3, 0.16) if (i + j) % 3 else (0.35, 0.18, 0.08), 12, A)
                g.lathe([(0.018, 0.175), (0.018, 0.195)], "steel", (0.8, 0.2, 0.15), 10, A)
    return g


def brick_stack(L, D, H, R):
    g = G()
    n, m, k = int(L / 0.25), int(D / 0.125), int(round(H / 0.075))
    for z in range(k):
        lay = z % 2
        nx, ny = (n, m) if lay else (int(L / 0.125), int(D / 0.25))
        a, b = L / nx, D / ny
        for i in range(nx):
            for j in range(ny):
                if 0 < i < nx - 1 and 0 < j < ny - 1 and z < k - 1:
                    continue
                if z == k - 1 and R.random() < 0.25:
                    continue
                o = [R.uniform(-0.004, 0.004) for _ in range(2)]
                g.box(-L / 2 + i * a + 0.004 + o[0], -D / 2 + j * b + 0.004 + o[1], z * H / k, -L / 2 + (i + 1) * a - 0.004 + o[0], -D / 2 + (j + 1) * b - 0.004 + o[1], (z + 1) * H / k - 0.003, "brick", mul((1, 0.88, 0.8), R.uniform(0.75, 1.1)), 0.006)
    return g


def rings():
    """Two stacked manhole rings, 0.97 m radius."""
    g = G()
    for z in (0, 0.55):
        g.lathe([(0.93, z), (0.97, z + 0.03), (0.97, z + 0.44), (0.93, z + 0.46), (0.93, z + 0.52), (0.8, z + 0.52), (0.8, z + 0.02)], "cement", (0.98, 0.97, 0.94), 56)
    for a in (0.4, 2.5, 4.6):
        for z in (0.2, 0.75):
            g.tube([(math.cos(a - 0.08) * 0.96, math.sin(a - 0.08) * 0.96, z), (math.cos(a) * 1.0, math.sin(a) * 1.0, z + 0.05), (math.cos(a + 0.08) * 0.96, math.sin(a + 0.08) * 0.96, z)], 0.012, "steel", (0.4, 0.24, 0.16), 8)
    g.lathe([(0.8, 0.02), (0.001, 0.021)], "plain", (0.06, 0.055, 0.05), 32)
    return g


def jersey(col, L=1.94, w=0.92):
    """One concrete road barrier with its lifting eyes, slots and reflectors."""
    g, h = G(), w / 2
    prof = [(-h, 0.0), (-h, 0.08), (-h + 0.02, 0.1), (-h + 0.02, 0.28), (-0.2, 0.52), (-0.17, 0.58), (-0.14, 1.07), (-0.11, 1.1), (0.11, 1.1), (0.14, 1.07), (0.17, 0.58), (0.2, 0.52), (h - 0.02, 0.28), (h - 0.02, 0.1), (h, 0.08), (h, 0.0)]
    xs = [-L / 2, -L / 2 + 0.02, L / 2 - 0.02, L / 2]
    P = [[(x, y * (0.97 if i in (0, 3) else 1), z * (0.99 if i in (0, 3) else 1)) for y, z in prof] for i, x in enumerate(xs)]
    g.grid(np.array(P), "cement", col, flip=True)
    for row, k in ((P[0], 1), (P[3], -1)):
        g.add(row[::k], [tuple(range(len(prof)))], "cement", mul(col, 0.9))
    for x in (-0.6, 0.6):
        g.tube([(x - 0.06, 0, 1.09), (x - 0.05, 0, 1.16), (x + 0.05, 0, 1.16), (x + 0.06, 0, 1.09)], 0.01, "steel", (0.4, 0.24, 0.16), 8)
        for s in (1, -1):
            g.box(x - 0.05, s * 0.155, 0.8, x + 0.05, s * 0.175, 0.86, "pane", (0.75, 0.35, 0.05), 0.004)
    return g


# ================ far off: the metro train, the plane ================
def train():
    """Six silver cars with the line's green and red, 118 m, centred."""
    one, L = G(), 19.0
    st = [(-L / 2, 0.35, 1.9, 3.5, 1.34, 1.2), (-L / 2 + 0.2, 0.3, 1.9, 3.62, 1.4, 1.28), (L / 2 - 0.2, 0.3, 1.9, 3.62, 1.4, 1.28), (L / 2, 0.35, 1.9, 3.5, 1.34, 1.2)]
    tools = []
    for i in range(4):
        x = -L / 2 + (i + 0.5) * L / 4
        for s in (1, -1):
            tools += [G().rbox(x + d, s * 1.2, 1.75, x + d + 0.5, s * 1.7, 2.75, 0.06, "plain", (0, 0, 0), 3) for d in (-0.62, 0.12)]
            tools += [G().rbox(x + d, s * 1.2, 1.65, x + d + 1.05, s * 1.7, 2.7, 0.08, "plain", (0, 0, 0), 3) for d in (-2.0, 0.95)]
            tools += [G().box(x + d - 0.006, s * 1.2, 0.5, x + d + 0.006, s * 1.7, 3.1, "plain", (0, 0, 0), 0.001) for d in (-0.72, 0, 0.72)]
    one.stamp(cut(loft(st, 60, col=(0.76, 0.78, 0.8), mat="steel", soft=1), tools))
    one.stamp(loft(st, 20, inset=0.03, col=(0.06, 0.08, 0.1), mat="pane", soft=1))
    for s in (1, -1):
        for z0, z1, c in ((0.75, 0.93, (0.7, 0.12, 0.13)), (0.95, 1.22, (0.05, 0.4, 0.27))):
            for i in range(5):
                a, b = -L / 2 + (i - 0.5) * L / 4 + 0.75, -L / 2 + (i + 0.5) * L / 4 - 0.75
                one.box(max(a, -L / 2 + 0.2), s * 1.39, z0, min(b, L / 2 - 0.2), s * 1.412, z1, "carpaint", c, 0.004)
        for x in (-7, -5.2, 5.2, 7):
            one.stamp(tyre(0.4, 0.14), T((x, s * 0.75, 0.4)))
    for x in (-3.5, 3.5):
        one.rbox(x - 1.6, -0.9, 3.58, x + 1.6, 0.9, 3.85, 0.08, "carpaint", (0.6, 0.61, 0.62), 3)
    g = G()
    for i in range(6):
        g.stamp(one, T(((i - 2.5) * 19.7, 0, 0)))
        if i < 5:
            g.rbox((i - 2) * 19.7 - 0.45, -1.1, 0.6, (i - 2) * 19.7 + 0.45, 1.1, 3.3, 0.1, "rubber", (0.1, 0.1, 0.1), 3)
    return g


def plane():
    """A jet on its way down, 38 m long, wheels out."""
    g, W = G(), (0.92, 0.93, 0.94)
    p = [(0.05, -19), (0.5, -17.5), (1.3, -13), (1.85, -9.5), (2.0, -7), (2.0, 13), (1.85, 15.5), (1.5, 17.2), (0.9, 18.4), (0.35, 18.9), (0.01, 19)]
    q = np.array(p)
    z = np.linspace(-19, 19, 80)
    g.lathe([(float(np.interp(k, q[:, 1], q[:, 0])), float(k)) for k in z], "carpaint", W, 48, RY(math.pi / 2))
    def fin(pts, th, col, M=None):
        n = len(pts)
        h = G().prism(pts, -th / 2, th / 2, "z", "carpaint", col)
        g.stamp(h, M)
    for s in (1, -1):
        fin([(4.5, s * 1.6), (-3, s * 17), (-4.8, s * 17), (-3.5, s * 7), (-3.5, s * 1.6)], 0.28, (0.72, 0.74, 0.77), T((0, 0, -0.9)) @ RX(s * 0.09))
        fin([(-14, s * 0.6), (-17, s * 6), (-18.2, s * 6), (-17.8, s * 0.6)], 0.18, (0.72, 0.74, 0.77), T((0, 0, 0.7)))
        g.lathe([(0.75, 0), (0.95, 0.4), (0.98, 1.6), (0.8, 3.2), (0.45, 4.0)], "carpaint", (0.35, 0.37, 0.4), 36, T((3.6, s * 5.6, -2.0)) @ RY(-math.pi / 2))
        g.lathe([(0.7, 0.05), (0.2, 0.15), (0.001, -0.1)], "plain", (0.06, 0.06, 0.07), 24, T((3.6, s * 5.6, -2.0)) @ RY(-math.pi / 2))
        for x in (-2.6, -1.4):
            for y in (2.2, 2.9):
                g.stamp(tyre(0.55, 0.36), T((x, s * y, -3.9)))
        g.tube([(-2, s * 2.55, -1), (-2, s * 2.55, -3.8)], 0.14, "steel", (0.7, 0.7, 0.72), 12)
        for i in range(44):
            g.rbox(-9 + i * 0.52, s * 1.955, 0.35, -8.77 + i * 0.52, s * 1.985, 0.72, 0.01, "pane", (0.1, 0.13, 0.16), 3)
        g.stamp(tyre(0.4, 0.24), T((14, s * 0.25, -3.95)))
    fin([(-12.5, 1.6), (-17.2, 8.2), (-18.8, 8.2), (-18, 1.0)], 0.22, (0.1, 0.4, 0.29), RX(math.pi / 2))
    g.tube([(14, 0, -1.5), (14, 0, -3.9)], 0.1, "steel", (0.7, 0.7, 0.72), 12)
    g.rbox(16.4, -1.1, 0.55, 17.6, 1.1, 1.15, 0.25, "pane", (0.08, 0.1, 0.12), 5)
    return g
