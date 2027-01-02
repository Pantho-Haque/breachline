# /// script
# dependencies = ["numpy", "pillow"]
# ///
# The detailed maps' own drawn textures: wall (stained paint), road (asphalt with no big cracks), leafcard (twigs with see-through gaps).
# Run: uv run tools/maps/hd.py   → apps/web/public/textures/<name>/{color,normal,arm}.webp
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "apps/web/public/textures")
N = 1024
rng = np.random.default_rng(11)


def noise(beta, n=N, sx=1.0, sy=1.0, lo=0):
    """Tileable noise, −1..1: power falls with frequency^beta; sx, sy stretch it."""
    fy, fx = np.fft.fftfreq(n)[:, None] * n, np.fft.rfftfreq(n)[None] * n
    f = np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2)
    a = np.where(f > max(lo, 0.5), 1 / np.maximum(f, 0.5) ** beta, 0)
    x = np.fft.irfft2(a * np.exp(2j * np.pi * rng.random(a.shape)) * rng.rayleigh(1, a.shape), s=(n, n))
    x -= x.mean()
    return np.clip(x / (x.std() * 2.6), -1, 1)


def blur(x, r):  # tileable
    f2 = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.rfftfreq(N)[None] ** 2
    return np.fft.irfft2(np.fft.rfft2(x) * np.exp(-2 * np.pi ** 2 * r * r * f2), s=(N, N))


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def save(name, color, height=None, depth=1.0, ao=None, rough=None, q=84):
    d = os.path.join(OUT, name)
    os.makedirs(d, exist_ok=True)
    img = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    img(color).save(os.path.join(d, "color.webp"), quality=q, method=6)
    if height is None:
        return
    gx, gy = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * depth, (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * depth
    n = np.stack([-gx, gy, np.ones_like(gx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    img(n * 0.5 + 0.5).save(os.path.join(d, "normal.webp"), quality=80, method=6)
    img(np.stack([ao, rough, 0 * ao], -1)).save(os.path.join(d, "arm.webp"), quality=75, method=6)


def wall():  # 6.4 m: paint gone blotchy, rain streaks, hairline cracks, patches where plaster was mended
    fine, mid, big = noise(0.6), noise(1.3), noise(1.9)
    streak = noise(1.1, sx=1, sy=14) * 0.6 + noise(0.9, sx=1, sy=40) * 0.4
    v = 0.9 + 0.025 * fine + 0.035 * mid + 0.05 * big
    run = step(0.1, 0.75, streak) * step(-0.35, 0.5, noise(1.7))
    v -= 0.2 * run
    stain = step(0.35, 0.8, noise(1.6, lo=3))
    v -= 0.08 * stain
    mend = step(0.52, 0.56, noise(2.2, lo=3))
    v = v * (1 - mend * 0.07)
    line = np.abs(noise(1.7, lo=2))
    crack = (1 - step(0.0, 0.006, line)) * step(0.25, 0.5, noise(1.8))
    v -= 0.22 * crack
    warm = 0.35 * run + 0.25 * stain
    c = np.stack([v, v * (1 - 0.05 * warm), v * (1 - 0.16 * warm)], -1)
    h = 0.35 * fine + 0.5 * mid - 1.6 * crack + 0.5 * mend
    save("wall", c, h, 1.1, 1 - 0.3 * crack, 0.82 + 0.1 * mid * 0.5 + 0.08 * run)


def road():  # 4 m: stones of a centimetre in worn bitumen
    stones = noise(-0.1, lo=40)
    stones = blur(stones, 1.1)
    stones = np.clip(stones / (stones.std() * 2), -1.5, 1.5)
    mid, big = noise(1.2), noise(1.9)
    v = 0.365 + 0.055 * stones + 0.025 * mid + 0.02 * big
    light = rng.random((N, N)) > 0.9965
    light = blur(light.astype(float), 1.0) * 5
    v += 0.1 * np.clip(light, 0, 1)
    line = np.abs(noise(1.6, lo=3))
    crack = (1 - step(0.0, 0.005, line)) * step(0.45, 0.7, noise(1.8, lo=1))
    v -= 0.1 * crack
    c = np.stack([v * 1.015, v, v * 0.975], -1)
    save("road", c, stones * 0.5 - crack, 0.9, np.clip(0.9 + 0.12 * stones, 0, 1), np.clip(0.9 - 0.06 * stones - 0.05 * big, 0, 1), 82)


def leafcard():  # 2 × 2 twigs, mango-like leaves; grey-green, the vertex colour tints them
    R, S = random.Random(4), 3
    im = Image.new("RGBA", (N * S // 1, N * S // 1), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    half = N * S // 2

    def leaf(x, y, a, L, w, k):
        p = lambda t, s: (x + math.cos(a) * L * t - math.sin(a) * w * s, y + math.sin(a) * L * t + math.cos(a) * w * s)
        prof = [(t / 12, math.sin(math.pi * (t / 12) ** 0.8) ** 0.9 * (1 - 0.25 * t / 12)) for t in range(13)]
        col = lambda m: (int(150 * k * m), int(178 * k * m), int(104 * k * m), 255)
        for s, m in ((1, 1.08), (-1, 0.86)):
            dr.polygon([p(t, v * s) for t, v in prof] + [p(1, 0), p(0, 0)], fill=col(m))
        dr.line([p(0, 0), p(0.95, 0)], fill=(int(190 * k), int(205 * k), int(140 * k), 255), width=max(1, int(L * 0.018)))
    for q in range(4):
        cx, cy = (q % 2 + 0.5) * half, (q // 2 + 0.5) * half
        todo = []
        for i in range(9):
            a = i / 9 * 6.283 + R.uniform(-0.3, 0.3)
            r1 = half * R.uniform(0.26, 0.33)
            ex, ey = cx + math.cos(a) * r1, cy + math.sin(a) * r1
            dr.line([(cx, cy), (ex, ey)], fill=(96, 84, 62, 255), width=10)
            for j in range(9):
                t = 0.2 + 0.8 * j / 8
                b = a + R.choice([-1, 1]) * R.uniform(0.35, 1.25) if j < 8 else a
                todo.append((cx + (ex - cx) * t, cy + (ey - cy) * t, b, half * R.uniform(0.12, 0.165), t))
        R.shuffle(todo)
        todo.sort(key=lambda z: -z[4] + R.uniform(-0.3, 0.3))
        for n, (x, y, b, L, t) in enumerate(todo):
            leaf(x, y, b, L, L * 0.2, 0.62 + 0.45 * n / len(todo) + R.uniform(-0.08, 0.08))
    im = im.resize((N, N), Image.LANCZOS)
    a = np.asarray(im).astype(float) / 255
    # the colour bleeds under the gaps, so no dark rim shows at a distance
    solid = np.where(a[..., 3:] > 0.5, a[..., :3], 0)
    acc, w = solid.copy(), (a[..., 3] > 0.5).astype(float)
    for r in (2, 6, 18, 50):
        ww = blur(w, r)
        f = np.stack([blur(acc[..., i], r) for i in range(3)], -1) / np.maximum(ww, 1e-4)[..., None]
        hole = (w < 0.5) & (ww > 0.02)
        acc[hole], w[hole] = f[hole], 1
    save("leafcard", np.concatenate([acc, a[..., 3:]], -1), q=86)


wall(); road(); leafcard()
for n in ("wall", "road", "leafcard"):
    print(n, sum(os.path.getsize(os.path.join(OUT, n, f)) for f in os.listdir(os.path.join(OUT, n))) // 1024, "KB")
