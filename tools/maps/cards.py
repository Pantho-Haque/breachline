# /// script
# dependencies = ["pillow"]
# ///
# The menu's map pictures from player's-eye shots: public/ui/maps/<id>.webp (tiles) and public/ui/scenes/<id>.webp
# (the backdrop behind the menu, graded to dusk so words on it stay readable). After changing a map's look:
#   for m in kiln driftyard …; do SIZE=1920x1080 node tools/maps/shots.mjs $m <dir>; done && uv run tools/maps/cards.py <dir>
import os
import sys

from PIL import Image, ImageEnhance

out = os.path.join(os.path.dirname(__file__), "../../apps/web/public/ui/maps")
os.makedirs(out, exist_ok=True)
for name in ("kiln-card", "driftyard-card", "saltworks-card", "gulshan2-bank-lane", "mirpur-t-spawn", "uttara-a-site"):
    im = Image.open(os.path.join(sys.argv[1], name + ".jpg")).convert("RGB")
    w, h = im.size
    im.crop((0, h // 12, w, h // 12 + w * 7 // 16)).resize((400, 175), Image.LANCZOS).save(os.path.join(out, name.split("-")[0] + ".webp"), quality=78)

scenes = out.replace("ui/maps", "ui/scenes")
os.makedirs(scenes, exist_ok=True)
for name in ("kiln-card", "driftyard-card", "saltworks-card", "gulshan2-south-ave", "mirpur-circle", "uttara-a-main"):
    im = Image.open(os.path.join(sys.argv[1], name + ".jpg")).convert("RGB").resize((1600, 900), Image.LANCZOS)
    im = ImageEnhance.Contrast(ImageEnhance.Color(im).enhance(1.15)).enhance(1.12)
    # dusk: deep blue shadows, warm lights
    r, g, b = im.split()
    im = Image.merge("RGB", (r.point(lambda v: int(8 + (v / 255) ** 1.35 * 232)), g.point(lambda v: int(12 + (v / 255) ** 1.4 * 186)), b.point(lambda v: int(26 + (v / 255) ** 1.3 * 160))))
    im.save(os.path.join(scenes, name.split("-")[0] + ".webp"), quality=72)

# the same places by day, for the duel posters (client/poster.ts)
for name in ("gulshan2-south-ave", "mirpur-circle", "uttara-a-main"):
    im = Image.open(os.path.join(sys.argv[1], name + ".jpg")).convert("RGB")
    im = im.resize((im.width * 1000 // im.height, 1000), Image.LANCZOS)
    x = (im.width - 1200) // 2
    ImageEnhance.Color(im.crop((x, 0, x + 1200, 1000))).enhance(1.12).save(os.path.join(scenes, name.split("-")[0] + "-day.webp"), quality=72)
