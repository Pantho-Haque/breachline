"""The sound of each weapon coming to hand, made from what is seen: every cue of its draw (draws.py) is a small noise of steel, wood, cloth or air, in
that weapon's own voice. Written beside the other masters (assets-src/audio/sfx/draw/<id>-1.wav) and laid in the Blender scene on the same frame.
  python3 with numpy, or Blender -b -P tools/guns/sounds.py    checks that the 13 sounds are really different"""
import math, os, wave, zlib
import numpy as np
SR = 48000; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/audio/sfx/draw")
# size: how low its parts ring (1 = a rifle); ring: how long; plastic: 0 all steel .. 1 all polymer; heft: how much body is under each knock
VOICE = {"pip": (1.75, 0.7, 0.45, 0.5), "needle": (1.45, 1.7, 0.0, 0.7), "hornet": (1.35, 0.8, 0.35, 0.6), "wasp": (1.15, 0.45, 0.7, 0.55), "brute": (0.72, 1.0, 0.15, 1.2), "ranger": (1.05, 1.0, 0.3, 0.8), "lancer": (0.85, 1.35, 0.05, 1.0),
    "halberd": (0.92, 0.8, 0.35, 0.95), "kite": (1.25, 1.2, 0.2, 0.7), "longbow": (0.60, 1.4, 0.1, 1.4), "gale": (0.80, 0.75, 0.6, 1.1), "mauler": (0.50, 1.2, 0.1, 1.6), "knife": (2.1, 3.2, 0.0, 0.35)}


class Bench:
    def __init__(s, id, length): s.size, s.ring, s.plastic, s.heft = VOICE[id]; s.r = np.random.default_rng(zlib.crc32(id.encode())); s.y = np.zeros(int((length + 0.7) * SR)); s.id = id; s.modes = np.sort(s.r.uniform(0.8, 1.25, 14)) * np.array((620, 1050, 1480, 1990, 2600, 3180, 3900, 4700, 5600, 6500, 7600, 8900, 10300, 12000)) * s.size  # the same parts ring the same each time
    def add(s, t, x, g):
        i = max(0, int(t * SR)); x = x[:len(s.y) - i]; s.y[i:i + len(x)] += x * g
    def noise(s, d, lo, hi):
        """Noise between two pitches; either may glide: (from, to)."""
        n = int(d * SR); at = lambda f: np.linspace(*f, n) if isinstance(f, tuple) else np.full(n, float(f)); w = s.r.standard_normal(n); lo, hi = at(lo), at(hi)
        for f, low in ((hi, True), (hi, True), (lo, False), (lo, False)):  # gentle slopes, as air and cloth have
            a = 1 - np.exp(-2 * math.pi * f / SR); z, out = 0.0, np.empty(n)
            for i in range(n): z += a[i] * (w[i] - z); out[i] = z
            w = out if low else w - out
        return w / (np.sqrt(np.mean(w * w)) + 1e-9) * 0.25
    # --- the small noises
    def knock(s, t, g=1.0, size=1.0, ring=1.0):
        """Steel meeting steel: a tick, the part's own notes, the body under it."""
        n = int(0.5 * SR); x = np.arange(n) / SR; f = s.modes * size; f = f[f < 19000]; y = np.zeros(n)
        for k, v in enumerate(f): y += np.sin(2 * math.pi * v * x + s.r.uniform(0, 6.28)) * s.r.uniform(0.5, 1) * (1 - s.plastic * min(1, k / 6)) / (1 + k * 0.45) * np.exp(-x * (34 + v * 0.012) / (s.ring * ring))
        tick = s.noise(0.006, 1200, 7000) * np.linspace(1, 0, int(0.006 * SR)) ** 2 * 3; y[:len(tick)] += tick; y *= 1 - np.exp(-x * 9000); s.add(t, y * 0.22, g); s.thud(t, g * 0.45 * s.heft, 190 * s.size ** 0.5 * size ** 0.5)
    def thud(s, t, g=1.0, f=120, d=0.09):
        """Weight: wood, polymer, a palm, a shoulder."""
        n = int(d * 4 * SR); x = np.arange(n) / SR; s.add(t, np.sin(2 * math.pi * (f * x + f * 0.012 * (1 - np.exp(-x * 60)))) * np.exp(-x / d * 3.2) * (1 - np.exp(-x * 1800)), g * 0.8); m = s.noise(d, 90, f * 7); s.add(t, m * np.exp(-np.arange(len(m)) / SR / d * 5), g * 1.1)
    def slide(s, t, d, g=1.0, a=1700, b=3600):
        """Steel run along steel: grainy, rising or falling."""
        y = s.noise(d, (a * s.size ** 0.5 * 0.5, b * s.size ** 0.5 * 0.5), (a * s.size ** 0.5 * 2, b * s.size ** 0.5 * 2)); n = len(y); grit = np.repeat(s.r.uniform(0.35, 1, n // 90 + 1), 90)[:n]; s.add(t, y * grit * np.sin(np.linspace(0.15, math.pi, n)) ** 0.6, g * 0.5)
    def air(s, t, d, g=1.0, a=350, b=1500): y = s.noise(d, (a * 0.6, b * 0.6), (a * 1.8, b * 1.8)); s.add(t, y * np.sin(np.linspace(0, math.pi, len(y))) ** 2, g * 0.45)
    def palm(s, t, g=1.0): y = s.noise(0.05, 500, 3200); s.add(t, y * np.exp(-np.arange(len(y)) / SR * 90), g * 1.4); s.thud(t, g * 0.7, 150, 0.06)
    def rattle(s, t, d, n, g=1.0, size=1.6):
        for k in np.sort(s.r.uniform(0, d, n)): s.knock(t + k, g * s.r.uniform(0.3, 1) * (1 - k / d * 0.7), size * s.r.uniform(0.85, 1.2), 0.35)
    def sing(s, t, g, f, d):
        """A blade's long clear note."""
        x = np.arange(int(d * 3 * SR)) / SR; s.add(t, sum(np.sin(2 * math.pi * f * k * (1 + e * 0.0009) * x + k) * a * np.exp(-x / d * (1 + i * 0.6)) for i, (k, a) in enumerate(((1, 1), (1.51, 0.6), (2.76, 0.55), (4.1, 0.3))) for e in (-1, 1)) * (1 - np.exp(-x * 700)), g * 0.12)


def play(b, t, cue):
    """One cue in the weapon's voice."""
    id = b.id
    if cue == "sweep": heavy = b.heft; b.air(t, 0.20 + 0.06 * heavy, 0.36 + 0.12 * heavy, 420 / heavy ** 0.5, 1500 / heavy ** 0.4); b.rattle(t + 0.05, 0.12, 3, 0.10)
    elif cue == "sling": b.slide(t, 0.14, 0.35, 700, 400); b.rattle(t + 0.02, 0.15, 4, 0.22, 2.2)
    elif cue == "sheath": b.slide(t, 0.13, 0.9, 2600, 5200); b.sing(t + 0.11, 1.0, 3150, 0.30)
    elif cue == "touch": b.palm(t, 0.35)
    elif cue == "back": d = {"pip": 0.09, "hornet": 0.11, "lancer": 0.11, "gale": 0.12, "brute": 0.14, "kite": 0.09}[id]; b.slide(t - (d if id in ("brute", "kite") else 0), d, 0.8, 1300, 2600); b.knock(t + (0 if id in ("brute", "kite") else d), 0.75, 0.92)
    elif cue == "stop": b.knock(t, 0.5, 1.35, 0.6)
    elif cue == "home": b.slide(t - 0.045, 0.045, 0.6, 3000, 1500); b.knock(t, 1.25, 1.0, 1.15); b.knock(t + 0.012, 0.55, 1.32)
    elif cue == "slide": b.slide(t, 0.22, 0.75, 900, 1700)
    elif cue == "lift": b.knock(t, 0.5, 1.5, 0.6)
    elif cue == "lock": b.knock(t, 0.95, 0.8, 0.9); b.thud(t, 0.5 * b.heft, 95)
    elif cue == "slap": b.palm(t, 1.0); b.knock(t + 0.004, 0.3, 0.8, 0.5)
    elif cue == "chop": b.palm(t, 0.9); b.knock(t + 0.003, 0.55, 1.5, 0.6)
    elif cue == "seat": b.knock(t, 0.95, 0.85, 0.6); b.knock(t + 0.018, 0.5, 1.6, 0.5)
    elif cue == "screw":
        for k in range(5): b.knock(t + k * 0.022, 0.12 + 0.03 * k, 2.0, 0.3)
        b.slide(t, 0.12, 0.45, 1400, 2300)
    elif cue == "tight": b.knock(t, 0.6, 0.7, 0.5); b.thud(t, 0.3, 160)
    elif cue == "turn": b.air(t, 0.14, 0.75, 500, 2300) if id != "knife" else (b.air(t, 0.10, 0.7, 1500, 4200), b.sing(t, 0.22, 3150, 0.12))
    elif cue == "catch": b.palm(t, 0.8); b.knock(t + 0.004, 0.45, 1.0, 0.7)
    elif cue == "spin":  # a cylinder running down, click by click
        k, gap = t, 0.018
        while gap < 0.07: b.knock(k, 0.34, 1.7, 0.35); k += gap; gap *= 1.22
    elif cue == "shoulder": b.thud(t, 1.2, 85, 0.11); b.rattle(t, 0.05, 3, 0.25, 1.4)
    elif cue == "drop": b.thud(t, 1.3, 62, 0.15); b.knock(t + 0.01, 0.6, 0.8, 0.5)
    elif cue == "belt": b.rattle(t, 0.16, 11, 0.30, 3.0)
    elif cue == "set": b.thud(t, 0.38 * b.heft, 100 * b.size ** 0.3, 0.08); b.knock(t + 0.006, 0.16, 1.1, 0.4) if id != "knife" else b.sing(t - 0.02, 0.6, 3150, 0.45)
    else: raise KeyError(cue)


def make(id, cues, length):
    b = Bench(id, length)
    for t, c in cues: play(b, t, c)
    y = b.y; e = np.zeros_like(y)
    for ms, g in ((7, 0.16), (13, 0.11), (23, 0.07)): d = int(ms * SR / 1000); e[d:] += y[:-d] * g  # a hint of the place it is in
    f = np.fft.rfftfreq(len(y), 1 / SR); y = np.fft.irfft(np.fft.rfft(y + e) * (1 + 1.1 / (1 + (f / 260) ** 2)) / np.sqrt(1 + (f / 5200) ** 3), len(y)); y *= 1.6 / np.abs(y).max()  # warmer, and no fizz on top
    y = np.tanh(y * 1.1); y *= 0.708 / np.abs(y).max(); n = int(0.08 * SR); y[-n:] *= np.linspace(1, 0, n); os.makedirs(OUT, exist_ok=True); path = os.path.abspath(os.path.join(OUT, id + "-1.wav"))
    with wave.open(path, "wb") as w: w.setnchannels(1); w.setsampwidth(3); w.setframerate(SR); w.writeframes((y * 8388607).astype("<i4").view(np.uint8).reshape(-1, 4)[:, :3].tobytes())
    return path


def lay(s, clip):
    """A clip's sound, made and laid on the scene's timeline where the clip starts."""
    a, b = s.clips[clip]; path = make(s.id, [(t - a, c) for t, c in s.cues if a <= t < b], b - a); ed = s.sc.sequence_editor_create(); ed.strips.new_sound(clip, path, 1, int(round(a * 60)) + 1).sound.pack()


if __name__ == "__main__":  # no two alike: loudness over time and over pitch, compared
    got = {}
    for id in VOICE:
        with wave.open(os.path.join(OUT, id + "-1.wav")) as w: raw = np.frombuffer(w.readframes(w.getnframes()), np.uint8).reshape(-1, 3)
        y = ((raw[:, 0].astype(np.int32) << 8 | raw[:, 1].astype(np.int32) << 16 | raw[:, 2].astype(np.int32) << 24) >> 8) / 8388608; env = np.sqrt([np.mean(c * c) for c in np.array_split(y[:SR], 50)]); sp = np.abs(np.fft.rfft(y, SR * 3)); edge = np.geomspace(60, 14000, 26); band = np.log1p([sp[int(3 * a):int(3 * b)].mean() for a, b in zip(edge, edge[1:])])
        got[id] = [(v - v.mean()) / v.std() for v in (env, band)]; print(f"{id:8} {len(y) / SR:.2f} s  peak {np.abs(y).max():.2f}  middle pitch {np.sum(sp * np.arange(len(sp)) / 3) / sp.sum():.0f} Hz")
    same = sorted(((np.mean(got[a][0] * got[b][0]) + np.mean(got[a][1] * got[b][1])) / 2, a, b) for a in got for b in got if a < b); print("most alike:", [(round(float(c), 2), a, b) for c, a, b in same[-4:]]); assert same[-1][0] < 0.92
