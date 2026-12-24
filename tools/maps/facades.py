# /// script
# dependencies = ["numpy", "pillow"]
# ///
# Step 5a: the three tileable facade textures the Dhaka buildings are skinned with (one 3.2 × 3.2 m bay = one floor).
#   facade-res   plaster wall, a grilled window, the floor slab line (vertex colours tint the plaster per building)
#   facade-shop  a roll-up shutter under a sign band (ground floors of shops and markets)
#   facade-glass a curtain-wall bay with mullions and a spandrel band (Gulshan offices)
# Writes apps/web/public/textures/<dir>/{color,arm,normal}.webp like the Poly Haven sets (arm = AO, roughness, metal).
# Run: uv run tools/maps/facades.py
import os

import numpy as np
from PIL import Image

if "--force" not in __import__("sys").argv:
    raise SystemExit("Retired: tools/maps/textures.mjs makes these now, and running this would overwrite them (--force runs it anyway).")

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
N, M = 512, 512 / 3.2  # pixels per tile, pixels per metre
rng = np.random.default_rng(7)
y, x = np.mgrid[0:N, 0:N] / M  # metres; y is height above the floor (save() flips rows so the image is upright)


def rect(x0, y0, x1, y1):
    return (x >= x0) & (x < x1) & (y >= y0) & (y < y1)


def noise(k=0.04, blur=6):
    n = rng.normal(0, 1, (N // blur + 1, N // blur + 1))
    n = np.kron(n, np.ones((blur, blur)))[:N, :N]
    return n * k


def save(name, kind, rgb):
    out = os.path.join(ROOT, "apps/web/public/textures", name)
    os.makedirs(out, exist_ok=True)
    px = (np.clip(rgb, 0, 1)[::-1] * 255 + 0.5).astype(np.uint8)  # row 0 is the bottom (y = height above the floor)
    Image.fromarray(px, "RGB").save(os.path.join(out, f"{kind}.webp"), quality=90)


def stack(*chs):
    return np.stack(chs, axis=2)


def write(name, col, rough, ao, bump):
    save(name, "color", col)
    save(name, "arm", stack(ao, rough, np.zeros((N, N))))
    gy, gx = np.gradient(bump)
    nrm = np.stack([-gx * 4, -gy * 4, np.ones((N, N))], axis=2)
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    save(name, "normal", nrm * 0.5 + 0.5)


# --- apartment bay: off-white plaster (tinted per building), window 1.4 × 1.5 m with a frame and a box grill ---
plaster = 0.86 + noise(0.035) + noise(0.02, 2)
col = stack(plaster, plaster, plaster)
rough = np.full((N, N), 0.92)
ao = np.ones((N, N))
bump = noise(0.3, 3)
slab = rect(0, 3.0, 3.2, 3.2)
col[slab] *= 0.8
bump[slab] += 0.6
win, frame = rect(0.9, 0.9, 2.3, 2.4), rect(0.84, 0.84, 2.36, 2.46)
streak = rect(1.0, 0.2, 2.2, 0.84) * np.clip(1 - (0.84 - y) / 0.7, 0, 1)
col *= (1 - 0.18 * streak)[..., None]  # rain stain under the sill
col[frame & ~win] = 0.72
bump[frame & ~win] += 0.8
glass = 0.1 + 0.08 * (y - 0.9) / 1.5 + noise(0.015)
col[win] = stack(glass * 0.9, glass, glass * 1.1)[win]
rough[win], ao[win] = 0.2, 0.55
bars = win & ((((x - 0.9) % 0.14) < 0.025) | (np.abs(y - 1.65) < 0.02) | (np.abs(y - 1.1) < 0.02) | (np.abs(y - 2.2) < 0.02))
col[bars] = 0.16
rough[bars], ao[bars] = 0.6, 0.8
bump[bars] += 1.2
write("facade-res", col, rough, ao, bump)

# --- shop bay: a grey roll-up shutter (0–2.6 m) between side rails, a concrete sign band above ---
col = stack(*(np.full((N, N), 0.72) + noise(0.03) for _ in range(3)))
rough = np.full((N, N), 0.85)
ao = np.ones((N, N))
bump = noise(0.2, 3)
sh = rect(0.12, 0, 3.08, 2.6)
corr = 0.5 + 0.1 * np.sign(np.sin(y * np.pi * 2 / 0.08))
col[sh] = stack(corr * 0.98, corr, corr * 1.03)[sh]
rough[sh] = 0.55
bump[sh] += (np.sin(y * np.pi * 2 / 0.08) * 0.5)[sh]
rails = rect(0.06, 0, 0.16, 2.7) | rect(3.04, 0, 3.14, 2.7) | rect(0.06, 2.6, 3.14, 2.7)
col[rails] = 0.3
bump[rails] += 1
lock = rect(1.5, 0.25, 1.7, 0.4)
col[lock] = 0.2
write("facade-shop", col, rough, ao, bump)

# --- glass bay: blue-green curtain wall, mullions every 1.6 m, a dark spandrel at the slab ---
g = 0.32 + 0.12 * (y / 3.2) + noise(0.02, 16)
col = stack(g * 0.62, g * 0.82, g * 0.92)
rough = np.full((N, N), 0.12)
ao = np.ones((N, N))
bump = np.zeros((N, N))
spandrel = rect(0, 2.85, 3.2, 3.2)
col[spandrel] = stack(*(np.full((N, N), v) for v in (0.18, 0.2, 0.22)))[spandrel]
rough[spandrel] = 0.5
mull = (np.abs(((x + 0.8) % 1.6) - 0.8) < 0.035) | (np.abs(y - 1.4) < 0.025)
col[mull] = 0.55
rough[mull] = 0.4
bump[mull] = 1
write("facade-glass", col, rough, ao, bump)
print("facades written")
