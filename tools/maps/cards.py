# /// script
# dependencies = ["pillow"]
# ///
# The menu's map pictures: public/ui/maps/<id>.webp from player's-eye shots. After changing a map's look:
#   for m in kiln driftyard …; do node tools/maps/shots.mjs $m <dir>; done && uv run tools/maps/cards.py <dir>
import os
import sys

from PIL import Image

out = os.path.join(os.path.dirname(__file__), "../../apps/web/public/ui/maps")
os.makedirs(out, exist_ok=True)
for name in ("kiln-card", "driftyard-card", "saltworks-card", "gulshan2-bank-lane", "mirpur-t-spawn", "uttara-a-site"):
    im = Image.open(os.path.join(sys.argv[1], name + ".jpg")).convert("RGB")
    w, h = im.size
    im.crop((0, h // 12, w, h // 12 + w * 7 // 16)).resize((400, 175), Image.LANCZOS).save(os.path.join(out, name.split("-")[0] + ".webp"), quality=78)
