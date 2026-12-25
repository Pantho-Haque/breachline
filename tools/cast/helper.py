# Bus Helper. Run in the live Blender.
NAME = "helper"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=1.0, age=0.56, muscle=0.5, weight=0.30, height=0.52, proportions=0.45), dict(asian=0.3, caucasian=0.4, african=0.3),
    {}, {}); bend("helper")  # his face: tools/cast/faces.json
sleeve, hem = elbow + 0.012, waist - 0.13
head(lambda c: c.z > (neck + 0.02 if abs(c.x) > 0.075 else chest - 0.02) and abs(c.x) < 0.16 or abs(c.x) > sleeve - 0.05 or c.z < 0.16, "young_asian_male/young_lightskinned_male_diffuse3.png", (0.40, 0.335, 0.30), "012", 0.0, beard=0.55, keep=0.75); wear()
hairline(fitted("hair", "hair/short02/short02.mhclo", "hair/short02/short02_diffuse.png", hsv=(0.5, 0.35, 0.22)), -0.006, 0.066)
shirt = cloth("shirt", (0.47, 0.155, 0.04), fade=0.5); inner, trouser = cloth("inner", (0.45, 0.44, 0.40)), cloth("trouser", (0.085, 0.066, 0.048), fade=0.5)
towel = pattern(cloth("towel", (0.05, 0.22, 0.18), 420), "check", (0.03, 0.19, 0.16), (0.40, 0.44, 0.36), 0.030); dark, button, strap = cloth("rubber", (0.03, 0.028, 0.028), 300, 0.1), mat("button", (0.55, 0.50, 0.42), 0.4), cloth("strap", (0.12, 0.055, 0.025), 300, 0.1)
piece("trousers", "helper-tights", lambda c: 0.085 < c.z < waist - 0.03 and abs(c.x) < 0.3, [trouser], lambda c: 0, lambda c: 0.012 - 0.006 * step(c.z, hem, hem + 0.05) + 0.018 * step(0.55 - c.z, 0, 0.5), [("z", 0.085), ("z", waist - 0.03)], 4)
piece("inner", "helper-tights", lambda c: chest - 0.12 < c.z < neck - 0.045 and abs(c.x) < 0.10 and c.y < -0.04, [inner], lambda c: 0, 0.006, [("z", chest - 0.12), ("z", neck - 0.045), ("x", 0.1), ("x", -0.1)], 2)
# --- shirt: first buttons open, sleeves rolled up
vee = lambda z: 0.012 + 0.34 * max(0, z - (chest + 0.03)); roll = sleeve - 0.05; k = 1 / math.sqrt(1 + 0.34 ** 2)
top = piece("shirt", "helper-tights", lambda c: c.z > hem and abs(c.x) < sleeve and (c.z < neck - 0.002 or abs(c.x) > 0.09) and not (c.y < 0 and c.z > chest + 0.03 and abs(c.x) < vee(c.z)), [shirt], lambda c: 0,
    lambda c: 0.034 if abs(c.x) > roll else 0.013 + 0.012 * step(abs(c.x), 0.2, 0.4) + 0.012 * step(chest - c.z, 0, 0.3),
    [("z", hem), ("z", neck - 0.002), ("x", sleeve), ("x", -sleeve), ("x", roll), ("x", -roll), ("z", chest + 0.03), ((1, 0, -0.34), (0.012 - 0.34 * (chest + 0.03)) * k), ((-1, 0, -0.34), (0.012 - 0.34 * (chest + 0.03)) * k)], 5)
s = top.modifiers.new("Thick", "SOLIDIFY"); s.thickness = 0.003; s.offset = -1; surface(top, body); draw()
c_, cy, cr, cx = collar("collar", shirt, 32); follow(c_, top)
def front(bm):
    pts = [on((0, 0, chest + 0.025 - i * 0.02), (0, -1, 0), 0.001) for i in range(int((chest + 0.02 - hem) / 0.02))]; strip(bm, pts, 0.015, 0, 0.003, side=(1, 0, 0))
    for p, n in [q for q in pts if q[0]][1::4]: cyl(bm, p + n * 0.005, 0.0055, 0.0055, 0.003, 1, "Y", 10)
    p, n = on((0.085, 0, chest - 0.005), (0, -1, 0), 0.003); box(bm, p, (0.085, 0.004, 0.095), 0.001, 0); box(bm, p + Vector((0, -0.003, 0.04)), (0.087, 0.004, 0.02), 0.001, 0)
    box(bm, p + Vector((0.012, -0.001, 0.055)), (0.05, 0.002, 0.04), 0, 2); box(bm, p + Vector((-0.02, -0.004, 0.05)), (0.006, 0.006, 0.06), 0.002, 3)  # tickets and a pen
follow(gear("front", "Spine2", front, [shirt, button, mat("ticket", (0.60, 0.42, 0.45), 0.8), mat("pen", (0.02, 0.05, 0.3), 0.3)]), top)
# --- checked towel round the neck
def neckcloth(bm):
    back = [(Vector((math.cos(a) * (cx + 0.040), cy + math.sin(a) * (cr + 0.040), neck + 0.018 + 0.022 * math.sin(a))), Vector((math.cos(a), math.sin(a), 0.45)).normalized()) for a in [math.radians(-28 + 236 * i / 22) for i in range(23)]]
    down = lambda s: [on((s * (0.088 - 0.012 * t), 0, neck - 0.045 - 0.27 * t), (0, -1, 0.15), 0.014) for t in [i / 11 for i in range(12)]]
    strip(bm, down(1)[::-1] + back + down(-1), 0.034, 0, 0.007, wave=0.003, ease=12)
follow(cover(gear("towel", "Spine2", neckcloth, [towel]), [top], 0.006), top)
# --- fares folded between the fingers
def cash(bm):
    a, b = J["LeftHandIndex2"][0], J["LeftHandMiddle2"][0]; c = (a + b) / 2
    for i, m in enumerate((0, 1, 2, 0, 1)):
        q = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(c + Vector((0.004 * i - 0.008, 0, 0.032))) @ Matrix.Rotation(math.radians(-16 + 8 * i), 4, "X") @ Matrix.Diagonal((0.0012, 0.052, 0.10, 1)))
        for f in {f for v in q["verts"] for f in v.link_faces}: f.material_index = m
gear("cash", "LeftHand", cash, [mat("note1", (0.35, 0.16, 0.20), 0.8), mat("note2", (0.14, 0.27, 0.20), 0.8), mat("note3", (0.42, 0.33, 0.17), 0.8)])
sandals(dark, strap); park(-1.0)
