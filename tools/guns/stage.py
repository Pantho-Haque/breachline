"""What the guns are shown in: a quiet indoor range (the targets move with the view, the eye stays at 0), and the shot's effects."""
import bpy, math, random
from mathutils import Matrix, Quaternion, Vector
import os, kit
R = math.radians


def build(sc):
    world = bpy.data.worlds.get("range") or bpy.data.worlds.new("range"); sc.world = world; world.use_nodes = True; t = world.node_tree; bg = t.nodes["Background"]
    e = t.nodes.new("ShaderNodeTexEnvironment"); e.image = bpy.data.images.load(os.path.join(bpy.utils.system_resource("DATAFILES"), "studiolights/world/interior.exr")); e.image.pack(); hs = t.nodes.new("ShaderNodeHueSaturation"); hs.inputs["Saturation"].default_value = 0.35; t.links.new(e.outputs[0], hs.inputs["Color"]); t.links.new(hs.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.4
    col = bpy.data.collections.new("Range"); sc.collection.children.link(col); root = bpy.data.objects.new("range", None); root.empty_display_size = 0.2; col.objects.link(root)
    def mat(n, c, r, m=0.0, bump=0.0, scale=8): return kit.finish("s_" + n, c, r, m, 0, bump=bump, bump_scale=scale)
    def slab(n, lo, hi, m):
        lo, hi = Vector(lo), Vector(hi); me = bpy.data.meshes.new(n); v = [(x, y, z) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]; me.from_pydata(v, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]); me.materials.append(m); o = bpy.data.objects.new(n, me); o.parent = root; col.objects.link(o); return o
    con, dark, foam, lane, stripe = mat("concrete", (0.075, 0.074, 0.072), 0.85, bump=0.15, scale=14), mat("steel", (0.055, 0.058, 0.065), 0.5, 0.6), mat("foam", (0.018, 0.02, 0.024), 0.95), mat("floor", (0.06, 0.06, 0.062), 0.42), mat("stripe", (0.30, 0.17, 0.02), 0.6)
    slab("floor", (-4.2, -3, -1.75), (4.2, 26, -1.65), lane); slab("ceiling", (-4.2, -3, 1.45), (4.2, 26, 1.55), foam); slab("wall_l", (-4.3, -3, -1.7), (-4.2, 26, 1.5), con); slab("wall_r", (4.2, -3, -1.7), (4.3, 26, 1.5), con); slab("back", (-4.2, 24, -1.7), (4.2, 24.2, 1.5), foam)
    for i in range(7): slab(f"baffle{i}", (-4.2, 3 + i * 3.4, 1.12), (4.2, 3.08 + i * 3.4, 1.5), dark); [slab(f"pillar{i}{x}", (x - 0.09, 3 + i * 3.4, -1.7), (x + 0.09, 3.18 + i * 3.4, 1.5), con) for x in (-4.12, 4.12)]
    for x in (-1.6, 1.6): slab(f"line{x}", (x - 0.03, -1, -1.65), (x + 0.03, 23, -1.645), stripe)
    paper, ink, red = mat("paper", (0.62, 0.59, 0.52), 0.9), mat("print", (0.03, 0.03, 0.035), 0.8), mat("bull", (0.55, 0.045, 0.03), 0.8)
    for x, y, k in ((0, 15, 1), (-2.7, 11, 0.9), (2.7, 19, 1)):
        c = Vector((x, y, -0.12 if x else 0)); slab(f"board{x}", (c.x - 0.42, y, c.z - 0.62), (c.x + 0.42, y + 0.03, c.z + 0.52), paper); slab(f"post{x}", (c.x - 0.03, y + 0.02, -1.7), (c.x + 0.03, y + 0.06, c.z), dark)
        rings = [(0.34, 0.325), (0.27, 0.255), (0.20, 0.0), (0.13, 0.12), (0.06, 0.0)]
        for i, (a, b) in enumerate(rings):
            bm = kit.lathe([(a, 0), (b, 0)], Matrix.Translation((c.x, y - 0.002 - i * 0.001, c.z)) @ Matrix.Rotation(math.pi / 2, 4, "X"), 96); me = bpy.data.meshes.new("ring"); bm.to_mesh(me); bm.free(); me.materials.append(paper if i == 3 else red if i == 4 else ink); o = bpy.data.objects.new(f"ring{x}{i}", me); o.parent = root; col.objects.link(o)
    lamp = kit.glow("s_lamp", (1.0, 0.93, 0.82), 9)
    def light(n, loc, en, size, c, aim, spread=None, parent=None):
        l = bpy.data.lights.new(n, "AREA"); l.energy, l.size, l.color = en, size, c; o = bpy.data.objects.new(n, l); o.location = loc; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y"); col.objects.link(o); o.parent = parent; return o
    for i in range(4): slab(f"tube{i}", (-0.7, 5.2 + i * 5, 1.38), (0.7, 5.3 + i * 5, 1.42), lamp); light(f"lane{i}", (0, 5.2 + i * 5, 1.3), 55, 1.4, (1, 0.93, 0.82), (0, 5.4 + i * 5, -1), parent=root)
    light("board_lamp", (0, 12.2, 0.9), 60, 0.8, (1, 0.95, 0.86), (0, 15, 0), parent=root)
    light("key", (0.75, -0.15, 0.95), 11, 0.55, (1, 0.94, 0.86), (0.05, 0.55, -0.1)); light("fill", (-0.95, 0.15, 0.45), 6, 0.7, (0.78, 0.87, 1), (0.05, 0.5, -0.12)); light("rim", (0.2, 1.7, 0.75), 9, 0.5, (1, 0.86, 0.7), (0.05, 0.45, -0.1))
    c = bpy.data.cameras.new("eyes_" + sc.name); c.sensor_fit, c.sensor_height, c.clip_start, c.clip_end = "VERTICAL", 24, 0.004, 60; cam = bpy.data.objects.new("eyes_" + sc.name, c); cam.rotation_euler = (math.pi / 2, 0, 0); sc.collection.objects.link(cam); sc.camera = cam; return cam, root


def fade(name, color, strength, kind):
    """A see-through glowing or smoky card: its look hangs on the object's "a" (how much) and "seed"."""
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n, l = t.nodes, t.links; n.clear(); out = n.new("ShaderNodeOutputMaterial"); uv = n.new("ShaderNodeTexCoord").outputs["UV"]
    def prop(p): a = n.new("ShaderNodeAttribute"); a.attribute_type, a.attribute_name = "OBJECT", p; return a.outputs["Fac"]
    def math_(op, a, b=0.0):
        x = n.new("ShaderNodeMath"); x.operation = op
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: l.new(v, x.inputs[i])
        return x.outputs[0]
    s = n.new("ShaderNodeSeparateXYZ"); l.new(uv, s.inputs[0]); u, v = s.outputs[0], s.outputs[1]; z = n.new("ShaderNodeTexNoise"); z.noise_dimensions = "4D"; z.inputs["Scale"].default_value = 4.2 if kind == "smoke" else 6; z.inputs["Detail"].default_value = 5; l.new(uv, z.inputs["Vector"]); l.new(prop("seed"), z.inputs["W"])
    if kind == "jet":  # u along the flame, v across: wide in the middle, ragged, gone at the tip
        across = math_("ABSOLUTE", math_("SUBTRACT", v, 0.5)); body = math_("MULTIPLY", math_("POWER", math_("SUBTRACT", 1, u), 0.8), math_("ADD", 0.10, math_("MULTIPLY", u, 0.9))); k = math_("SUBTRACT", math_("ADD", body, math_("MULTIPLY", math_("SUBTRACT", z.outputs[0], 0.5), 0.55)), math_("MULTIPLY", across, 1.5)); k = math_("MULTIPLY", k, 4.0)
    else:
        d = n.new("ShaderNodeVectorMath"); d.operation = "DISTANCE"; d.inputs[1].default_value = (0.5, 0.5, 0); l.new(uv, d.inputs[0]); k = math_("SUBTRACT", 1, math_("MULTIPLY", d.outputs["Value"], 2.05)); k = math_("MULTIPLY", math_("ADD", k, math_("MULTIPLY", math_("SUBTRACT", z.outputs[0], 0.55), 1.5 if kind == "smoke" else 1.0)), 1.0 if kind == "smoke" else 2.6)
    c = n.new("ShaderNodeClamp"); l.new(k, c.inputs[0]); a = math_("MULTIPLY", c.outputs[0], prop("a")); tr = n.new("ShaderNodeBsdfTransparent"); mx = n.new("ShaderNodeMixShader")
    if kind == "smoke": e = n.new("ShaderNodeBsdfDiffuse"); e.inputs[0].default_value = (*color, 1); l.new(e.outputs[0], mx.inputs[2])
    else:
        e = n.new("ShaderNodeEmission"); r = n.new("ShaderNodeValToRGB"); el = r.color_ramp.elements; el[0].color, el[1].color = (1.0, 0.16, 0.02, 1), (1.0, 0.86, 0.55, 1); el[1].position = 0.75; l.new(c.outputs[0], r.inputs[0]); l.new(r.outputs[0], e.inputs[0]); e.inputs[1].default_value = strength; l.new(e.outputs[0], mx.inputs[2])
    l.new(a, mx.inputs[0]); l.new(tr.outputs[0], mx.inputs[1]); l.new(mx.outputs[0], out.inputs[0]); m.surface_render_method = "BLENDED"; m.use_backface_culling = False; return m


class Effects:
    CASES, PUFFS = 14, 8
    def __init__(s, sc, g, id):
        s.g, s.id, s.eject, s.spin = g, id, [], []; s.col = bpy.data.collections.new("fx_" + id); sc.collection.children.link(s.col); s.quiet = "can" in {o.name.split(".")[-1] for o in g.col.objects}; big = {"brute": 1.7, "longbow": 1.7, "kite": 1.3, "needle": 1.3, "mauler": 1.25, "pip": 0.62, "hornet": 0.8}.get(id, 1.0) * (0.35 if s.quiet else 1); s.big = big
        def card(n, w, h, m, x0=0.0):
            me = bpy.data.meshes.new(n); me.from_pydata([(x0, -h / 2, 0), (x0 + w, -h / 2, 0), (x0 + w, h / 2, 0), (x0, h / 2, 0)], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(name="uv")
            for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[i].uv = c
            me.materials.append(m); return me
        def obj(n, me, parent=None): o = bpy.data.objects.new(f"{id}.{n}", me); s.col.objects.link(o); o.parent = parent; o["a"], o["seed"] = 0.0, 0.0; o.visible_shadow = False; return o
        jet, ball, smoke = fade("fx_jet", (1, 1, 1), 11, "jet"), fade("fx_ball", (1, 1, 1), 15, "ball"), fade("fx_smoke", (0.55, 0.55, 0.57), 0, "smoke"); s.jets = []
        if id == "knife": s.cases, s.puffs, s.shells, s.light = [], [], [], None; return
        mz = Vector(g.at["muzzle"]) * 0.001; s.hub = bpy.data.objects.new(id + ".flash", None); s.hub.empty_display_size = 0.01; s.hub.parent = g.parts["root"]; s.hub.location = mz; s.col.objects.link(s.hub)
        fl = card("jet", 0.24 * big, 0.12 * big, jet); sd = card("side", 0.11 * big, 0.06 * big, jet); fc = card("face", 0.13 * big, 0.13 * big, ball, -0.065 * big)
        for i in range(3): o = obj(f"jet{i}", fl, s.hub); o.rotation_euler = (0, 0, math.pi / 2); o.matrix_local = Matrix.Rotation(i * math.pi / 3, 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "Z"); s.jets.append(o)
        for i in range(5): o = obj(f"spike{i}", sd, s.hub); o.matrix_local = Matrix.Rotation(i * math.tau / 5 + 0.3, 4, "Y") @ Matrix.Rotation(-0.35, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X"); s.jets.append(o)
        o = obj("ball", fc, s.hub); o.matrix_local = Matrix.Translation((0, 0.012, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"); s.jets.append(o)
        l = bpy.data.lights.new(id + ".flash_light", "POINT"); l.color, l.energy, l.shadow_soft_size = (1, 0.62, 0.28), 14 * big, 0.03; s.light = bpy.data.objects.new(id + ".flash_light", l); s.light.parent = s.hub; s.light.location = (0, 0.05, 0.02); s.col.objects.link(s.light)
        pm = card("puff", 0.2, 0.2, smoke, -0.1); s.puffs = [obj(f"puff{i}", pm) for i in range(s.PUFFS)]; s.cases = []
        tr = kit.rod((0, 0, 0), (0, 2.4, 0), 0.0035, 8); me = bpy.data.meshes.new("tracer"); tr.to_mesh(me); tr.free(); me.materials.append(kit.glow("fx_tracer", (1.0, 0.62, 0.22), 30)); s.tracers = [obj(f"tracer{i}", me) for i in range(2)]
        hole = kit.lathe([(0, 0), (0.0075 if id != "brute" else 0.005, 0)], Matrix.Rotation(math.pi / 2, 4, "X"), 16); hm = bpy.data.meshes.new("hole"); hole.to_mesh(hm); hole.free(); hm.materials.append(kit.M("hole")); s.hole = hm; s.holes = []
        n0 = set(g.col.objects); g.part("spent", (0, 0, 0)); kit.cartridge(g.at["kind"], (0, {"12": -31, "338": -34, "308": -25, "762": -20, "556": -22, "mag": -16}.get(g.at["kind"], -9), 0), "spent", g, "spent", True); new = [o for o in g.col.objects if o not in n0 and o.type == "MESH"]
        for i in range(s.CASES if id not in ("kite", "longbow", "brute") else 5):
            e = bpy.data.objects.new(f"{id}.case{i}", None); e.empty_display_size = 0.004; e.rotation_mode = "XYZ"; s.col.objects.link(e); s.cases.append(e)
            for o in new: c = bpy.data.objects.new(f"{id}.case{i}.{o.name.split('.')[-1]}", o.data); c.parent = e; s.col.objects.link(c); [setattr(c.modifiers.new(q.name, q.type), k, getattr(q, k)) for q in o.modifiers for k in ("width",)]
        for o in new: bpy.data.objects.remove(o)
        bpy.data.objects.remove(g.parts.pop("spent"))
    def begin(s, show, n):
        """Who carries which case and puff."""
        s.n = n; auto = s.id not in ("kite", "longbow", "brute", "needle"); s.thrown = [(t + 0.018, i) for i, t in enumerate(show.shots)] if auto else [(t, i) for i, t in enumerate(sorted(s.eject))]
        s.rnd = [random.Random(i * 13 + 5) for i in range(400)]; s.flight = {}
        s.dump = getattr(show, "dump", None); col = s.col; s.marks = []
        for i, t in enumerate(show.shots):
            r = random.Random(i + 41); aimed = float(show.ads.at(t)[0]) > 0.5; spread = 0.05 if aimed else 0.16
            for j in range(11 if s.id == "brute" else 1): k = spread if s.id != "brute" else 0.3; s.marks.append((t, (r.gauss(0, k * 0.5) + (0.0 if aimed else -0.05), 14.995 - 0.0002 * i, r.gauss(0.02, k * 0.5))))
        for i, (t, p) in enumerate(s.marks[:60]): o = bpy.data.objects.new(f"{s.id}.hole{i}", s.hole); o.parent = show.world; o.location = p; col.objects.link(o); s.holes.append(o)
    def frame(s, show, f, t, world, put):
        if s.id == "knife": return
        shots = show.shots; near = [(t - t0, i) for i, t0 in enumerate(shots) if -1e-6 <= t - t0 < 0.05]; d, i = min(near) if near else (9, 0); r = random.Random(i * 5 + 1); on = 1.0 if d < 0.017 else 0.45 if d < 0.034 else 0.0
        if s.quiet: on *= 0.5
        if show.scoped and float(show.ads.at(t)[0]) > 0.6: on *= 0.04
        put(s.hub, "scale", f, (max(1e-4, r.uniform(0.8, 1.2) * (1 if on else 0)),) * 3); put(s.hub, "rotation_euler", f, (0, r.uniform(0, 6.28), 0)); put(s.light.data, "energy", f, (on * 14 * s.big,))
        for j, o in enumerate(s.jets): put(o, '["a"]', f, (on,)); put(o, '["seed"]', f, (i * 3.7 + j,))
        mz = world["root"] @ (Vector(s.g.at["muzzle"]) * 0.001)
        for j, o in enumerate(s.tracers):  # every shot: a streak on its way to the board
            live = near and i % 2 == j and d < 0.034; y = mz.y + 0.5 + d * 260; tgt = Vector((0, 15, 0)); p = mz.lerp(tgt, (y - mz.y) / (15 - mz.y)); put(o, "location", f, p); put(o, "rotation_euler", f, (tgt - mz).to_track_quat("Y", "Z").to_euler()); put(o, "scale", f, (1.0 if live and not s.quiet else 1e-5,) * 3)
        for j, o in enumerate(s.puffs):  # smoke curls up and forward off the muzzle
            own = [(t - t0, k) for k, t0 in enumerate(shots) if k % s.PUFFS == j and 0 <= t - t0 < 0.9]; dd, k = min(own) if own else (9, 0); live = dd < 0.9
            if live and k not in s.flight: s.flight[k] = mz.copy()
            q = s.flight.get(k, mz) if live else mz; r2 = random.Random(k + 77); size = 0.25 + 1.5 * (1 - math.exp(-dd * 3.4)) if live else 1e-4; a = (0.34 if not s.quiet else 0.22) * (1 - dd / 0.9) ** 1.6 * min(1, dd * 30) if live else 0
            put(o, "location", f, q + Vector((r2.uniform(-0.03, 0.03) * dd * 3, 0.30 * (1 - math.exp(-dd * 5)), 0.09 * dd + 0.01)) if live else (0, -5, 0)); put(o, "rotation_euler", f, (math.pi / 2, r2.uniform(0, 6) + dd * 0.7, 0)); put(o, "scale", f, (size * s.big ** 0.5,) * 3); put(o, '["a"]', f, (a,)); put(o, '["seed"]', f, (k * 2.3 + dd * 0.35,))
        for j, o in enumerate(s.cases):
            own = [(t - t0, k) for t0, k in s.thrown if k % len(s.cases) == j and 0 <= t - t0 < 0.8]; place = None
            if own and s.g.at.get("eject"):
                dd, k = min(own); r3 = random.Random(k + 9)
                if ("c", k) not in s.flight: m = world["root"]; s.flight["c", k] = (m @ (Vector(s.g.at["eject"]) * 0.001), m.to_quaternion())
                p0, q0 = s.flight["c", k]; slow = 0.6 if s.id in ("kite", "longbow", "brute") else 1; v = q0 @ Vector((r3.uniform(1.5, 2.0), r3.uniform(-0.55, -0.15), r3.uniform(1.0, 1.5))) * slow; place = p0 + v * dd + Vector((0, 0, -4.9)) * dd * dd; w = Vector((r3.uniform(-9, 9), r3.uniform(-6, 6), r3.uniform(18, 32))) * dd * slow; rot = q0.to_euler(); put(o, "rotation_euler", f, (rot.x + w.x, rot.y + w.y, rot.z - w.z))
            elif s.dump and j < 8 and 0 <= t - s.dump < 0.7:  # a revolver's empties, all at once
                dd = t - s.dump; r3 = random.Random(j + 3)
                if ("d", j) not in s.flight: m = world["cyl"]; x, z = s.g.at["bores"][j]; s.flight["d", j] = (m @ ((Vector((x, 26, z)) - s.g.pivot["cyl"]) * 0.001), m.to_quaternion())
                p0, q0 = s.flight["d", j]; v = q0 @ Vector((r3.uniform(-0.1, 0.1), -0.5, r3.uniform(-0.1, 0.1))); place = p0 + v * dd + Vector((0, 0, -4.9)) * dd * dd; rot = q0.to_euler(); put(o, "rotation_euler", f, (rot.x + r3.uniform(-6, 6) * dd, rot.y + r3.uniform(-6, 6) * dd, rot.z + r3.uniform(-5, 5) * dd))
            put(o, "location", f, place if place is not None else (0, -5, 0)); put(o, "scale", f, (1.0 if place is not None else 1e-5,) * 3)
        for (t0, p), o in zip(s.marks, s.holes): put(o, "scale", f, (1.0 if t >= t0 + 0.02 else 1e-5,) * 3)


def effects(sc, g, id): return Effects(sc, g, id)
