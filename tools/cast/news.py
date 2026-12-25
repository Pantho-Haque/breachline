# News Reader. Run in the live Blender.
NAME = "news"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=0.0, age=0.60, muscle=0.45, weight=0.45, height=0.52, proportions=0.6, cupsize=0.45, firmness=0.6), dict(asian=0.35, caucasian=0.5, african=0.15),
    {"head/head-oval": 0.6, "cheek/@-cheek-bones-incr": 0.4, "nose/nose-scale-horiz-decr": 0.25, "eyes/@-eye-scale-incr": 0.35, "chin/chin-width-decr": 0.25, "mouth/mouth-upperlip-volume-incr": 0.3, "mouth/mouth-lowerlip-volume-incr": 0.3},
    {"eyebrows-right-up": 0.55, "eyebrows-left-up": 0.2, "mouth-compression": 0.2, "eye-left-slit": 0.12, "eye-right-slit": 0.12})
sleeve, hem = wrist - 0.025, waist - 0.12; dip = neck - 0.05
head(lambda c: c.z > (neck + 0.02 if abs(c.x) > 0.10 else dip - 0.05) and abs(c.x) < 0.16 or abs(c.x) > sleeve - 0.05 or c.z < 0.16, "young_asian_female/young_lightskinned_female_diffuse3.png", (0.50, 0.385, 0.315), "002", -0.006, redlips=0.9)
tied(0.16, (0.012, 0.009, 0.008))
white, red = cloth("saree", (0.60, 0.57, 0.51), 800, 0.7, 0.18), cloth("border", (0.36, 0.012, 0.018), 800, 0.4, 0.15); blousem, navy = cloth("blouse", (0.30, 0.012, 0.018), 800, 0.4, 0.15), cloth("blazer", (0.014, 0.022, 0.060), 1000, 0.35, 0.25, 0.75)
black, gold, card, steel = mat("black", (0.012, 0.012, 0.014), 0.35), mat("gold", (0.75, 0.46, 0.13), 0.22, 1), mat("card", (0.62, 0.62, 0.60), 0.3), mat("steel", (0.4, 0.4, 0.42), 0.3, 1)
blouse = piece("blouse", "helper-tights", lambda c: c.z > waist - 0.03 and abs(c.x) < 0.2 and (c.z < dip or abs(c.x) > 0.088), [blousem], lambda c: 0, 0.006, [("z", waist - 0.03), ("z", dip), ("x", 0.088), ("x", -0.088)], 4)
cover(blouse, [sk], 0.005); skirt, drape_ = saree(white, red, blouse, puff=0.012); bpy.data.objects.remove(bpy.data.objects[NAME + "_tail"]); draw()  # the end is tucked under the jacket
# --- blazer: open V, one button, lapels
low, slope = waist + 0.10, 0.36; vee = lambda z: 0.004 + slope * max(0, z - low); k = 1 / math.sqrt(1 + slope ** 2); e = (0.004 - slope * low) * k
top = piece("blazer", "helper-tights", lambda c: c.z > hem and abs(c.x) < sleeve and (c.z < neck - 0.012 or abs(c.x) > 0.085) and not (c.y < 0.0 and (abs(c.x) < vee(c.z) if c.z > low else abs(c.x) < 0.004 + 0.25 * max(0, waist - 0.02 - c.z))), [navy], lambda c: 0,
    lambda c: 0.026 + 0.004 * step(waist - c.z, 0, 0.1) - 0.010 * step(abs(c.x), 0.22, 0.4), [("z", hem), ("z", neck - 0.012), ("x", sleeve), ("x", -sleeve), ((1, 0, -slope), e), ((-1, 0, -slope), e), ("z", low), ((1, 0, 0.25), (0.004 + 0.25 * (waist - 0.02)) / math.sqrt(1.0625)), ((-1, 0, 0.25), (0.004 + 0.25 * (waist - 0.02)) / math.sqrt(1.0625))], 7)
cover(top, [skirt, drape_, blouse], 0.020); s = top.modifiers.new("Thick", "SOLIDIFY"); s.thickness = 0.005; s.offset = -1; surface(top); draw()
def lapels(bm):
    nk = [p for p in points("body") if abs(p.z - neck - 0.012) < 0.012 and abs(p.x) < 0.1]; cy, cr, cx = (min(p.y for p in nk) + max(p.y for p in nk)) / 2, (max(p.y for p in nk) - min(p.y for p in nk)) / 2, max(p.x for p in nk)
    back = [(Vector((math.cos(a) * (cx + 0.014), cy + math.sin(a) * (cr + 0.016), neck + 0.010 + 0.014 * math.sin(a))), Vector((math.cos(a), math.sin(a), 0.5)).normalized()) for a in [math.radians(8 + 164 * i / 20) for i in range(21)]]
    down = lambda s: [on((s * (vee(z) + 0.016), 0, z), (0, -1, 0), 0.006) for z in [neck - 0.05 - (neck - 0.05 - low) * i / 14 for i in range(15)]]
    strip(bm, down(1)[::-1] + back + down(-1), 0.0295, 0, 0.004, ease=14)
    p, n = on((0.012, 0, low - 0.012), (0, -1, 0), 0.003)
    if p: cyl(bm, p, 0.0095, 0.0095, 0.004, 1, "Y", 16)
lp = gear("lapels", "Spine2", lapels, [navy, gold]); cover(lp, [top], 0.004); follow(lp, top)
# --- clip microphone, press card on a red ribbon, earpiece, earrings, watch
def press(bm):
    p, n = on((-vee(chest) - 0.022, 0, chest), (0, -1, 0), 0.020); cyl(bm, p, 0.0055, 0.0055, 0.020, 0, n=12); cyl(bm, p + Vector((0, 0, 0.013)), 0.0075, 0.0070, 0.012, 0, n=12); box(bm, p + Vector((0, 0.004, -0.004)), (0.006, 0.006, 0.022), 0.001, 4)
    surface(top, drape_, blouse, sk); m = on((0, 0, waist + 0.175), (0, -1, 0), 0.010)[0]; box(bm, m, (0.066, 0.003, 0.092), 0.001, 1); box(bm, m + Vector((0, -0.002, 0.034)), (0.066, 0.002, 0.024), 0, 2); box(bm, m + Vector((0, -0.002, 0.000)), (0.026, 0.002, 0.032), 0, 3)
    for z in (-0.024, -0.032): box(bm, m + Vector((0, -0.002, z)), (0.046, 0.0016, 0.003), 0, 0)
    for s in (1, -1): strip(bm, [on((s * 0.070 * t, 0, waist + 0.222 + (neck - 0.05 - waist - 0.222) * t), (0, -1, 0.0), 0.007) for t in [i / 14 for i in range(15)]], 0.0055, 2, 0.002)
follow(gear("press", "Spine2", press, [black, card, mat("redribbon", (0.45, 0.012, 0.02), 0.5), mat("photo", (0.2, 0.11, 0.07)), steel]), top)
def ears(bm):
    for s in (1, -1):
        lobe = max((p for p in face if p.x * s > 0.06 and ez - 0.045 < p.z < ez - 0.022), key=lambda p: abs(p.x), default=Vector((s * 0.075, el.y + 0.1, ez - 0.035))); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0045, matrix=Matrix.Translation(lobe + Vector((s * 0.002, -0.002, -0.006))))
gear("earrings", "Head", ears, [gold])
def watch(bm):
    w = wrist - 0.012; ring = [v.co for v in sk.data.vertices if abs(v.co.x - w) < 0.010]; c = sum(ring, Vector()) / len(ring); r = max(math.hypot(p.y - c.y, p.z - c.z) for p in ring) + 0.002; strip(bm, loop((w, c.y, c.z), r, r, 24, "x"), 0.006, 0, 0.003, side=(1, 0, 0)); cyl(bm, Vector((w, c.y, c.z + r + 0.004)), 0.014, 0.014, 0.006, 1, n=20)
gear("watch", "LeftForeArm", watch, [gold, card])
def papers(bm):
    a = J["RightHand"][0]; box(bm, a + Vector((-0.085, 0, -0.030)), (0.21, 0.15, 0.006), 0.001, 0); box(bm, a + Vector((-0.085, 0, -0.034)), (0.212, 0.152, 0.002), 0.0005, 1)
gear("papers", "RightHand", papers, [card, mat("redfile", (0.36, 0.015, 0.02), 0.5)])
sandals(cloth("sole", (0.05, 0.02, 0.015), 300, 0.1), cloth("sandalstrap", (0.28, 0.014, 0.018), 300, 0.1)); park(3.3)
