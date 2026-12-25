# Delivery Bhai. Run in the live Blender.
NAME = "rider"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=1.0, age=0.5, muscle=0.42, weight=0.5, height=0.5, proportions=0.5), dict(asian=0.34, caucasian=0.46, african=0.2), {"head/head-oval": 0.3}, {}); bend("rider")
polo, navy, jean, canvas = cloth("polo", (0.115, 0.045, 0.235)), cloth("trim", (0.02, 0.018, 0.035)), cloth("jeans", (0.035, 0.055, 0.095), fade=0.6), cloth("canvas", (0.075, 0.03, 0.17), 500, 0.7, 0.3, 0.7)
shoe, sole, strap = cloth("shoe", (0.045, 0.045, 0.05), fold=0.2), mat("sole", (0.32, 0.30, 0.27), 0.9), cloth("strap", (0.012, 0.012, 0.014), 400, 0.1)
tape, plastic, metal = mat("tape", (0.42, 0.44, 0.42), 0.35), mat("plastic", (0.02, 0.02, 0.022), 0.35), mat("metal", (0.5, 0.5, 0.5), 0.3, 1)
shell, mustard, card = mat("shell", (0.085, 0.03, 0.2), 0.3), mat("mustard", (0.42, 0.22, 0.02), 0.4), mat("card", (0.6, 0.6, 0.57), 0.3)
hem, sleeve = waist - 0.11, abs(J["LeftForeArm"][0].x) - 0.045

# --- part 1: jeans, loose, bunched over the shoe
piece("jeans", "helper-tights", lambda c: ankle - 0.025 < c.z < waist - 0.03 and abs(c.x) < 0.3, [jean], lambda c: 0,
      lambda c: 0.012 - 0.008 * min(1, max(0, (c.z - hem + 0.05) / 0.08)) + 0.016 * max(0, 1 - (c.z - ankle) / 0.45) + 0.004 * math.sin(c.z * 95) * max(0, 1 - (c.z - ankle) / 0.2), [("z", ankle - 0.025), ("z", waist - 0.03)], 4); draw()
# --- part 2: half-sleeve polo, worn outside, with collar, buttons and trim
def loose(c):
    a = abs(c.x)
    if a > 0.2: return 0.011 + 0.013 * min(1, (a - 0.2) / 0.17)
    return 0.011 + 0.007 * min(1, max(0, (chest - c.z) / 0.3))
piece("polo", "helper-tights", lambda c: c.z > hem and abs(c.x) < sleeve and (c.z < neck - 0.002 or abs(c.x) > 0.09), [polo, navy], lambda c: 1 if abs(c.x) > sleeve - 0.018 else 0, loose,
      [("z", hem), ("z", neck - 0.002), ("x", sleeve), ("x", -sleeve), ("x", sleeve - 0.018), ("x", 0.018 - sleeve)], 6)
top = bpy.data.objects["rider_polo"]; th = top.modifiers.new("Thick", "SOLIDIFY"); th.thickness = 0.003; th.offset = -1
bv = bmesh.new(); bv.from_mesh(top.data); tree = BVHTree.FromBMesh(bv)
def on(origin, way, off=0.004):
    """The point where a ray from inside the body leaves the shirt, pushed out a little, and the way it faces."""
    start = Vector(origin) + Vector(way).normalized() * 0.6; h = tree.ray_cast(start, -Vector(way).normalized())
    return (h[0] + Vector(way).normalized() * off, Vector(way).normalized()) if h[0] else (None, None)
gi_body = body.vertex_groups["body"].index
nk = [v.co for v in body.data.vertices if abs(v.co.z - neck - 0.012) < 0.012 and abs(v.co.x) < 0.1 and any(g.group == gi_body for g in v.groups)]
ny0, ny1, nx = min(p.y for p in nk if p.y > -0.085), max(p.y for p in nk), max(abs(p.x) for p in nk)
print("neck", round(ny0, 3), round(ny1, 3), round(nx, 3))
def collar(bm):
    c, n = Vector((0, (ny0 + ny1) / 2, neck)), 32; rows = []
    for out, z in ((0.012, -0.022), (0.006, 0.026), (0.010, 0.031), (0.026, -0.004), (0.022, -0.007)):
        ring = []
        for i in range(n + 1):
            a = math.radians(-90 + 9 + (360 - 18) * i / n); front = max(0, -math.sin(a)) ** 3
            ring.append(bm.verts.new(c + Vector((math.cos(a) * (nx + out), math.sin(a) * ((ny1 - ny0) / 2 + out), z + 0.012 * math.sin(a) - front * (0.03 if out > 0.02 else 0.016)))))
        rows.append(ring)
    for p, q in zip(rows, rows[1:]):
        for i in range(n): bm.faces.new((p[i], p[i + 1], q[i + 1], q[i])).smooth = True
gear("collar", "Spine2", collar, [polo])
def ribbon(bm, pts, half, axis, m=0, thick=0.004):
    rows = [[bm.verts.new(p + axis * s + n * t) for s, t in ((-half, 0), (-half, thick), (half, thick), (half, 0))] for p, n in pts]
    for a, b in zip(rows, rows[1:]):
        for i in range(4): f = bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i])); f.material_index = m
def placket(bm):
    pts = [on((0, 0, neck - 0.01 - i * 0.016), (0, -1, 0), 0.001) for i in range(10)]; pts = [p for p in pts if p[0]]
    ribbon(bm, pts, 0.014, Vector((1, 0, 0)), 0, 0.003)
    for p, n in pts[2::3]: bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=0.005, matrix=Matrix.Translation(p + n * 0.003))
gear("placket", "Spine2", placket, [navy]); draw()
# --- part 3: shoes
for s, side in ((1, "Left"), (-1, "Right")):
    nm = "shoe_" + side
    piece(nm, "helper-tights", lambda c, s=s: c.z < ankle + 0.025 and c.x * s > 0, [shoe, sole], lambda c: 1 if c.z < 0.012 else 0, lambda c: 0.013, [("z", 0.012), ("z", ankle + 0.025)], 8)
draw()
# --- part 4: head and arms
head(lambda c: c.z > (neck + 0.02 if abs(c.x) > 0.07 else neck - 0.05) and abs(c.x) < 0.16 or abs(c.x) > sleeve - 0.05, "young_asian_male/young_lightskinned_male_diffuse3.png", (0.6, 0.5, 0.45), "012", 0.0, scalp=1.0, keep=0.7); wear(); draw()
# --- part 5: half-face helmet with peak, rim, chin strap
hv = [p for p in face if p.z > J["Head"][0].z + 0.05]; lo, hi = Vector(map(min, *hv)), Vector(map(max, *hv)); hb = [p for p in hv if p.z > ez + 0.03]
mid = Vector((0, (min(p.y for p in hb) + max(p.y for p in hb)) / 2, ez + 0.03)); skull = [p for p in hb if abs(p.x) < 0.078]
R = Vector((max(abs(p.x) for p in skull) + 0.03, (max(p.y for p in hb) - min(p.y for p in hb)) / 2 + 0.03, max(p.z for p in hb) - mid.z + 0.03))
rim = lambda y: ez + 0.052 - 0.30 * (y - (mid.y - R.y))  # high over the brow, lower behind the ears
def helmet(bm):
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=28, radius=1)
    for v in bm.verts:
        q = v.co.copy()
        if q.z < 0: q.x *= 1 + 0.02 * q.z; q.y *= 1 + (0.10 if q.y > 0 else 0) * q.z  # tuck in at the nape
        r = math.hypot(q.x, q.y)
        if q.z < 0 and r > 1e-4: k = (1 - (1 - r) * 0.35) / r; q.x *= k; q.y *= k  # straight sides, no cone
        v.co = mid + Vector((q.x * R.x, q.y * R.y, q.z * R.z))
    geo = lambda: bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geo(), plane_co=(0, mid.y - R.y, rim(mid.y - R.y)), plane_no=(0, 0.30, 1), clear_inner=True)
    for x in (0.021, -0.021, 0.026, -0.026): bmesh.ops.bisect_plane(bm, geom=geo(), plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    for f in bm.faces: a = abs(f.calc_center_median().x); f.smooth = True; f.material_index = 1 if a < 0.021 else 2 if a < 0.026 else 0
h = gear("helmet", "Head", helmet, [shell, mustard, tape, plastic]); s = h.modifiers.new("Solid", "SOLIDIFY"); s.thickness = 0.008; s.offset = -1; s.material_offset_rim = 3; h.modifiers.move(1, 0)
def peak(bm):
    rows = []
    for t in (0, 0.5, 1):
        rows.append([bm.verts.new(Vector((math.sin(a) * (R.x + 0.001), mid.y - math.cos(a) * (R.y - 0.002 + 0.046 * t * (1 - (a / 1.1) ** 4)), rim(mid.y - math.cos(a) * R.y) + 0.013 - 0.016 * t * t * (1 - (a / 1.1) ** 4)))) for a in [math.radians(-62 + 124 * i / 18) for i in range(19)]])
    for a, b in zip(rows, rows[1:]):
        for i in range(18): bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).smooth = True
pk = gear("peak", "Head", peak, [plastic]); s = pk.modifiers.new("Solid", "SOLIDIFY"); s.thickness = 0.004; pk.modifiers.move(1, 0)
def chin(bm):
    under = min((p for p in face if abs(p.x) < 0.01 and p.y < ny0 - 0.012 and p.z < ez - 0.09), key=lambda p: (p.z + 0.4 * abs(p.y + 0.105)))
    top_y = mid.y - 0.034; a0 = Vector((0, top_y, rim(top_y) + 0.012)); low = Vector((0, -0.105, under.z)); down = (low - a0).normalized(); X = Vector((1, 0, 0)); flat = X.cross(down).normalized()
    c = a0 + down * ((low - a0).length * 0.45); up = math.atan2((a0 - c).length, R.x - 0.006) + 0.3; pts = []
    for i in range(61):
        a = -up + (math.pi + 2 * up) * i / 60; way = X * math.cos(a) + down * math.sin(a); h = skt.ray_cast(c + way * 0.13, -way)
        if h[0]: pts.append([h[0], way])
    for _ in range(12):  # pulled tight: no dips
        for i in range(1, len(pts) - 1):
            m = (pts[i - 1][0] + pts[i + 1][0]) / 2
            if (m - pts[i][0]).dot(pts[i][1]) > 0: pts[i][0] = m
    print("strap", [round(x, 3) for x in (*pts[0][0], *pts[30][0])], len(pts))
    ribbon(bm, [(p + w * 0.0015, w) for p, w in pts], 0.0075, flat, 0, 0.0022)
    p, w = pts[14]; t = (pts[16][0] - pts[12][0]).normalized(); o = flat.cross(t).normalized(); o = o if o.dot(w) > 0 else -o
    r = bmesh.ops.create_cube(bm, size=1, matrix=Matrix((( *(flat * 0.019),), (*(t * 0.02),), (*(o * 0.006),))).transposed().to_4x4()); bmesh.ops.translate(bm, verts=r["verts"], vec=p + o * 0.004)
    for f in {f for q in r["verts"] for f in q.link_faces}: f.material_index = 1
gear("chinstrap", "Head", chin, [strap, plastic]); draw()
# --- part 6: soft bag, straps, ID card, watch
back = max((on((x, 0, z), (0, 1, 0))[0] or Vector((0, 0, 0))).y for x in (-0.08, 0, 0.08) for z in (chest - 0.1, chest, chest + 0.1))
B, S = Vector((0, back + 0.112, chest - 0.02)), Vector((0.36, 0.22, 0.38))
def bag(bm):
    bmesh.ops.create_cube(bm, size=1); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=9, use_grid_fill=True)
    for z in (0.25, 0.33): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1))
    lit = {f for f in bm.faces if 0.25 < f.calc_center_median().z < 0.33}
    from mathutils import noise
    for v in bm.verts:
        q = v.co * 2; l = max((abs(q.x) ** 9 + abs(q.y) ** 9 + abs(q.z) ** 9) ** (1 / 9), 1e-6); q = q / l * max(map(abs, q))
        p = Vector((q.x * S.x, q.y * S.y, q.z * S.z)) / 2; low = (1 - q.z) / 2
        p *= 1 + 0.035 * noise.noise(p * 13); p.y += 0.014 * low * (q.y > 0); p.x *= 1 + 0.05 * math.sin(low * math.pi); p.z -= 0.022 * (1 - q.x * q.x) * (1 - q.y * q.y) * (q.z > 0.9)
        v.co = B + p
    for f in bm.faces: f.smooth = True; f.material_index = 1 if f in lit else 0
    for z in (0.133,):  # zip line, pullers, handle, pocket
        box(bm, B + Vector((0, S.y / 2 + 0.002, z)), (S.x * 0.86, 0.008, 0.007), 0.002, 2)
    for x in (-0.05, 0.05): box(bm, B + Vector((x, S.y / 2 + 0.009, 0.118)), (0.007, 0.005, 0.026), 0.002, 3)
    box(bm, B + Vector((0, S.y / 2 + 0.018, -0.075)), (0.23, 0.022, 0.15), 0.009, 0); box(bm, B + Vector((0, S.y / 2 + 0.031, -0.012)), (0.20, 0.004, 0.006), 0.001, 2)
    pts = [(B + Vector((0.075 * math.cos(a), 0, S.z / 2 - 0.022 + 0.05 * math.sin(a))), Vector((math.cos(a), 0, math.sin(a)))) for a in [math.pi * i / 12 for i in range(13)]]
    ribbon(bm, pts, 0.011, Vector((0, 1, 0)), 2, 0.004)
gear("bag", "Spine2", bag, [canvas, tape, strap, metal])
def straps(bm):
    for s in (1, -1):
        pts = []
        for i in range(27):
            a = math.radians(-125 + 240 * i / 26); way = Vector((0, math.sin(a), math.cos(a)))
            p, n = on((s * (0.098 + 0.012 * abs(way.y)), 0.01, chest + 0.03), way, 0.003)
            if p: pts.append((p, n))
        ribbon(bm, pts, 0.021, Vector((1, 0, 0)), 0, 0.007)
        for p, n in pts[5:6]: box(bm, p + n * 0.008, (0.05, 0.008, 0.018), 0.003, 1)
gear("straps", "Spine2", straps, [strap, plastic])
def badge(bm):
    p, n = on((0.03, 0, chest - 0.035), (0, -1, 0), 0.006)
    box(bm, p, (0.056, 0.003, 0.082), 0.001, 0); box(bm, p + Vector((0, -0.002, 0.026)), (0.056, 0.002, 0.016), 0, 1); box(bm, p + Vector((-0.012, -0.002, -0.004)), (0.02, 0.002, 0.026), 0, 2)
    for z in (-0.024, -0.031): box(bm, p + Vector((0, -0.002, z)), (0.04, 0.0016, 0.003), 0, 3)
    for s in (1, -1):
        q = [on((0.03 + (s * 0.062 - 0.03) * t, 0, chest + 0.008 + (neck - 0.012 - chest) * t), (0, -1, 0), 0.003) for t in [i / 9 for i in range(10)]]; ribbon(bm, [x for x in q if x[0]], 0.0045, Vector((1, 0, 0)), 3, 0.0015)
gear("badge", "Spine2", badge, [card, mustard, mat("photo", (0.16, 0.08, 0.05)), strap])
def watch(bm):
    w = wrist - 0.045; ring = [v.co for v in sk.data.vertices if abs(v.co.x - w) < 0.012]; c = sum(ring, Vector()) / len(ring); r = max(math.hypot(p.y - c.y, p.z - c.z) for p in ring) + 0.001
    pts = [(Vector((w, c.y + math.cos(a) * r, c.z + math.sin(a) * r)), Vector((0, math.cos(a), math.sin(a)))) for a in [2 * math.pi * i / 20 for i in range(21)]]
    ribbon(bm, pts, 0.009, Vector((1, 0, 0)), 0, 0.003); box(bm, Vector((w, c.y, c.z + r + 0.005)), (0.03, 0.03, 0.009), 0.003, 1)
gear("watch", "LeftForeArm", watch, [strap, plastic]); draw()
for n in ("straps", "badge", "placket", "collar"): follow(bpy.data.objects["rider_" + n], top)  # gear lying on the shirt bends with it
park(0.0)
