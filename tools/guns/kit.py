"""Modelling kit for the high-detail guns. Shapes are written in millimetres in the gun's own space:
x right, y forward (the barrel), z up, the palm of the shooting hand at 0. That is the game's gun space turned for Blender
(game x, y, z = here x, z, -y), so a glTF export lands in the game as it is.
A gun is a tree of parts: an empty at each part's pivot, its meshes under it. Shapes are always written where they sit
on the closed gun; obj() moves them to their part's pivot."""
import bpy, bmesh, math, random
from mathutils import Matrix, Vector
R = math.radians
FONT = "/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf"


# --- materials
def finish(name, color, rough, metallic=1.0, chip=0.0, bare=(0.40, 0.39, 0.38), bump=0.0, bump_scale=900, pattern=None, coat=0.0):
    """Metal, paint or polymer: uneven sheen, grime, fine scratches; `chip` 0..1 is how much is worn down to `bare`."""
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n, l = t.nodes, t.links; b = n["Principled BSDF"]
    co = n.new("ShaderNodeTexCoord").outputs["Object"]
    def noise(s, detail=5, stretch=None):
        x = n.new("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = s; x.inputs["Detail"].default_value = detail; v = co
        if stretch: mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; l.new(co, mp.inputs[0]); v = mp.outputs[0]
        l.new(v, x.inputs["Vector"]); return x.outputs[0]
    def rng(src, a, c, lo=0.0, hi=1.0):
        r = n.new("ShaderNodeMapRange")
        for i, v in enumerate((a, c, lo, hi)): r.inputs[i + 1].default_value = v
        l.new(src, r.inputs[0]); return r.outputs[0]
    def mix(f, a, c):
        x = n.new("ShaderNodeMix"); x.data_type = "RGBA"; l.new(f, x.inputs[0])
        for i, v in ((6, a), (7, c)):
            if isinstance(v, tuple): x.inputs[i].default_value = (*v, 1)
            else: l.new(v, x.inputs[i])
        return x.outputs[2]
    def add(a, c, op="ADD"):
        x = n.new("ShaderNodeMath"); x.operation = op
        for i, v in enumerate((a, c)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: l.new(v, x.inputs[i])
        return x.outputs[0]
    dirt, scratch = noise(22), noise(90, 3, (6, 0.35, 6))
    col = mix(rng(dirt, 0.35, 0.7), tuple(c * 1.12 for c in color), tuple(c * 0.72 for c in color))
    r = add(rng(dirt, 0.3, 0.7, rough - 0.05, rough + 0.09), rng(scratch, 0.35, 0.65, -0.05, 0.05))
    b.inputs["Metallic"].default_value = metallic
    if chip:
        k = rng(noise(420, 9), 0.66 - chip * 0.24, 0.74 - chip * 0.24, 0, 0.35 + 0.6 * chip); col = mix(k, col, bare)
        if metallic < 1 and sum(bare) > 1: l.new(add(k, metallic, "MAXIMUM"), b.inputs["Metallic"])
    l.new(col, b.inputs["Base Color"]); l.new(r, b.inputs["Roughness"])
    h = None
    if pattern == "stipple": x = n.new("ShaderNodeTexVoronoi"); x.inputs["Scale"].default_value = 1250; l.new(co, x.inputs["Vector"]); h = x.outputs[0]; d = 0.0006
    elif pattern == "checker":  # crossed grooves
        s = n.new("ShaderNodeSeparateXYZ"); l.new(co, s.inputs[0]); y, z = s.outputs[1], s.outputs[2]
        w = lambda e: add(n_sin(e), 0, "ADD")
        def n_sin(e): x = n.new("ShaderNodeMath"); x.operation = "SINE"; l.new(e, x.inputs[0]); return x.outputs[0]
        h = add(w(add(add(y, z), 3300, "MULTIPLY")), w(add(add(y, z, "SUBTRACT"), 3300, "MULTIPLY")), "MINIMUM"); d = 0.0004
    elif bump: h = noise(bump_scale, 4); d = 0.0004
    if h is not None: bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump or 0.6; bp.inputs["Distance"].default_value = d; l.new(h, bp.inputs["Height"]); l.new(bp.outputs[0], b.inputs["Normal"])
    b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = 0.2
    return m


def wood(name, dark, light, checker=False):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n, l = t.nodes, t.links; b = n["Principled BSDF"]
    co = n.new("ShaderNodeTexCoord").outputs["Object"]; mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 0.09, 1); mp.inputs["Rotation"].default_value = (0.06, 0, 0); l.new(co, mp.inputs[0])
    a = n.new("ShaderNodeTexNoise"); a.inputs["Scale"].default_value = 85; a.inputs["Detail"].default_value = 7; a.inputs["Distortion"].default_value = 1.4; l.new(mp.outputs[0], a.inputs["Vector"])
    f = n.new("ShaderNodeTexNoise"); f.inputs["Scale"].default_value = 900; f.inputs["Detail"].default_value = 3; l.new(mp.outputs[0], f.inputs["Vector"])
    r = n.new("ShaderNodeValToRGB"); e = r.color_ramp.elements; e[0].position, e[1].position = 0.33, 0.68; e[0].color, e[1].color = (*dark, 1), (*light, 1); x = e.new(0.5); x.color = (*[(p + q) / 2.2 for p, q in zip(dark, light)], 1); l.new(a.outputs[0], r.inputs[0])
    k = n.new("ShaderNodeMix"); k.data_type = "RGBA"; k.blend_type = "MULTIPLY"; k.inputs[0].default_value = 0.55; l.new(r.outputs[0], k.inputs[6]); l.new(f.outputs[0], k.inputs[7]); l.new(k.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.42; b.inputs["Coat Weight"].default_value = 0.35; b.inputs["Coat Roughness"].default_value = 0.22
    bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.25; bp.inputs["Distance"].default_value = 0.0003; l.new(f.outputs[0], bp.inputs["Height"]); l.new(bp.outputs[0], b.inputs["Normal"])
    return m


def glow(name, color, strength):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Emission Color"].default_value = (*color, 1); b.inputs["Emission Strength"].default_value = strength; b.inputs["Roughness"].default_value = 0.4; return m


def lens(name, tint, alpha):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*tint, 1); b.inputs["Roughness"].default_value = 0.03; b.inputs["Metallic"].default_value = 0.0; w = m.node_tree.nodes.new("ShaderNodeLayerWeight"); w.inputs[0].default_value = 0.35; k = m.node_tree.nodes.new("ShaderNodeMapRange"); k.inputs[1].default_value, k.inputs[2].default_value, k.inputs[3].default_value, k.inputs[4].default_value = 0.06, 0.55, 0.012, alpha  # coated glass: clear straight through, coloured from the side
    m.node_tree.links.new(w.outputs["Facing"], k.inputs[0]); m.node_tree.links.new(k.outputs[0], b.inputs["Alpha"])
    b.inputs["Specular IOR Level"].default_value = 0.9; b.inputs["Specular Tint"].default_value = (*tint, 1); m.surface_render_method = "BLENDED"; m.use_backface_culling = False; return m


STEEL, LIGHT = (0.27, 0.265, 0.26), (0.10, 0.10, 0.105)
def M(k):
    """A finish by name; "k+" is the same one worn on its edges."""
    e = k.endswith("+"); k = k.rstrip("+"); c = 0.42 if e else 0.0
    met = lambda col, r, chip=0.0, **o: finish("g_" + k + ("_edge" if e else ""), col, r, 1.0, c or chip, STEEL, 0.12, **o)
    pol = lambda col, r=0.58, **o: finish("g_" + k + ("_edge" if e else ""), col, r, 0.0, c * 0.7, tuple(min(1, x * 2.2 + 0.03) for x in col), 0.22, **o)
    return {
        "black": lambda: met((0.085, 0.088, 0.095), 0.40), "dark": lambda: met((0.045, 0.047, 0.052), 0.46), "blued": lambda: met((0.075, 0.088, 0.125), 0.24), "grey": lambda: met((0.20, 0.205, 0.215), 0.36),
        "steel": lambda: met((0.46, 0.455, 0.45), 0.24, 0.0), "satin": lambda: met((0.30, 0.30, 0.31), 0.30, 0.0), "brass": lambda: met((0.72, 0.47, 0.17), 0.22, 0.0), "copper": lambda: met((0.62, 0.29, 0.15), 0.25, 0.0), "bronze": lambda: met((0.30, 0.19, 0.09), 0.36),
        "poly": lambda: pol((0.026, 0.027, 0.029)), "stipple": lambda: finish("g_stipple", (0.024, 0.025, 0.027), 0.68, 0.0, 0, bump=0.6, pattern="stipple"),
        "slate": lambda: pol((0.058, 0.067, 0.081)), "tan": lambda: pol((0.205, 0.145, 0.085)), "olive": lambda: pol((0.046, 0.054, 0.030)),
        "slate_st": lambda: finish("g_slate_st", (0.052, 0.060, 0.073), 0.68, 0.0, 0, bump=0.6, pattern="stipple"), "tan_st": lambda: finish("g_tan_st", (0.185, 0.13, 0.075), 0.68, 0.0, 0, bump=0.6, pattern="stipple"), "olive_st": lambda: finish("g_olive_st", (0.042, 0.050, 0.027), 0.68, 0.0, 0, bump=0.6, pattern="stipple"),
        "tanmetal": lambda: met((0.27, 0.195, 0.12), 0.46), "olivemetal": lambda: met((0.085, 0.096, 0.058), 0.48),
        "rubber": lambda: finish("g_rubber", (0.014, 0.014, 0.015), 0.8, 0.0, 0, bump=0.4, bump_scale=1500), "hole": lambda: finish("g_hole", (0.004, 0.004, 0.004), 0.9, 0.0),
        "wood": lambda: wood("g_wood", (0.055, 0.018, 0.007), (0.27, 0.105, 0.036)), "redshell": lambda: pol((0.42, 0.025, 0.018), 0.4), "orange": lambda: pol((0.75, 0.16, 0.02), 0.5),
        "ink": lambda: finish("g_ink", (0.55, 0.55, 0.53), 0.6, 0.0), "redink": lambda: finish("g_redink", (0.65, 0.03, 0.02), 0.5, 0.0), "tritium": lambda: glow("g_tritium", (0.25, 1.0, 0.35), 1.6), "reddot": lambda: glow("g_reddot", (1.0, 0.03, 0.02), 14), "led": lambda: glow("g_led", (0.1, 0.9, 0.5), 3),
        "lens": lambda: lens("g_lens", (0.30, 0.48, 1.0), 0.5), "ruby": lambda: lens("g_ruby", (1.0, 0.30, 0.18), 0.6),
    }[k]()
WORN = {"black", "dark", "blued", "grey", "bronze", "poly", "slate", "tan", "olive", "tanmetal", "olivemetal"}


# --- shapes (millimetres), each a new bmesh
def rounded(pts, n=7):
    """2D points, some with a third number: that corner's radius."""
    out = []; k = len(pts)
    for i, p in enumerate(pts):
        if len(p) < 3 or not p[2]: out.append((p[0], p[1])); continue
        c = Vector(p[:2]); a, b = Vector(pts[i - 1][:2]) - c, Vector(pts[(i + 1) % k][:2]) - c; la, lb = a.length, b.length; a.normalize(); b.normalize()
        half = math.acos(max(-1, min(1, a.dot(b)))) / 2
        if half > 1.54 or half < 0.02: out.append(tuple(c)); continue
        d = min(p[2] / math.tan(half), la * 0.499, lb * 0.499); r = d * math.tan(half); o = c + (a + b).normalized() * (r / math.sin(half)); s, e = c + a * d - o, c + b * d - o
        ang = math.atan2(s.x * e.y - s.y * e.x, s.dot(e)); m = max(2, int(n * abs(ang) / 1.57 + 1))
        for j in range(m + 1): q = Matrix.Rotation(ang * j / m, 2) @ s + o; out.append((q.x, q.y))
    return out


def prism(pts, lo, hi, put):
    bm = bmesh.new(); p = rounded(pts); a = [bm.verts.new(put(u, v, lo)) for u, v in p]; b = [bm.verts.new(put(u, v, hi)) for u, v in p]; k = len(p)
    bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(k): bm.faces.new((a[i], b[i], b[(i + 1) % k], a[(i + 1) % k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm
def side(pts, w, x=0.0): return prism(pts, x - w / 2, x + w / 2, lambda u, v, t: (t, u, v))       # a (y, z) outline, w thick
def cross(pts, y0, y1): return prism(pts, y0, y1, lambda u, v, t: (u, t, v))                      # an (x, z) section run along the barrel
def plan(pts, z0, z1): return prism(pts, z0, z1, lambda u, v, t: (u, v, t))                       # an (x, y) outline seen from above
def box(y0, y1, z0, z1, w, x=0.0): return side([(y0, z0), (y1, z0), (y1, z1), (y0, z1)], w, x)
def move(bm, m): bm.transform(m); return bm
def spin(bm, axis, deg, at): return move(bm, Matrix.Translation(at) @ Matrix.Rotation(R(deg), 4, axis) @ Matrix.Translation(-Vector(at)))
def join(*bms):
    out = bms[0]
    for b in bms[1:]: me = bpy.data.meshes.new("t"); b.to_mesh(me); b.free(); out.from_mesh(me); bpy.data.meshes.remove(me)
    return out
def both(f): return join(f(1), f(-1))


def lathe(prof, m, seg=64, closed=False):
    """(radius, height) points turned round the z of m."""
    bm = bmesh.new(); rings = [[bm.verts.new(m @ Vector((r * math.cos(k * math.tau / seg), r * math.sin(k * math.tau / seg), z))) for k in range(seg)] if r > 1e-6 else [bm.verts.new(m @ Vector((0, 0, z)))] for r, z in prof]
    for a, b in zip(rings, rings[1:] + ([rings[0]] if closed else [])):
        for k in range(seg):
            j = (k + 1) % seg
            if len(a) > 1 and len(b) > 1: bm.faces.new((a[k], a[j], b[j], b[k]))
            elif len(a) > 1 or len(b) > 1: bm.faces.new((a[0], b[j], b[k]) if len(a) == 1 else (a[k], a[j], b[0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm
ALONG = lambda x, z: Matrix.Translation((x, 0, z)) @ Matrix.Rotation(-math.pi / 2, 4, "X")
def turn(prof, z, x=0.0, seg=64, closed=False): return lathe(prof, ALONG(x, z), seg, closed)       # (radius, y) round an axis along the barrel
def tube(r0, r1, y0, y1, z, x=0.0, seg=64): return turn([(r0, y0), (r1, y0), (r1, y1), (r0, y1)], z, x, seg, True)
def rod(a, b, r, seg=32, dome=0.0):
    a, b = Vector(a), Vector(b); d = b - a; L = d.length; m = Matrix.Translation(a) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    return lathe([(0, 0), (r, 0), (r, L), (0, L)] if not dome else [(0, 0), (r - dome, 0), (r - dome * 0.3, dome * 0.3), (r, dome), (r, L - dome), (r - dome * 0.3, L - dome * 0.3), (r - dome, L), (0, L)], m, seg)
def pin(y, z, r, x0, x1, seg=32): return rod((x0, y, z), (x1, y, z), r, seg, min(0.4, r / 3))
def screw(at, out, r, slot="hex"):
    m = Matrix.Translation(at) @ Vector(out).to_track_quat("Z", "Y").to_matrix().to_4x4(); h = r * 0.55
    return join(lathe([(r * 0.55, h * 0.3), (r * 0.55, h), (r * 0.9, h), (r, h * 0.8), (r, -1), (0, -1), (0, h * 0.3)], m, 24), lathe([(0, h * 0.32), (r * 0.5, h * 0.32), (r * 0.5, h * 0.35), (0, h * 0.35)], m, 6))
def wire(pts, r, seg=16, res=10):
    """A round bar bent through the points."""
    c = bpy.data.curves.new("w", "CURVE"); c.dimensions = "3D"; s = c.splines.new("NURBS"); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_endpoint_u = True; s.order_u = 3; c.bevel_depth, c.bevel_resolution, c.resolution_u, c.use_fill_caps = r, seg // 4, res, True
    o = bpy.data.objects.new("t", c); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bm = bmesh.new(); bm.from_mesh(me); bpy.data.objects.remove(o); bpy.data.curves.remove(c); bpy.data.meshes.remove(me); return bm
def spring(y0, y1, z, r, wire_r, turns, x=0.0): return wire([(x + r * math.cos(a), y0 + (y1 - y0) * k / (turns * 10), z + r * math.sin(a)) for k in range(turns * 10 + 1) for a in (k * math.tau / 10,)], wire_r, 8, 2)


def loft(secs, n=56, m=9, cap=0.35):
    """A smooth body through sections (y, z, half width, half depth, lean degrees, squareness): the depth runs along the lean
    from +y towards +z. Ends are rounded over by `cap` of their size."""
    def cat(a, b, c, d, t): return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    rows = []; k = len(secs)
    for i in range(k - 1):
        p = [secs[max(0, i - 1)], secs[i], secs[i + 1], secs[min(k - 1, i + 2)]]
        for j in range(m if i < k - 2 else m + 1): rows.append([cat(*[q[c] for q in p], j / m) for c in range(6)])
    bm = bmesh.new(); rings = []
    def ring(s, k=1.0, off=(0, 0)):
        y, z, hx, hd, a, e = s; dy, dz = math.cos(R(a)), math.sin(R(a)); out = []
        for q in range(n):
            u = q * math.tau / n; c, sn = math.cos(u), math.sin(u); px = math.copysign(abs(c) ** (2 / e), c) * hx; pd = math.copysign(abs(sn) ** (2 / e), sn) * hd
            i = min(1, max(0, 1 - (1 - k) * min(hx, hd) / max(1e-6, math.hypot(px, pd)))); out.append(bm.verts.new((px * i, y + dy * pd * i + off[0], z + dz * pd * i + off[1])))
        return out
    def ends(a, b):  # rounded lip: smaller rings pushed out past the end
        d = Vector((a[0] - b[0], a[1] - b[1])).normalized(); r = min(a[2], a[3]) * cap
        return [ring(a, 1 - cap * (1 - math.cos(t)), d * (r * math.sin(t) - r)) for t in (1.4, 1.1, 0.75, 0.4, 0.0)] if cap else [ring(a)]
    rings = ends(rows[0], rows[1]) + [ring(s) for s in rows[1:-1]] + ends(rows[-1], rows[-2])[::-1]
    for a, b in zip(rings, rings[1:]):
        for q in range(n): bm.faces.new((a[q], a[(q + 1) % n], b[(q + 1) % n], b[q]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm


def studs(secs, z0, z1, d0, d1, pitch=3.6, size=1.15, high=0.8):
    """Cut checkering: rows of small diamonds lying on both cheeks of a loft whose sections run downwards."""
    out = []; n = int(abs(z1 - z0) / (pitch * 0.5)); order = sorted(secs, key=lambda q: q[1])
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n; j = next((k for k in range(len(order) - 1) if order[k][1] <= z <= order[k + 1][1]), 0); a, b = order[j], order[j + 1]; f = (z - a[1]) / (b[1] - a[1]); y, _, hx, hd, lean, e = [p + (q - p) * f for p, q in zip(a, b)]
        m = int((d1 - d0) * hd / pitch)
        for k in range(m + 1):
            d = d0 * hd + k * pitch + (pitch / 2 if i % 2 else 0); u = abs(d / hd)
            if d > d1 * hd or u > 0.95: continue
            x = hx * (1 - u ** e) ** (1 / e)
            for sd in (1, -1): out.append(spin(box(y + d - size, y + d + size, z - size, z + size, high, sd * x), "X", 45, (0, y + d, z)))
    return out


# --- the gun
class Gun:
    def __init__(s, id, title):
        s.id, s.title, s.parts, s.pivot, s.at = id, title, {}, {}, {}
        s.col = bpy.data.collections.new("gun_" + id); bpy.context.scene.collection.children.link(s.col); s.part("root", (0, 0, 0), None)
    def part(s, name, at, parent="root"):
        """A moving part turning and sliding about `at` (mm)."""
        o = bpy.data.objects.new(s.id if name == "root" else f"{s.id}.{name}", None); o.empty_display_size = 0.012; o.rotation_mode = "XYZ"; s.col.objects.link(o); at = Vector(at); s.parts[name], s.pivot[name] = o, at
        if parent: o.parent = s.parts[parent]; o.location = (at - s.pivot[parent]) * 0.001
        o["home"] = list(o.location); return o
    def obj(s, name, shape, mat, part="root", bevel=0.7, seg=3, cut=(), angle=33, pre=0):
        """A mesh from one shape or several, cut by others, its edges rounded over by `bevel` mm in the worn finish.
        `pre`: a bigger rounding of the body itself, before the cuts."""
        bm = join(*shape) if isinstance(shape, (list, tuple)) else shape; me = bpy.data.meshes.new(f"{s.id}.{name}"); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(f"{s.id}.{part}.{name}" if part != "root" else f"{s.id}.{name}", me); s.col.objects.link(o)
        if cut:
            if pre: b = o.modifiers.new("pre", "BEVEL"); b.width, b.segments, b.limit_method, b.angle_limit, b.use_clamp_overlap = pre, 5, "ANGLE", R(angle), False  # the body's own big rounding, made before anything is cut into it
            cm = bpy.data.meshes.new("cut"); c = join(*cut); bmesh.ops.recalc_face_normals(c, faces=c.faces); c.to_mesh(cm); c.free(); co = bpy.data.objects.new("cut", cm); s.col.objects.link(co)
            b = o.modifiers.new("cut", "BOOLEAN"); b.operation, b.solver, b.object = "DIFFERENCE", "EXACT", co; b.use_self = True; bpy.context.view_layer.update()
            new = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.clear(); o.data = new; bpy.data.meshes.remove(me); new.name = f"{s.id}.{name}"; me = new; bpy.data.objects.remove(co); bpy.data.meshes.remove(cm)
            b2 = bmesh.new(); b2.from_mesh(me); bmesh.ops.remove_doubles(b2, verts=b2.verts, dist=0.02); bmesh.ops.dissolve_limit(b2, angle_limit=R(0.6), verts=b2.verts, edges=b2.edges); b2.to_mesh(me); b2.free()
        me.transform(Matrix.Scale(0.001, 4) @ Matrix.Translation(-s.pivot[part])); o.parent = s.parts[part]
        me.materials.clear(); me.materials.append(M(mat)); me.materials.append(M(mat + "+") if mat in WORN else M(mat)); me.shade_smooth()
        if bevel:
            b = o.modifiers.new("edges", "BEVEL"); b.width, b.segments, b.limit_method, b.angle_limit, b.harden_normals, b.use_clamp_overlap = bevel * 0.001, seg, "ANGLE", R(angle), True, False; b.material = 1
            b.miter_outer = "MITER_ARC"
        else: me.set_sharp_from_angle(angle=R(angle))
        return o
    def text(s, body, y, z, x, size, mat="ink", part="root", flat=False):
        """Lettering on a side (x > 0 the right side), read from outside; `y` is its middle."""
        c = bpy.data.curves.new("t", "FONT"); c.body, c.size, c.extrude, c.align_x, c.align_y = body, size, 0.05, "CENTER", "CENTER"; c.resolution_u = 4; c.font = bpy.data.fonts.load(FONT, check_existing=True); c.space_character = 1.12
        t = bpy.data.objects.new("t", c); s.col.objects.link(t); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t); bpy.data.curves.remove(c)
        d = 1 if x > 0 else -1; me.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(d * math.pi / 2, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")); me.transform(Matrix.Scale(0.001, 4) @ Matrix.Translation(-s.pivot[part]))
        me.materials.clear(); me.materials.append(M(mat)); o = bpy.data.objects.new(f"{s.id}.text.{body}", me); o.parent = s.parts[part]; s.col.objects.link(o); return o
    def hide(s, part, on=True):
        for o in s.col.objects:
            if o.parent == s.parts[part]: o.hide_render = o.hide_viewport = on
    def tris(s):
        dg = bpy.context.evaluated_depsgraph_get(); n = 0
        for o in s.col.objects:
            if o.type == "MESH": e = o.evaluated_get(dg); me = e.to_mesh(); n += sum(p.loop_total - 2 for p in me.polygons); e.to_mesh_clear()
        return n


# --- pieces many guns share
def rail(s, y0, y1, z, part="root", mat="black", x=0.0, up=0.0, name="rail", base=3.0):
    """A Picatinny rail from y0 to y1, its foot at height z (or turned `up` degrees round the bore at (0, z0))."""
    sec = [(-7.8, 0), (7.8, 0), (7.8, base), (10.6, base + 2.6), (10.6, base + 3.6), (8.2, base + 6), (-8.2, base + 6), (-10.6, base + 3.6), (-10.6, base + 2.6), (-7.8, base)]
    n = max(1, round((y1 - y0 - 4.8) / 10)); p = (y1 - y0 - 4.8) / n
    bm = [cross([(-7.8, 0), (7.8, 0), (7.8, base + 2), (-7.8, base + 2)], y0, y1)] + [cross(sec, y0 + i * p, y0 + i * p + 4.8) for i in range(n + 1)]
    m = Matrix.Translation((x, 0, z)) @ Matrix.Rotation(R(up), 4, "Y"); return s.obj(name, [move(b, m) for b in bm], mat, part, 0.35, 2)


def trigger(s, y, z, drop=24, w=6.5, mat="satin", part="trigger", rake=0.0):
    """A curved trigger hanging from its pin at (y, z)."""
    s.part(part, (0, y, z)); d = drop
    s.obj("trigger", side([(y - 6, z + 4, 3), (y + 5, z + 4, 3), (y + 4, z - d * 0.3, 8), (y + 1.5, z - d * 0.6, 14), (y + 5.5, z - d, 1), (y + 2.5, z - d - 1, 1), (y - 2.5, z - d * 0.62, 12), (y - 3.5, z - d * 0.3, 8)], w, 0), mat, part, 1.1, 4)


def guard(s, y0, y1, z0, z1, mat="black", w=11, t=3.2, front=6, back=6):
    """The trigger guard, a bow from z1 down to z0."""
    s.obj("guard", side([(y0, z1), (y0, z0, back), (y1 - (z1 - z0) * 0.12, z0, front), (y1, z1), (y1 - t, z1), (y1 - t - (z1 - z0) * 0.12, z0 + t, front - 2), (y0 + t, z0 + t, max(1, back - 2)), (y0 + t, z1)], w), mat, bevel=1.0)


def barrel(s, z, prof, bore, mat="black", part="root", seg=64, name="barrel", cut=(), x=0.0):
    """A turned barrel with a real bore: (radius, y) from back to front."""
    y0, y1 = prof[0][1], prof[-1][1]; return s.obj(name, turn([(bore, y0), *prof, (bore, y1), (bore, y1 - 30)], z, x, seg, True), mat, part, 0.4, 2, cut)


def cartridge(kind, at, part, s, name, spent=False, direction=1):
    """A round standing on its base at `at`, pointing along the barrel."""
    r, L, neck, nose = {"9": (4.9, 19, None, 10), "mag": (4.75, 33, None, 8), "556": (4.8, 45, 3.2, 14), "762": (5.7, 39, 4.3, 17), "338": (7.4, 69, 4.9, 26), "308": (6.0, 51, 4.4, 20), "12": (10.2, 62, None, 0)}[kind]
    x, y, z = at; Y = lambda q: y + q * direction
    if kind == "12":
        s.obj(name + "_hull", turn([(0, Y(8)), (r - 0.3, Y(8)), (r - 0.3, Y(L - 2)), (r - 1.4, Y(L)), (r - 3, Y(L)), (r - 4.5, Y(L - 2)), (0, Y(L - 2))], z, x, 40), "redshell", part, 0.3, 2)
        s.obj(name + "_brass", turn([(0, Y(0.5)), (3, Y(0.5)), (3.2, Y(0)), (r + 0.9, Y(0)), (r + 0.9, Y(1.6)), (r, Y(2.2)), (r, Y(16)), (r - 0.4, Y(16.6)), (0, Y(16.6))], z, x, 40), "brass", part, 0.25, 2); return
    body = [(0, Y(0.4)), (2.2, Y(0.4)), (2.4, Y(0)), (r, Y(0)), (r, Y(1.3)), (r * 0.86, Y(1.8)), (r * 0.86, Y(2.8)), (r, Y(3.6))] + ([(r * 0.96, Y(L * 0.76)), (neck, Y(L * 0.87)), (neck, Y(L))] if neck else [(r * 0.98, Y(L))])
    top = neck or r * 0.98; s.obj(name, turn(body + ([(top * 0.8, Y(L)), (top * 0.8, Y(L - 8)), (0, Y(L - 8))] if spent else [(0, Y(L))]), z, x, 32), "brass", part, 0.2, 2)
    if not spent: b = top * 0.93; s.obj(name + "_tip", turn([(b, Y(L - 1)), (b, Y(L + nose * 0.25)), (b * 0.86, Y(L + nose * 0.5)), (b * 0.6, Y(L + nose * 0.75)), (b * 0.28, Y(L + nose * 0.95)), (0, Y(L + nose))], z, x, 32), "copper", part, 0)


def magazine(s, y, z, length, depth, w, bend=0.0, lean=0.0, mat="poly", kind="556", ribs=5, window=False, base="poly", inside=30, name="mag", part="mag"):
    """A box magazine, its mouth's middle at (y, z), `length` below it. It leans `lean` degrees forward on its way down and
    curves `bend` degrees more. The pivot is the mouth; `inside` mm sit up in the well."""
    s.part(part, (0, y, z)); n = 26; step = length / n; t = R(lean); q = Vector((y, z)); down = lambda t: Vector((math.sin(t), -math.cos(t))); fwd = lambda t: Vector((math.cos(t), math.sin(t)))
    top = q - down(t) * inside; path = [(top, t)]
    for i in range(n + 1): path.append((q.copy(), t)); q = q + down(t + R(bend) / n / 2) * step; t += R(bend) / n
    pts_f, pts_b = [c + fwd(t) * depth / 2 for c, t in path], [c - fwd(t) * depth / 2 for c, t in path]; f = lambda i, g: tuple(pts_f[i].lerp(pts_b[i], g)); cuts = []
    if window: k0, k1 = int(n * 0.22), int(n * 0.82); cuts = [side([f(i, 0.42) for i in range(k0, k1)] + [f(i, 0.58) for i in range(k1 - 1, k0 - 1, -1)], 3, sd * w / 2) for sd in (1, -1)]
    s.obj(name, side([tuple(v) for v in pts_f] + [tuple(v) for v in reversed(pts_b)], w), mat, part, 1.6, 4, cuts, angle=40)
    if window: s.obj(name + "_rounds", [side([f(i, 0.44), f(i, 0.56), f(i + 1, 0.56), f(i + 1, 0.44)], w - 2.6) for i in range(k0, k1, 2)], "brass", part, 0.5, 2)
    rib = []
    for i in range(ribs):  # pressed ribs across each side
        k = 4 + int((n - 7) * (i + 0.5) / ribs); e = (pts_f[k + 1] - pts_f[k]) * (2.6 / step)
        for g0, g1 in (((0.08, 0.92),) if not window else ((0.06, 0.36), (0.64, 0.94))): A, B = Vector(f(k, g0)), Vector(f(k, g1)); rib.append(side([tuple(A), tuple(B), tuple(B + e), tuple(A + e)], w + 1.6))
    if rib: s.obj(name + "_ribs", rib, mat, part, 0.7, 3)
    c, t = path[-1]; d, dn = fwd(t), down(t); o, h = depth / 2 + 2.6, 9
    s.obj(name + "_base", side([(*(c + d * o - dn), 1.5), (*(c - d * o - dn), 1.5), (*(c - d * o + dn * h * 0.8), 3), (*(c + d * (o + 1.5) + dn * h), 3)], w + 5), base, part, 1.4, 4)
    L = {"9": 24, "556": 52, "762": 50, "338": 84, "308": 64, "12": 60}[kind]  # the top round, its own part so it can be stripped off by the bolt
    s.part(part + "_round", (0, top.x, top.y), part); cartridge(kind, (0, top.x - L / 2, top.y + 1.0), part + "_round", s, name + "_round")
    s.obj(name + "_lips", both(lambda sd: box(top.x - depth * 0.42, top.x + depth * 0.1, top.y - 2, top.y + 4.5, 1.6, sd * (w / 2 - 1.2))), "dark" if mat != "poly" else "poly", part, 0.5, 2)
    s.at[part + "_low"] = (0, c.x, c.y); s.at[part + "_mid"] = (0, *path[int(n * 0.62)][0]); s.at[part + "_down"] = (0, *down(path[int(n * 0.62)][1])); s.at[part + "_up"] = (0, *(-down(path[0][1])))


def reddot(s, y, z, high, name="dot"):
    """A tube-less reflex sight on a rail top at z: the window's middle ends up `high` above it."""
    c = z + high; hood = [(-15, c - 15, 3), (15, c - 15, 3), (16.5, c + 8, 5), (11, c + 15.5, 5), (-11, c + 15.5, 5), (-16.5, c + 8, 5)]; hole = [(-12.6, c - 11.5, 2), (12.6, c - 11.5, 2), (13.4, c + 7, 4), (9, c + 12.4, 4), (-9, c + 12.4, 4), (-13.4, c + 7, 4)]
    s.obj(name + "_mount", [cross([(-12.6, z - 5, 1), (12.6, z - 5, 1), (12.6, z + 1), (9, c - 13), (-9, c - 13), (-12.6, z + 1)], y - 22, y + 22), box(y - 14, y - 4, z - 6, z + 2, 34), pin(y - 9, z - 2, 5, 12, 20)], "black", bevel=0.8, cut=[box(y - 30, y + 30, z - 14, z - 0.2, 21.4), box(y + 2, y + 16, z + 3, c - 17, 60)] if high > 24 else [box(y - 30, y + 30, z - 14, z - 0.2, 21.4)])
    s.obj(name + "_body", [cross([(-15, c - 17, 2), (15, c - 17, 2), (15, c - 11, 2), (-15, c - 11, 2)], y - 26, y + 24), cross(hood, y + 2, y + 25)], "black", bevel=0.9, cut=[cross(hole, y - 40, y + 40)])
    s.obj(name + "_shield", cross([(-19, c - 13, 2), (-17.4, c - 13), (-18.2, c + 9, 5), (-12, c + 17.8, 5), (12, c + 17.8, 5), (18.2, c + 9, 5), (17.4, c - 13), (19, c - 13, 2), (19.8, c + 9.5, 7), (13, c + 19.6, 7), (-13, c + 19.6, 7), (-19.8, c + 9.5, 7)], y + 4, y + 22), "dark", bevel=0.4)
    s.obj(name + "_emitter", [box(y - 22, y - 10, c - 12, c - 7.5, 12), pin(y - 16, c - 14, 3.4, 14, 17.5), pin(y - 4, c - 14, 3.4, 14, 17.5), pin(y - 10, c - 14, 5, -18, -14)], "dark", bevel=0.5)
    s.obj(name + "_led", pin(y - 16, c - 7.6, 0.7, -0.9, 0.9), "reddot", bevel=0)
    s.obj(name + "_glass", move(cross(hole, -0.6, 0.6), Matrix.Translation((0, y + 17, 0))), "lens", bevel=0)
    s.obj(name + "_reticle", [turn([(0, y + 15.9), (0.36, y + 15.9), (0.36, y + 16), (0, y + 16)], c, seg=24), turn([(4.2, y + 15.9), (4.5, y + 15.9), (4.5, y + 16), (4.2, y + 16)], c, seg=64, closed=True)], "reddot", bevel=0)
    s.at["sight"] = (0, y, c); return c


def scope(s, y0, y1, z, r=15, bell=25, eye=20, turret=None, mat="black", power=1.0, mounts=None, foot=None, w=22):
    """A telescopic sight from the eyepiece at y0 to the objective at y1: open inside, with lenses and a reticle."""
    L = y1 - y0; a = lambda f: y0 + L * f; t = turret or a(0.48)
    out = [(eye - 2.5, a(0)), (eye, a(0) + 2), (eye, a(0.05)), (eye - 1, a(0.055)), (eye - 1, a(0.10)), (eye, a(0.105)), (eye, a(0.17)), (r + 1, a(0.235)), (r, a(0.25)), (r, a(0.68)), (r + 1, a(0.70)), (bell - 1, a(0.83)), (bell, a(0.85)), (bell, a(0.965)), (bell + 0.8, a(0.968)), (bell + 0.8, a(0.99)), (bell - 1, a(1))]
    inn = [(bell - 3, a(1)), (bell - 3, a(0.85)), (r - 2, a(0.69)), (r - 2, a(0.24)), (eye - 3, a(0.16)), (eye - 3, a(0))]
    s.obj("scope", turn(out + inn, z, seg=96, closed=True), mat, bevel=0.5)
    s.obj("scope_dark", turn([(max(1, q - 0.15), y) for q, y in inn[::-1]], z, seg=96), "hole", bevel=0)
    s.at["see"] = min(math.atan((r - 2) / (58 + L * 0.69)), math.atan((bell - 3) / (58 + L)))
    s.obj("scope_knurl", [move(spin(box(a(0.115), a(0.165), eye - 0.6, eye + 0.7, 1.6), "Y", k * 7.5, (0, 0, 0)), Matrix.Translation((0, 0, z))) for k in range(48)], "rubber", bevel=0.25, seg=1)
    s.obj("scope_saddle", [turn([(0, t - 17), (r + 2.4, t - 17), (r + 3.4, t - 15), (r + 3.4, t + 15), (r + 2.4, t + 17), (0, t + 17)], z), box(t - 11, t + 11, z, z + r + 7, 22), box(t - 11, t + 11, z - 11, z + 11, r + 7, (r + 7) / 2)], mat, bevel=1.2, cut=[turn([(0, t - 40), (r - 1, t - 40), (r - 1, t + 40), (0, t + 40)], z)])
    def knob(m, h, r0):
        body = lathe([(0, 0), (r0 + 1, 0), (r0 + 1, 2.4), (r0 - 0.4, 3), (r0 - 0.4, 5), (r0, 5.4), (r0, h - 1.5), (r0 - 1.5, h), (0, h)], m, 48); return [body] + [move(box(-0.7, 0.7, 6.5, h - 2.5, 1.4, r0), m @ Matrix.Rotation(k * math.tau / 30, 4, "Z")) for k in range(30)]
    s.obj("turrets", knob(Matrix.Translation((0, t, z + r + 6)), 15, 9.5) + knob(Matrix.Translation((r + 6, t, z)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), 13, 9) + knob(Matrix.Translation((-r - 1, t, z)) @ Matrix.Rotation(-math.pi / 2, 4, "Y"), 10, 9), "dark", bevel=0.35, seg=2)
    s.obj("scope_marks", [move(box(-0.25, 0.25, 0, 2.2 if k % 5 else 3.4, 0.4), Matrix.Translation((0, t, z + r + 6.2)) @ Matrix.Rotation(k * math.tau / 40, 4, "Z") @ Matrix.Translation((9.15, 0, 3))) for k in range(40)], "ink", bevel=0)
    s.obj("lens_eye", turn([(0, a(0.02) - 2.2), (eye * 0.5, a(0.02) - 1.6), (eye - 3, a(0.02)), (eye - 3, a(0.02) + 1), (0, a(0.02) + 1)], z), "lens", bevel=0); s.obj("lens_front", turn([(0, a(0.95) + 3), (bell * 0.5, a(0.95) + 2.2), (bell - 3, a(0.95)), (bell - 3, a(0.95) - 1), (0, a(0.95) - 1)], z), "ruby", bevel=0)
    yr, k = a(0.2), (eye - 3); th = 0.16  # the reticle: fine cross, heavy posts, range dots
    cr = [box(yr, yr + 0.1, z - th / 2, z + th / 2, 2 * k), box(yr, yr + 0.1, z - k, z + k, th)] + [box(yr, yr + 0.1, z - 0.5, z + 0.5, k * 0.45, sd * k * 0.78) for sd in (1, -1)] + [box(yr, yr + 0.1, z - k, z - k * 0.55, 1.0)] + [box(yr, yr + 0.1, z - q - 0.09, z - q + 0.09, 1.6 - 0.2 * j) for j, q in enumerate((2, 4, 6))] + [box(yr, yr + 0.1, z - 0.6, z + 0.6, 0.14, sd * q) for sd in (1, -1) for q in (2, 4, 6)]
    s.obj("reticle", cr, "hole", bevel=0); s.obj("reticle_dot", turn([(0, yr - 0.15), (0.32, yr - 0.15), (0.32, yr - 0.05), (0, yr - 0.05)], z, seg=20), "reddot", bevel=0)
    for i, my in enumerate(mounts or (a(0.36), a(0.6))):  # split rings clamped to the rail
        s.obj(f"ring_{i}", [turn([(r - 0.5, my - 9), (r + 4.5, my - 9), (r + 4.5, my + 9), (r - 0.5, my + 9)], z, closed=True), box(my - 9, my + 9, foot, z - r + 1, 17), box(my - 9, my + 9, foot - 5, foot + 5, 27), *[box(my - 9, my + 9, z - 3.5, z + 3.5, 6, sd * (r + 5.5)) for sd in (1, -1)]], mat, bevel=0.8, cut=[box(my - 20, my + 20, foot - 9, foot + 0.1, 21.5), box(my - 20, my + 20, z - 0.35, z + 0.35, 90)] + [turn([(0, my - 30), (r - 0.2, my - 30), (r - 0.2, my + 30), (0, my + 30)], z)])
        s.obj(f"ring_screws_{i}", [screw((sd * (r + 5.5), my + q, z + 3.5), (0, 0, 1), 1.9) for sd in (1, -1) for q in (-5, 5)] + [screw((13.5, my, foot - 1), (1, 0, 0), 4)], "steel", bevel=0.15, seg=1)
    s.at["sight"] = (0, y0, z); s.at["scope"] = y0; return z


def suppressor(s, y0, L, z, r, bore=4.5, mat="black", ring="satin"):
    y1 = y0 + L; prof = [(bore + 5, y0 - 6), (r - 3, y0 - 6), (r - 1, y0 - 4), (r - 1, y0 + 10), (r - 2.2, y0 + 11), (r - 2.2, y0 + 13), (r, y0 + 14)]
    k = int((L - 50) / 14)
    for i in range(k): q = y0 + 22 + i * 14; prof += [(r, q), (r - 0.9, q + 1), (r - 0.9, q + 3), (r, q + 4)]
    prof += [(r, y1 - 16), (r - 1.4, y1 - 15), (r - 1.4, y1 - 13), (r, y1 - 12), (r, y1 - 3), (r - 2.5, y1)]
    s.obj("can", turn(prof + [(bore + 3, y1), (bore, y1 - 3), (bore, y0 + 10), (bore + 5, y0)], z, seg=96, closed=True), mat, bevel=0.35, seg=2)
    s.obj("can_knurl", [move(box(y0 - 2.5, y0 + 8.5, r - 1.4, r - 0.3, 1.3), Matrix.Translation((0, 0, z)) @ Matrix.Rotation(k * math.tau / 44, 4, "Y")) for k in range(44)], "dark", bevel=0.25, seg=1)
    s.obj("can_face", [move(box(y1 - 1, y1 + 0.4, bore + 4, r - 4, 2.2), Matrix.Translation((0, 0, z)) @ Matrix.Rotation(k * math.tau / 6, 4, "Y")) for k in range(6)], "dark", bevel=0.2, seg=1); s.at["muzzle"] = (0, y1, z)


def gripbody(s, rake, half=(14, 25), top=38, low=-62, mat="stipple", flare=1.12, grooves=True, name="grip", y=0.0, plug="poly", square=2.7, part="root"):
    """A pistol grip through the palm at 0, leaning back `rake` degrees, with finger swells and a palm swell."""
    t = math.tan(R(rake)); hx, hd = half; rows = 9; sec = []
    for i in range(rows):
        f = i / (rows - 1); z = top + (low - top) * f; swell = 1 + 0.07 * math.sin(math.pi * min(1, f * 1.25)); wave = (0.9 * math.cos(f * 3.2 * math.tau) if grooves else 0)
        neck = 1 - 0.10 * math.exp(-((f - 0.16) / 0.12) ** 2); fl = 1 + (flare - 1) * max(0, (f - 0.72) / 0.28) ** 2
        sec.append((y + z * t + wave * 0.6, z, hx * swell * (0.94 if f < 0.1 else 1), hd * neck * fl + wave, -rake, square))
    s.obj(name, loft(sec, 64, 9, 0.25), mat, part, 0); z = low; c = y + z * t; d = Vector((math.cos(R(rake)), -math.sin(R(rake)))) ; dn = Vector((d.y, -d.x))
    if plug: s.obj(name + "_plug", side([(*(Vector((c, z)) + d * hd * flare * 0.9), 2), (*(Vector((c, z)) - d * hd * flare * 0.9), 2), (*(Vector((c, z)) - d * hd * flare * 0.8 + dn * 4), 2), (*(Vector((c, z)) + d * hd * flare * 0.8 + dn * 4), 2)], hx * 1.6), plug, part, 1.0)
