"""The Charge (spike), high detail: stacked steel sections in a clamp frame like a tiffin carrier, a glowing core in the middle.
Metres, z up, floor at 0. The player stands on +Y and faces -Y, so their right hand is on -X.
Moving parts are their own objects, each with its pivot at its origin:
  charge (root) > crown (turns about z, slides up with the core) | panel (swings out about its top edge) > key_0..7
                > leg_0..3 (fall open about their hinge) > stake_0..3 (slide into the floor)
The lights read two properties of their object: "glow" (strength) and "heat" (0 violet .. 1 red, 2 white)."""
import bpy, bmesh, math, os
from mathutils import Matrix, Vector
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/charge")
R = math.radians
LITE = False  # the game's light shape (pack.py): fewer sides, no small ridges; those are baked into its pictures from the full one
KEYS = [(x, z) for z in (-0.054, -0.078) for x in (0.0345, 0.0115, -0.0115, -0.0345)]  # on the panel, from its hinge
PANEL = Vector((0, 0.1235, 0.366)); LEG_R, LEG_Z, OPEN = 0.128, 0.05, R(93)
GRIP_X, GRIP_Z, BAR_Z = 0.18, 0.285, 0.452
GRIP_DIR = Vector((0, -0.5, 0.866))  # the side grips lean away from the player, square to a forearm that comes from above


def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    t = m.node_tree; return m, t, t.nodes["Principled BSDF"]


def metal(name, color, rough, metallic=1.0, wear=0.0, bump=0.0, scale=60):
    """Paint or metal with uneven roughness, grime, fine scratches and (wear) chips down to the steel."""
    m, t, b = nodes(name); n, l = t.nodes, t.links
    co = n.new("ShaderNodeTexCoord")
    def noise(s, detail=6, stretch=None):
        x = n.new("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = s; x.inputs["Detail"].default_value = detail
        if stretch:
            mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; l.new(co.outputs["Object"], mp.inputs[0]); l.new(mp.outputs[0], x.inputs["Vector"])
        else: l.new(co.outputs["Object"], x.inputs["Vector"])
        return x.outputs[0]
    def ramp(src, a, c, lo=0.0, hi=1.0):
        r = n.new("ShaderNodeMapRange"); r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = a, c, lo, hi
        l.new(src, r.inputs[0]); return r.outputs[0]
    def mix(f, a, c):
        x = n.new("ShaderNodeMix"); x.data_type = "RGBA"; l.new(f, x.inputs[0])
        for i, v in ((6, a), (7, c)):
            if isinstance(v, tuple): x.inputs[i].default_value = (*v, 1)
            else: l.new(v, x.inputs[i])
        return x.outputs[2]
    dirt = noise(14); fine = noise(scale * 4); scratch = noise(40, 3, (1, 1, 14))
    col = mix(ramp(dirt, 0.35, 0.72), color, tuple(c * 0.55 for c in color))
    r = n.new("ShaderNodeMath"); r.operation = "ADD"; l.new(ramp(dirt, 0.3, 0.7, rough - 0.09, rough + 0.12), r.inputs[0]); l.new(ramp(scratch, 0.35, 0.65, -0.06, 0.06), r.inputs[1])
    if wear:
        chip = ramp(noise(38, 9), 0.72 - wear * 0.1, 0.735 - wear * 0.1)
        col = mix(chip, col, (0.42, 0.41, 0.39)); mt = n.new("ShaderNodeMath"); mt.operation = "MAXIMUM"; mt.inputs[0].default_value = metallic; l.new(chip, mt.inputs[1]); l.new(mt.outputs[0], b.inputs["Metallic"])
    else: b.inputs["Metallic"].default_value = metallic
    l.new(col, b.inputs["Base Color"]); l.new(r.outputs[0], b.inputs["Roughness"])
    if bump:
        bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.0006; l.new(fine, bp.inputs["Height"]); l.new(bp.outputs[0], b.inputs["Normal"])
    return m


def light(name, base=1.0, fixed=None, plasma=False):
    m, t, b = nodes(name); n, l = t.nodes, t.links
    b.inputs["Base Color"].default_value = (0.02, 0.02, 0.025, 1); b.inputs["Roughness"].default_value = 0.25
    def prop(p):
        a = n.new("ShaderNodeAttribute"); a.attribute_type = "OBJECT"; a.attribute_name = p; return a.outputs["Fac"]
    if fixed: b.inputs["Emission Color"].default_value = (*fixed, 1)
    else:
        r = n.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        e[0].color = (0.20, 0.075, 1.0, 1); e[1].color = (1, 0.9, 0.82, 1); x = e.new(0.5); x.color = (1.0, 0.018, 0.008, 1)
        d = n.new("ShaderNodeMath"); d.operation = "MULTIPLY"; d.inputs[1].default_value = 0.5; l.new(prop("heat"), d.inputs[0]); l.new(d.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs["Emission Color"])
    g = n.new("ShaderNodeMath"); g.operation = "MULTIPLY"; g.inputs[1].default_value = base; l.new(prop("glow"), g.inputs[0]); out = g.outputs[0]
    if plasma:  # bright threads twisting through a darker charge
        c = n.new("ShaderNodeTexCoord"); mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 1, 0.45); l.new(c.outputs["Object"], mp.inputs[0])
        x = n.new("ShaderNodeTexNoise"); x.noise_type = "RIDGED_MULTIFRACTAL"; x.normalize = True; x.inputs["Scale"].default_value = 75; x.inputs["Detail"].default_value = 4; x.inputs["Distortion"].default_value = 1.2; l.new(mp.outputs[0], x.inputs["Vector"])
        k = n.new("ShaderNodeMapRange"); k.inputs[1].default_value, k.inputs[2].default_value, k.inputs[3].default_value, k.inputs[4].default_value = 0.25, 0.85, 0.22, 1.7; l.new(x.outputs[0], k.inputs[0])
        q = n.new("ShaderNodeMath"); q.operation = "MULTIPLY"; l.new(out, q.inputs[0]); l.new(k.outputs[0], q.inputs[1]); out = q.outputs[0]
    l.new(out, b.inputs["Emission Strength"])
    return m


def decal(name, file, tintable=1.0):
    m, t, b = nodes(name); i = t.nodes.new("ShaderNodeTexImage"); i.image = bpy.data.images.load(os.path.join(SRC, file)); i.image.pack()
    k = t.nodes.new("ShaderNodeTexNoise"); k.inputs["Scale"].default_value = 55; k.inputs["Detail"].default_value = 8
    c = t.nodes.new("ShaderNodeTexCoord"); t.links.new(c.outputs["Object"], k.inputs["Vector"])
    r = t.nodes.new("ShaderNodeMapRange"); r.inputs[1].default_value, r.inputs[2].default_value = 0.36, 0.42; t.links.new(k.outputs[0], r.inputs[0])
    a = t.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY"; t.links.new(i.outputs[1], a.inputs[0]); t.links.new(r.outputs[0], a.inputs[1])
    t.links.new(i.outputs[0], b.inputs["Base Color"]); t.links.new(a.outputs[0], b.inputs["Alpha"]); b.inputs["Roughness"].default_value = 0.6
    return m


def build():
    M = dict(
        paint=metal("charge_paint", (0.052, 0.060, 0.050), 0.46, 0.0, wear=0.35, bump=0.25), edge=metal("charge_edge", (0.36, 0.35, 0.32), 0.34),
        steel=metal("charge_steel", (0.46, 0.46, 0.45), 0.27, scale=90), dark=metal("charge_dark", (0.045, 0.047, 0.052), 0.4, bump=0.2),
        rubber=metal("charge_rubber", (0.016, 0.016, 0.017), 0.72, 0.0, bump=0.6), brass=metal("charge_brass", (0.52, 0.33, 0.12), 0.3),
        key=metal("charge_key", (0.055, 0.056, 0.06), 0.55, 0.0, bump=0.2), core=light("charge_core", 3.2, plasma=True), led=light("charge_led", 1.5),
        ink=light("charge_ink", 1.6, (1.0, 0.72, 0.42)), wire=metal("charge_wire", (0.28, 0.035, 0.025), 0.45, 0.0), wire2=metal("charge_wire2", (0.03, 0.035, 0.05), 0.45, 0.0),
        name=decal("charge_name", "decal-name.png"), stripe=decal("charge_stripe", "decal-stripe.png"))
    g, gt, gb = nodes("charge_glass"); M["glass"] = g
    gb.inputs["Base Color"].default_value = (0.7, 0.68, 0.85, 1); gb.inputs["Roughness"].default_value = 0.06; gb.inputs["Alpha"].default_value = 0.16
    for m in (g, M["name"], M["stripe"]): m.surface_render_method = "BLENDED"
    col = bpy.data.collections.new("Charge"); bpy.context.scene.collection.children.link(col)

    def empty(name, loc=(0, 0, 0), parent=None):
        o = bpy.data.objects.new(name, None); o.empty_display_size = 0.03; o.location = loc; o.parent = parent; col.objects.link(o); return o
    root = empty("charge"); crown = empty("crown", parent=root); panel = empty("panel", PANEL, root)
    legs, stakes = [], []
    for i in range(4):
        a = R(45 + 90 * i); l = empty(f"leg_{i}", (math.cos(a) * LEG_R, math.sin(a) * LEG_R, LEG_Z), root); l.rotation_mode = "XYZ"; l.rotation_euler = (0, 0, a); legs.append(l)
        stakes.append(empty(f"stake_{i}", (0, 0, 0.19), l))

    def obj(name, bm, mat, parent=root, bevel=0.0014, seg=3, edge="edge", angle=32):
        me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        for p in me.polygons: p.use_smooth = True
        o = bpy.data.objects.new("c_" + name, me); o.parent = parent; col.objects.link(o)
        me.materials.append(M[mat]); me.materials.append(M[edge] if mat in ("paint", "dark") else M[mat])
        if LITE: bevel, seg = (bevel if bevel >= 0.0018 else 0), 1
        if bevel:
            b = o.modifiers.new("bevel", "BEVEL"); b.width, b.segments, b.angle_limit, b.material, b.harden_normals = bevel, seg, R(angle), 1, True
        else: me.set_sharp_from_angle(angle=R(angle))
        return o

    def lathe(bm, prof, seg=128, m=Matrix(), closed=False):
        """Turns (radius, z) points round z."""
        if LITE: seg = 40 if seg > 100 else 28 if seg > 64 else 14 if seg > 32 else 8 if seg > 20 else 6
        rings = [[bm.verts.new(m @ Vector((r * math.cos(k * math.tau / seg), r * math.sin(k * math.tau / seg), z))) for k in range(seg)] if r > 1e-6 else [bm.verts.new(m @ Vector((0, 0, z)))] for r, z in prof]
        for a, b in zip(rings, rings[1:] + ([rings[0]] if closed else [])):
            for k in range(seg):
                j = (k + 1) % seg
                f = [a[k], a[j], b[j], b[k]] if len(a) > 1 and len(b) > 1 else [a[0], b[j], b[k]] if len(a) == 1 else [a[k], a[j], b[0]]
                bm.faces.new(f)
        return bm

    def box(bm, size, m=Matrix(), taper=1.0):
        v = bmesh.ops.create_cube(bm, size=1)["verts"]
        for x in v:
            k = taper if x.co.z > 0 else 1.0; x.co = m @ Vector((x.co.x * size[0] * k, x.co.y * size[1] * k, x.co.z * size[2]))
        return bm

    def rod(bm, a, b, r, seg=32, dome=False):
        a, b = Vector(a), Vector(b); d = b - a; m = Matrix.Translation(a) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4(); L = d.length
        return lathe(bm, [(0, 0), (r, 0), (r, L), (0, L)] if not dome else [(0, 0), (r * 0.7, 0), (r, r * 0.4), (r, L - r * 0.4), (r * 0.7, L), (0, L)], seg, m)

    def tube(name, pts, r, mat, parent=root, seg=16):
        c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"; s = c.splines.new("NURBS"); s.points.add(len(pts) - 1)
        for p, q in zip(s.points, pts): p.co = (*q, 1)
        s.use_endpoint_u = True; s.order_u = 4; c.bevel_depth, c.bevel_resolution, c.resolution_u = r, 1 if LITE else seg // 4, 4 if LITE else 24
        t = bpy.data.objects.new("tmp", c); col.objects.link(t); bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
        me.name = name; me.materials.clear(); me.materials.append(M[mat]); o = bpy.data.objects.new("c_" + name, me); o.parent = parent; col.objects.link(o)
        for p in me.polygons: p.use_smooth = True
        return o

    def screw(bm, at, out, r=0.0052, hex_=True):
        """A socket screw: washer, head and a six-sided hole."""
        m = Matrix.Translation(at) @ Vector(out).to_track_quat("Z", "Y").to_matrix().to_4x4()
        if LITE: return lathe(bm, [(r * 1.25, 0), (r * 1.05, 0.0048), (0, 0.0048)], 6, m)
        lathe(bm, [(0, 0), (r * 1.45, 0), (r * 1.45, 0.0012), (r, 0.0012), (r, 0.0048), (r * 0.62, 0.0048), (r * 0.62, 0.0022), (0, 0.0022)] , 24, m)
    B = bmesh.new
    polar = lambda r, a, z: Vector((r * math.cos(a), r * math.sin(a), z))

    # --- the body: two pressed-steel sections with rolled lips, ribs and collars
    obj("lower", lathe(B(), [(0, 0.016), (0.092, 0.016), (0.104, 0.022), (0.121, 0.03), (0.121, 0.066), (0.113, 0.071), (0.113, 0.086), (0.1105, 0.088), (0.1105, 0.094), (0.113, 0.096), (0.113, 0.112),
        (0.1105, 0.114), (0.1105, 0.12), (0.113, 0.122), (0.113, 0.152), (0.119, 0.156), (0.119, 0.17), (0.113, 0.175), (0.09, 0.175), (0.084, 0.17), (0, 0.17)]), "paint")
    obj("upper", lathe(B(), [(0.036, 0.272), (0.09, 0.272), (0.113, 0.275), (0.119, 0.28), (0.119, 0.293), (0.113, 0.297), (0.113, 0.35), (0.119, 0.354), (0.119, 0.366), (0.112, 0.373), (0.074, 0.379), (0.07, 0.376), (0.052, 0.376), (0.05, 0.384), (0.036, 0.384)], closed=True), "paint")
    bm = B()  # knurled lock rings between the sections
    for z0, z1 in ((0.172, 0.182), (0.263, 0.274)):
        lathe(bm, [(0.09, z0), (0.107, z0), (0.107, z1), (0.09, z1)], 128, closed=True)
        for k in range(0 if LITE else 72): box(bm, (0.004, 0.0024, z1 - z0 - 0.002), Matrix.Rotation(k * math.tau / 72, 4, "Z") @ Matrix.Translation((0.1075, 0, (z0 + z1) / 2)))
    obj("rings", bm, "dark", bevel=0.0005, seg=2)
    bm = B()
    for k in range(12): rod(bm, polar(0.098, (k + 0.5) * math.tau / 12, 0.178), polar(0.098, (k + 0.5) * math.tau / 12, 0.268), 0.0032, 20)
    lathe(bm, [(0.094, 0.2225), (0.1015, 0.2225), (0.1015, 0.2275), (0.094, 0.2275)], closed=True)
    obj("cage", bm, "steel", bevel=0.0004, seg=2)
    obj("glass", lathe(B(), [(0.086, 0.18), (0.086, 0.266)]), "glass", bevel=0)
    bm = B(); lathe(bm, [(0, 0.17), (0.07, 0.17), (0.062, 0.182), (0.044, 0.186), (0.04, 0.178), (0, 0.178)]); lathe(bm, [(0.036, 0.262), (0.06, 0.262), (0.072, 0.273), (0.036, 0.273)], closed=True)
    for k in range(6):  # coils round the core seat
        a = k * math.tau / 6; rod(bm, polar(0.058, a, 0.176), polar(0.058, a, 0.268), 0.0062 if LITE else 0.0045, 20)
        for q in range(0 if LITE else 13): lathe(bm, [(0.0045, -0.0022), (0.0068, 0), (0.0045, 0.0022)], 20, Matrix.Translation(polar(0.058, a, 0.188 + q * 0.0058)))
    obj("coils", bm, "brass", bevel=0.0003, seg=1)

    # --- the clamp frame: a flat bar up each side, over the top edge, held by a latch (the tiffin carrier's)
    bars, bolts, latch = B(), B(), B()
    for s in (1, -1):
        box(bars, (0.0065, 0.036, 0.336), Matrix.Translation((s * 0.1245, 0, 0.2)))
        box(bars, (0.03, 0.036, 0.0065), Matrix.Translation((s * 0.113, 0, 0.3765)))
        box(bars, (0.024, 0.044, 0.02), Matrix.Translation((s * 0.119, 0, 0.032)))
        for z in (0.06, 0.085, 0.163, 0.226, 0.36):
            for y in ((-0.011, 0.011) if z in (0.06, 0.163) else (0,)): screw(bolts, (s * 0.1277, y, z), (s, 0, 0))
        for y in (-0.01, 0.01): screw(bolts, (s * 0.107, y, 0.3797), (0, 0, 1), 0.004)
        box(latch, (0.007, 0.022, 0.04), Matrix.Translation((s * 0.1305, 0, 0.123))); box(latch, (0.012, 0.022, 0.006), Matrix.Translation((s * 0.134, 0, 0.105))); rod(latch, (s * 0.131, -0.017, 0.143), (s * 0.131, 0.017, 0.143), 0.004, 20)
    obj("frame", bars, "dark", bevel=0.0018); obj("latch", latch, "steel", bevel=0.001)
    # side grips: a leaning rubber-wrapped bar on two forged arms
    grip, arm = B(), B()
    for s in (1, -1):
        c = Vector((s * GRIP_X, 0, GRIP_Z)); lo, hi = c - GRIP_DIR * 0.06, c + GRIP_DIR * 0.06
        m = Matrix.Translation(lo) @ GRIP_DIR.to_track_quat("Z", "Y").to_matrix().to_4x4()
        prof = [(0, 0.004), (0.0125, 0.004), (0.0142, 0.007)]
        for k in range(0 if LITE else 16): z = 0.012 + k * 0.0062; prof += [(0.0142, z), (0.0128, z + 0.0012), (0.0128, z + 0.0024), (0.0142, z + 0.0036)]
        lathe(grip, prof + [(0.0142, 0.113), (0.0125, 0.116), (0, 0.116)], 48, m)
        for e, y in ((lo, 0.012), (hi, -0.012)):
            rod(arm, (s * 0.124, y * 0.6, e.z + (0.012 if e is hi else -0.004)), e, 0.0078, 32); d = GRIP_DIR * 0.006
            rod(arm, e - d, e + d, 0.0168, 40); screw(bolts, e + (d if e is hi else -d), GRIP_DIR if e is hi else -GRIP_DIR, 0.006)
            lathe(arm, [(0, 0), (0.015, 0), (0.015, 0.005), (0.0085, 0.009), (0, 0.009)], 40, Matrix.Translation((s * 0.1275, y * 0.6, e.z + (0.012 if e is hi else -0.004))) @ Matrix.Rotation(s * math.pi / 2, 4, "Y"))
    obj("grips", grip, "rubber", bevel=0.0004, seg=2); obj("grip_arms", arm, "dark", bevel=0.0012)
    # base: feet, vents, hinge brackets
    base, pins, vent = B(), B(), B()
    lathe(base, [(0, 0.004), (0.082, 0.004), (0.088, 0.008), (0.088, 0.02), (0, 0.02)])
    for i in range(4):
        q = Matrix.Rotation(R(45 + 90 * i), 4, "Z")
        for y in (-0.0205, 0.0205): box(base, (0.03, 0.007, 0.034), q @ Matrix.Translation((0.128, y, 0.048)))
        rod(pins, q @ Vector((LEG_R, -0.027, LEG_Z)), q @ Vector((LEG_R, 0.027, LEG_Z)), 0.0055, 32)
        for y in (-1, 1): screw(bolts, q @ Vector((LEG_R, y * 0.0265, LEG_Z)), q.to_3x3() @ Vector((0, y, 0)), 0.0055)
    for k in range(0 if LITE else 64):
        a = k * math.tau / 64
        if min(abs(((a - R(x) + math.pi) % math.tau) - math.pi) for x in (0, 45, 135, 180, 225, 315)) > R(13.5): box(vent, (0.004, 0.0045, 0.02), Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0.1205, 0, 0.048)))
    obj("base", base, "dark"); obj("pins", pins, "steel", bevel=0.0008); obj("vents", vent, "rubber", bevel=0.0008, seg=2)
    # screws round the collars and lid
    for k in range(16):
        a = (k + 0.5) * math.tau / 16; screw(bolts, polar(0.062, a, 0.3762), (0, 0, 1), 0.0034)
        if abs(math.cos(a)) < 0.9: screw(bolts, polar(0.1185, a, 0.163), (math.cos(a), math.sin(a), 0), 0.0036)
    obj("bolts", bolts, "steel", bevel=0.0004, seg=2)
    # back: junction box, cables, aerial, the painted name
    box(bm := B(), (0.062, 0.022, 0.05), Matrix.Translation((0.0, -0.121, 0.135)), 0.9); box(bm, (0.05, 0.016, 0.034), Matrix.Translation((0.0, -0.12, 0.325)))
    obj("junction", bm, "paint", bevel=0.003)
    for i, (x, w) in enumerate(((-0.018, "wire"), (-0.006, "wire2"), (0.006, "brass"), (0.018, "wire2"))):
        tube(f"cable_{i}", [(x, -0.122, 0.155), (x * 1.2, -0.124, 0.18), (x * 1.9, -0.139 - abs(x) * 0.3, 0.215), (x * 2.1, -0.142, 0.25), (x * 1.4, -0.127, 0.29), (x, -0.122, 0.312)], 0.0031, w)
    bm = B()
    for x in (-0.018, -0.006, 0.006, 0.018):
        rod(bm, (x, -0.122, 0.157), (x, -0.122, 0.166), 0.0046, 24); rod(bm, (x, -0.122, 0.301), (x, -0.122, 0.311), 0.0046, 24)
    rod(bm, (0.045, -0.088, 0.374), (0.045, -0.088, 0.392), 0.007, 32); obj("glands", bm, "steel", bevel=0.0006)
    bm = B(); rod(bm, (0.045, -0.088, 0.39), (0.045, -0.088, 0.41), 0.0033, 24, True); lathe(bm, [(0, 0), (0.005, 0.001), (0.005, 0.011), (0, 0.013)], 24, Matrix.Translation((0.045, -0.088, 0.406))); obj("aerial", bm, "rubber", bevel=0.0004)

    def patch(name, r, a0, a1, z0, z1, mat, n=40, v=1):  # a picture wrapped on the round body, seen from outside
        if LITE: n = 5
        bm = B(); uv = bm.loops.layers.uv.new("uv"); ring = [[bm.verts.new(polar(r, a0 + (a1 - a0) * k / n, z)) for z in (z0, z1)] for k in range(n + 1)]
        for k in range(n):
            f = bm.faces.new((ring[k][0], ring[k + 1][0], ring[k + 1][1], ring[k][1]))
            for lp, c in zip(f.loops, ((k / n, 0), ((k + 1) / n, 0), ((k + 1) / n, v), (k / n, v))): lp[uv].uv = c
        return obj(name, bm, mat, bevel=0)
    patch("name_l", 0.11345, R(14), R(31), 0.3, 0.322, "name")
    patch("name_big", 0.11345, R(72), R(108), 0.1225, 0.1515, "name"); patch("stripe_f", 0.11345, R(66), R(114), 0.097, 0.111, "stripe", v=0.3)

    # --- lights on the body
    bm = B(); lathe(bm, [(0.0705, 0.3765), (0.0735, 0.3795), (0.0735, 0.3805), (0.0705, 0.3805)], closed=True); obj("ring_light", bm, "led", bevel=0)
    bm = B()
    for s in (1, -1):
        for k in range(3): box(bm, (0.003, 0.0045, 0.012), Matrix.Rotation(R(90 + s * (32 + 4.4 * k)), 4, "Z") @ Matrix.Translation((0.1132, 0, 0.323)))
    obj("side_light", bm, "led", bevel=0.0006)

    # --- the crown: T-handle, column and the core that comes out with it
    bm = B(); lathe(bm, [(0, 0.386), (0.031, 0.386), (0.034, 0.389), (0.034, 0.401), (0.029, 0.406), (0.0125, 0.41), (0.0105, 0.416), (0.0105, 0.44), (0, 0.44)], 48 if LITE else 96)
    lathe(bm, [(0, 0.27), (0.031, 0.27), (0.031, 0.276), (0.026, 0.28), (0.026, 0.386), (0, 0.386)], 48 if LITE else 96)
    for k in range(0 if LITE else 36): box(bm, (0.003, 0.0028, 0.011), Matrix.Rotation(k * math.tau / 36, 4, "Z") @ Matrix.Translation((0.0342, 0, 0.395)))
    rod(bm, (-0.017, 0, BAR_Z), (0.017, 0, BAR_Z), 0.0135, 48); obj("crown", bm, "dark", crown, bevel=0.0008)
    bm = B()
    for s in (1, -1):
        m = Matrix.Translation((s * 0.015, 0, BAR_Z)) @ Matrix.Rotation(s * math.pi / 2, 4, "Y"); prof = [(0, 0), (0.0125, 0)]
        for k in range(0 if LITE else 8): z = 0.003 + k * 0.0062; prof += [(0.0135, z), (0.0122, z + 0.0012), (0.0122, z + 0.0024), (0.0135, z + 0.0036)]
        lathe(bm, prof + [(0.0135, 0.054), (0, 0.054)], 48, m)
    obj("crown_grip", bm, "rubber", crown, bevel=0.0004, seg=2)
    bm = B(); [rod(bm, (s * 0.0685, 0, BAR_Z), (s * 0.077, 0, BAR_Z), 0.0148, 48) for s in (1, -1)]
    for k in range(3): rod(bm, polar(0.029, k * math.tau / 3, 0.178), polar(0.029, k * math.tau / 3, 0.272), 0.0022, 16)
    lathe(bm, [(0, 0.174), (0.024, 0.174), (0.032, 0.178), (0.032, 0.184), (0, 0.184)], 64); obj("crown_steel", bm, "steel", crown, bevel=0.001)
    obj("core", lathe(B(), [(0, 0.184), (0.0205, 0.184), (0.0235, 0.189), (0.0235, 0.265), (0.0205, 0.27), (0, 0.27)], 64), "core", crown, bevel=0)
    bm = B(); [rod(bm, (s * 0.0768, 0, BAR_Z), (s * 0.0782, 0, BAR_Z), 0.0075, 32) for s in (1, -1)]; obj("crown_light", bm, "led", crown, bevel=0)

    # --- front: the housing, and the control panel that swings out of it
    bm = B(); box(bm, (0.124, 0.018, 0.112), Matrix.Translation((0, 0.108, 0.3155))); obj("housing", bm, "paint", bevel=0.004)
    bm = B(); box(bm, (0.104, 0.002, 0.092), Matrix.Translation((0, 0.1178, 0.3155)))
    obj("board", bm, "rubber", bevel=0)
    bm = B()
    for x, z, w, h in ((-0.03, 0.335, 0.02, 0.012), (0.0, 0.34, 0.014, 0.014), (0.03, 0.33, 0.022, 0.02), (-0.025, 0.3, 0.03, 0.01), (0.022, 0.298, 0.012, 0.018)): box(bm, (w, 0.003, h), Matrix.Translation((x, 0.1192, z)))
    obj("chips", bm, "brass", bevel=0.0005)
    bm = B(); box(bm, (0.114, 0.0095, 0.1), Matrix.Translation((0, 0.0055, -0.05))); obj("panel", bm, "dark", panel, bevel=0.0028)
    bm = B(); rod(bm, (-0.058, 0.0015, 0), (0.058, 0.0015, 0), 0.0042, 24)
    for x in (-0.05, 0.05):
        for z in (-0.007, -0.093): screw(bm, (x, 0.0102, z), (0, 1, 0), 0.0025)
    obj("hinge", bm, "steel", panel, bevel=0.0004)
    bm = B(); box(bm, (0.09, 0.0015, 0.028), Matrix.Translation((0, 0.0107, -0.0245))); obj("screen", bm, "key", panel, bevel=0.0005)
    # the read-out: a row of cells that fill as the code goes in, and a bar under it
    for k in range(4): box(b := B(), (0.0165, 0.0006, 0.012), Matrix.Translation(((1.5 - k) * 0.0205, 0.0117, -0.0215))); obj(f"cell_{k}", b, "led", panel, bevel=0)
    box(b := B(), (0.08, 0.0006, 0.0022), Matrix.Translation((0, 0.0117, -0.0335))); obj("bar", b, "ink", panel, bevel=0)
    for i, (x, z) in enumerate(KEYS):
        k = empty(f"key_{i}", (x, 0.0102, z), panel); box(b := B(), (0.0185, 0.0055, 0.0185), Matrix.Translation((0, 0.0018, 0))); obj(f"keycap_{i}", b, "key", k, bevel=0.0022, seg=4)
        if LITE: continue
        c = bpy.data.curves.new("n", "FONT"); c.body = "1234567✱"[i] if i < 7 else "OK"; c.size = 0.0115 if i < 7 else 0.0082; c.align_x = c.align_y = "CENTER"; c.extrude = 0.00012
        t = bpy.data.objects.new("tmp", c); col.objects.link(t); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(t)
        me.transform(Matrix.Translation((0, 0.00465, 0)) @ Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")); me.materials.clear(); me.materials.append(M["ink"])
        o = bpy.data.objects.new(f"c_digit_{i}", me); o.parent = k; col.objects.link(o)

    # --- the legs: folded they are the cage's corner posts; open they lie out and stake the floor
    for i, l in enumerate(legs):
        bm = B(); box(bm, (0.013, 0.03, 0.19), Matrix.Translation((0.0085, 0, 0.1)), 0.72); rod(bm, (0, -0.0155, 0), (0, 0.0155, 0), 0.0115, 40); box(bm, (0.02, 0.026, 0.03), Matrix.Translation((0.009, 0, 0.192)))
        obj(f"leg_{i}", bm, "paint", l, bevel=0.0022)
        bm = B(); rod(bm, (0.0155, 0, 0.03), (0.0155, 0, 0.1), 0.0062, 32); rod(bm, (0.0155, 0, 0.1), (0.0155, 0, 0.17), 0.0038, 24)
        for z in (0.03, 0.1, 0.168): box(bm, (0.011, 0.0155, 0.007), Matrix.Translation((0.0155, 0, z)))
        for z in (0.05, 0.062, 0.074): lathe(bm, [(0.006, z - 0.002), (0.0076, z), (0.006, z + 0.002)], 32, Matrix.Translation((0.0155, 0, 0)))
        obj(f"piston_{i}", bm, "steel", l, bevel=0.0008)
        bm = B(); [box(bm, (0.0012, 0.016 * (1 - k * 0.07), 0.004), Matrix.Translation((0.0022, 0, 0.045 + k * 0.017))) for k in range(0 if LITE else 7)]; obj(f"leg_slots_{i}", bm, "rubber", l, bevel=0)
        bm = B(); box(bm, (0.012, 0.0085, 0.0025), Matrix.Translation((0.009, 0, 0.2078))); obj(f"leg_light_{i}", bm, "led", l, bevel=0.0004)
        q = Matrix.Rotation(math.pi / 2, 4, "Y"); bm = B(); lathe(bm, [(0, -0.014), (0.0062, -0.014), (0.0062, 0.014), (0.0052, 0.017), (0.0011, 0.0305), (0, 0.031)], 32, Matrix.Translation((0.005, 0, 0)) @ q); obj(f"stake_{i}", bm, "steel", stakes[i], bevel=0.0004)
        bm = B(); lathe(bm, [(0.0066, 0), (0.0105, 0), (0.0105, 0.005), (0.0066, 0.005)], 32, Matrix.Translation((0.018, 0, 0.19)) @ q, True); obj(f"stake_seat_{i}", bm, "brass", l, bevel=0.0006)
    lamp = bpy.data.lights.new("core_light", "POINT"); lamp.energy, lamp.color, lamp.shadow_soft_size = 1.2, (0.55, 0.4, 1), 0.02
    lo = bpy.data.objects.new("core_light", lamp); lo.location = (0, 0, 0.225); lo.parent = crown; col.objects.link(lo)
    for o in col.objects: o["glow"], o["heat"] = 1.0, 0.0
    return root


def state(crown_z=0.0, crown_rot=0.0, legs=0.0, stakes=0.0, panel=0.0, keys=(), drop=0.0, tilt=0.0, side=0.0, glow=1.0, heat=0.0, cells=0.0, core=None):
    """Puts every moving part where it belongs (0 folded .. 1 open)."""
    O = bpy.data.objects
    O["charge"].location = (side, 0, drop); O["charge"].rotation_euler = (tilt, 0, 0)
    O["crown"].location.z = crown_z; O["crown"].rotation_euler.z = crown_rot; O["panel"].rotation_euler.x = R(52) * panel
    for i in range(4): O[f"leg_{i}"].rotation_euler.y = OPEN * legs; O[f"stake_{i}"].location.x = 0.022 * stakes
    for i in range(8): O[f"key_{i}"].location.y = 0.0102 - 0.0028 * dict(keys).get(i, 0.0)
    for o in bpy.data.collections["Charge"].objects: o["glow"], o["heat"] = glow, heat
    O["c_core"]["glow"] = glow if core is None else core
    for k in range(4): O[f"c_cell_{k}"]["glow"] = 0.06 + glow * max(0.0, min(1.0, cells - k))
    c = [(0.3, 0.14, 1.0), (1.0, 0.03, 0.015), (1, 0.9, 0.82)]; k = min(1.999, heat); a, b = c[int(k)], c[int(k) + 1]
    L = O["core_light"].data; L.color = [x + (y - x) * (k % 1) for x, y in zip(a, b)]; L.energy = 1.2 * (glow if core is None else core)
