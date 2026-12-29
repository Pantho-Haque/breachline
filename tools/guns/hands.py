"""The player's own hands, for the guns: Delivery Bhai's full-detail arms, and a solver that lays a palm on a part and closes the
fingers until they touch it. Same solver as tools/charge/animate.py (which runs as one script, so it can't be imported);
here the rig is turned to face +y, the way the barrels point."""
import bmesh, bpy, glob, math, os
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
CAST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/cast")
R = math.radians; P = "mixamorig:"; FINGERS = ("Index", "Middle", "Ring", "Pinky")
hero = rig = None; rest, parent, rel, order, HANDS = {}, {}, {}, [], {}
head = lambda n: rest[P + n].translation.copy()
RELAX = {"Index": (0.04, 0.22, 0.30, 0.18), "Middle": (0, 0.30, 0.36, 0.22), "Ring": (-0.03, 0.36, 0.40, 0.25), "Pinky": (-0.08, 0.42, 0.42, 0.26), "Thumb": (0.35, 0.05, 0.15, 0.15)}
OPENED = {"Index": (0.09, 0.06, 0.16, 0.08), "Middle": (0.02, 0.08, 0.18, 0.1), "Ring": (-0.05, 0.12, 0.2, 0.1), "Pinky": (-0.14, 0.16, 0.2, 0.1), "Thumb": (0.15, -0.12, 0.0, 0.05)}
LIMIT = {"Thumb": (0.95, 0.9, 1.1)}


def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; return m, t, t.nodes["Principled BSDF"]


def new_thumbs(o):
    """Posing this body's arms straight had folded the skin over at the root of the thumb. The model it was made from (same points, same order) has a sound
    thumb: that hand is laid over this one, its thumb taken, and the thumb's bones moved to the new joints."""
    me = o.data; names = {g.index: g.name for g in o.vertex_groups}; now = np.array([v.co for v in me.vertices])
    with open(glob.glob(bpy.utils.user_resource("EXTENSIONS") + "/*/mpfb/data/3dobjs/base.obj")[0]) as f: was = np.array([[float(x) for x in l.split()[1:4]] for l in f if l.startswith("v ")])
    assert len(was) == len(now), "the base model has other points"
    w = [{names[g.group]: g.weight for g in v.groups} for v in me.vertices]; joints = {}
    near = [[] for _ in now]
    for e in me.edges: a, b = e.vertices; near[a].append(b); near[b].append(a)
    for side, c in (("Left", "l"), ("Right", "r")):
        skin = [i for i, g in enumerate(w) if "body" in g and any(side + "Hand" in n for n in g)]
        thumb = {i for i in skin if sum(x for n, x in w[i].items() if "Thumb" in n) > 0.01}
        for _ in range(3): thumb |= {k for i in thumb for k in near[i]}
        bones = lambda i: {n: x for n, x in w[i].items() if n.startswith(P)}
        palm = [i for i in skin if i not in thumb and max(bones(i), key=bones(i).get) == P + side + "Hand"]; assert len(palm) > 40, f"{side}: only {len(palm)} palm points"
        a, b = was[palm], now[palm]; ca, cb = a.mean(0), b.mean(0); u, d, vt = np.linalg.svd((b - cb).T @ (a - ca)); f = np.diag([1, 1, np.sign(np.linalg.det(u @ vt))])
        turn = u @ f @ vt; size = (d * np.diag(f)).sum() / ((a - ca) ** 2).sum(); fit = lambda x: (x - ca) @ turn.T * size + cb
        off = np.linalg.norm(fit(a) - b, axis=1).mean(); shift = {i: now[i] - fit(was[i]) for k in thumb for i in (k, *near[k]) if i not in thumb}
        mean = np.mean(list(shift.values()), 0); shift |= {i: mean for i in thumb}  # what the two hands differ by, spread smoothly across the thumb
        for _ in range(200): shift |= {i: np.mean([shift[k] for k in near[i]], 0) for i in thumb}
        for i in thumb: me.vertices[i].co = fit(was[i]) + shift[i]
        for n in range(1, 5): joints[side, n] = Vector(fit(was[[i for i, g in enumerate(w) if f"joint-{c}-finger-1-{n}" in g]]).mean(0) + mean)
        print(f"{side} thumb: {len(thumb)} points, the two palms {off * 1000:.1f} mm apart on average")
    bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode="EDIT")
    for (side, n), at in joints.items():
        if n < 4: b = rig.data.edit_bones[f"{P}{side}HandThumb{n}"]; b.use_connect = False; b.head = at; b.tail = joints[side, n + 1]
    bpy.ops.object.mode_set(mode="OBJECT")


def fine_arms(cut=0.37):
    """The forearms and hands from the full-detail body (clean quads, real nails) in place of the game's reduced skin, cut inside the sleeve."""
    o = bpy.data.objects["rider_body"]; o.name = "rider_arms"; o.hide_set(False); o.hide_viewport = o.hide_render = False; me = o.data; new_thumbs(o)
    real = o.vertex_groups["body"].index; bm = bmesh.new(); bm.from_mesh(me); layer = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if real not in v[layer] or abs(v.co.x) < cut], context="VERTS"); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    m, t, b = nodes("rider_fine_skin"); n, l = t.nodes, t.links; img = n.new("ShaderNodeTexImage")
    img.image = bpy.data.images.load(os.path.join(CAST, "../downloads/makehuman-system/data/skins/young_asian_male/young_lightskinned_male_diffuse3.png")); img.image.pack()
    mix = n.new("ShaderNodeMix"); mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"; mix.inputs[0].default_value = 1; l.new(img.outputs[0], mix.inputs[6]); mix.inputs[7].default_value = (0.50, 0.405, 0.35, 1); l.new(mix.outputs[2], b.inputs["Base Color"])
    co = n.new("ShaderNodeTexCoord"); pores = n.new("ShaderNodeTexVoronoi"); pores.inputs["Scale"].default_value = 620; l.new(co.outputs["Object"], pores.inputs["Vector"])
    fine = n.new("ShaderNodeBump"); fine.inputs["Strength"].default_value, fine.inputs["Distance"].default_value = 0.16, 0.0005; l.new(pores.outputs[0], fine.inputs["Height"])
    grey = n.new("ShaderNodeRGBToBW"); l.new(img.outputs[0], grey.inputs[0]); lines = n.new("ShaderNodeBump"); lines.inputs["Strength"].default_value, lines.inputs["Distance"].default_value = 0.5, 0.0012; l.new(grey.outputs[0], lines.inputs["Height"]); l.new(fine.outputs[0], lines.inputs["Normal"]); l.new(lines.outputs[0], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.52; b.inputs["Subsurface Weight"].default_value = 0.12; b.inputs["Subsurface Radius"].default_value = (0.008, 0.003, 0.0015)
    me.materials.clear(); me.materials.append(m)
    skin = bpy.data.objects["rider_skin"]; bm = bmesh.new(); bm.from_mesh(skin.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs(v.co.x) > cut + 0.02], context="VERTS"); bm.to_mesh(skin.data); bm.free()


def ease_weights(o, lo=0.735, hi=0.86, rounds=4):
    """Spreads the bones' pull evenly over the wrist and the root of the thumb (rest x from lo to hi), where the model's jumps from one bone to the next and folds a slit into the skin."""
    me = o.data; near = {v.index: [] for v in me.vertices}
    for e in me.edges: a, b = e.vertices; near[a].append(b); near[b].append(a)
    w = {v.index: {g.group: g.weight for g in v.groups} for v in me.vertices if abs(v.co.x) > lo - 0.05}
    area = [i for i in w if lo < abs(me.vertices[i].co.x) < hi]
    for _ in range(rounds):
        new = {}
        for i in area:
            q = [w[k] for k in near[i] if k in w]; sums = {}
            for one, share in [(w[i], 0.5), *[(x, 0.5 / len(q)) for x in q]]:
                for g, x in one.items(): sums[g] = sums.get(g, 0) + x * share
            new[i] = sums
        w.update(new)
    for i in area:
        top = sorted(w[i].items(), key=lambda x: -x[1])[:4]; total = sum(x for _, x in top)  # four bones a point, as the game has
        for g in o.vertex_groups: g.remove([i])
        for g, x in top: o.vertex_groups[g].add([i], x / total, "REPLACE")


def frame(d, pole):
    d = d.normalized(); y = (pole - d * pole.dot(d)).normalized(); return Matrix((d, y, d.cross(y))).transposed()


def limb(a, target, l1, l2, d1, d2, rest_pole, pole):
    """Two bones from a to target: their turns from rest, and how far short the target is."""
    v = target - a; dist = min(v.length, (l1 + l2) * 0.9985); d = v.normalized(); short = v.length - dist
    k = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist); h = math.sqrt(max(0, l1 * l1 - k * k)); side = (pole - d * pole.dot(d)).normalized()
    mid = a + d * k + side * h; end = a + d * dist
    q = lambda now, was: (frame(now, side) @ frame(was, rest_pole).transposed()).to_quaternion()
    return q(mid - a, d1), q(end - mid, d2), mid, short


class Hand:
    """One hand's rest shape: fingers point along f, the palm looks along p."""
    def __init__(s, side):
        s.side, s.s = side, 1 if side == "Left" else -1  # s: which hand; the rig is turned to face +y, so its left is -x
        s.f = Vector((-s.s, 0, 0)); s.wrist = head(side + "Hand")
        s.t = head(side + "HandIndex1") - head(side + "HandPinky1"); s.t = (s.t - s.f * s.t.dot(s.f)).normalized()  # the knuckle line: this rig's hands are rolled forward at rest
        s.p = s.t.cross(s.f) * s.s; s.p = s.p if s.p.z < 0 else -s.p
        s.chain = {n: [head(f"{side}Hand{n}{i}") for i in (1, 2, 3)] for n in (*FINGERS, "Thumb")}
        for n, c in s.chain.items():
            c.append(c[2] + (c[2] - c[1]).normalized() * (0.026 if n == "Thumb" else {"Index": 0.021, "Middle": 0.0225, "Ring": 0.0215, "Pinky": 0.018}[n]))
        s.rad = {"Index": 0.0083, "Middle": 0.0085, "Ring": 0.008, "Pinky": 0.007, "Thumb": 0.0098}
        td = (s.chain["Thumb"][2] - s.chain["Thumb"][1]).normalized(); s.bend = {n: s.f.cross(s.p) for n in FINGERS}; s.bend["Thumb"] = td.cross((s.p * 0.75 - s.t * 0.65).normalized()).normalized()

    def turn(s, f, p):
        """The turn that points the fingers along f with the palm looking along p (as near as square allows)."""
        f = Vector(f).normalized(); p = Vector(p); p = (p - f * p.dot(f)).normalized()
        return (Matrix((f, p, f.cross(p))).transposed() @ Matrix((s.f, s.p, s.f.cross(s.p)))).to_quaternion()

    def joints(s, n, ang):
        """Local turns (rest space) of one finger's three bones. ang: spread (thumb: across the palm), then three bends."""
        axis = s.bend[n]; spread = Quaternion(s.f if n == "Thumb" else s.p, ang[0] * s.s)
        return [spread @ Quaternion(axis, ang[1]), Quaternion(axis, ang[2]), Quaternion(axis, ang[3])]

    def points(s, n, ang, q, w):
        """The finger's joints and tip in the space the hand's turn q and wrist w are given in."""
        c = s.chain[n]; out = [w + q @ (c[0] - s.wrist)]; acc = q.copy()
        for i, j in enumerate(s.joints(n, ang)): acc = acc @ j; out.append(out[-1] + acc @ (c[i + 1] - c[i]))
        return out


def close(h, tree, q, w, start=OPENED, skip=(), thumb=0.35, gap=0.0):
    """Closes each finger joint by joint until its pad rests on the solid."""
    out = {}
    for n in (*FINGERS, "Thumb"):
        a = list(start[n]); 
        if n == "Thumb": a[0] = thumb
        if n in skip: out[n] = tuple(a); continue
        lim = LIMIT.get(n, (1.5, 1.8, 1.15)); rate = (1.0, 0.8, 0.8) if n == "Thumb" else (0.9, 1.0, 0.6); free = [True] * 3; touched = False; r = h.rad[n] + gap
        def hit():
            pts = h.points(n, a, q, w)
            for i in range(max([-1, *[j for j in range(3) if not free[j]]]) + 1 if touched else 0, 3):  # what already rests on it stays
                for k in range(1, 6):
                    x = pts[i].lerp(pts[i + 1], k / 5); rr = r * (0.92 if i == 2 and k == 5 else 1)
                    d = tree.find_nearest(x, 0.05)
                    if d[0] is not None and d[3] < rr: return i
            return None
        if n == "Thumb":  # start from the nearest spread that is clear of the part
            for d in (0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5, -0.7, 0.7):
                a[0] = thumb + d
                if hit() is None: break
        for _ in range(160):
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


class Solid:
    """Signed distance (m, below 0 inside) to a group of closed shapes, remembered on a 1 mm grid."""
    def __init__(s, trees): s.trees, s.memo = trees, {}  # trees: (BVH, low corner, high corner)
    def at(s, p):
        k = (round(p.x * 1000), round(p.y * 1000), round(p.z * 1000)); v = s.memo.get(k)
        if v is None:
            v = 0.03; c = Vector(k) * 0.001
            for t, lo, hi in s.trees:
                if any(c[i] < lo[i] - 0.03 or c[i] > hi[i] + 0.03 for i in range(3)): continue
                d = t.find_nearest(c, 0.03)[3]
                if d is None: continue
                v = min(v, -d if all(lo[i] <= c[i] <= hi[i] for i in range(3)) and within(t, c) else d)
            s.memo[k] = v
        return v
    def near(s, c, r=0.16):
        n = Solid([t for t in s.trees if all(t[1][i] - r < c[i] < t[2][i] + r for i in range(3))]); n.memo = s.memo; return n
    def crossed(s, a, b):
        """True when the line between two joints goes through a wall (a hollow receiver's inside counts as outside)."""
        n = max(1, int((b - a).length / 0.0015)); return any(s.at(a.lerp(b, k / n)) < 0 for k in range(n + 1))
def within(tree, p):
    """Odd crossings on most of three rays: inside, whichever way the faces look."""
    odd = 0
    for d in (Vector((0.31, 0.93, 0.19)), Vector((-0.83, 0.21, 0.52)), Vector((0.27, -0.35, -0.90))):
        q, n = p.copy(), 0
        while n < 40:
            hit = tree.ray_cast(q, d)[0]
            if hit is None: break
            n += 1; q = hit + d.normalized() * 1e-6
        odd += n % 2
    return odd >= 2


SCORE = [0.0]  # how badly the last hold fits: lower is better
GIVE = 0.0012  # skin gives this much under a firm hold
# What a hand does (degrees). A power grip bends knuckle, middle and end joint about 33-73, 36-86 and 20-61 (Hume 1990); the end joint follows
# the middle one, the fingers lie side by side, and the wrist stays near straight: a little back, a little to the little finger's side.
CURL = {"Index": (42, 52), "Middle": (48, 56), "Ring": (52, 58), "Pinky": (54, 56)}
WRIST = ((-32, 10), (-20, 10))  # easy bend (back, to the palm) and side (little finger, thumb)


class Lattice:
    """A Solid's distances on a 2 mm lattice, blended between its points, many at once; each point is worked out when first asked for."""
    N, STEP = 160, 0.002
    def __init__(s, solid, c): s.solid = solid.near(c, 0.17); s.low = np.round(np.array(c) / s.STEP) - s.N // 2; s.v = np.full((s.N,) * 3, np.nan)
    def at(s, p):
        g = np.clip(p / s.STEP - s.low, 0, s.N - 1.001); i = g.astype(int); f = g - i; out = 0
        for k in range(8):
            d = np.array((k & 1, k >> 1 & 1, k >> 2)); j = i + d; x = s.v[j[..., 0], j[..., 1], j[..., 2]]; lost = np.isnan(x)
            if lost.any():
                for u in np.unique(j[lost], axis=0): s.v[tuple(u)] = s.solid.at(Vector((u + s.low) * s.STEP))
                x = s.v[j[..., 0], j[..., 1], j[..., 2]]
            out = out + x * np.prod(np.where(d, f, 1 - f), axis=-1)
        return out


def spin(axis, a):
    """Turns about one axis by many angles."""
    a = np.asarray(a); x, y, z = axis; K = np.array(((0, -z, y), (z, 0, -x), (-y, x, 0))); return np.eye(3) + np.sin(a)[..., None, None] * K + (1 - np.cos(a))[..., None, None] * (K @ K)
def spins(v):
    """Turns given as axis times angle, many at once."""
    a = np.linalg.norm(v, axis=-1); u = v / np.maximum(a, 1e-9)[..., None]; K = np.zeros((*a.shape, 3, 3)); K[..., 0, 1], K[..., 0, 2], K[..., 1, 2] = -u[..., 2], u[..., 1], -u[..., 0]; K = K - np.swapaxes(K, -1, -2)
    return np.eye(3) + np.sin(a)[..., None, None] * K + (1 - np.cos(a))[..., None, None] * (K @ K)


def settle(h, touch, avoid, q, w, bends, skip=(), thumb_to=None, trigger=None, fore=None, loose=(12, 12), thumb=0.3, along=None, beyond=(), web=None, strain=0.6, rounds=45):
    """The whole hand at once (place, turn and all twenty joints), by least squares: pads and palm on the part, nothing inside it, fingers side by side,
    joints and wrist where a hand's are. fore: the way from the wrist to the elbow, if it matters. trigger: where the index's tip goes. loose: how far (mm, degrees) it may stray.
    beyond: planes (normal, mm along it) the thumb's end joint and tip lie past, so that it closes on the other side of the part. web: how high (mm) the thumb's root knuckle sits at least, so that the hand rides high on a grip."""
    names = (*FINGERS, "Thumb"); Q = np.array(q.to_matrix()); W = np.array(w); mid = w + q @ (h.f * 0.09); T, A = Lattice(touch, mid), Lattice(avoid, mid); arr = lambda v: np.array(v, float)
    chain = {n: arr([c - h.wrist for c in h.chain[n]]) for n in names}; skin = {n: [arr(h.skin[f"{n}{i}"]) for i in (1, 2, 3)] for n in names}; palm = arr(h.skin["Hand"]); f, p, t = arr(h.f), arr(h.p), arr(h.t); pads = {}
    for n in names:
        d = arr((h.chain[n][2] - h.chain[n][1]).normalized()); up = np.cross(arr(h.bend[n]), d); up /= np.linalg.norm(up); pads[n] = [(lambda x: x > x.max() * 0.55)(v @ up) for v in skin[n]]
    low = palm @ p; front = palm @ f; across = palm @ t; face = low > np.quantile(low, 0.62); far = front > np.quantile(front[face], 0.5); inner = across > np.median(across[face]); spots = [m for m in (face & far & inner, face & far & ~inner, face & ~far & inner, face & ~far & ~inner) if m.any()]
    x0 = np.concatenate([np.zeros(6), *[bends[n] for n in names]]); fixed = [i for k, n in enumerate(names) if n in skip and not (n == "Index" and trigger) for i in range(6 + 4 * k, 10 + 4 * k)]; free = [i for i in range(26) if i not in fixed]; deg = 180 / math.pi
    if along is not None: along = arr(along)
    def cost(X):  # X: many guesses at once -> their misfits, in about millimetres
        B = len(X); out = []; add = lambda r, k=1.0: out.append(np.asarray(r).reshape(B, -1) * k); M = spins(X[:, 3:6]) @ Q; w_ = W + X[:, :3]; joints = {}
        sat = lambda d: np.maximum(d, 0) / (1 + np.maximum(d, 0) / 9); press = lambda d: np.maximum(d, 0) / (1 + np.maximum(d, 0) / 40); inside = lambda v: add(np.maximum(0, -(np.minimum(A.at(v), T.at(v)) + GIVE) * 1000), 2.0)
        P_ = w_[:, None] + palm @ np.swapaxes(M, 1, 2); inside(P_)
        for m in spots: add(sat(T.at(P_[:, m]).min(1) * 1000), 0.7)
        for k, n in enumerate(names):
            a = X[:, 6 + 4 * k:10 + 4 * k]; c = chain[n]; acc = M @ spin(f if n == "Thumb" else p, a[:, 0] * h.s); at = w_ + (M @ c[0]); pts = [at]; g = []
            for i in range(3):
                acc = acc @ spin(arr(h.bend[n]), a[:, i + 1]); v = at[:, None] + skin[n][i] @ np.swapaxes(acc, 1, 2); inside(v)
                g.append(T.at(v[:, pads[n][i]]).min(1) * 1000); at = at + acc @ (c[i + 1] - c[i]); pts.append(at)
            line = np.stack([pts[i] * (1 - k / 4) + pts[i + 1] * k / 4 for i in range(3) for k in range(1, 5)], 1); add(np.maximum(0, h.rad[n] * 650 - np.minimum(A.at(line), T.at(line)) * 1000), 1.5)  # nor does a bone cross a wall into a hollow part
            joints[n] = pts; A0, A1, A2, A3 = (a[:, i] * deg for i in range(4))
            if n == "Thumb":
                add(press(np.stack(g[1:], 1)), 0.6) if thumb_to is None else add((pts[3] - arr(thumb_to)) * 1000, 0.5); add(press(g[2]), 0.6)
                if web is not None: add(np.maximum(0, web - pts[1][:, 2] * 1000), 0.8)
                for m, at_ in beyond: add(np.maximum(0, at_ - np.stack(pts[2:], 1) @ arr(m) * 1000), 0.5)
                add((A0 - thumb * deg) / 22); add((A1 - 8) / 20); add((A2 - 18) / 16); add((A3 - 22) / 16); lim = ((-55, 65), (-28, 50), (-4, 55), (-8, 70))
            elif n == "Index" and trigger is not None: add((pts[3] - arr(trigger)) * 1000, 0.8); add(A0 / 6); add((A1 - 25) / 18); add((A2 - 48) / 18); add((A3 - 0.45 * A2) / 7); lim = ((-14, 14), (-10, 80), (5, 95), (0, 55))
            else:
                if n not in skip: add(sat(g[0]), 0.45); add(sat(g[1]), 1.0); add(sat(g[2]), 1.2)
                add(A0 / 4); add((A1 - CURL[n][0]) / 20); add((A2 - CURL[n][1]) / 20); add((A3 - 0.6 * A2) / 6); lim = ((-14, 14), (-10, 85), (0, 98), (0, 68))
            for v, (lo, hi) in zip((A0, A1, A2, A3), lim): add(np.maximum(0, lo - v) + np.maximum(0, v - hi), 0.8)
        seg = lambda n, c: joints[n][c // 2] * (1 - c % 2 / 2) + joints[n][min(3, c // 2 + 1)] * (c % 2 / 2)
        for n, m in (("Index", "Middle"), ("Middle", "Ring"), ("Ring", "Pinky"), ("Thumb", "Index"), ("Thumb", "Middle"), ("Thumb", "Ring")):  # no finger inside another; neighbours lie together
            u = np.stack([seg(n, c) for c in range(1 if n != "Thumb" else 3, 7)], 1); v = np.stack([seg(m, c) for c in range(1, 7)], 1); d = np.linalg.norm(u[:, :, None] - v[:, None], axis=-1) * 1000; r = (h.rad[n] + h.rad[m]) * 1000 * 0.95
            add(np.maximum(0, r - d.min(2)), 1.2)
            if n != "Thumb" and not (n == "Index" and (trigger or "Index" in skip)): add(np.maximum(0, d[:, -2:].min(2) - r - 2.5), 0.6)
        for n, m in (("Index", "Middle"), ("Middle", "Ring"), ("Ring", "Pinky")):
            if n in skip or (n == "Index" and trigger is not None): continue
            i, j = (6 + 4 * names.index(z) for z in (n, m)); add((X[:, i + 1:i + 3] - X[:, j + 1:j + 3]) * deg / 10)
        D_ = X[:, :3] * 1000
        if along is not None: D_ = D_ + (D_ @ along)[:, None] * along * (0.3 - 1)
        add(D_ / loose[0]); add(X[:, 3:6] * deg / loose[1])
        if fore is not None:
            v = -arr(fore) / np.linalg.norm(arr(fore)); v = np.einsum("bij,i->bj", M, v); bend, side = np.arctan2(-(v @ p), v @ f) * deg, np.arctan2(-(v @ t), v @ f) * deg
            for y, (lo, hi) in zip((bend, side), WRIST): add(np.maximum(0, lo - y) + np.maximum(0, y - hi), strain)
        return np.concatenate(out, 1)
    def solve(x):
        lam = 1.0; r = cost(x[None])[0]; c = r @ r; E = np.zeros((len(free), 26)); eps = np.array([2e-4] * 3 + [4e-3] * 23)
        for k, i in enumerate(free): E[k, i] = eps[i]
        size = np.array([0.01] * 3 + [0.2] * 23)[free]  # so that a centimetre and ten degrees weigh the same
        for _ in range(rounds):
            J = ((cost(x + E) - r) / eps[free][:, None]).T * size; H, g = J.T @ J, J.T @ r; ok = False
            for _ in range(5):
                step = np.linalg.solve(H + lam * np.diag(np.diag(H) + 1e-3), -g) * size; y = x.copy(); y[free] += np.clip(step, -0.35 * size / 0.2 * 0.6, 0.35 * size / 0.2 * 0.6); r2 = cost(y[None])[0]; c2 = r2 @ r2
                if c2 < c: ok = c - c2 > c * 1e-4; x, r, c = y, r2, c2; lam = max(lam / 4, 1e-4); break
                lam *= 5
            if not ok: break
        return x, c
    if thumb_to is not None:  # the thumb starts on its own side of the part: it can't be pushed through it later
        i = 6 + 4 * 4; grid = np.radians(np.array(np.meshgrid(range(-20, 66, 9), range(-28, 51, 11), range(0, 51, 12), range(0, 61, 15))).reshape(4, -1).T); acc = Q @ spin(f, grid[:, 0] * h.s); at = np.broadcast_to(W + Q @ chain["Thumb"][0], (len(grid), 3)); deep = 0
        for k in range(3):
            acc = acc @ spin(arr(h.bend["Thumb"]), grid[:, k + 1]); on = at + acc @ (chain["Thumb"][k + 1] - chain["Thumb"][k])
            for j in (0.25, 0.5, 0.75, 1): deep = deep + np.maximum(0, h.rad["Thumb"] * 650 - np.minimum(A.at(at + (on - at) * j), T.at(at + (on - at) * j)) * 1000)
            at = on
        far_ = np.linalg.norm(at - arr(thumb_to), axis=1) * 1000 + deep + sum(3 * np.maximum(0, d_ - at @ arr(m_) * 1000) for m_, d_ in beyond); x0[i:i + 4] = grid[np.argmin(far_)]
    starts = [x0]
    for deep in (0.75, 1.25):  # from looser and tighter curls too
        y = x0.copy()
        for k, n in enumerate(names[:4]):
            if 6 + 4 * k in free: y[7 + 4 * k:10 + 4 * k] = np.radians((CURL[n][0], CURL[n][1], CURL[n][1] * 0.6)) * deep
        starts.append(y)
    x, c = min((solve(y) for y in starts), key=lambda r: r[1]); SCORE[0] = float(c); M = Matrix(spins(x[None, 3:6])[0].tolist()).to_quaternion() @ q
    return M, w + Vector(x[:3]), {n: tuple(float(v) for v in x[6 + 4 * k:10 + 4 * k]) for k, n in enumerate(names)}


def load(scene):
    """Brings the arms in and measures them."""
    global hero, rig
    with bpy.data.libraries.load(os.path.join(CAST, "cast.blend")) as (src, got): got.collections = ["rider"]
    hero = got.collections[0]; hero.name = "Arms"; scene.collection.children.link(hero); rig = bpy.data.objects["rider_rig"]; bpy.context.view_layer.update()
    if rig.animation_data: rig.animation_data_clear()
    for b in rig.pose.bones: b.custom_shape = None; b.rotation_mode = "QUATERNION"
    fine_arms(); ease_weights(bpy.data.objects["rider_arms"])
    for o in [o for o in hero.all_objects if o.type == "MESH"]:
        if o.name != "rider_arms" and "watch" not in o.name: bpy.data.objects.remove(o); continue
        for m in o.modifiers:
            if m.type == "ARMATURE": m.use_deform_preserve_volume = True
        if "watch" in o.name: continue
        lengthen(o)
        m = o.modifiers.new("smooth", "SUBSURF"); m.levels, m.render_levels = 1, 2
        bones = {b.name for b in rig.data.bones}; every = {g.index for g in o.vertex_groups if g.name in bones}; ids = {g.index for g in o.vertex_groups if g.name in bones and ("Arm" in g.name or "Hand" in g.name)}; g = o.vertex_groups.new(name="arms")
        g.add([v.index for v in o.data.vertices if sum(w.weight for w in v.groups if w.group in ids) > 0.45 * sum(w.weight for w in v.groups if w.group in every)], 1.0, "REPLACE")
        k = o.modifiers.new("only arms", "MASK"); k.vertex_group = "arms"; o.modifiers.move(len(o.modifiers) - 1, 0)
    turn = Matrix.Rotation(math.pi, 4, "Z"); rig.matrix_world = turn
    for b in rig.data.bones: rest[b.name] = turn @ b.matrix_local; parent[b.name] = b.parent.name if b.parent else None; order.append(b.name)
    for n in order: rel[n] = rest[parent[n]].inverted() @ rest[n] if parent[n] else b_local(n)
    HANDS.update(Right=Hand("Right"), Left=Hand("Left")); bpy.context.view_layer.update(); o = bpy.data.objects["rider_arms"]; names = {g.index: g.name[len(P):] for g in o.vertex_groups if g.name.startswith(P)}; got = {}
    for v in o.data.vertices:
        b = max(((g.weight, names[g.group]) for g in v.groups if g.group in names), default=(0, ""))[1]
        if "Hand" in b: got.setdefault(b, []).append(o.matrix_world @ v.co)
    for side, h in HANDS.items():  # the hand's own skin, from each bone's joint
        h.skin = {}
        for b, vs in got.items():
            if not b.startswith(side): continue
            k = b[len(side) + 4:] or "Hand"; at = head(b); keep = 70 if k == "Hand" else 26
            if k != "Hand" and k[-1] == "4": continue
            h.skin[k] = [v - at for v in vs[::max(1, len(vs) // keep)]]
def lengthen(o, more=0.22, hem=0.20):
    """The cut ends of the upper arms run on a little past the shoulder, straight with the arm, inside a T-shirt's sleeve: seen from the side in Blender
    they end like a dressed arm, and in the player's own view the end never shows. hem: the sleeve's edge, this far from the shoulder."""
    bones = {b.name for b in rig.data.bones}; name = {g.index: g.name for g in o.vertex_groups if g.name in bones}; bm = bmesh.new(); bm.from_mesh(o.data); dl = bm.verts.layers.deform.verify(); inv = o.matrix_world.inverted() @ rig.matrix_world
    arm = lambda v: sum(w for i, w in v[dl].items() if "Arm" in name.get(i, "") or "Hand" in name.get(i, "")) > 0.45 * sum(w for i, w in v[dl].items() if i in name)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not arm(v)], context="VERTS")
    cloth, t, b = nodes("sleeve"); b.inputs["Base Color"].default_value = (0.022, 0.026, 0.034, 1); b.inputs["Roughness"].default_value = 0.92; o.data.materials.append(cloth)
    for side in ("Left", "Right"):
        b, g = rig.data.bones[P + side + "Arm"], o.vertex_groups[P + side + "Arm"].index; head, away = inv @ b.head_local, (inv.to_3x3() @ (b.head_local - b.tail_local)).normalized()
        for v in bm.verts:  # the shoulder moves with the arm: nothing is left for it to bend against
            d = v[dl]; x = sum(w for i, w in d.items() if name.get(i, "") in (P + side + "Shoulder", P + "Spine2", P + "Spine1"))
            if x: [d.pop(i) for i in [i for i in d.keys() if name.get(i, "") in (P + side + "Shoulder", P + "Spine2", P + "Spine1")]]; d[g] = d.get(g, 0) + x
        ring = [e for e in bm.edges if e.is_boundary and all((v.co - head).length < 0.2 for v in e.verts)]
        for _ in range(3):
            new = bmesh.ops.extrude_edge_only(bm, edges=ring)["geom"]
            for v in new:
                if isinstance(v, bmesh.types.BMVert): v.co += away * more / 3; v[dl].clear(); v[dl][g] = 1.0
            ring = [e for e in new if isinstance(e, bmesh.types.BMEdge) and e.is_boundary]
        bmesh.ops.holes_fill(bm, edges=ring); bm.normal_update()
        got = bmesh.ops.duplicate(bm, geom=[f for f in bm.faces if all((v.co - head).dot(-away) < hem and (v.co - head).length < 0.3 for v in f.verts)])["geom"]; bm.normal_update()
        out = {v: v.normal.copy() for v in got if isinstance(v, bmesh.types.BMVert)}
        for v in {v for e in got if isinstance(e, bmesh.types.BMEdge) and e.is_boundary for v in e.verts}: v.co += away * ((v.co - head).dot(-away) - hem)  # a straight hem
        for v in out: v.co += out[v] * (0.006 + 0.004 * max(0, min(1, 1 + (v.co - head).dot(-away) / hem)))
        for f in got:
            if isinstance(f, bmesh.types.BMFace): f.material_index = len(o.data.materials) - 1; f.smooth = True
        edge = [e for e in got if isinstance(e, bmesh.types.BMEdge) and e.is_boundary]; bm.normal_update(); turned = bmesh.ops.extrude_edge_only(bm, edges=edge)["geom"]
        bm.normal_update()
        for v in turned:  # the hem turns in
            if isinstance(v, bmesh.types.BMVert): v.co -= v.normal * 0.007 - away * 0.004
        print("arm end", side, len(ring))
    bm.to_mesh(o.data); bm.free()
def b_local(n): return rig.data.bones[n].matrix_local.copy()


def reach(h, tip, q, w, n="Index", start=(0.0, 0.5, 0.6, 0.3), bias=0.0012):
    """The bends that put one finger's tip on a point, as near a relaxed curl as they can."""
    a = list(start); tip = Vector(tip); cost = lambda a: (h.points(n, a, q, w)[3] - tip).length + bias * (abs(a[0]) * 2 + abs(a[3] - a[2] * 0.55) + abs(a[1] - 0.45) * 0.5)
    lim = ((-0.35, 0.35), (-0.25, 1.5), (0, 1.8), (0, 1.1)) if n != "Thumb" else ((-1.0, 1.2), (-0.5, 0.95), (-0.2, 0.9), (-0.2, 1.1)); step = 0.25; best = cost(a)
    while step > 0.002:
        better = False
        for i in range(4):
            for d in (step, -step):
                b = list(a); b[i] = max(lim[i][0], min(lim[i][1], b[i] + d)); c = cost(b)
                if c < best - 1e-9: a, best, better = b, c, True
        if not better: step /= 2
    return tuple(a), (h.points(n, a, q, w)[3] - tip).length


BEND = {}
def elbow(side, w, q, shoulder, pole, ulnar=WRIST[1][0]):
    """Where the elbow and the shoulder go for a wrist at w turned by q. A far reach carries the shoulder (out of view) along."""
    h = HANDS[side]; up, fo = lengths(side); a = Vector(shoulder); v = w - a; far = (up.length + fo.length) * 0.95
    if v.length > far: a = a + v.normalized() * (v.length - far)
    mid = limb(a, w, up.length, fo.length, up, fo, Vector((0, -1, 0)), Vector(pole))[2]
    # a wrist bends so far and no further: past that the elbow (and the shoulder, both out of view) comes round behind the hand
    v = q.inverted() @ (w - mid).normalized(); eased, far = [], 0
    for x, (lo, hi) in zip((math.atan2(-v.dot(h.p), v.dot(h.f)), math.atan2(-v.dot(h.t), v.dot(h.f))), (WRIST[0], (ulnar, WRIST[1][1]))):
        lo, hi = R(lo), R(hi); y = max(lo, min(hi, x)); over = x - y; y += math.copysign(R(8) * (1 - math.exp(-abs(over) / R(25))), over); eased.append(y); far = max(far, abs(x - y))
    if far > 1e-4:
        now = q @ (h.f - h.p * math.tan(eased[0]) - h.t * math.tan(eased[1])).normalized(); mid = w - now * fo.length
        a = mid + (a - mid + Vector((0, -0.45, -0.25)) * min(1, far / R(20))).normalized() * up.length  # leaning back and down: a shoulder close to the elbow would swing round it
    return mid, a


def lengths(side): return head(side + "ForeArm") - head(side + "Arm"), head(side + "Hand") - head(side + "ForeArm")


def steady(ws, elbows, width=5):
    """The elbow's and shoulder's way through all frames without leaps; bone lengths stay."""
    ker = [math.exp(-0.5 * (i / width) ** 2) for i in range(-3 * width, 3 * width + 1)]; n = len(ws)
    def soft(vs):
        m = np.array([v.normalized() for v in vs]); p = np.pad(m, ((3 * width, 3 * width), (0, 0)), mode="edge"); return [Vector(v).normalized() for v in np.stack([np.convolve(p[:, i], ker, "valid") for i in range(3)], 1)]
    fore, upper = soft([m - w for w, (m, a) in zip(ws, elbows)]), soft([a - m for m, a in elbows]); lf, lu = (elbows[0][0] - ws[0]).length, (elbows[0][1] - elbows[0][0]).length
    return [(w + f * lf, w + f * lf + u * lu) for w, f, u in zip(ws, fore, upper)]


def arm(side, w, q, mid, a, pole):
    """World matrices of one arm's bones, from the wrist, the elbow and the shoulder."""
    h = HANDS[side]; up, fo = lengths(side); out = {}; sh = rest[P + side + "Shoulder"].copy(); sh.translation += a - head(side + "Arm"); out[side + "Shoulder"] = sh
    q1, q2, mid, short = limb(a, w, up.length, fo.length, up, fo, Vector((0, -1, 0)), mid - (a + w) / 2 + Vector(pole) * 0.02); BEND[side] = (w - mid).angle(q @ h.f, 0)
    d = q2.inverted() @ q; ax = h.f; tw = Quaternion((d.w, *(ax * Vector((d.x, d.y, d.z)).dot(ax)))); tw.normalize()
    if tw.w < 0: tw.negate()
    put = lambda n, at, t: out.__setitem__(n, Matrix.Translation(at) @ (t.to_matrix() @ rest[P + n].to_3x3()).to_4x4())
    put(side + "Arm", a, q1); put(side + "ForeArm", mid, q2 @ Quaternion().slerp(tw, 0.62)); put(side + "Hand", w, q); return out


def fingers(side, w, q, bends):
    h = HANDS[side]; out = {}
    for f, ang in bends.items():
        acc, pts = q, h.points(f, ang, q, w)
        for i, j in enumerate(h.joints(f, ang)): acc = acc @ j; n = f"{side}Hand{f}{i + 1}"; out[n] = Matrix.Translation(pts[i]) @ (acc.to_matrix() @ rest[P + n].to_3x3()).to_4x4()
    return out
