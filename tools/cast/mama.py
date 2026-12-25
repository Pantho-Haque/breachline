# Cha-er Mama: the tea seller. Run in the live Blender.
NAME = "mama"
KIT = "/Users/guess/Desktop/mine/breachline/tools/cast/kit.py"; exec(compile(open(KIT).read(), KIT, "exec"))
make_body(dict(gender=1.0, age=0.72, muscle=0.4, weight=0.86, height=0.42, proportions=0.35), dict(asian=0.25, caucasian=0.5, african=0.25),
    {"head/head-round": 0.3, "neck/neck-double-incr": 0.3}, {}); bend("mama")  # his face: tools/cast/faces.json was measured on exactly this body
arm = J["LeftArm"][0].z - 0.11; scoop = neck - 0.105
head(lambda c: c.z < 0.42 or c.z > waist - 0.05 and (abs(c.x) > 0.2 or c.z > scoop - 0.02 or c.z > arm - 0.03 and abs(c.x) > 0.105), "middleage_asian_male/middleage_lightskinned_male_diffuse2.png", (0.6, 0.5, 0.45), "009", 0.0, keep=0.7); wear()
hairline(fitted("hair", "hair/short01/short01.mhclo", "hair/short01/short01_diffuse.png", hsv=(0.5, 0.3, 0.7)))
vest = cloth("vest", (0.50, 0.485, 0.44), 700, 0.7, 0.3); lungi = pattern(cloth("lungi", (0.05, 0.09, 0.16), fade=0.5), "check", (0.035, 0.10, 0.17), (0.20, 0.24, 0.24), 0.052)
gam = pattern(cloth("gamcha", (0.35, 0.03, 0.03), 500), "check", (0.40, 0.030, 0.025), (0.52, 0.42, 0.34), 0.026); clay, tea, rope = cloth("clay", (0.33, 0.125, 0.06), 300, 0.2, 0.3), mat("tea", (0.16, 0.05, 0.015), 0.15), cloth("rope", (0.20, 0.13, 0.06), 300, 0.1)
steel, dark = mat("steel", (0.55, 0.55, 0.54), 0.28, 1), cloth("rubber", (0.03, 0.028, 0.028), 300, 0.1)
# --- sleeveless vest with a deep neck
def shown(c):
    a = abs(c.x); return c.z > waist - 0.015 and a < 0.3 and (c.z < arm or a < 0.110 and (c.z < scoop or a > 0.072))
vst = piece("vest", "helper-tights", shown, [vest], lambda c: 0, 0.009, [("z", waist - 0.015), ("z", scoop), ("z", arm), ("x", 0.072), ("x", -0.072), ("x", 0.110), ("x", -0.110)], 3)
tr = surface(sk)
for v in vst.data.vertices:  # the straps lie on the shoulders
    if v.co.z > scoop: h = tr.find_nearest(v.co); w = step(v.co.z, scoop, scoop + 0.04); v.co = v.co.lerp(h[0] + h[1] * 0.006, w)
follow(vst)
# --- lungi: a tube of checked cloth, knotted in front
def drape(v):
    a = math.atan2(v.x, -v.y); down = step(waist - v.z, 0, 0.7); r = 1 + 0.03 * down + (0.035 * math.sin(a * 9) + 0.02 * math.sin(a * 17 + 1)) * down * (1.3 if abs(a) < 0.9 else 0.6)
    v.x *= r; v.y = (v.y - 0.0) * r; return v
lun = piece("lungi", "helper-skirt", lambda c: c.z > 0.16 and c.z < waist + 0.035, [lungi], lambda c: 0, 0.012, [("z", 0.16), ("z", waist + 0.035)], 2, fine=2, shape=drape)
cover(lun, [vst], 0.006); s = lun.modifiers.new("Thick", "SOLIDIFY"); s.thickness = 0.004
surface(lun, bpy.data.objects[NAME + "_vest"])
def knot(bm):
    p, n = on((0, 0, waist + 0.005), (0, -1, 0), 0.012)
    for i, (dx, dz, r) in enumerate(((0, 0, 0.030), (0.022, 0.012, 0.022), (-0.022, 0.01, 0.022))):
        q = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r); 
        for v in q["verts"]: v.co = Vector((v.co.x * 1.2, v.co.y * 0.7, v.co.z)) * (1 + 0.25 * mnoise.noise(v.co * 60)) + p + Vector((dx, 0, dz))
    strip(bm, [(p + Vector((0.01, -0.010 - 0.004 * i, -0.02 - 0.022 * i)), Vector((0, -1, 0))) for i in range(7)], 0.032, 0, 0.004, side=(1, 0, 0), wave=0.004)
follow(gear("knot", "Hips", knot, [lungi])); draw()
# --- gamcha over the left shoulder
surface(sk, bpy.data.objects[NAME + "_vest"])
def gamcha(bm):
    pts = []
    for i in range(30):
        a = math.radians(-112 + 215 * i / 29); p, n = on((0.105, 0.0, chest + 0.02), (0, math.sin(a), math.cos(a)), 0.012); pts.append((p, n))
    f, b = pts[0][0], pts[-1][0]
    pts = [on((0.105, 0, f.z - 0.03 * k), (0, -1, 0), 0.012) for k in range(5, 0, -1)] + pts + [on((0.105, 0, b.z - 0.03 * k), (0, 1, 0), 0.012) for k in range(1, 7)]
    strip(bm, pts, 0.062, 0, 0.005, side=(1, 0, 0), wave=0.006)
follow(cover(gear("gamcha", "Spine2", gamcha, [gam]), [vst, sk], 0.007)); draw()
# --- a rope of clay cups round the belly, a steel kettle at the hip
surface(lun, bpy.data.objects[NAME + "_vest"])
def cups(bm):
    ring = [on((0, 0.0, waist + 0.045), (math.sin(a), -math.cos(a), 0), 0.016) for a in [math.radians(-180 + 360 * i / 48) for i in range(49)]]; strip(bm, ring, 0.006, 0, 0.007, side=(0, 0, 1))
    for d in (-78, -58, -38, 38, 58, 78):
        a = math.radians(d); p, n = on((0, 0, waist + 0.02), (math.sin(a), -math.cos(a), 0), 0.036)
        if p: cyl(bm, p + Vector((0, 0, -0.012)), 0.019, 0.029, 0.055, 1, n=18); cyl(bm, p + Vector((0, 0, 0.0145)), 0.0255, 0.0265, 0.004, 2, n=18)
follow(gear("cups", "Hips", cups, [rope, clay, tea]))
def kettle(bm):
    p, n = on((0, 0.03, waist - 0.06), (-1, 0.1, 0), 0.075); prof = ((0.0, -0.075), (0.058, -0.073), (0.066, -0.05), (0.062, -0.01), (0.045, 0.022), (0.032, 0.03), (0.030, 0.036), (0.012, 0.045), (0.010, 0.056), (0.0, 0.058)); rows = [[bm.verts.new(p + Vector((r * math.cos(t), r * math.sin(t), z))) for t in [2 * math.pi * i / 24 for i in range(24)]] for r, z in prof]
    for a, b in zip(rows, rows[1:]):
        for i in range(24): bm.faces.new((a[i], a[(i + 1) % 24], b[(i + 1) % 24], b[i])).smooth = True
    for i in range(6): cyl(bm, p + Vector((0, -0.062 - 0.009 * i, -0.03 + 0.012 * i)), 0.013 - 0.0012 * i, 0.012 - 0.0012 * i, 0.016, 0, n=12)
    strip(bm, [(p + Vector((0, 0.058 * math.cos(t), 0.02 + 0.075 * math.sin(t))), Vector((0, math.cos(t), math.sin(t)))) for t in [math.pi * i / 16 for i in range(17)]], 0.007, 1, 0.004, side=(1, 0, 0))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
gear("kettle", "Hips", kettle, [steel, dark]); draw()
# --- sandals (the moustache is in the picture)
sandals(dark, cloth("sandalstrap", (0.10, 0.045, 0.02), 300, 0.1)); park(1.15)
