# Darwan Chacha: the night guard. Run in the live Blender.
NAME = "guard"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=1.0, age=0.86, muscle=0.55, weight=0.72, height=0.56, proportions=0.45), dict(asian=0.2, caucasian=0.6, african=0.2),
    {"nose/nose-scale-vert-incr": 0.35, "nose/nose-hump-incr": 0.5, "nose/nose-volume-incr": 0.3, "head/head-square": 0.45, "eyes/@-eye-bag-incr": 0.9, "chin/chin-width-incr": 0.3, "mouth/mouth-laugh-lines-in": 0.6, "eyebrows/eyebrows-trans-down": 0.5, "ears/@-ear-scale-incr": 0.3},
    {"eyebrows-left-down": 0.65, "eyebrows-right-up": 0.4, "eye-left-slit": 0.5, "eye-right-slit": 0.2, "mouth-compression": 0.4, "mouth-depression": 0.25})
white = (0.36, 0.35, 0.33); sleeve, belt = elbow - 0.03, waist + 0.02
head(lambda c: c.z > (neck + 0.02 if abs(c.x) > 0.075 else neck - 0.05) and abs(c.x) < 0.16 or abs(c.x) > sleeve - 0.05, "old_asian_male/old_lightskinned_male_diffuse2.png", (0.40, 0.44, 0.50), "009", 0.0, beard=0.95, scalp=0.8, hairs=(0.24, 0.235, 0.225), browtint=(0.13, 0.125, 0.12))
shirt, navy = cloth("shirt", (0.20, 0.33, 0.50), fade=0.3), cloth("navy", (0.016, 0.022, 0.050), fade=0.45); leather, brass, steel = cloth("leather", (0.022, 0.016, 0.012), 260, 0.1, 0.2, 0.45), mat("brass", (0.55, 0.36, 0.10), 0.3, 1), mat("steel", (0.55, 0.55, 0.55), 0.3, 1)
button, black, red = mat("button", (0.10, 0.12, 0.17), 0.4), mat("black", (0.015, 0.015, 0.017), 0.3), mat("red", (0.35, 0.02, 0.02), 0.4)
piece("trousers", "helper-tights", lambda c: ankle - 0.025 < c.z < belt and abs(c.x) < 0.3, [navy], lambda c: 0, lambda c: 0.017 + 0.010 * step(0.6 - c.z, 0, 0.5), [("z", ankle - 0.025), ("z", belt)], 4)
top = piece("shirt", "helper-tights", lambda c: c.z > belt - 0.02 and abs(c.x) < sleeve and (c.z < neck - 0.002 or abs(c.x) > 0.09), [shirt], lambda c: 0,
    lambda c: 0.012 + 0.014 * step(abs(c.x), 0.2, 0.4) + 0.012 * step(chest - c.z, 0, 0.12) * step(c.z, belt, belt + 0.07), [("z", belt - 0.02), ("z", neck - 0.002), ("x", sleeve), ("x", -sleeve)], 5)
s = top.modifiers.new("Thick", "SOLIDIFY"); s.thickness = 0.003; s.offset = -1
band = piece("belt", "helper-tights", lambda c: belt - 0.022 < c.z < belt + 0.022 and abs(c.x) < 0.3, [leather], lambda c: 0, 0.026, [("z", belt - 0.022), ("z", belt + 0.022)], 4)
surface(top, band, bpy.data.objects[NAME + "_trousers"]); draw(); c_, cy, cr, cx = collar("collar", shirt, 9); follow(c_, top)
def front(bm):
    pts = [on((0, 0, neck - 0.012 - i * 0.02), (0, -1, 0), 0.001) for i in range(int((neck - belt - 0.03) / 0.02))]; strip(bm, pts, 0.016, 0, 0.003, side=(1, 0, 0))
    for p, n in [q for q in pts if q[0]][1::4]: cyl(bm, p + n * 0.005, 0.0055, 0.0055, 0.003, 1, "Y", 10)
    for s in (1, -1):
        p, n = on((s * 0.088, 0, chest + 0.0), (0, -1, 0), 0.004); box(bm, p, (0.10, 0.006, 0.115), 0.002, 0); box(bm, p + Vector((0, -0.004, 0.046)), (0.104, 0.005, 0.032), 0.002, 0); cyl(bm, p + Vector((0, -0.008, 0.036)), 0.006, 0.006, 0.003, 1, "Y", 10)
        q = [on((s * x, J["LeftArm"][0].y, neck - 0.03), (0, 0, 1), 0.004) for x in (0.095, 0.108, 0.121, 0.134, 0.148)]; strip(bm, q, 0.026, 2, 0.005, side=(0, 1, 0))  # shoulder flaps
        if q[0][0]: cyl(bm, q[0][0] + Vector((s * 0.008, 0, 0.007)), 0.006, 0.006, 0.004, 3)
    p, n = on((-0.088, 0, chest + 0.075), (0, -1, 0), 0.004); box(bm, p, (0.075, 0.003, 0.02), 0.001, 4)  # name plate
    p, n = on((0, 0, belt), (0, -1, 0), 0.003); box(bm, p, (0.058, 0.006, 0.046), 0.002, 3)
follow(gear("front", "Spine2", front, [shirt, button, navy, brass, black]), top)
# --- cap
hb = [p for p in face if p.z > ez + 0.035 and abs(p.x) < 0.079]; y0, y1 = min(p.y for p in hb), max(p.y for p in hb); mid = Vector((0, (y0 + y1) / 2, ez + 0.062)); rx, ry = max(abs(p.x) for p in hb) + 0.009, (y1 - y0) / 2 + 0.009
def cap(bm):
    rows, n = [], 40; prof = ((1.0, -0.004, 1), (1.0, 0.040, 1), (1.03, 0.046, 0), (1.30, 0.074, 0), (1.34, 0.084, 0), (1.28, 0.094, 0), (0.7, 0.104, 0), (0.05, 0.106, 0))
    for k, z, m in prof: rows.append([bm.verts.new(mid + Vector((math.sin(a) * rx * k, -math.cos(a) * ry * k, z + (0.020 * math.cos(a) * min(1, max(0, (z - 0.04) / 0.04)) if z > 0.04 else 0)))) for a in [2 * math.pi * i / n for i in range(n)]])
    for (a, b), q in zip(zip(rows, rows[1:]), prof):
        for i in range(n): f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])); f.smooth = True; f.material_index = 1 if q[2] and q[1] < 0.03 else 0
    peak = []
    for t in (0, 0.4, 0.8, 1): peak.append([bm.verts.new(mid + Vector((math.sin(a) * (rx + 0.002), -math.cos(a) * (ry + 0.052 * t * (1 - (a / 1.15) ** 4)), 0.002 - 0.030 * t * (1 - (a / 1.15) ** 4)))) for a in [math.radians(-65 + 130 * i / 20) for i in range(21)]])
    for a, b in zip(peak, peak[1:]):
        for i in range(20): f = bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])); f.smooth = True; f.material_index = 2
    p = mid + Vector((0, -ry * 1.10, 0.050)); cyl(bm, p, 0.017, 0.013, 0.006, 3, "Y", 8); cyl(bm, p + Vector((0, -0.004, 0)), 0.009, 0.007, 0.005, 4, "Y", 12)
    strip(bm, [(q + Vector((0, 0, 0.004)), n_) for q, n_ in loop(mid, rx + 0.001, ry + 0.001, 24, a0=-155, a1=-25)], 0.004, 3, 0.003, side=(0, 0, 1))
h = gear("cap", "Head", cap, [navy, black, black, brass, red]); s = h.modifiers.new("Solid", "SOLIDIFY"); s.thickness = 0.003; h.modifiers.move(1, 0); draw()
# --- keys, torch, whistle
def hip(bm):
    p, n = on((0, -0.03, belt - 0.005), (1, -0.45, 0), 0.012); r = p + Vector((0, 0, -0.055)); strip(bm, loop(r, 0.034, 0.034, 24, "x"), 0.0022, 1, 0.003, side=(1, 0, 0)); box(bm, p + Vector((0, 0, -0.012)), (0.008, 0.016, 0.03), 0.002, 0)
    for i, a in enumerate((-50, -28, -8, 14, 36, 55)):
        d = Vector((0.006 * (i % 2), math.sin(math.radians(a)), -math.cos(math.radians(a)))); c = r + d * 0.034; cyl(bm, c + d * 0.010, 0.010, 0.010, 0.003, 1 + i % 2, "X", 12); q = c + d * 0.036
        m = Matrix.Translation(q) @ Matrix.Rotation(math.radians(a), 4, "X") @ Matrix.Diagonal((0.003, 0.006, 0.045, 1)); w = bmesh.ops.create_cube(bm, size=1, matrix=m)
        for f in {f for v in w["verts"] for f in v.link_faces}: f.material_index = 1 + i % 2
    p, n = on((0, -0.02, belt - 0.02), (-1, -0.35, 0), 0.030); cyl(bm, p + Vector((0, 0, -0.05)), 0.019, 0.019, 0.15, 3); cyl(bm, p + Vector((0, 0, 0.045)), 0.019, 0.029, 0.03, 3); cyl(bm, p + Vector((0, 0, 0.062)), 0.027, 0.027, 0.004, 1); strip(bm, loop(p, 0.021, 0.021, 16), 0.016, 0, 0.003, side=(0, 0, 1))
gear("hip", "Hips", hip, [leather, steel, brass, black])
def whistle(bm):
    pts = [on((-0.115 + 0.035 * t + 0.03 * math.sin(math.pi * t), 0, neck - 0.05 - (neck - 0.05 - chest - 0.03) * t - 0.03 * math.sin(math.pi * t)), (0, -1, 0.5 * (1 - t)), 0.005) for t in [i / 14 for i in range(15)]]; strip(bm, pts, 0.0035, 0, 0.004)
    p = [q for q in pts if q[0]][-1][0]; cyl(bm, p + Vector((0, -0.010, -0.004)), 0.011, 0.011, 0.013, 1, "X", 14); box(bm, p + Vector((0, -0.020, 0.004)), (0.011, 0.022, 0.008), 0.001, 1)
follow(gear("whistle", "Spine2", whistle, [red, steel]), top)
# --- beard and moustache
inbeard = lambda x, z: (1.0 if z < mo.z - 0.016 or abs(x) > 0.036 else 0.0) * step(ez - 0.040 - z + 0.45 * max(0, abs(x) - 0.05), 0, 0.012) * step(z, mo.z - 0.075, mo.z - 0.06) * (1 if abs(x) > 0.030 or z < mo.z - 0.012 else 0)
w1, w2, w3 = mat("whisker", white, 0.6), mat("whisker2", (0.55, 0.54, 0.52), 0.6), mat("whisker3", (0.10, 0.095, 0.09), 0.6)
whiskers("beard", 3400, inbeard, lambda x, z: 0.014 + 0.026 * step(mo.z - z, 0, 0.04), [w1, w2, w3, w2], seed=3, droop=0.9, spread=0.35)
whiskers("moustache", 700, lambda x, z: 1.0 if abs(x) < 0.036 and mo.z + 0.006 - 0.2 * max(0, abs(x) - 0.02) < z < mo.z + 0.018 - 0.15 * abs(x) else 0, lambda x, z: 0.0115 + 0.06 * max(0, abs(x) - 0.015), [w1, w2, w3], droop=0.7, spread=0.3)
fitted("shoes", "clothes/shoes03/shoes03.mhclo", "clothes/shoes03/" + next(f for f in os.listdir(PACK + "clothes/shoes03") if f.endswith("diffuse.png") or f.endswith("texture.png") or f.endswith(".png")), bone=None); park(-2.1)
