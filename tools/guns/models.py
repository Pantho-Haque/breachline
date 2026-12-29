"""The twelve guns and the knife, high detail. Every gun keeps the length, the grip and the place of its parts from the
game's light models (client/guns.ts), so the rules, sights and hands still fit. Millimetres; see kit.py.
Each function returns a Gun: .parts (what moves, by name), .at (named points: muzzle, eject, sight, where hands go)."""
import math
from mathutils import Matrix, Vector
from kit import *
GUNS = {}
def gun(f): GUNS[f.__name__] = f; return f


@gun
def pip():
    """Compact pistol."""
    s = Gun("pip", "PIP"); b = 58  # bore height
    s.part("slide", (0, 0, b)); s.part("mag", (0, 0, 0))
    slide = cross([(-12.6, 46), (12.6, 46), (12.6, 66), (9.2, 73.5), (-9.2, 73.5), (-12.6, 66)], -36, 152)
    cuts = [box(-60, -26, 44, 90, 8.4), turn([(0, 40), (7.6, 40), (7.6, 170), (0, 170)], b), box(-24, 132, 40, 53, 19), box(24, 62, b - 1, 90, 15, 5.5), box(24, 62, b - 5, 90, 18, 0)]
    for sd in (1, -1):
        cuts += [spin(box(-29 + i * 5.2, -26.4 + i * 5.2, 44, 72, 2.4, sd * 12.9), "X", -12, (0, -27 + i * 5.2, 58)) for i in range(7)] + [spin(box(112 + i * 5.2, 114.6 + i * 5.2, 44, 70, 2.0, sd * 12.9), "X", -12, (0, 113 + i * 5.2, 58)) for i in range(5)]
    s.obj("slide", slide, "black", "slide", 0.9, 3, cuts)
    s.obj("slide_top", [box(y, y + 1.1, 73.3, 74.0, 11) for y in [-20 + i * 3 for i in range(14)] + [70 + i * 3 for i in range(20)]], "dark", "slide", 0.2, 1)
    s.obj("sights", [side([(-38, 73), (-26, 73), (-26, 80, 1), (-36, 80, 2)], 20), side([(134, 73), (146, 73), (143, 79.5, 1), (138, 79.5, 1)], 4)], "black", "slide", 0.6, 3, [box(-50, -10, 76.2, 90, 4)])
    s.obj("night", [turn([(0, -38.6), (1.2, -38.6), (1.2, -37), (0, -37)], 77.4, x, 24) for x in (-5.4, 5.4)] + [turn([(0, 133), (1.2, 133), (1.2, 140), (0, 140)], 77.2, 0, 24)], "tritium", "slide", 0)
    s.obj("extractor", [box(28 - 22, 26, b + 1, b + 5, 1.6, 12.4)], "steel", "slide", 0.4, 2)
    s.obj("chamber", box(26, 60, b - 4, 72.6, 13.6), "satin", bevel=0.8); barrel(s, b, [(7.2, 26), (7.2, 150), (7.6, 151), (7.6, 158), (6.6, 160)], 4.5, "satin")
    s.obj("guide_rod", [turn([(0, 60), (4.2, 60), (4.2, 149), (3, 151), (0, 151)], 48.5, seg=32)], "steel", bevel=0.3)
    s.obj("frame", [side([(-46, 45.5, 1), (-44, 35, 4), (-20, 26), (30, 26), (42, 34), (128, 34, 2), (131, 45.5, 1)], 25)], "poly", bevel=1.8, seg=4, cut=[box(60 + i * 12, 65 + i * 12, 30, 37.6, 40) for i in range(5)] + [box(56, 140, 37.2, 40, 5, sd * 13) for sd in (1, -1)])
    s.obj("frame_rail", box(-40, 126, 44, 47, 18), "steel", bevel=0.4)
    s.obj("tang", loft([(-18, 36, 11, 9, 90, 3), (-32, 38.5, 10.5, 6.5, 90, 2.8), (-44, 41, 9.5, 3.6, 90, 2.6), (-52, 42, 8, 2.4, 90, 2.4)], 40, 8), "poly", bevel=0)
    gripbody(s, 14.5, (13.4, 24), 38, -52, square=3.4)
    guard(s, 24, 88, 2, 36, "poly", 11, 3.8, 16, 14); trigger(s, 48, 34, 22, 7, "poly"); s.obj("trigger_safety", side([(47, 30), (49.5, 30), (48, 18, 6), (50.5, 13.5), (49, 13.5), (45, 18, 6)], 2.4), "steel", "trigger", 0.4, 2)
    s.part("hammer", (0, -30, 49)); s.obj("hammer", side([(-37, 43, 3), (-27, 43, 3), (-26, 54, 3), (-33, 68, 2), (-44, 74, 2), (-48, 71, 2), (-41, 62, 5), (-37, 54, 5)], 7), "steel", "hammer", 1.0, 3)
    s.obj("controls", [side([(18, 40, 2), (54, 39, 2), (54, 44.5, 2), (24, 45.6, 2), (18, 45, 2)], 3.4, -12.6), *[box(20 + i * 2.6, 21.4 + i * 2.6, 40.5, 45, 1.4, -14.4) for i in range(5)], pin(26, 24, 4.4, -15.4, -9), box(66, 78, 35, 40, 2.6, -12.2), box(66, 78, 35, 40, 2.6, 12.2)], "dark", bevel=0.6)
    s.obj("pins", [pin(y, z, 1.7, -12.1, 12.1, 20) for y, z in ((48, 34), (16, 33), (-26, 33))], "steel", bevel=0.2)
    magazine(s, 2.6, 10, 58, 31, 20, lean=-14.5, mat="grey", kind="9", ribs=0, base="poly", inside=33)
    s.obj("mag_holes", [pin(-14 - i * 2.4, -4 - i * 9.5, 1.5, -10.3, 10.3, 16) for i in range(5)], "hole", "mag", 0)
    s.text("TOKKOR", 86, 62, -12.7, 9, part="slide"); s.text("PIP 9 MM", 92, 60, 12.7, 6, part="slide"); s.text("TK-0109", 90, 40, 11.6, 4.2)
    s.at |= dict(muzzle=(0, 160, b), eject=(9, 43, b + 10), sight=(0, -38, 77.6), hand_slide=(0, -22, 62), kind="9"); return s


@gun
def needle():
    """Eight-shot revolver, long and slim."""
    s = Gun("needle", "NEEDLE"); b, c, rc = 65, 49.5, 15.5
    frame = side([(-14, 36, 6), (10, 26, 8), (34, 21, 6), (82, 22, 6), (92, 34, 8), (92, 74, 3), (84, 79.5, 4), (12, 79.5, 6), (2, 68, 10), (-12, 52, 8)], 15)
    s.obj("frame", frame, "blued", bevel=1.5, seg=4, cut=[side([(32.5, 27.5, 3), (78.5, 27.5, 3), (78.5, 72.5, 3), (32.5, 72.5, 3)], 60), side([(1, 60), (13, 72), (13, 85), (-30, 85), (-30, 60)], 6.6)])
    s.obj("recoil_plate", turn([(0, 27), (20, 27), (20.5, 29), (20.5, 31.5), (0, 31.5)], c, seg=72), "blued", bevel=0.8, cut=[box(20, 40, c + 14, c + 40, 60), box(20, 40, c - 40, c - 17, 60)])
    prof = [(7.5, 90), (9.2, 91), (9.2, 96), (8.2, 98), (7.4, 252), (8.3, 253), (8.3, 262), (7.2, 263)]; barrel(s, b, prof, 4.6, "blued")
    s.obj("rib", [box(88, 256, b + 5, 79, 7)], "blued", bevel=0.6, cut=[side([(100 + i * 26, 73.5, 1.5), (118 + i * 26, 73.5, 1.5), (118 + i * 26, 76.5, 1.5), (100 + i * 26, 76.5, 1.5)], 20) for i in range(6)])
    s.obj("rib_lines", [box(14 + i * 2.2, 15 + i * 2.2, 79.2, 79.8, 5) for i in range(30)] + [box(92 + i * 2.2, 93 + i * 2.2, 78.7, 79.4, 5) for i in range(64)], "dark", bevel=0.15, seg=1)
    s.obj("underlug", loft([(90, b - 15, 6.6, 7.5, 90, 3), (150, b - 15, 6.4, 7, 90, 3), (205, b - 13.5, 6, 6, 90, 3), (222, b - 11, 5, 3.6, 90, 2.6)], 48, 10), "blued", bevel=0)
    s.obj("sight_front", [side([(228, 79), (258, 79), (256, 84, 2), (250, 91.5, 1.5), (247, 91.5, 1)], 3.4)], "blued", bevel=0.4); s.obj("sight_insert", side([(243, 88), (247.6, 91.8), (249, 91.8), (249, 86), (241, 86)], 3.0), "redink", bevel=0.2)
    s.obj("sight_rear", [side([(4, 79), (30, 79), (30, 82, 1), (8, 83, 1), (8, 89, 1), (4, 89, 1)], 13)], "dark", bevel=0.6, cut=[box(-5, 20, 85.5, 95, 3.4)]); s.obj("sight_screws", [screw((0, 22, 82), (0, 0, 1), 2.4), screw((6.4, 6, 85.5), (1, 0, 0), 2)], "steel", bevel=0.15, seg=1)
    s.part("crane", (-4.5, 0, 29)); s.obj("crane", [turn([(0, 79), (5.6, 79), (5.6, 91), (0, 91)], 29, -2, 40), side([(79.5, 25, 3), (91, 25, 3), (91, 54, 4), (79.5, 54, 4)], 12.5, -1), turn([(0, 34), (3.6, 34), (3.6, 84), (0, 84)], c, seg=32)], "blued", "crane", 0.8)
    s.part("cyl", (0, 0, c), "crane"); s.at["bores"] = [(rc * math.sin(k * math.tau / 8), c + rc * math.cos(k * math.tau / 8)) for k in range(8)]
    cut = [turn([(0, 20), (4.95, 20), (4.95, 90), (0, 90)], z, x, 40) for x, z in s.at["bores"]] + [turn([(0, 46), (3.4, 48), (4.4, 54), (4.4, 90), (0, 90)], c + 24.2 * math.cos((k + 0.5) * math.tau / 8), 24.2 * math.sin((k + 0.5) * math.tau / 8), 40) for k in range(8)] + [turn([(0, 20), (4, 20), (4, 90), (0, 90)], c)]
    s.obj("cylinder", turn([(0, 34.5), (20.4, 34.5), (21.6, 36), (21.6, 74), (20, 77.3), (0, 77.3)], c, seg=128), "blued", "cyl", 0.5, 3, cut)
    s.obj("notches", [move(box(38.5, 42, 21, 21.9, 3), Matrix.Translation((0, 0, c)) @ Matrix.Rotation((k + 0.25) * math.tau / 8, 4, "Y")) for k in range(8)], "hole", "cyl", 0)
    s.part("star", (0, 0, c), "cyl"); s.obj("star", [turn([(0, 32.6), (9, 32.6), (9, 34.6), (0, 34.6)], c, seg=8), turn([(0, 34), (2.2, 34), (2.2, 96), (0, 96)], c, seg=24)], "steel", "star", 0.3, 2)
    s.obj("rod_tip", turn([(0, 84), (3.2, 84), (3.2, 110), (4, 111), (4, 118), (3, 119.5), (0, 119.5)], c, seg=32), "blued", "star", 0.3, 2)
    s.part("rounds", (0, 0, c), "star"); [cartridge("mag", (x, 33, z), "rounds", s, f"round_{k}") for k, (x, z) in enumerate(s.at["bores"])]
    s.part("hammer", (0, 12, 44)); s.obj("hammer", side([(6, 38, 4), (17, 40, 3), (19, 58), (25, 62, 1), (25, 68, 1), (16, 70, 4), (4, 71, 5), (-12, 79, 2), (-17, 76, 2), (-8, 68, 6), (3, 58, 6)], 6.2), "steel", "hammer", 0.9, 3)
    s.obj("spur", [spin(box(-15 + i * 1.9, -14 + i * 1.9, 77.2 - i * 0.9, 78.8 - i * 0.9, 7.4), "X", 0, (0, 0, 0)) for i in range(6)], "steel", "hammer", 0.3, 1)
    guard(s, 16, 76, -10, 26, "blued", 8.6, 3.2, 14, 12); trigger(s, 48, 26, 27, 7.4, "steel")
    gripsec = [(-4, 46, 9.5, 12, -30, 2.4), (-4, 30, 11.8, 17, -24, 2.4), (-3, 12, 13.2, 19, -18, 2.4), (-6, -8, 13.6, 18.4, -18, 2.4), (-13, -28, 13.8, 19, -20, 2.4), (-22, -46, 14.4, 22, -22, 2.5), (-27, -56, 14, 23, -22, 2.6)]
    s.obj("grip", loft(gripsec, 72, 10, 0.3), "wood", bevel=0); s.obj("backstrap", side([(-16, 52, 6), (-24, 36, 14), (-22, 14, 30), (-28, -14, 30), (-44, -48, 6), (-10, -62, 6), (8, -50, 10), (12, -20, 30), (16, 10, 20), (14, 30, 8)], 5.5), "blued", bevel=0.8)
    s.obj("medallion", [pin(-1, 26, 5.4, -13.6, 13.6, 48), pin(-1, 26, 4.2, -14.1, 14.1, 6)], "brass", bevel=0.25)
    s.obj("checker", studs(gripsec, 14, -34, -0.55, 0.6), "wood", bevel=0.45, seg=1)
    s.obj("latch", [side([(8, 50, 2), (24, 50, 2), (26, 58, 2), (12, 60, 3)], 5, -8.6), *[box(11 + i * 2.2, 12 + i * 2.2, 51.5, 57, 1, -11.4) for i in range(5)]], "steel", bevel=0.6)
    s.obj("screws", [screw((sd * 7.3, y, z), (sd, 0, 0), 2.4) for y, z in ((40, 24.2), (84, 40), (-4, 44)) for sd in (1, -1)], "steel", bevel=0.15, seg=1)
    s.text("NEEDLE .357", 170, b + 0.5, 8.0, 6.5); s.text("TOKKOR ARMS  DHAKA", 170, b + 0.5, -8.0, 6.0)
    s.at |= dict(muzzle=(0, 263, b), eject=None, sight=(0, 6, 89.5), kind="mag"); return s


@gun
def hornet():
    """Fast, small submachine gun with a wire stock and a foregrip."""
    s = Gun("hornet", "HORNET"); b = 68
    s.part("bolt", (0, 0, b))
    s.obj("receiver", cross([(-15, 44, 3), (15, 44, 3), (18, 52, 3), (18, 78, 5), (11, 88, 4), (-11, 88, 4), (-18, 78, 5), (-18, 52, 3)], -48, 192), "black", bevel=1.1, seg=4, cut=[box(52, 100, 58, 78, 20, 16), side([(30, 74), (165, 74), (165, 79), (30, 79)], 12, -16), turn([(0, 180), (13, 180), (13, 210), (0, 210)], b)] + [box(118 + i * 13, 125 + i * 13, 50, 56, 60) for i in range(5)])
    s.obj("bolt", [box(46, 104, 59, 77, 14, 6.5), box(56, 64, 60, 76, 1, 13.8)], "satin", "bolt", 0.8); s.obj("bolt_lines", [box(70 + i * 4, 71.6 + i * 4, 61, 75, 0.8, 13.6) for i in range(7)], "dark", "bolt", 0.2, 1)
    s.part("handle", (0, 0, 76)); s.obj("handle", [box(146, 158, 74.5, 78.5, 12, -18), rod((-22, 152, 76.5), (-40, 152, 76.5), 5.4, 40, 1.4)], "dark", "handle", 0.7); s.obj("handle_knurl", [move(box(-13, -2, 5.0, 5.9, 1.1), Matrix.Translation((-40, 152, 76.5)) @ Matrix.Rotation(-math.pi / 2, 4, "Z") @ Matrix.Rotation(k * math.tau / 20, 4, "Y") @ Matrix.Translation((0, 16, 0))) for k in range(20)], "dark", "handle", 0.2, 1)
    s.obj("lower", [side([(-46, 45), (-46, 34, 6), (-20, 26, 8), (30, 28), (76, 28, 2), (76, -2, 2), (138, 4, 2), (138, 45)], 30)], "poly", bevel=2.2, seg=4, cut=[side([(80, 36), (134, 36), (134, -20), (80, -20)], 22), box(84, 131, 8, 24, 2.4, 15.4), box(84, 131, 8, 24, 2.4, -15.4)])
    s.obj("well_ribs", [box(84 + i * 7, 87 + i * 7, 9, 23, 1.6, sd * 14.6) for i in range(7) for sd in (1, -1)], "poly", bevel=0.4, seg=2)
    gripbody(s, 12, (13.2, 23), 34, -60); guard(s, 24, 78, 4, 30, "poly", 11, 3.4, 5, 9); trigger(s, 50, 33, 24, 7)
    magazine(s, 107, 6, 104, 42, 21, mat="grey", kind="9", ribs=0, window=True, base="rubber", inside=34)
    # vented shroud, barrel and brake
    vents = [move(rod((-40, y, 0), (40, y, 0), 3.4, 24), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(R(a + (30 if j % 2 else 0)), 4, "Y")) for j, y in enumerate(range(204, 262, 11)) for a in (0, 60, 120)]
    s.obj("shroud", turn([(12.4, 188), (15.5, 188), (15.5, 192), (15, 193), (15, 264), (14, 266), (12.4, 266)], b, seg=96, closed=True), "black", bevel=0.4, seg=2, cut=vents)
    barrel(s, b, [(9, 150), (9, 186), (8, 188), (8, 262), (9.6, 263), (9.6, 270), (10.4, 271), (10.4, 290), (9.4, 292)], 4.6, "satin", cut=[box(274 + i * 5.6, 277 + i * 5.6, b + 2, b + 30, 40) for i in range(3)])
    rail(s, -30, 172, 87.5); rail(s, 150, 188, 44, up=180)
    s.obj("folgrip_base", box(164, 186, 30, 42, 24), "poly", bevel=2)  # the foregrip, ribbed
    prof = [(0, -48), (13, -48), (16, -45), (16, -38)] + [q for k in range(6) for q in ((13.6, -34 + k * 10), (15, -29 + k * 10))] + [(13, 26), (15, 33), (0, 33)]
    s.obj("foregrip", lathe(prof, Matrix.Translation((0, 175, 0)), 72), "poly", bevel=0.6); s.at["fore"] = (0, 175, -6)
    # sliding wire stock
    s.obj("stock_wires", [wire([(x, -40, 60), (x, -120, 60), (x, -215, 60), (x, -246, 59), (x, -250, 48), (x, -250, 24)], 3.3, 20) for x in (-14, 14)], "steel", bevel=0); s.obj("stock_pad", [side([(-258, 72, 4), (-246, 72, 4), (-246, 4, 5), (-256, -2, 5)], 38)], "rubber", bevel=2.5, seg=4, cut=[box(-270, -254.5, 4 + i * 8, 7 + i * 8, 50) for i in range(8)])
    s.obj("stock_cap", [box(-56, -46, 48, 84, 35), box(-60, -40, 54, 66, 37)], "black", bevel=1.4)
    s.obj("controls", [pin(-8, 40, 5.5, -17, -13), side([(-10, 36, 2), (14, 38, 2), (14, 42, 2), (-6, 44, 2)], 4, -17), pin(68, 14, 4, -17.4, 17.4), box(140, 146, 60, 76, 3, 18)], "dark", bevel=0.7); s.obj("pins", [pin(y, z, 2.2, -15.7, 15.7) for y, z in ((-34, 38), (50, 34), (128, 38))] + [pin(y, 52, 2.6, -18.3, 18.3) for y in (-38, 178)], "steel", bevel=0.2)
    s.obj("modes", [box(-3, 0, 46.5, 48, 0.4, -18.05)], "redink", bevel=0); s.text("HORNET", 8, 64, 18.1, 11); s.text("9 MM  TK-2216", 6, 55, 18.1, 5); s.text("TOKKOR", 0, 64, -18.1, 11)
    reddot(s, 58, 96.5, 27); s.at |= dict(muzzle=(0, 292, b), eject=(20, 76, b), kind="9", hand_handle=(-32, 152, 76.5)); return s


@gun
def wasp():
    """Quiet submachine gun: a rounded receiver, a folding stock and a suppressor."""
    s = Gun("wasp", "WASP"); b = 66
    s.part("bolt", (0, 0, b)); body = [(-14, 38, 4), (14, 38, 4), (17.5, 50, 6), (17.5, 74, 9), (10, 88, 5), (-10, 88, 5), (-17.5, 74, 9), (-17.5, 50, 6)]
    s.obj("receiver", cross(body, -26, 238), "poly", bevel=1.4, seg=4, cut=[side([(46, 58, 3), (92, 58, 3), (92, 77, 3), (46, 77, 3)], 20, 17), turn([(0, 226), (13, 226), (13, 250), (0, 250)], b), box(110, 214, 77, 81, 12, -17)] + [side([(110 + i * 17, 46, 3), (121 + i * 17, 46, 3), (125 + i * 17, 60, 3), (114 + i * 17, 60, 3)], 6, sd * 18.4) for i in range(6) for sd in (1, -1)])
    s.obj("slots", [side([(111 + i * 17, 47, 2), (120 + i * 17, 47, 2), (124 + i * 17, 59, 2), (115 + i * 17, 59, 2)], 29.5) for i in range(6)], "dark", bevel=0.4)
    s.obj("bolt", [box(40, 96, 59, 76, 14, 5.6), box(52, 60, 60, 75, 1, 13)], "satin", "bolt", 0.8); s.obj("bolt_lines", [box(66 + i * 4, 67.6 + i * 4, 62, 73, 0.8, 12.8) for i in range(6)], "dark", "bolt", 0.2, 1)
    s.part("handle", (0, 0, 79)); s.obj("handle", [box(194, 206, 77.4, 80.6, 12, -17), side([(192, 73, 3), (208, 73, 3), (206, 85, 3), (194, 85, 3)], 15, -29)], "dark", "handle", 1.4, 3)
    s.obj("lower", [side([(-26, 42), (-26, 30, 6), (-6, 24, 6), (30, 26), (72, 26, 2), (72, -20, 3), (136, -14, 3), (136, 42)], 27)], "poly", bevel=2.4, seg=4, cut=[box(76, 132, -40, 36, 20), *[side([(82 + i * 9, -6, 2), (86 + i * 9, -6, 2), (86 + i * 9, 20, 2), (82 + i * 9, 20, 2)], 2, sd * 13.6) for i in range(6) for sd in (1, -1)]])
    gripbody(s, 17, (12.6, 21), 32, -58, name="grip"); guard(s, 22, 74, 2, 28, "poly", 11, 3.4, 5, 8); trigger(s, 47, 32, 24, 7)
    magazine(s, 104, -14, 92, 36, 21, bend=9, mat="poly", kind="9", ribs=0, window=True, base="poly", inside=52)
    barrel(s, b, [(9.5, 130), (9.5, 236), (8, 238), (8, 262), (7, 263), (7, 278)], 4.6, "black"); s.obj("barrel_nut", [turn([(9, 234), (14.6, 234), (14.6, 246), (13.2, 248), (9, 248)], b, closed=True)] + [move(box(236, 246, 13.6, 15.4, 2.4), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(k * math.tau / 18, 4, "Y")) for k in range(18)], "dark", bevel=0.4, seg=2)
    suppressor(s, 262, 146, b, 17); rail(s, -14, 224, 87.5); s.obj("flip_sights", [box(204, 214, 95, 99, 22), box(-10, 0, 95, 99, 22)], "dark", bevel=0.8)
    # folding stock: a strut frame with a cheek rest, hinged at the back of the receiver
    s.obj("stock", side([(-34, 74, 4), (-222, 72, 6), (-222, -2, 6), (-206, -6, 6), (-92, 36, 10), (-34, 40, 4)], 15), "poly", bevel=2.6, seg=4, cut=[side([(-104, 62, 5), (-154, 62, 5), (-154, 24, 6), (-104, 44, 6)], 40), side([(-166, 62, 5), (-208, 62, 5), (-208, 8, 6), (-166, 21, 6)], 40), box(-96, -46, 47, 66, 5, 7), box(-96, -46, 47, 66, 5, -7)])
    s.obj("cheek", loft([(-60, 73, 9, 5, 90, 3), (-120, 74, 11, 6.5, 90, 3), (-190, 73, 11, 6, 90, 3), (-218, 72, 9, 5, 90, 3)], 40, 8), "rubber", bevel=0); s.obj("butt", side([(-232, 78, 6), (-220, 78, 2), (-220, -12, 2), (-230, -14, 6)], 25), "rubber", bevel=3, seg=4, cut=[box(-240, -229, -6 + i * 9, -3 + i * 9, 40) for i in range(9)])
    s.obj("hinge", [rod((9, -31, 40), (9, -31, 76), 6, 40, 1.2), box(-38, -22, 44, 72, 20)], "black", bevel=1)
    s.obj("controls", [pin(-2, 36, 5.2, -16.4, -12), side([(-4, 33, 2), (18, 36, 2), (18, 39.5, 2), (0, 41, 2)], 4, -15.8), side([(64, 8, 2), (74, 8, 2), (74, 26, 3), (66, 26, 3)], 32)], "dark", bevel=0.7); s.obj("pins", [pin(y, z, 2.4, -14.1, 14.1) for y, z in ((-14, 34), (47, 34), (124, 32))] + [pin(y, 44, 2.6, -16.9, 16.9) for y in (-14, 224)], "steel", bevel=0.2)
    s.text("WASP", 14, 66, 17.7, 13); s.text("SD 9 MM", 14, 55, 17.7, 5.5); s.text("TOKKOR", 40, 62, -17.7, 11)
    reddot(s, 56, 96.5, 26); s.at |= dict(eject=(18, 69, b), kind="9", hand_handle=(-31, 200, 79)); return s


@gun
def brute():
    """Pump shotgun: walnut, a heat shield, spare shells on the side."""
    s = Gun("brute", "BRUTE"); b, mt = 53, 26.5
    s.part("bolt", (0, 0, b)); s.part("pump", (0, 0, mt))
    s.obj("receiver", side([(28, 14, 6), (40, 9, 4), (196, 9, 3), (206, 14, 3), (206, 66, 4), (60, 68, 14), (36, 56, 14), (26, 40, 8)], 31), "blued", bevel=0.8, seg=3, pre=2.6, cut=[side([(110, 44, 4), (182, 44, 4), (182, 64, 4), (110, 64, 4)], 20, 16), side([(104, 0, 4), (188, 0, 4), (188, 16, 4), (104, 16, 4)], 21)])
    s.obj("bolt", [turn([(0, 102), (10.6, 102), (10.6, 186), (0, 186)], b, 3.4, 48), box(112, 126, 48, 60, 3, 13.2)], "steel", "bolt", 0.6)
    s.part("lifter", (0, 108, 16)); s.obj("lifter", side([(106, 13), (186, 13, 2), (186, 17, 2), (106, 17)], 18), "satin", "lifter", 0.8)
    barrel(s, b, [(13.5, 196), (13.5, 214), (11.6, 220), (11, 740), (11.8, 741), (11.8, 750), (11, 752)], 9.3, "blued"); s.obj("magtube", [tube(8, 12.6, 200, 690, mt), turn([(0, 686), (13.8, 686), (13.8, 700), (12.6, 703), (12.6, 716), (10, 720), (0, 720)], mt)], "blued", bevel=0.5); s.obj("cap_knurl", [move(box(703, 715, 12, 13.4, 1.6), Matrix.Translation((0, 0, mt)) @ Matrix.Rotation(k * math.tau / 30, 4, "Y")) for k in range(30)], "dark", bevel=0.25, seg=1)
    s.obj("clamp", [cross([(-12, b - 12, 4), (12, b - 12, 4), (12, mt + 12, 4), (-12, mt + 12, 4)], 652, 666), turn([(11, 652), (14.5, 652), (14.5, 666), (11, 666)], b, closed=True), turn([(12, 652), (15.6, 652), (15.6, 666), (12, 666)], mt, closed=True)], "blued", bevel=0.8); s.obj("clamp_screw", [screw((12, 659, 40), (1, 0, 0), 3.4)], "steel", bevel=0.2, seg=1)
    holes = [move(side([(236 + i * 27, -3.4, 3.3), (254 + i * 27, -3.4, 3.3), (254 + i * 27, 3.4, 3.3), (236 + i * 27, 3.4, 3.3)], 60, 0), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(R(a), 4, "Y")) for i in range(9) for a in (-40, 0, 40, 90)]
    s.obj("shield", turn([(14.2, 222), (16, 222), (16, 482), (14.2, 482)], b, seg=96, closed=True), "dark", bevel=0.4, seg=2, cut=holes + [box(200, 500, b - 30, b - 7, 60)])
    grip = [(228, 25, 19, 17, 90, 2.8), (246, 24.5, 21.5, 19, 90, 2.8), (300, 24, 22.5, 20, 90, 2.8), (360, 24, 22, 19.5, 90, 2.8), (396, 25, 19.5, 17.5, 90, 2.8)]
    s.obj("forend", loft(grip, 72, 12, 0.3), "wood", "pump", 0.9, 2, [box(200, 420, 36.5, 90, 80)] + [box(252 + i * 12, 256 + i * 12, -8, 32, 6, sd * 23.6) for i in range(11) for sd in (1, -1)], angle=40); s.obj("action_bars", both(lambda sd: box(150, 390, 22, 30, 2.6, sd * 13.4)), "steel", "pump", 0.5, 2); s.obj("pump_nut", turn([(12.8, 396), (17.6, 396), (17.6, 404), (12.8, 404)], mt, closed=True), "blued", "pump", 0.6)
    st = [(40, 34, 14.2, 20, 90, 2.6), (16, 24, 13.4, 19, 78, 2.4), (-12, 6, 13.6, 21, 66, 2.4), (-44, -4, 15, 24, 74, 2.5), (-90, -7, 17.5, 30, 84, 2.6), (-160, -14, 19.5, 40, 88, 2.7), (-232, -23, 20.5, 49, 88, 2.8)]
    s.obj("stock", loft(st, 80, 12, 0.08), "wood", bevel=0); s.obj("butt", loft([(-231, -23, 20.8, 49.4, 88, 2.8), (-238, -23.2, 21, 50, 88, 2.8), (-248, -23.6, 20.6, 49.5, 88, 2.8)], 72, 6, 0.25), "rubber", bevel=0)
    guard(s, 44, 104, -16, 12, "blued", 10, 3.2, 12, 10); trigger(s, 68, 14, 25, 7.4, "steel")
    s.obj("sights", [side([(60, 66), (84, 66), (82, 93, 4), (70, 95, 4)], 18), side([(726, 63), (750, 63), (742, 82, 1), (737, 82, 1)], 3.4)], "blued", bevel=0.8, cut=[turn([(0, 50), (6.2, 50), (6.2, 100), (0, 100)], 83.5)]); s.obj("bead", turn([(0, 734.6), (1.9, 735), (1.9, 740), (0, 740)], 83, seg=24), "tritium", bevel=0)
    rail(s, 92, 190, 66, mat="dark")
    s.obj("saddle", [side([(98, 22, 3), (196, 22, 3), (196, 50, 3), (98, 50, 3)], 3, -17)], "poly", bevel=0.8); s.obj("loops", [box(102 + i * 23.4, 122 + i * 23.4, 29, 43, 23, -29.4) for i in range(4)], "poly", bevel=2.4, seg=4)
    for i in range(4): m = Matrix.Translation((-29.6, 112 + i * 23.4, 4)) @ Matrix.Rotation(math.pi / 2, 4, "X"); n0 = set(s.col.objects); cartridge("12", (0, 0, 0), "root", s, f"spare_{i}"); [o.data.transform(Matrix.Scale(0.001, 4) @ m @ Matrix.Scale(1000, 4)) for o in s.col.objects if o not in n0]
    s.obj("controls", [pin(50, 8, 4, -9, 9), box(98, 104, 14, 24, 33)], "steel", bevel=0.6); s.obj("pins", [pin(y, z, 2.6, -15.9, 15.9) for y, z in ((62, 22), (96, 24))], "steel", bevel=0.2)
    s.part("shell", (0, 0, 0)); cartridge("12", (0, -31, 0), "shell", s, "load"); s.hide("shell"); s.at["shell_seat"] = (0, 146, 24)
    s.text("BRUTE", 78, 48, 15.7, 13); s.text("12 GAUGE", 78, 37, 15.7, 5.5); s.text("TOKKOR", 74, 42, -15.7, 11)
    s.at |= dict(muzzle=(0, 752, b), eject=(18, 146, b), sight=(0, 66, 83.5), kind="12", fore=(0, 318, 24)); return s


@gun
def knife():
    """Fighting knife."""
    s = Gun("knife", "KNIFE"); H = 3.2
    bm = bmesh.new(); prof = lambda y: 17.5 if y < 150 else 17.5 * max(0.02, 1 - ((y - 150) / 92) ** 1.7); rows = []
    ys = [48 + i * 3 for i in range(34)] + [150 + 92 * (1 - (1 - i / 40) ** 1.4) for i in range(1, 41)]
    for y in ys:  # hollow-ground: spine, fuller edge, grind line, cutting edge
        w = prof(y); k = w / 17.5; clip = 1 - 0.32 * max(0, (y - 120) / 122) ** 1.5; up, lo = w * 0.72 * clip, -w; t = H * (1 - 0.55 * max(0, (y - 150) / 92)); gr = lo * 0.12
        rows.append([bm.verts.new((x, y, z)) for x, z in ((0, lo), (t * 0.16, lo * 0.86), (t * 0.5, lo * 0.5), (t * 0.82, gr - 1.5 * k), (t, gr), (t, up * 0.35), (t * 0.62, up * 0.42), (t * 0.62, up * 0.68), (t, up * 0.75), (t * 0.9, up), (-t * 0.9, up), (-t, up * 0.75), (-t * 0.62, up * 0.68), (-t * 0.62, up * 0.42), (-t, up * 0.35), (-t, gr), (-t * 0.82, gr - 1.5 * k), (-t * 0.5, lo * 0.5), (-t * 0.16, lo * 0.86))])
    for a, b in zip(rows, rows[1:]):
        for i in range(19): bm.faces.new((a[i], a[(i + 1) % 19], b[(i + 1) % 19], b[i]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    s.obj("blade", bm, "satin", bevel=0.15, seg=2, angle=25, cut=[side([(56 + i * 5, 9.2), (59.4 + i * 5, 9.2), (58.4 + i * 5, 20), (54 + i * 5, 20)], 20) for i in range(9)])
    s.obj("guard", [side([(43, -27, 3), (50, -26, 3), (50, 22, 3), (43, 24, 3)], 13)], "black", bevel=1.8, seg=4); s.obj("collar", side([(37, -15, 3), (44, -15, 3), (44, 14, 3), (37, 14, 3)], 17), "black", bevel=1.5)
    sec = [(40, 0, 10.5, 14, 90, 2.6)] + [(34 - i * 9.4, 0, 11.6 + (0.9 if i % 2 else -0.5), 14.4 + (1.7 if i % 2 else -0.6), 90, 2.5) for i in range(9)] + [(-50, 0, 11.5, 14.6, 90, 2.6)]
    s.obj("handle", loft(sec, 64, 9, 0.2), "stipple", bevel=0); s.obj("pommel", [side([(-49, -15.5, 3), (-49, 15.5, 3), (-64, 13, 4), (-68, 0, 6), (-64, -13, 4)], 19)], "black", bevel=2.2, seg=4, cut=[pin(-58, 0, 3.4, -30, 30)])
    s.obj("cord", wire([(0, -58, 0), (12, -62, -2), (10, -82, -14), (3, -104, -26), (-4, -86, -20), (-12, -64, -2), (0, -58, 0)], 1.7, 12), "olive", bevel=0)
    s.text("TOKKOR", 95, 2.4, 2.6, 6, "hole"); s.at |= dict(muzzle=(0, 242, 0), kind=None); return s


@gun
def ranger():
    """Three-round-burst rifle in cool grey, with a railed handguard."""
    s = Gun("ranger", "RANGER"); b = 92
    s.part("bolt", (0, 0, b)); s.part("handle", (0, 0, 112))
    s.obj("upper", cross([(-14, 74, 2), (14, 74, 2), (15.5, 84, 4), (15.5, 100, 5), (9, 112, 3), (-9, 112, 3), (-15.5, 100, 5), (-15.5, 84, 4)], -22, 168), "slate", bevel=1.2, seg=4, cut=[side([(60, 80, 3), (124, 80, 3), (124, 101, 3), (60, 101, 3)], 18, 15), turn([(0, -40), (12.2, -40), (12.2, 190), (0, 190)], b), box(-40, 20, 106, 111, 15)])
    s.obj("deflector", loft([(48, 92, 5, 8, 90, 2.4), (56, 92, 9, 9.5, 90, 2.4), (59, 92, 10, 10, 90, 3)], 32, 6), "slate", bevel=0).location.x += 0.0135
    s.obj("assist", [rod((16, 6, 90), (20, 30, 90), 6.4, 40, 1), rod((15, -4, 90), (16.4, 8, 90), 7.4, 40, 1.4)], "dark", bevel=0.4)
    s.part("cover", (15.6, 0, 79)); s.obj("cover", [side([(60, 58, 2), (124, 58, 2), (124, 78, 2), (60, 78, 2)], 1.6, 16.6), box(82, 102, 62, 72, 2.6, 17), rod((16.4, 58, 79), (16.4, 126, 79), 1.7, 20)], "dark", "cover", 0.5)
    s.obj("bolt", [turn([(0, 20), (11.6, 20), (11.6, 120), (9.4, 121), (9.4, 126), (0, 126)], b, seg=64), box(66, 78, 86, 98, 2, 11.4)], "satin", "bolt", 0.5); s.obj("bolt_lines", [box(86 + i * 4, 87.6 + i * 4, 88, 97, 1, 11.2) for i in range(7)], "dark", "bolt", 0.2, 1)
    s.obj("handle", [box(-30, 14, 106.5, 110.5, 13), side([(-34, 105), (-26, 105), (-26, 112, 2), (-34, 112, 2)], 44), box(-36, -24, 105, 111.5, 7, -21), *[box(-35 + i * 2.4, -34 + i * 2.4, 111, 112.2, 40) for i in range(3)]], "dark", "handle", 0.8)
    s.obj("lower", [side([(-22, 74), (-22, 56, 8), (-8, 42, 8), (28, 34, 3), (92, 34, 2), (96, 12, 3), (168, 22, 3), (168, 74)], 25)], "slate", bevel=2.2, seg=4, cut=[side([(103, 30), (166, 30), (166, 0), (103, 0)], 22), *[side([(108, 24, 3), (160, 31, 3), (160, 66, 3), (108, 66, 3)], 1.8, sd * 12.8) for sd in (1, -1)]])
    s.obj("well_logo", both(lambda sd: [side([(118, 34), (134, 62), (150, 38), (143, 37), (134, 51), (126, 35)], 1.4, sd * 12.4)][0]), "slate", bevel=0.35)
    s.obj("takedown", box(-20, 166, 70, 78, 23), "slate", bevel=0.8)
    gripbody(s, 24, (13.2, 24), 38, -62, "slate_st", plug="poly"); guard(s, 24, 94, 8, 40, "slate", 11, 3.4, 8, 10); trigger(s, 52, 40, 25, 7)
    magazine(s, 135, 14, 118, 56, 21.5, bend=14, lean=8, mat="poly", ribs=5, inside=52, base="poly")
    # free-floated handguard with rails and slots
    octo = lambda r: [(r * math.cos(R(22.5 + 45 * k)), b + r * math.sin(R(22.5 + 45 * k)), 4) for k in range(8)]
    cuts = [cross([(21.4 * math.cos(R(22.5 + 45 * k)), b + 21.4 * math.sin(R(22.5 + 45 * k)), 4) for k in range(8)], 100, 500)] + [move(side([(188 + i * 36, -3.6, 3.5), (212 + i * 36, -3.6, 3.5), (212 + i * 36, 3.6, 3.5), (188 + i * 36, 3.6, 3.5)], 20, 24), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(R(a), 4, "Y")) for i in range(6) for a in (0, 45, 135, 180, 90)]
    s.obj("handguard", cross(octo(25), 170, 412), "slate", bevel=0.9, seg=3, cut=cuts); s.obj("barrel_nut", turn([(12, 164), (20, 164), (20, 186), (12, 186)], b, closed=True), "dark", bevel=0.8)
    rail(s, -18, 408, 114, mat="slate", base=2.2); s.obj("rail_foot", box(-16, 406, 108, 115, 15), "slate", bevel=0.6); rail(s, 300, 404, 69.5, up=180, mat="slate")
    s.obj("gas", [rod((0, 176, b + 15), (0, 402, b + 15), 2.6, 20)], "steel", bevel=0); s.obj("gasblock", [turn([(10, 416), (15, 416), (15, 446), (10, 446)], b, closed=True), box(417, 445, b, b + 21, 14)], "dark", bevel=1)
    barrel(s, b, [(12, 160), (12, 240), (9.6, 250), (9.6, 556), (8, 557), (8, 562), (10.8, 563), (11, 566), (11, 596), (9.6, 601)], 3.6, "black", cut=[move(box(572, 592, 4, 30, 3), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(k * math.tau / 6, 4, "Y")) for k in range(6)])
    # stock on its buffer tube
    s.obj("buffer", [turn([(0, -190), (14, -190), (14.4, -188), (14.4, -24), (0, -24)], b - 4), turn([(10, -34), (18, -34), (18, -28), (10, -28)], b - 4, seg=6, closed=True)] + [turn([(14, -80 - i * 20), (15, -80 - i * 20), (15, -76 - i * 20), (14, -76 - i * 20)], b - 4, closed=True) for i in range(5)], "black", bevel=0.5)
    s.obj("stock", [side([(-104, 108, 5), (-252, 108, 6), (-252, 6, 8), (-236, 0, 8), (-150, 60, 14), (-104, 66, 6)], 30)], "slate", bevel=1.0, seg=3, pre=4.4, cut=[side([(-150, 70, 4), (-232, 70, 4), (-232, 26, 6), (-160, 66, 6)], 50), *[box(-240, -120, 78, 80.5, 3, sd * 15) for sd in (1, -1)], *[side([(-130 - i * 12, 92, 2), (-136 - i * 12, 92, 2), (-140 - i * 12, 101, 2), (-134 - i * 12, 101, 2)], 3, sd * 15) for i in range(8) for sd in (1, -1)]])
    s.obj("butt", side([(-252, 110, 5), (-259, 108, 5), (-263, 50, 30), (-259, 2, 5), (-250, 0, 4)], 34), "rubber", bevel=3, seg=4, cut=[box(-270, -258, 8 + i * 9, 11 + i * 9, 50) for i in range(11)])
    s.obj("controls", [pin(2, 58, 5.4, -16.6, -12), side([(-2, 54, 2), (22, 56, 2), (22, 60, 2), (2, 62, 2)], 4, -15.6), side([(78, 40, 2), (90, 40, 2), (92, 68, 3), (80, 68, 3)], 4, -14.4), pin(97, 46, 4.4, 10, 15.4), side([(88, 40, 3), (102, 40, 3), (102, 52, 3), (88, 52, 3)], 3, 13)], "dark", bevel=0.7); s.obj("pins", [pin(y, z, r, -13.4, 13.4) for y, z, r in ((-14, 64, 3.6), (52, 44, 2.2), (30, 46, 2.2), (160, 70, 3.6))], "steel", bevel=0.2)
    s.obj("mark", box(12, 16, 65, 66, 0.4, -12.7), "redink", bevel=0); s.text("RANGER", 18, 67, 12.7, 9); s.text("5.56  BURST 3", 18, 58.5, 12.7, 4.4); s.text("TOKKOR", 60, 90, -15.7, 10); s.text("TK-5531", 60, 80, -15.7, 5)
    s.obj("flip_front", [box(374, 398, 121, 128, 22), box(376, 380, 126, 131, 20)], "dark", bevel=0.8); reddot(s, 72, 122.4, 27)
    s.obj("stop", [side([(262, 66), (300, 66), (298, 58, 4), (286, 44, 6), (276, 44, 5), (270, 58, 5)], 20)], "poly", bevel=2.4, seg=4, cut=[side([(276, 62, 2), (290, 62, 2), (284, 50, 2), (279, 50, 2)], 40)])
    s.at |= dict(muzzle=(0, 601, b), eject=(20, 92, b), kind="556", hand_handle=(-20, -29, 109), fore=(0, 330, 70)); return s


def ak(id, title, kind):
    """The shared heart of the Lancer, the Halberd and the Mauler: stamped receiver, gas tube over the barrel, rocking magazine."""
    s = Gun(id, title); b = 84; pol = {"halberd": "tan", "mauler": "olive"}.get(id, "poly"); body = {"halberd": "tanmetal", "mauler": "olivemetal"}.get(id, "black")
    s.part("bolt", (0, 0, b))
    s.obj("receiver", side([(-30, 88, 2), (-30, 46, 5), (-22, 42, 4), (196, 42, 3), (196, 88, 2)], 30), body, bevel=0.8, pre=2.0, cut=[box(-20, 180, 50, 100, 25), box(56, 176, 76, 100, 20, 14), side([(108, 60), (186, 60), (186, 30), (108, 30)], 24)] + [side([(112, 52, 3), (176, 52, 3), (176, 64, 3), (112, 64, 3)], 1.6, sd * 15.2) for sd in (1, -1)])
    s.obj("rivets", [lathe([(0, 1.3), (1.6, 1.1), (2.6, 0.4), (2.8, 0), (2.8, -1), (0, -1)], Matrix.Translation((sd * 15, y, z)) @ Matrix.Rotation(sd * math.pi / 2, 4, "Y"), 24) for sd in (1, -1) for y, z in ((-22, 80), (-22, 54), (-10, 50), (24, 50), (100, 50), (186, 74), (186, 54), (176, 47))], "satin", bevel=0)
    s.obj("cover", [cross([(-14.6, 84), (14.6, 84), (14.6, 96, 6), (9, 107, 8), (-9, 107, 8), (-14.6, 96, 6)], -28, 158)], body, bevel=0.8, cut=[box(54, 170, 60, 98.5, 20, 13), cross([(-13, 70), (13, 70), (13, 95, 6), (8, 105.4, 8), (-8, 105.4, 8), (-13, 95, 6)], -26, 170)]); s.obj("cover_ribs", [cross([(-14.9, 86), (14.9, 86), (15.1, 96, 6), (9.3, 107.8, 8), (-9.3, 107.8, 8), (-15.1, 96, 6)], y, y + 4) for y in (-6, 10, 26, 42)], body, bevel=0.7)
    s.obj("bolt", [box(58, 160, 77, 97, 15, 4.5), turn([(0, 60), (10, 60), (10, 168), (0, 168)], b + 6, seg=48)], "satin", "bolt", 0.8); s.obj("handle", [rod((10, 142, 88), (30, 140, 90), 4.2, 32), loft([(133, 90, 5, 4, 90, 2.4), (140, 90, 7, 6.5, 90, 2.4), (147, 90, 5, 4, 90, 2.4)], 32, 8)], "satin", "bolt", 0); s.at["hand_handle"] = (34, 140, 89)
    s.obj("trunnion", [box(178, 206, 60, 100, 27), turn([(9, 196), (15, 196), (15, 214), (9, 214)], b, closed=True)], body, bevel=1.4); s.obj("rear_sight", [side([(168, 98), (214, 98), (214, 108, 3), (196, 112, 3), (168, 110, 3)], 20), box(160, 200, 110, 113, 12), box(158, 163, 112, 118, 14)], body, bevel=1, cut=[box(150, 170, 115.5, 130, 2.6)])
    gripbody(s, 22, (13, 23), 40, -60, {"tan": "tan_st", "olive": "olive_st"}.get(pol, "stipple") if id != "lancer" else "wood", plug=pol, grooves=id != "lancer"); guard(s, 24, 98, 12, 43, body, 12, 2.6, 5, 5); trigger(s, 52, 42, 25, 7, "satin")
    s.obj("mag_catch", side([(94, 42), (106, 42), (102, 22, 3), (96, 20, 3)], 11), "dark", bevel=1); s.obj("selector", [pin(14, 68, 6, 15, 18), side([(8, 63, 3), (20, 63, 3), (104, 72, 4), (104, 78, 3), (16, 73, 3)], 1.8, 17), box(92, 106, 71, 79, 4, 18.4)], "dark", bevel=0.6)
    s.obj("pins", [pin(y, z, 2.3, -15.8, 15.8) for y, z in ((52, 50), (36, 56), (70, 56))], "steel", bevel=0.2); s.obj("side_rail", [box(4, 84, 62, 74, 4, -16.6)], "dark", bevel=0.8, cut=[box(20, 68, 66, 70, 3, -18.6)])
    s.at |= dict(eject=(17, 84, b + 8), kind="762"); s.bore, s.pol, s.body = b, pol, body; return s


def gasline(s, y0, y1, b, body):
    s.obj("gas_tube", [turn([(0, y0), (9.4, y0), (9.4, y1 - 24), (0, y1 - 24)], b + 25), turn([(0, y1 - 26), (11, y1 - 26), (11, y1 - 20), (10, y1 - 18), (10, y1), (0, y1)], b + 25)], body, bevel=0.5); s.obj("gas_block", [turn([(8, y1 - 22), (13, y1 - 22), (13, y1 + 4), (8, y1 + 4)], b, closed=True), side([(y1 - 20, b + 6), (y1 + 2, b + 6), (y1 - 2, b + 22, 2), (y1 - 26, b + 22, 2)], 13)], body, bevel=1)


@gun
def lancer():
    """The all-round rifle: walnut furniture, a folding skeleton stock."""
    s = ak("lancer", "LANCER", "762"); b = s.bore
    hg = [(212, 72, 19, 15, 90, 3), (226, 71, 21.5, 18, 90, 3), (290, 72, 21, 17.5, 90, 3), (352, 74, 18.5, 15.5, 90, 3), (366, 75, 17, 14, 90, 3)]
    s.obj("handguard", loft(hg, 72, 12, 0.25), "wood", bevel=0.8, seg=2, angle=40, cut=[box(200, 380, 90, 130, 80)] + [box(246 + i * 22, 260 + i * 22, 68, 74, 5, sd * 21.6) for i in range(5) for sd in (1, -1)]); s.obj("upper_guard", loft([(216, 107, 14, 11, 90, 2.8), (240, 109, 15, 12, 90, 2.8), (320, 108, 14.5, 11.5, 90, 2.8), (344, 107, 13, 10.5, 90, 2.8)], 64, 10, 0.25), "wood", bevel=0.8, seg=2, angle=40, cut=[box(200, 360, 80, 97, 80)] + [box(238 + i * 20, 250 + i * 20, 104, 108, 5, sd * 15) for i in range(5) for sd in (1, -1)])
    s.obj("retainer", [cross([(-18, 58, 5), (18, 58, 5), (18, 90, 3), (12, 112, 5), (-12, 112, 5), (-18, 90, 3)], 364, 376)], s.body, bevel=1.2); gasline(s, 206, 432, b, s.body)
    barrel(s, b, [(11, 205), (11, 300), (8.6, 310), (8.6, 566), (9, 567), (11.4, 568), (11.4, 606), (10, 612)], 4.1, "black", cut=[box(576 + i * 9, 581 + i * 9, b + 2, b + 40, 40) for i in range(3)] + [box(576 + i * 9, 581 + i * 9, b - 4, b + 4, 60) for i in range(3)])
    s.obj("front_sight", [turn([(8, 520), (12.6, 520), (12.6, 548), (8, 548)], b, closed=True), side([(520, b + 6), (548, b + 6), (540, 112, 2), (526, 112, 2)], 12), *[side([(525, 107, 2), (541, 107, 2), (539, 124, 3), (527, 124, 3)], 2.4, sd * 7) for sd in (1, -1)], pin(533, 109, 2.5, -7, 7), rod((0, 533, 108), (0, 533, 119), 1.2, 16)], s.body, bevel=0.8); s.obj("rod", [rod((0, 380, 66), (0, 552, 70), 2.4, 20), rod((0, 548, 70), (0, 560, 70.3), 3.4, 24, 0.8)], "satin", bevel=0)
    magazine(s, 148, 38, 150, 58, 25, bend=38, lean=6, mat="black", kind="762", ribs=6, inside=28, base="black")
    # folding stock
    s.obj("hinge", [box(-50, -28, 50, 86, 26), rod((-15, -40, 48), (-15, -40, 88), 7, 40, 1.4), pin(-40, 68, 5, 8, 17)], "black", bevel=1.4)
    s.obj("stock", [side([(-46, 82, 4), (-250, 88, 6), (-250, -6, 6), (-238, -10, 6), (-120, 48, 14), (-46, 56, 4)], 15)], "black", bevel=0.7, pre=2.2, cut=[side([(-116, 72, 6), (-168, 73.5, 6), (-168, 40, 6), (-126, 60, 8)], 40), side([(-180, 74, 6), (-238, 75, 6), (-238, 8, 6), (-180, 36, 8)], 40)] + [box(-106, -60, 62, 76, 4, sd * 7.5) for sd in (1, -1)]); s.obj("butt", side([(-248, 94, 6), (-258, 92, 6), (-267, 40, 40), (-262, -14, 6), (-248, -16, 6)], 26), "rubber", bevel=3, seg=4, cut=[box(-275, -262, -8 + i * 9, -5 + i * 9, 40) for i in range(11)]); s.obj("cheek", loft([(-100, 86, 9, 4, 91, 3), (-170, 89, 12, 6, 91, 3), (-240, 90, 11, 5, 91, 3)], 40, 8), "rubber", bevel=0)
    s.text("LANCER", 144, 58, 14.6, 9); s.text("7.62  TK-7101", -4, 74, 15.2, 4.6); s.text("TOKKOR", 140, 72, -15.2, 9); rail(s, 14, 110, 107, mat="black"); reddot(s, 62, 116, 27)
    s.obj("stop", [side([(262, 56), (296, 56), (294, 50, 3), (282, 34, 5), (274, 34, 5), (268, 48, 5)], 17)], "poly", bevel=2.4, seg=4); s.at |= dict(muzzle=(0, 612, b), fore=(0, 322, 58)); return s


@gun
def halberd():
    """The marksman's rifle: desert tan, a scope and a long suppressor."""
    s = ak("halberd", "HALBERD", "762"); b = s.bore
    pts = [(-19, 60, 5), (19, 60, 5), (22, 72, 5), (22, 96, 6), (13, 116, 5), (-13, 116, 5), (-22, 96, 6), (-22, 72, 5)]; hole = [(x * 0.84, 88 + (z - 88) * 0.84, r) for x, z, r in pts]
    s.obj("handguard", cross(pts, 208, 412), "tanmetal", bevel=1, seg=3, cut=[cross(hole, 190, 430)] + [side([(228 + i * 30, 74, 4), (250 + i * 30, 74, 4), (256 + i * 30, 94, 4), (234 + i * 30, 94, 4)], 80) for i in range(6)] + [plan([(-4, 226 + i * 30, 3.5), (4, 226 + i * 30, 3.5), (4, 246 + i * 30, 3.5), (-4, 246 + i * 30, 3.5)], 40, 66) for i in range(6)])
    gasline(s, 206, 452, b, "black"); barrel(s, b, [(11, 205), (11, 300), (9, 310), (9, 566), (8, 567), (8, 612), (7.4, 620)], 4.1, "black"); suppressor(s, 606, 184, b, 20, 4.6, "tanmetal", "satin")
    rail(s, -24, 404, 116.5, mat="tanmetal"); s.obj("rail_foot", box(-24, 404, 104, 118, 15), "tanmetal", bevel=0.8, cut=[side([(10 + i * 40, 108.5, 2), (36 + i * 40, 108.5, 2), (36 + i * 40, 114, 2), (10 + i * 40, 114, 2)], 40) for i in range(4)]); rail(s, 320, 404, 60, up=180, mat="tanmetal")
    magazine(s, 148, 38, 150, 58, 25, bend=30, lean=6, mat="tan", kind="762", ribs=0, inside=28, window=True, base="tan")
    s.obj("stock", [side([(-28, 86, 6), (-120, 90, 6), (-256, 96, 6), (-256, -4, 8), (-240, -8, 8), (-162, 38, 18), (-92, 64, 12), (-28, 65, 4)], 32)], "tan", bevel=1, pre=3.5, cut=[side([(-150, 62, 6), (-222, 64, 6), (-222, 22, 8), (-160, 50, 8)], 60)] + [side([(-60 - i * 14, 70, 2), (-66 - i * 14, 70, 2), (-60 - i * 14, 76, 2), (-54 - i * 14, 76, 2)], 4, sd * 16) for i in range(6) for sd in (1, -1)]); s.obj("cheek", loft([(-88, 93, 12, 5, 92, 3), (-110, 100, 15, 9, 92, 3), (-200, 104, 15.5, 9.5, 92, 3), (-222, 98, 12, 5, 92, 3)], 48, 9), "tan_st", bevel=0); s.obj("cheek_posts", both(lambda sd: rod((sd * 8, -150, 80), (sd * 8, -150, 98), 4, 24)), "steel", bevel=0.3)
    s.obj("butt", side([(-254, 100, 6), (-266, 98, 6), (-272, 44, 40), (-266, -10, 6), (-254, -12, 6)], 35), "rubber", bevel=3.4, seg=4, cut=[box(-280, -267, -4 + i * 9, -1 + i * 9, 50) for i in range(11)])
    scope(s, -40, 192, 158, 15, 24, 20, mat="black", foot=123.5, mounts=(34, 128)); s.text("HALBERD", 144, 58, 14.6, 9); s.text("7.62 DMR", -4, 74, 15.2, 4.8); s.text("TOKKOR", 140, 72, -15.2, 9)
    s.obj("stop", [side([(262, 56), (296, 56), (294, 48, 3), (284, 34, 5), (276, 34, 5), (270, 46, 5)], 17)], "tan", bevel=2.4, seg=4); s.at |= dict(fore=(0, 324, 60)); return s


@gun
def mauler():
    """Heavy support gun: olive, a sixty-round drum, a ribbed barrel and a bipod."""
    s = ak("mauler", "MAULER", "762"); b = s.bore
    pts = [(-20, 52, 6), (20, 52, 6), (24, 70, 6), (24, 98, 6), (14, 118, 5), (-14, 118, 5), (-24, 98, 6), (-24, 70, 6)]; hole = [(x * 0.84, 86 + (z - 86) * 0.84, r) for x, z, r in pts]
    s.obj("handguard", cross(pts, 208, 440), "olivemetal", bevel=1.1, seg=3, cut=[cross(hole, 190, 460)] + [move(rod((-60, 236 + i * 24, 0), (60, 236 + i * 24, 0), 6.5, 32), Matrix.Translation((0, 0, z))) for i in range(9) for z in (92,)] + [move(rod((-60, 248 + i * 24, 0), (60, 248 + i * 24, 0), 6.5, 32), Matrix.Translation((0, 0, 73))) for i in range(8)])
    gasline(s, 206, 486, b, "black"); fins = [(12, 205), (12, 300)] + [q for i in range(20) for q in ((14, 446 + i * 7), (14, 449 + i * 7), (10.8, 449.6 + i * 7), (10.8, 452.4 + i * 7))] + [(10.4, 590), (10.4, 680), (12.6, 681), (13.4, 684), (13.4, 728), (12, 734)]
    barrel(s, b, [(12, 205), (12, 444)] + fins[2:], 4.1, "black", cut=[box(690 + i * 10, 695.5 + i * 10, b - 7, b + 40, 60) for i in range(4)])
    s.obj("carry", [turn([(12, 494), (17, 494), (17, 512), (12, 512)], b, closed=True), side([(494, 98), (512, 98), (512, 136, 6), (430, 150, 8), (404, 146, 6), (404, 140, 4), (430, 142, 6), (498, 126, 6)], 9)], "black", bevel=1.4); s.obj("carry_grip", loft([(500, 134.5, 8, 7, 80, 2.4), (470, 141, 10, 8.4, 82, 2.4), (430, 146, 10, 8, 86, 2.4), (408, 144, 8, 6.5, 90, 2.4)], 40, 8), "poly", bevel=0)
    s.obj("front_sight", [turn([(9, 640), (13.6, 640), (13.6, 664), (9, 664)], b, closed=True), side([(640, b + 6), (664, b + 6), (658, 112, 2), (646, 112, 2)], 12), *[side([(645, 107, 2), (659, 107, 2), (657, 124, 3), (647, 124, 3)], 2.4, sd * 7) for sd in (1, -1)], rod((0, 652, 108), (0, 652, 119), 1.2, 16)], "black", bevel=0.8)
    # drum magazine
    cy, cz, rad = 158, -34, 55; s.part("mag", (0, 148, 38)); s.at |= dict(mag_low=(0, cy, cz - rad), mag_mid=(0, cy, cz), mag_down=(0, 0.1, -1), mag_up=(0, -0.1, 1))
    drum = lambda r, x0, x1: lathe([(0, x0), (r, x0), (r, x1), (0, x1)], Matrix.Translation((0, cy, cz)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), 128)
    s.obj("drum", [drum(rad, -31, 31)], "olive", "mag", 3, 5, [drum(rad - 9, 28, 40), drum(rad - 9, -40, -28)]); s.obj("drum_face", [lathe([(0, 26), (12, 26), (12, 32), (15, 32.5), (15, 30), (30, 30), (32, 31.6), (36, 31.6), (38, 30), (rad - 9.2, 30), (rad - 9.2, 24), (0, 24)], Matrix.Translation((0, cy, cz)) @ Matrix.Rotation(sd * math.pi / 2, 4, "Y"), 96) for sd in (1, -1)], "olivemetal", "mag", 0.6)
    s.obj("drum_ribs", [move(box(-3, 3, 17, 44, 3, sd * 30.4), Matrix.Translation((0, cy, cz)) @ Matrix.Rotation(R(k * 45 + 22), 4, "X")) for k in range(8) for sd in (1, -1)] + [move(box(-3, 3, rad - 2, rad + 1.6, 54), Matrix.Translation((0, cy, cz)) @ Matrix.Rotation(R(k * 20), 4, "X")) for k in range(-7, 8)], "olive", "mag", 0.9); s.obj("drum_key", [pin(cy, cz, 7, 28, 37, 40), box(cy - 14, cy + 14, cz - 3, cz + 3, 4, 37), *[screw((sd * 31.6, cy + 24 * math.cos(R(a)), cz + 24 * math.sin(R(a))), (sd, 0, 0), 3) for a in (45, 135, 225, 315) for sd in (1, -1)]], "satin", "mag", 0.5, 2)
    s.obj("neck", side([(122, 66), (174, 66), (186, 6, 4), (132, 4, 4)], 25), "olive", "mag", 1.6, 4); s.part("mag_round", (0, 148, 68), "mag"); cartridge("762", (0, 122, 69), "mag_round", s, "mag_round")
    # bipod
    s.obj("bipod_head", [turn([(12, 548), (17, 548), (17, 572), (12, 572)], b, closed=True), box(550, 570, b - 32, b - 10, 32), pin(560, b - 24, 5, -22, 22)], "black", bevel=1.2)
    for sd, n in ((1, "legr"), (-1, "legl")):
        s.part(n, (sd * 15, 560, b - 24)); s.obj("leg_" + n, [rod((sd * 15, 560, b - 24), (sd * 30, 440, b - 34), 5.2, 32, 1), rod((sd * 30, 440, b - 34), (sd * 40, 356, b - 41), 3.8, 24), turn([(4, 436), (6.6, 436), (6.6, 450), (4, 450)], b - 34, sd * 30, closed=True), *[lathe([(5.2, k), (6, k + 0.8), (5.2, k + 1.6)], Matrix.Translation((sd * 15, 560, b - 24)) @ Vector((sd * 15, -120, -10)).to_track_quat("Z", "Y").to_matrix().to_4x4(), 24) for k in range(20, 90, 8)]], "black", n, 0.4, 2); s.obj("foot_" + n, loft([(360, b - 41, 5, 5, 90, 2.6), (348, b - 42, 7.4, 7.4, 90, 2.6), (340, b - 42.6, 7, 7, 90, 2.6)], 32, 6), "rubber", n, 0).location.x += sd * 0.041
    s.obj("stock", [side([(-28, 86, 6), (-120, 88, 6), (-256, 92, 6), (-256, -16, 10), (-238, -20, 10), (-172, 26, 20), (-94, 62, 14), (-28, 65, 4)], 36)], "olive", bevel=1, pre=3.8, cut=[side([(-150, 58, 8), (-226, 60, 8), (-226, 6, 8), (-164, 36, 10)], 60)] + [box(-130, -50, 73, 77, 4, sd * 18) for sd in (1, -1)]); s.obj("cheek", loft([(-96, 88, 13, 6, 92, 3), (-160, 92, 16, 8, 92, 3), (-240, 93, 14, 6.5, 92, 3)], 48, 9), "olive_st", bevel=0); s.obj("butt", side([(-254, 97, 6), (-266, 95, 6), (-272, 36, 40), (-266, -24, 6), (-254, -26, 6)], 39), "rubber", bevel=3.4, seg=4, cut=[box(-280, -267, -16 + i * 9, -13 + i * 9, 60) for i in range(12)])
    rail(s, 0, 146, 107, mat="olivemetal"); s.text("MAULER", 144, 58, 14.6, 9); s.text("7.62 LMG", -4, 74, 15.2, 4.8); s.text("TOKKOR", 140, 72, -15.2, 9); reddot(s, 62, 116, 27)
    fold = Matrix.Translation((0, 0, b * 0.001)) @ Matrix.Rotation(R(78), 4, "Y") @ Matrix.Translation((0, 0, -b * 0.001))
    for o in s.col.objects:  # the carrying handle lies folded to the right, out of the sight's way
        if ".carry" in o.name: o.data.transform(fold)
    s.at |= dict(muzzle=(0, 734, b), fore=(0, 330, 52)); return s


def boltgun(s, b, y0, y1, r, mat):
    """A round bolt-action receiver with its bolt: the bolt turns about the bore and slides back."""
    s.obj("action", turn([(9.4, y0), (r - 1, y0), (r, y0 + 2), (r, y1 - 2), (r - 1, y1), (9.4, y1)], b, seg=96, closed=True), mat, bevel=0.6, cut=[side([(y0 + 52, b - 5, 4), (y1 - 28, b - 5, 4), (y1 - 28, b + 13, 6), (y0 + 52, b + 13, 6)], 30, 15), box(y0 - 5, y0 + 40, b - 4.6, b + 4.6, 30, 15)])
    s.part("bolt", (0, 0, b)); s.obj("bolt", turn([(0, y0 - 12), (8, y0 - 12), (9.2, y0 - 8), (9.2, y1 - 46), (8.4, y1 - 45), (8.4, y1 - 32), (0, y1 - 32)], b, seg=64), "steel", "bolt", 0.4, 2, [move(turn([(0, y0 + 30), (1.6, y0 + 34), (1.6, y1 - 58), (0, y1 - 54)], 0, 0, 16), Matrix.Translation((9.6 * math.cos(k * math.tau / 7), 0, b + 9.6 * math.sin(k * math.tau / 7)))) for k in range(7)])
    s.obj("shroud", turn([(0, y0 - 40), (5, y0 - 40), (9, y0 - 34), (11, y0 - 24), (11, y0 - 8), (0, y0 - 8)], b, seg=64), "black", "bolt", 0.5); s.obj("cocked", turn([(0, y0 - 43.6), (2, y0 - 43.6), (2, y0 - 30), (0, y0 - 30)], b, seg=24), "redink", "bolt", 0.2, 2)
    s.obj("handle", [rod((6, y0 + 10, b), (34, y0 + 4, b - 13), 4, 32), rod((32, y0 + 4.4, b - 12.2), (44, y0 + 1.8, b - 17.8), 5.6, 32, 1)], "steel", "bolt", 0); s.obj("knob", lathe([(0, 0), (5.2, 0), (7.6, 3), (9.2, 8), (9.2, 17), (7.6, 22), (5, 24.4), (0, 25)] , Matrix.Translation((42, y0 + 2.2, b - 17)) @ Vector((12, -2.6, -5.6)).to_track_quat("Z", "Y").to_matrix().to_4x4(), 48), "black", "bolt", 0.3, 2)
    s.at["hand_handle"] = (54, y0 - 0.4, b - 22.4); s.at["eject"] = (18, (y0 + y1) / 2 + 8, b + 2)


@gun
def kite():
    """Light scout rifle."""
    s = Gun("kite", "KITE"); b = 54; boltgun(s, b, 34, 196, 15, "black")
    st = [(-206, 20, 17, 40, 90, 3), (-150, 20, 16, 32, 90, 2.9), (-96, 17, 15, 24, 86, 2.7), (-50, 14, 13.6, 20, 78, 2.6), (-14, 10, 13.2, 21, 66, 2.5), (22, 22, 16, 22, 80, 2.8), (60, 25, 18, 21, 90, 3.2), (150, 26, 18.6, 21, 90, 3.2), (240, 27, 18, 20, 90, 3), (340, 29, 16.6, 17, 90, 2.8), (440, 33, 14.4, 12.6, 90, 2.6)]
    s.obj("stock", loft(st, 88, 12, 0.35), "poly", bevel=0.8, seg=3, angle=40, cut=[turn([(0, 20), (15.4, 20), (15.4, 200), (12.6, 202), (12.6, 500), (0, 500)], b), box(20, 480, b - 2, 90, 80), side([(96, 28), (150, 28), (150, -30), (96, -30)], 23), side([(-108, 40, 8), (-150, 36, 8), (-164, 12, 8), (-120, 18, 8)], 60)] + [side([(214 + i * 22, 20, 3), (226 + i * 22, 20, 3), (232 + i * 22, 36, 3), (220 + i * 22, 36, 3)], 5, sd * 18.6) for i in range(8) for sd in (1, -1)])
    s.obj("wrist_grip", studs([(q[0], q[1], q[2] + 0.3, q[3], q[4], q[5]) for q in ((-34, -12, 13.4, 30, 0, 2.6), (-16, 10, 13.6, 30, 0, 2.6), (6, 30, 15.2, 30, 0, 2.8))], -4, 22, -0.45, 0.45), "poly", bevel=0.4, seg=1)
    s.obj("butt", loft([(-205, 20, 17.2, 40.4, 90, 3), (-212, 20, 17.4, 41, 90, 3), (-236, 19, 17, 40, 90, 3)], 72, 6, 0.3), "rubber", bevel=0); s.obj("spacer", loft([(-203, 20, 17.5, 41, 90, 3), (-206, 20, 17.5, 41, 90, 3)], 72, 2, 0), "satin", bevel=0.3)
    s.obj("cheek", loft([(-70, 32, 11, 5, 84, 3), (-96, 44, 14, 9, 88, 3), (-160, 54, 15, 12, 90, 3), (-186, 52, 12, 8, 90, 3)], 48, 9), "stipple", bevel=0)
    barrel(s, b, [(13, 180), (13, 214), (10.6, 236), (9, 520), (8.6, 800), (8, 801), (8, 806), (10.4, 807), (10.4, 856), (9, 861)], 3.9, "black", cut=[move(box(814 + i * 10, 819 + i * 10, 3, 30, 3.4), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(k * math.tau / 4 + 0.785, 4, "Y")) for k in range(4) for i in range(4)])
    guard(s, 40, 98, -22, 8, "black", 9.5, 3, 9, 9); trigger(s, 66, 10, 25, 7, "steel"); s.obj("bottom_metal", side([(34, 9, 2), (162, 8, 2), (162, 3, 2), (34, 3, 2)], 24), "black", bevel=1.2, cut=[box(98, 148, -10, 20, 22)])
    magazine(s, 123, 2, 34, 48, 21, mat="poly", kind="308", ribs=0, base="poly", inside=36, window=False); s.obj("mag_grip", [box(103 + i * 7, 106 + i * 7, -27, -6, 23) for i in range(6)], "poly", "mag", 0.8)
    rail(s, 40, 186, 68.5, mat="black"); scope(s, -30, 210, 104, 13, 22, 19, mat="black", foot=76, mounts=(48, 140), power=2.5)
    s.obj("safety", [box(30, 44, b + 11, b + 16, 5, 9), pin(34, b + 8, 3, 8, 16)], "steel", bevel=0.6); s.obj("bolts", [screw((0, y, 2.6), (0, 0, -1), 3.6) for y in (92, 156)] + [screw((sd * 18, 72, 26), (sd, 0, 0), 3) for sd in (1, -1)], "steel", bevel=0.2, seg=1); s.obj("swivels", [pin(420, 20, 4, -6, 6), wire([(-10, 420, 20), (-10, 420, 4), (10, 420, 4), (10, 420, 20)], 1.8, 12), wire([(-10, -170, -14), (-10, -172, -32), (10, -172, -32), (10, -170, -14)], 1.8, 12)], "black", bevel=0)
    s.text("KITE", 120, b + 0.5, -15.1, 10); s.text("TOKKOR  .308 SCOUT", 178, 27, 18.7, 6); s.at |= dict(muzzle=(0, 861, b), kind="308", fore=(0, 300, 12), sight=(0, -30, 104)); return s


@gun
def longbow():
    """The heavy sniper rifle: thumbhole chassis, fluted barrel, large scope."""
    s = Gun("longbow", "LONGBOW"); b = 82; boltgun(s, b, 24, 214, 18, "black")
    outline = [(-300, 88, 8), (-120, 92, 10), (-84, 74, 14), (-40, 64, 16), (18, 62, 6), (18, 68, 2), (396, 70, 6), (398, 48, 8), (230, 36, 14), (96, 32, 4), (40, 32, 8), (22, 24, 14), (-8, -58, 10), (-42, -60, 10), (-58, -34, 20), (-96, 4, 26), (-180, -14, 20), (-190, -30, 8), (-300, -30, 10)]
    s.obj("stock", side(outline, 40), "olive", bevel=0.4, seg=2, pre=5, cut=[side([(-36, 40, 12), (-20, 6, 12), (-52, -16, 12), (-86, 16, 14), (-74, 48, 14)], 80), turn([(0, 0), (18.6, 0), (18.6, 226), (15, 228), (15, 420), (0, 420)], b), box(16, 430, b - 3, b + 50, 60), side([(104, 40), (194, 40), (194, 20), (104, 20)], 25), side([(-190, 62, 8), (-262, 62, 8), (-262, 10, 8), (-206, 14, 8)], 60)] + [side([(238 + i * 26, 50, 4), (254 + i * 26, 50, 4), (260 + i * 26, 64, 4), (244 + i * 26, 64, 4)], 6, sd * 20) for i in range(5) for sd in (1, -1)])
    s.obj("grip_studs", studs([(-32, -50, 18.8, 20, 0, 6), (-6, 20, 19.4, 20, 0, 6)], -46, 14, -0.7, 0.75), "olive", bevel=0.4, seg=1)
    s.obj("cheek", [loft([(-122, 92, 14, 5, 90, 3), (-140, 101, 17.5, 10, 90, 3), (-230, 104, 18, 11, 90, 3), (-252, 96, 14, 6, 90, 3)], 56, 9)], "olive_st", bevel=0); s.obj("cheek_wheel", [pin(-196, 80, 9, -24, 24, 48)] + [spin(box(-197, -195, 87.6, 89.6, 5, sd * 21.8), "X", k * 15, (0, -196, 80)) for k in range(24) for sd in (1, -1)], "dark", bevel=0.5, seg=2)
    s.obj("spacers", [side([(-302 - i * 5, 90, 6), (-306 - i * 5, 90, 6), (-306 - i * 5, -32, 6), (-302 - i * 5, -32, 6)], 38) for i in range(2)], "dark", bevel=0.8); s.obj("butt", side([(-310, 92, 6), (-322, 90, 6), (-316, 30, 60), (-322, -34, 6), (-310, -36, 6)], 38), "rubber", bevel=4, seg=5, cut=[box(-330, -318.5, -28 + i * 10, -24.6 + i * 10, 60) for i in range(12)])
    flutes = [move(turn([(0, 330), (2.4, 342), (2.4, 660), (0, 672)], 0, 0, 20), Matrix.Translation((13.4 * math.cos(k * math.tau / 8), 0, b + 13.4 * math.sin(k * math.tau / 8)))) for k in range(8)]
    barrel(s, b, [(15.6, 200), (15.6, 240), (13.4, 262), (12.4, 780), (10, 781), (10, 786), (16, 787), (17, 790), (17, 872), (15.6, 880)], 4.6, "black", cut=flutes + [side([(796 + i * 26, b - 12), (806 + i * 26, b - 12), (812 + i * 26, b + 12), (802 + i * 26, b + 12)], 60) for i in range(3)])
    guard(s, 34, 96, 0, 33, "black", 11, 3.2, 10, 10); trigger(s, 58, 33, 25, 7.4, "steel"); s.obj("bottom_metal", side([(30, 34, 2), (206, 34, 2), (206, 28, 2), (30, 28, 2)], 28), "black", bevel=1.2, cut=[box(106, 192, 10, 50, 24.6)])
    magazine(s, 149, 28, 46, 84, 23, mat="black", kind="338", ribs=3, base="poly", inside=34)
    rail(s, 30, 208, 98.5, mat="black"); scope(s, -56, 262, 142, 17, 31, 23, mat="black", foot=105.5, mounts=(46, 158), power=5)
    s.obj("bipod_head", [box(352, 384, 28, 50, 26), pin(368, 30, 6, -24, 24)], "black", bevel=1.4)
    for sd, n in ((1, "legr"), (-1, "legl")): s.part(n, (sd * 18, 368, 30)); s.obj("leg_" + n, [rod((sd * 18, 368, 30), (sd * 24, 492, 34), 6, 32, 1), rod((sd * 24, 492, 34), (sd * 27, 560, 36), 4.4, 24), turn([(4.4, 484), (7.6, 484), (7.6, 498), (4.4, 498)], 34, sd * 24, closed=True)], "black", n, 0.4, 2); s.obj("foot_" + n, rod((sd * 27, 558, 36), (sd * 27.6, 576, 36.6), 7.2, 32, 2), "rubber", n, 0)
    s.obj("bolts", [screw((sd * 20, y, 44), (sd, 0, 0), 3.6) for y in (30, 98, 212) for sd in (1, -1)], "steel", bevel=0.2, seg=1); s.obj("safety", [pin(22, 58, 5, 16, 24), box(16, 34, 56, 60, 3, 23.4)], "dark", bevel=0.6)
    s.text("LONGBOW", -228, 0 - 10, 20.1, 14); s.text(".338", -228, -22, 20.1, 7); s.text("TOKKOR", -228, -12, -20.1, 14); s.text("TK-3380", 130, b + 1, -18.1, 7); s.at |= dict(muzzle=(0, 880, b), kind="338", fore=(0, 300, 40), sight=(0, -56, 142)); return s


@gun
def gale():
    """Bullpup support gun: the works sit behind the grip."""
    s = Gun("gale", "GALE"); b = 82
    s.part("bolt", (0, 0, b)); out = [(-372, 116, 10), (-240, 124, 8), (150, 124, 10), (296, 118, 11), (300, 60, 11), (240, 52, 10), (120, 46, 10), (30, 40, 8), (-60, 40, 12), (-100, 34, 9), (-190, 34, 9), (-214, 20, 14), (-372, 6, 12)]
    s.obj("shell", side(out, 42), "poly", bevel=1.1, seg=3, pre=5, cut=[side([(-190, 70, 4), (-112, 70, 4), (-112, 98, 4), (-190, 98, 4)], 26, 18), box(-182, -114, 0, 80, 25), side([(-354, 92, 5), (-250, 98, 5), (-250, 62, 5), (-300, 40, 10), (-354, 34, 6)], 5, 21), side([(-354, 92, 5), (-250, 98, 5), (-250, 62, 5), (-300, 40, 10), (-354, 34, 6)], 5, -21), box(60, 210, 102, 107, 14, -21)] + [side([(150 + i * 24, 66, 4), (164 + i * 24, 66, 4), (172 + i * 24, 88, 4), (158 + i * 24, 88, 4)], 60) for i in range(5)])
    s.obj("core", [box(-360, 290, 62, 112, 30)], "dark", bevel=1); s.obj("panel", both(lambda sd: side([(-84, 56, 6), (110, 60, 6), (136, 112, 6), (-60, 112, 6), (-84, 96, 6)], 3, sd * 20.6)), "slate", bevel=1.2); s.obj("panel_lines", [side([(-40 + i * 10, 64), (-36 + i * 10, 64), (-28 + i * 10, 80), (-32 + i * 10, 80)], 1.4, sd * 22) for i in range(12) for sd in (1, -1)], "slate", bevel=0.35)
    s.obj("bolt", [box(-188, -114, 72, 96, 14, 11)], "satin", "bolt", 0.8); s.obj("bolt_lines", [box(-176 + i * 5, -174 + i * 5, 74, 94, 1, 18) for i in range(9)], "dark", "bolt", 0.2, 1); s.obj("port_frame", side([(-196, 64, 5), (-106, 64, 5), (-106, 104, 5), (-196, 104, 5)], 2.4, 21), "black", bevel=0.7, cut=[side([(-190, 70, 4), (-112, 70, 4), (-112, 98, 4), (-190, 98, 4)], 20, 21)])
    s.part("handle", (0, 0, 104)); s.obj("handle", [box(186, 200, 102.4, 106.6, 12, -20), side([(180, 98, 3), (206, 98, 3), (202, 111, 3), (184, 111, 3)], 15, -33)], "black", "handle", 1.4)
    gripbody(s, 15, (13.4, 24), 44, -60, plug="poly"); guard(s, 24, 116, -10, 44, "poly", 13, 4.2, 14, 8); trigger(s, 54, 42, 26, 8)
    magazine(s, -148, 32, 96, 62, 22, bend=-8, lean=-10, mat="poly", kind="556", ribs=0, window=True, base="poly", inside=40)
    s.obj("butt", side([(-370, 120, 8), (-380, 117, 8), (-384, 60, 60), (-380, 4, 8), (-370, 2, 6)], 44), "rubber", bevel=4, seg=5, cut=[box(-390, -379, 10 + i * 10, 13.4 + i * 10, 60) for i in range(11)]); s.obj("cheek", loft([(-230, 122, 14, 5, 90, 3), (-260, 125, 18, 8, 90, 3), (-340, 122, 18, 9, 90, 3), (-366, 118, 14, 6, 90, 3)], 48, 9), "rubber", bevel=0)
    rail(s, -84, 290, 124, mat="black"); s.obj("rail_foot", box(-84, 290, 116, 126, 17), "black", bevel=0.6); rail(s, 240, 294, 57, up=180, mat="black")
    prof = [(0, -52), (13.4, -52), (17, -49), (17, -42)] + [q for k in range(7) for q in ((14.2, -38 + k * 11), (16, -32.5 + k * 11))] + [(13.6, 40), (16, 48), (0, 48)]; s.obj("foregrip", lathe(prof, Matrix.Translation((0, 268, 0)), 72), "poly", bevel=0.6); s.at["fore"] = (0, 268, 2)
    s.obj("barrel_jacket", turn([(10, 296), (16.5, 296), (16.5, 300), (15.5, 301), (15.5, 330), (14, 334), (10, 334)], b, seg=80, closed=True), "black", bevel=0.4, cut=[move(rod((0, 316, -30), (0, 316, 30), 4, 24), Matrix.Translation((0, 0, b)) @ Matrix.Rotation(R(a), 4, "Y")) for a in (0, 45, 90, 135)])
    barrel(s, b, [(10, 280), (10, 356), (12.4, 357), (12.8, 360), (12.8, 396), (11, 404)], 4, "black", cut=[box(364 + i * 11, 370 + i * 11, b - 5, b + 40, 60) for i in range(3)])
    s.obj("controls", [pin(20, 52, 5, -26, 26), side([(-90, 36, 3), (-78, 36, 3), (-74, 52, 4), (-86, 56, 4)], 44)], "dark", bevel=0.8); s.obj("pins", [pin(y, z, 3, -22.6, 22.6) for y, z in ((-330, 72), (-226, 50), (106, 72), (284, 72))], "steel", bevel=0.3); s.obj("counter", [box(-96, -92, 58, 66, 45)], "led", bevel=0.4)
    s.text("GALE", 30, 98, 22.3, 16); s.text("40  AUTO", 30, 86, 22.3, 6); s.text("TOKKOR", 30, 96, -22.3, 13); reddot(s, 46, 133, 27); s.at |= dict(muzzle=(0, 404, b), eject=(22, -140, b + 2), kind="556", hand_handle=(-34, 193, 104)); return s
