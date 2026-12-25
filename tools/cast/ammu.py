# Ammu: everyone's mother. Run in the live Blender.
NAME = "ammu"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=0.0, age=0.74, muscle=0.45, weight=0.74, height=0.42, proportions=0.4, cupsize=0.55, firmness=0.35), dict(asian=0.3, caucasian=0.5, african=0.2),
    {"head/head-round": 0.4, "head/head-fat-incr": 0.25, "cheek/@-cheek-volume-incr": 0.3, "nose/nose-volume-incr": 0.3, "eyes/@-eye-bag-incr": 0.6, "mouth/mouth-laugh-lines-in": 0.6, "chin/chin-width-incr": 0.15, "neck/neck-double-incr": 0.3},
    {"eyebrows-left-up": 0.85, "eyebrows-right-down": 0.3, "mouth-compression": 0.35, "mouth-corner-puller": 0.25, "eye-right-slit": 0.25})
sleeve = (J["LeftArm"][0].x + elbow) / 2 + 0.03; dip = neck - 0.045
head(lambda c: c.z > (neck + 0.02 if abs(c.x) > 0.10 else dip - 0.05) and abs(c.x) < 0.16 or abs(c.x) > sleeve - 0.05 or c.z < 0.16, "middleage_asian_female/middleage_lightskinned_female_diffuse2.png", (0.47, 0.36, 0.30), "005", 0.002, redlips=0.35)
tied(0.75, (0.055, 0.050, 0.048))
green, maroon = cloth("saree", (0.035, 0.16, 0.075), 700, 0.8, 0.35), cloth("border", (0.17, 0.014, 0.028), 700, 0.5, 0.2); blousem = cloth("blouse", (0.15, 0.016, 0.028), 800, 0.5, 0.25)
blouse = piece("blouse", "helper-tights", lambda c: c.z > waist - 0.03 and abs(c.x) < sleeve and (c.z < dip or abs(c.x) > 0.088), [blousem], lambda c: 0, 0.008, [("z", waist - 0.03), ("z", dip), ("x", 0.088), ("x", -0.088), ("x", sleeve), ("x", -sleeve)], 4); draw()
cover(blouse, [sk], 0.006); skirt, drape_ = saree(green, maroon, blouse); draw()
# --- glasses
def glasses(bm):
    f = min(p.y for p in face if abs(p.z - ez) < 0.01 and 0.018 < abs(p.x) < 0.045) - 0.012
    for e, s in ((el, 1), (er, -1)):
        c = Vector((e.x + s * 0.002, f, ez - 0.004)); pts = loop(c, 0.0245, 0.0195, 28, "y"); strip(bm, pts, 0.0018, 0, 0.0022, side=(0, 1, 0))
        side_ = Vector((c.x + s * 0.0245, f, c.z + 0.005)); ear = Vector((s * (max(abs(p.x) for p in face if abs(p.z - ez) < 0.02) - 0.012), el.y + 0.105, ez + 0.006)); strip(bm, [(side_.lerp(ear, t) + Vector((s * 0.010 * math.sin(math.pi * t), 0, 0)), Vector((s, 0, 0))) for t in [i / 8 for i in range(9)]], 0.0018, 0, 0.0025, side=(0, 0, 1))
    strip(bm, [(Vector((er.x + 0.0225 + (el.x - er.x - 0.045) * t, f - 0.003 * math.sin(math.pi * t), ez + 0.002 + 0.004 * math.sin(math.pi * t))), Vector((0, -1, 0))) for t in [i / 6 for i in range(7)]], 0.0015, 0, 0.002, side=(0, 0, 1))
gear("glasses", "Head", glasses, [mat("frame", (0.05, 0.02, 0.012), 0.25)])
# --- medicine pouch on the right hip, bangles, small gold earrings and nose pin
surface(skirt, drape_, blouse)
def pouch(bm):
    p, n = on((0, -0.03, waist - 0.02), (-1, -0.35, 0), 0.036); box(bm, p, (0.055, 0.115, 0.13), 0.014, 0); box(bm, p + Vector((-0.012, 0, 0.034)), (0.052, 0.119, 0.066), 0.010, 0)
    for d in ((0.018, 0.046), (0.046, 0.018)): box(bm, p + Vector((-0.040, 0, 0.022)), (0.003, d[0], d[1]), 0.0005, 1)
    pts = []
    for i in range(30):
        t = i / 29; a = math.radians(-100 + 200 * t); w = Vector((math.sin(a), 0, math.cos(a)))
    strip(bm, [on((0, 0, waist + 0.03), (math.sin(a), -math.cos(a), 0), 0.006) for a in [2 * math.pi * i / 40 for i in range(41)]], 0.011, 2, 0.004, side=(0, 0, 1))
follow(gear("pouch", "Hips", pouch, [cloth("pouch", (0.42, 0.40, 0.34), 500, 0.3), mat("green", (0.02, 0.24, 0.09), 0.5), cloth("strap", (0.10, 0.05, 0.025), 300, 0.1)]), blouse)
gold = mat("gold", (0.75, 0.46, 0.13), 0.22, 1); glass = mat("glassbangle", (0.30, 0.01, 0.02), 0.12)
def jewels(bm):
    for s in (1, -1):
        lobe = max((p for p in face if p.x * s > 0.07 and ez - 0.045 < p.z < ez - 0.022), key=lambda p: abs(p.x), default=Vector((s * 0.08, el.y + 0.1, ez - 0.035))); cyl(bm, lobe + Vector((s * 0.001, -0.002, -0.004)), 0.0048, 0.0048, 0.003, 0, "X", 12)
    h = skt.ray_cast(Vector((-0.2, el.y - 0.020, mo.z + 0.030)), Vector((1, 0, 0)))
    if h[0] and h[0].x < 0: bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0018, matrix=Matrix.Translation(h[0]))
gear("jewels", "Head", jewels, [gold])
def bangles(side):
    s = 1 if side == "Left" else -1
    def build(bm):
        for k in range(5):
            w = wrist - 0.028 - 0.0085 * k; ring = [v.co for v in sk.data.vertices if abs(v.co.x * s - w) < 0.010]; c = sum(ring, Vector()) / len(ring); r = max(math.hypot(p.y - c.y, p.z - c.z) for p in ring) + 0.003
            strip(bm, loop((s * w, c.y, c.z), r, r, 24, "x"), 0.0024, 0 if k in (0, 4) else 1, 0.0025, side=(1, 0, 0))
    gear("bangles_" + side, side + "ForeArm", build, [gold, glass])
bangles("Left"); bangles("Right")
sandals(cloth("sole", (0.06, 0.035, 0.02), 300, 0.1), cloth("sandalstrap", (0.12, 0.05, 0.025), 300, 0.1)); park(2.25)
