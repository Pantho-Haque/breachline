"""How each weapon comes to hand after a switch: one move of its own per weapon, "ready to fight". show.py plays them as the clip "draw".
A cue names the sound made at that moment (sounds.py voices it for the weapon), so sound and movement can't drift apart.
Poses are offsets from the ready pose: metres (right, forward, up) and degrees (muzzle up, top to the right, muzzle left)."""
import math
from mathutils import Matrix, Vector
import hands
from hands import P, R
SAFE = 0.12  # after the draw the finger goes to the trigger


def twirl(s, t0, t1, about, axis, turns, toss=0.0, ease=lambda x: x):
    """The weapon turns `turns` times about a point of its own (mm) and flies `toss` metres up, while a hand on the part "spin" stays out of the turn.
    axis 0: end over end (only with no roll in the pose), 1: about the barrel. Written as close keys, so it plays like any other pose."""
    p, (pos, turn, _) = Vector(about) * 0.001, s.ready(); ax = "XY"[axis]
    if "spin" not in s.g.parts: s.g.part("spin", about)
    n = max(2, round((t1 - t0) * 120)); new, hand = [], []
    for i in range(n + 1):
        x = i / n; t = t0 + (t1 - t0) * x; v = s.tilt.at(t).copy(); a = 360 * turns * ease(x); assert axis or abs(v[4] + turn[1]) < 1e-6, "no roll while it turns end over end"
        m = Matrix.Translation(Vector(pos) + Vector(v[:3])) @ s.euler(v[3:] + turn); up = m.to_3x3().inverted() @ Vector((0, 0, toss * 4 * x * (1 - x)))
        spun = Matrix.Rotation(R(a), 3, ax); v[:3] = (m @ (up + p - spun @ p)) - Vector(pos); v[3 + axis] += a; new.append((t, v)); rot = [0, 0, 0]; rot[axis] = -a; hand.append((t, tuple(spun.inverted() @ -up * 1000), tuple(rot)))
    end = s.tilt.at(t1).copy(); keep = [(t, v, e) for t, v, e in zip(s.tilt.t, s.tilt.v, s.tilt.e) if not t0 - 1e-6 <= t <= t1 + 1e-6]; s.tilt.t, s.tilt.v, s.tilt.e = map(list, zip(*keep))
    for t, v in new: s.tilt.key(t, v, "lin")
    s.tilt.key(t1 + 1e-4, end, "lin")
    for t, loc, rot in hand: s.part("spin", t, loc, rot, "lin")
    s.part("spin", t1 + 1e-4, e="lin")


def on(s, hold, part, fingers=None):
    """The same hold, kept in another part's space."""
    m = s.g.parts[part].matrix_world.inverted() @ (s.g.parts[hold.part].matrix_world if hold.part else Matrix()); return type(hold)(part, m @ hold.w, m.to_quaternion() @ hold.q, fingers or hold.fingers)
def off(s, hold, by, part=None):
    """A hold moved by some metres: a hand about to come down on it."""
    return type(hold)(part or hold.part, hold.w + Vector(by), hold.q, hold.fingers)


def rack(s, part, t0, t1, t2, far, turn=0):
    """A slide, bolt or handle: back from t0 to t1, let go, home at t2."""
    s.part(part, t0); s.part(part, t1, (0, far, 0), (0, turn, 0)); s.part(part, t2 - 0.045, (0, far, 0), (0, turn, 0)); s.part(part, t2, e="in")


def pip(s):
    """Up from the hip with one hand; the other comes over the top and racks the slide."""
    over = s.lay("Left", "slide", ["slide"], (-3, -22, 76), (0.86, 0.42, -0.28), (0.22, 0.06, -0.97), palm=(0.078, 0.0, 0.014), thumb=0.35, fore=(-0.80, -0.45, -0.40), loose=(16, 25))
    s.pose(0, (0.06, -0.14, -0.30), (-38, -20, 10)); s.pose(0.20, (-0.040, 0.050, 0.050), (10, -46, 20), "out"); s.pose(0.36, (-0.036, 0.020, 0.052), (11, -48, 21)); s.pose(0.58, (-0.002, 0.030, 0.010), (3, 2, 0), "out"); s.pose(0.78)
    s.hand("Right", -1, 0.62, s.Rsafe); s.hand("Left", -1, 0.02, s.Lout); s.hand("Left", 0.23, 0.355, over, (-0.05, 0, 0.05)); s.hand("Left", 0.60, 1e9, s.L, (-0.06, -0.02, -0.02))
    rack(s, "slide", 0.24, 0.35, 0.405, -40); s.cue(0.02, "sweep"); s.cue(0.25, "back"); s.cue(0.40, "home"); s.cue(0.58, "set"); s.bump(0.40, -0.012, 0, -5, 3); return 0.80


def needle(s):
    """Out of the holster on one finger: two turns round it, then caught."""
    g = s.g.pivot["trigger"]; hub = (0, g.y + 11, g.z - 13); h = hands.HANDS["Right"]; fist = {"Middle": (0, 1.25, 1.45, 0.8), "Ring": (0, 1.30, 1.45, 0.8), "Pinky": (0, 1.30, 1.40, 0.8), "Thumb": (0.75, 0.10, 0.15, 0.1), "Index": (0, 0.62, 0.42, 0.18)}
    q = h.turn((-0.45, 0.86, 0.22), (-0.86, -0.46, -0.20)); s.pose(0)
    s.g.part("spin", hub); tip = h.points("Index", fist["Index"], q, Vector())[3]; ring = type(s.R)("spin", Vector((-0.012, 0, 0.004)) - tip, q, fist)
    s.pose(0, (0.09, -0.03, -0.34), (-60, 0, 0)); s.pose(0.24, (-0.045, 0.030, 0.045), (6, 0, 4), "out"); s.pose(0.66, (-0.040, 0.035, 0.060), (6, 0, 4)); s.pose(0.80, (-0.012, 0.000, 0.035), (17, 0, 2), "out"); s.pose(0.97, (0, 0.012, 0.004), (1, 0, 0)); s.pose(1.12)
    twirl(s, 0.04, 0.66, hub, 0, 2, ease=lambda x: 1.25 * x - 0.25 * x * x)
    s.hand("Right", -1, 0.655, ring); s.hand("Right", 0.76, 1.0, s.Rsafe); s.hand("Left", -1, 0.62, s.Lout); s.hand("Left", 0.94, 1e9, s.L, (-0.04, 0, -0.03))
    s.part("cyl", 0.60); s.part("cyl", 1.02, rot=(0, -180, 0), e="out"); s.part("cyl", 1.0201, rot=(0, 0, 0), e="lin")
    s.cue(0.0, "sweep"); s.cue(0.18, "turn"); s.cue(0.45, "turn"); s.cue(0.74, "catch"); s.cue(0.78, "spin"); s.cue(0.96, "set"); s.bump(0.76, 0.004, -0.006, -3, 0); return 1.15


def hornet(s):
    """Muzzle high; the handle is drawn back and knocked home with a chop of the hand."""
    far = -s.travel; back = on(s, s.Lh, "root"); up = off(s, back, (-0.035, far * 0.001 + 0.030, 0.085)); hit = off(s, back, (-0.004, far * 0.001 + 0.006, 0.012)); past = off(s, back, (-0.030, far * 0.001 + 0.020, -0.060))
    s.pose(0, (0.10, -0.10, -0.34), (40, 30, -20)); s.pose(0.22, (-0.020, 0.010, 0.030), (24, 16, -8), "out"); s.pose(0.56, (-0.022, 0.006, 0.034), (22, 18, -9)); s.pose(0.62, (-0.012, 0.010, 0.012), (12, 6, -4), "out"); s.pose(0.90)
    s.hand("Right", -1, 0.72, s.Rsafe); s.hand("Left", -1, 0.03, s.Lout); s.hand("Left", 0.20, 0.355, s.Lh, (-0.03, 0.02, 0.02)); s.hand("Left", 0.47, 0.485, up); s.hand("Left", 0.545, 0.550, hit); s.hand("Left", 0.60, 0.605, past); s.hand("Left", 0.86, 1e9, s.L, (-0.03, 0, -0.03))
    for p in ("handle", "bolt"): s.part(p, 0.21); s.part(p, 0.34, (0, far, 0)); s.part(p, 0.55, (0, far, 0)); s.part(p, 0.595, e="in")
    s.cue(0.02, "sweep"); s.cue(0.22, "back"); s.cue(0.34, "stop"); s.cue(0.55, "chop"); s.cue(0.59, "home"); s.cue(0.86, "set"); s.bump(0.55, 0, -0.010, -5, -4); return 0.92


def wasp(s):
    """Muzzle up beside the face; two twists screw the silencer tight, then it drops level."""
    mz = s.at["muzzle"]; y, b = mz[1] - 98, mz[2]; s.g.part("twist", (0, y, b)); near = dict(palm=(0.074, 0.0, 0.015), thumb=0.3, fore=(-0.62, -0.60, -0.50), loose=(20, 25))
    can = on(s, s.lay("Left", "root", ["root"], (-20, y, b - 8), (0.42, 0.88, -0.05), (0.93, -0.36, 0.05), **near), "twist")
    s.pose(0, (0.12, -0.02, -0.46), (32, -10, 10)); s.pose(0.24, (-0.045, -0.058, 0.004), (24, -14, 4), "out"); s.pose(0.68, (-0.050, -0.055, 0.000), (22, -16, 3)); s.pose(0.90, (0.002, 0.010, -0.008), (-3, 3, 0), "io"); s.pose(1.04)
    s.hand("Right", -1, 0.80, s.Rsafe); s.hand("Left", -1, 0.02, s.Lout); s.hand("Left", 0.23, 0.68, can, (-0.03, 0, 0.02)); s.hand("Left", 0.92, 1e9, s.L, (-0.03, 0, -0.03))
    s.part("twist", 0.24, rot=(0, -28, 0)); s.part("twist", 0.40, rot=(0, 26, 0)); s.part("twist", 0.50, rot=(0, -22, 0)); s.part("twist", 0.66, rot=(0, 30, 0)); s.part("twist", 1.0)
    s.cue(0.02, "sweep"); s.cue(0.23, "touch"); s.cue(0.27, "screw"); s.cue(0.53, "screw"); s.cue(0.655, "tight"); s.cue(0.90, "set"); s.bump(0.655, 0, 0, 0, 5); return 1.06


def brute(s):
    """Thrown up barrel to the ceiling and pumped hard on the way down."""
    s.pose(0, (0.08, -0.02, -0.86), (20, 12, 12)); s.pose(0.24, (-0.030, -0.040, 0.005), (29, 10, 6), "out"); s.pose(0.42, (-0.030, -0.045, -0.020), (27, 12, 6)); s.pose(0.60, (-0.012, -0.004, 0.012), (13, 4, 2), "out"); s.pose(0.78, (0, -0.012, -0.014), (-3, -1, 0)); s.pose(1.0)
    s.hand("Right", -1, 0.80, s.Rsafe); s.hand("Left", -1, 0.02, s.Lout); s.hand("Left", 0.23, 1e9, s.L, (-0.04, 0.02, 0.0))
    for p, far in (("pump", -78), ("bolt", -74)): s.part(p, 0.27); s.part(p, 0.41, (0, far, 0), e="in"); s.part(p, 0.46, (0, far, 0)); s.part(p, 0.59, e="in")
    s.cue(0.02, "sweep"); s.cue(0.24, "touch"); s.cue(0.40, "back"); s.cue(0.585, "home"); s.cue(0.78, "set"); s.bump(0.41, 0.012, -0.012, -4, 2); s.bump(0.59, -0.014, 0.010, 4, -3); return 1.02


def ranger(s):
    """The bolt is locked back: a slap on the catch sends it home."""
    far = -58; wide = off(s, s.Lh, (-0.095, -0.015, 0.0))
    s.pose(0, (0.02, -0.12, -0.36), (-30, 40, 26)); s.pose(0.24, (-0.020, 0.006, 0.030), (10, 26, -9), "out"); s.pose(0.42, (-0.020, 0.004, 0.032), (11, 28, -10)); s.pose(0.60, (0.004, 0.012, 0.004), (0, -4, 1), "out"); s.pose(0.86)
    s.hand("Right", -1, 0.66, s.Rsafe); s.hand("Left", -1, 0.02, s.Lout); s.hand("Left", 0.29, 0.30, wide); s.hand("Left", 0.385, 0.41, s.Lh); s.hand("Left", 0.70, 1e9, s.L, (-0.05, 0, 0))
    s.part("bolt", 0, (0, far, 0)); s.part("bolt", 0.39, (0, far, 0)); s.part("bolt", 0.425, e="in"); s.cue(0.02, "sweep"); s.cue(0.385, "slap"); s.cue(0.42, "home"); s.cue(0.62, "set"); s.bump(0.385, 0, 0, 0, -6); s.bump(0.42, -0.012, 0, -3, 0); return 0.88


def lancer(s):
    """Carried in by the front hand, on its side; the other hand rips the bolt and drops to the grip."""
    far = -72; low = off(s, s.Rb, (0.055, -0.06, -0.07), "root")
    s.pose(0, (-0.12, -0.06, -0.52), (18, -34, -30)); s.pose(0.26, (-0.020, 0.020, 0.040), (12, -34, 8), "out"); s.pose(0.44, (-0.018, -0.002, 0.044), (14, -38, 9)); s.pose(0.66, (0.002, 0.016, 0.008), (-1, 5, 0), "out"); s.pose(0.98)
    s.hand("Left", -1, 1e9, s.L); s.hand("Right", -1, 0.04, low); s.hand("Right", 0.27, 0.425, s.Rb, (0.05, 0, 0.0)); s.hand("Right", 0.70, 0.86, s.Rsafe, (0.04, 0, 0))
    rack(s, "bolt", 0.29, 0.425, 0.485, far); s.cue(0.02, "sweep"); s.cue(0.27, "touch"); s.cue(0.31, "back"); s.cue(0.48, "home"); s.cue(0.72, "set"); s.bump(0.43, 0.010, 0, 2, -4); s.bump(0.48, -0.012, 0, -3, 4); return 1.0


def halberd(s):
    """Slung across the chest, muzzle to the floor: it swings out and the palm drives the magazine home."""
    low = off(s, s.Lslap, Vector(s.at["mag_down"]) * 0.085)
    s.pose(0, (-0.16, -0.10, -0.40), (-62, 26, 58)); s.pose(0.27, (-0.034, -0.010, 0.062), (15, 24, 13), "out"); s.pose(0.46, (-0.036, -0.012, 0.064), (16, 26, 14)); s.pose(0.66, (0.003, 0.016, 0.004), (-2, -3, -1), "out"); s.pose(0.88)
    s.hand("Right", -1, 0.68, s.Rsafe); s.hand("Left", -1, 0.05, s.Lout); s.hand("Left", 0.31, 0.335, low); s.hand("Left", 0.41, 0.435, s.Lslap); s.hand("Left", 0.72, 1e9, s.L, (-0.04, 0, -0.03))
    s.part("mag", 0, tuple(Vector(s.at["mag_down"]) * 5)); s.part("mag", 0.405, tuple(Vector(s.at["mag_down"]) * 5)); s.part("mag", 0.42, e="in")
    s.cue(0.0, "sling"); s.cue(0.05, "sweep"); s.cue(0.41, "slap"); s.cue(0.42, "seat"); s.cue(0.68, "set"); s.bump(0.41, 0, 0.014, 5, -3); return 0.90


def kite(s):
    """Comes up light, the bolt flicked open and shut in one go."""
    up, far = -62, -66; s.pose(0, (0.10, -0.08, -0.34), (-20, -20, 24)); s.pose(0.24, (-0.020, 0.012, 0.022), (9, 12, 3), "out"); s.pose(0.70, (-0.016, 0.004, 0.018), (6, 11, 2)); s.pose(0.90, (0.002, 0.010, 0.002), (-1, -2, 0)); s.pose(1.04)
    s.hand("Left", -1, 1e9, s.L); s.hand("Right", -1, 0.12, s.Rsafe); s.hand("Right", 0.28, 0.72, s.Rb, (0.03, 0, 0.02)); s.hand("Right", 0.92, 1.0, s.Rsafe, (0.02, 0, 0))
    B = lambda t, y, a, e="io": s.part("bolt", t, (0, y, 0), (0, a, 0), e); B(0.29, 0, 0); B(0.37, 0, up, "out"); B(0.46, far, up, "out"); B(0.50, far, up); B(0.61, 0, up); B(0.69, 0, 0, "out")
    s.cue(0.02, "sweep"); s.cue(0.36, "lift"); s.cue(0.455, "back"); s.cue(0.61, "home"); s.cue(0.685, "lock"); s.cue(0.92, "set"); s.bump(0.46, 0.008, 0, 2, -2); s.bump(0.61, -0.008, 0, -1.5, 2); return 1.06


def longbow(s):
    """A heavy lift, bolt open; a slow push, a hard lock, and the weight settles."""
    up, far = -62, -88; s.pose(0, (-0.02, -0.02, -0.95), (20, 8, 10)); s.pose(0.44, (-0.014, 0.012, 0.034), (12, 14, 4), "out"); s.pose(0.84, (-0.014, 0.018, 0.026), (8, 13, 3)); s.pose(1.06, (0.002, -0.004, -0.016), (-3, -2, 0)); s.pose(1.22, (0, 0.002, 0.005), (1, 0.5, 0)); s.pose(1.36)
    s.hand("Left", -1, 1e9, s.L); s.hand("Right", -1, 0.86, s.Rb); s.hand("Right", 1.06, 1.2, s.Rsafe, (0.02, 0, 0))
    B = lambda t, y, a, e="io": s.part("bolt", t, (0, y, 0), (0, a, 0), e); B(0, far, up); B(0.46, far, up); B(0.70, 0, up); B(0.74, 0, up); B(0.83, 0, 0, "in")
    s.cue(0.02, "sweep"); s.cue(0.48, "slide"); s.cue(0.695, "home"); s.cue(0.825, "lock"); s.cue(1.05, "set"); s.bump(0.70, -0.008, 0, -1.5, 2); s.bump(0.83, 0, -0.006, -1, 5); return 1.38


def gale(s):
    """Swung in by the foregrip from the left; the stock hits the shoulder, then the handle is run."""
    far = -s.travel; low = s.free("Right", (0.26, 0.10, -0.50), (-0.2, 0.9, 0.3), (-0.8, 0, -0.5))
    s.pose(0, (-0.36, 0.05, -0.48), (26, -30, -46)); s.pose(0.30, (-0.030, 0.050, 0.020), (6, -10, -5), "out"); s.pose(0.42, (0.002, -0.022, 0.006), (1, 3, 0), "in"); s.pose(0.56, (-0.020, -0.006, 0.004), (1, 13, -5)); s.pose(0.86, (-0.018, 0.004, 0.014), (3, 13, -4)); s.pose(1.14)
    s.hand("Right", -1, 0.06, low); s.hand("Right", 0.33, 1.0, s.Rsafe, (0.03, -0.02, 0)); s.hand("Left", -1, 0.45, s.L); s.hand("Left", 0.60, 0.765, s.Lh, (-0.03, 0, 0.03)); s.hand("Left", 1.02, 1e9, s.L, (-0.03, 0, -0.02))
    for p in ("handle", "bolt"): rack(s, p, 0.62, 0.765, 0.825, far)
    s.cue(0.02, "sweep"); s.cue(0.33, "touch"); s.cue(0.42, "shoulder"); s.cue(0.64, "back"); s.cue(0.82, "home"); s.cue(1.03, "set"); s.bump(0.42, 0.010, -0.006, 3, 2); s.bump(0.82, -0.010, 0, -2, -3); return 1.16


def mauler(s):
    """Heaved up by the drum, dropped into the hands, and patted: it is full."""
    low = off(s, s.Lm, (-0.02, 0, -0.075))
    s.pose(0, (0.06, -0.06, -0.50), (-22, 22, 16)); s.pose(0.42, (-0.030, 0.000, 0.056), (15, 18, 9), "out"); s.pose(0.60, (-0.026, 0.004, -0.012), (3, 12, 5), "in"); s.pose(0.74, (-0.030, 0.000, 0.026), (9, 16, 7)); s.pose(0.94, (-0.028, 0, 0.022), (8, 15, 6)); s.pose(1.18, (0.002, 0.010, -0.010), (-2, -1, 0)); s.pose(1.40)
    s.hand("Right", -1, 1.1, s.Rsafe); s.hand("Left", -1, 0.62, s.Lm); s.hand("Left", 0.74, 0.755, low); s.hand("Left", 0.84, 0.88, s.Lm); s.hand("Left", 1.16, 1e9, s.L, (-0.04, 0, -0.02))
    s.cue(0.0, "sling"); s.cue(0.05, "sweep"); s.cue(0.58, "drop"); s.cue(0.61, "belt"); s.cue(0.84, "slap"); s.cue(0.86, "belt"); s.cue(1.16, "set"); s.bump(0.60, 0.004, -0.016, -4, 3); s.bump(0.84, 0, 0.012, 3, -3); return 1.42


def knife(s):
    """Drawn, thrown up, one turn in the air, caught by the handle."""
    mid = (0, 40, 0); s.g.part("spin", mid); shut = on(s, s.R, "spin"); wide = on(s, s.R, "spin", {n: tuple(u + (v - u) * 0.85 for u, v in zip(s.R.fingers[n], hands.OPENED[n])) for n in s.R.fingers}); flat = -s.ready()[1][1]
    s.pose(0, (0.08, -0.14, -0.36), (-60, flat, 36)); s.pose(0.20, (-0.055, 0.020, 0.030), (-12, flat, 14), "out"); s.pose(0.27, (-0.055, 0.020, 0.012), (-14, flat, 14)); s.pose(0.62, (-0.050, 0.020, 0.030), (-10, flat, 12)); s.pose(0.70, (-0.046, 0.022, 0.012), (-16, flat, 10), "out"); s.pose(0.84, (0.004, 0.012, 0.008), (5, 4, -3)); s.pose(1.0)
    twirl(s, 0.27, 0.62, mid, 0, 1, toss=0.17); clear = off(s, wide, (0.095, -0.035, -0.070))  # out of the blade's way
    s.hand("Right", -1, 0.26, shut); s.hand("Right", 0.36, 0.50, clear); s.hand("Right", 0.625, 0.63, shut); s.hand("Right", 0.6301, 1e9, s.R); s.hand("Left", -1, 1e9, s.L)
    s.cue(0.0, "sheath"); s.cue(0.27, "turn"); s.cue(0.40, "turn"); s.cue(0.62, "catch"); s.cue(0.80, "set"); s.bump(0.63, 0, -0.012, -4, 0); return 1.02


def draw(s):
    s.plan = {"Right": [], "Left": []}; s.begin("draw"); T = globals()[s.id](s)
    if s.id != "knife": s.hand("Right", T + 0.05, T + SAFE + 0.08, s.R)
    s.end(T)
