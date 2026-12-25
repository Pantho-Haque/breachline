"""Photo-real pictures of invented people for the cast, made with the Antigravity CLI (Google AI Pro plan: an API key on the free tier gets no images).

  python3 tools/cast/faces.py mama          about 1 minute for the front, up to 5 for the side

The front is made from words only, never from a photo of a real person; the side is made from that front. Finished pictures are kept:
assets-src/faces/<name>/front.png and side.png (nose to the left). Next: measure both into faces.json, see docs/characters.md.
"""
import pathlib, shutil, subprocess, sys, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[2]
WHO = {
    "mama": "a 52-year-old Bangladeshi tea seller, medium brown sun-weathered skin, round full face, soft double chin, wide nose, thick black-and-grey moustache, one day of grey stubble, eye bags, crow's feet, visible pores, uneven skin tone, short thinning black hair with grey at the temples",
    "rider": "a 25-year-old Bangladeshi motorbike delivery rider, medium brown skin tanned by the sun, lean oval face, light patchy stubble and a thin young moustache, a few acne marks, slightly tired eyes, short black hair pushed back, one eyebrow slightly raised and the hint of a sly half smile with closed lips",
    "helper": "a 31-year-old Bangladeshi bus conductor, dark brown sweaty weathered skin, thin bony face, high cheekbones, hollow cheeks, prominent nose, thin black moustache, two days of stubble, small scar on the chin, short messy black hair, sharp impatient look with raised eyebrows and closed lips",
    "guard": "a 63-year-old Bangladeshi night watchman, brown deeply wrinkled skin, heavy square face, full but short trimmed white-grey beard and moustache, thick grey eyebrows, heavy tired eyelids and eye bags, very short grey hair, stern suspicious look",
    "ammu": "a 52-year-old Bangladeshi housewife and mother, medium brown skin, soft round face, faint melasma on the cheeks, dark circles, fine wrinkles, tiny gold nose pin, black hair with grey streaks parted in the middle and combed back tightly into a low bun, wearing a plain grey round-neck t-shirt, warm but strict knowing look",
    "news": "a 35-year-old Bangladeshi television news presenter, light brown skin, oval face, defined cheekbones, dark kohl-lined eyes, neat natural eyebrows, light television make-up, muted red lipstick, real skin texture still visible, black hair combed back tightly into a low bun, wearing a plain grey round-neck t-shirt, calm confident look"}
LOOK = ("Lips closed, head upright, neck visible, ears uncovered, hair off the forehead. Flat even overcast light, no shadows, no shine, plain light grey background, 135 mm lens from 3 metres, everything sharp, "
        "natural unretouched skin with pores and blemishes. Head fills most of the frame. Portrait 3:4.")
VIEWS = {"front": "Use your image generation tool to create ONE image and save it as front.png in the current directory. No code, no other files. Image: unretouched documentary photograph for a 3D face scan. An invented person who does not exist and resembles no known person: {who}. No glasses, no hat, no earrings. Exactly frontal view, eyes open looking straight ahead. ",
         "side": "Use your image generation tool with front.png (in the current directory) as the reference to create ONE new image, saved as side.png in the current directory. Do it once. No code, no other files. Image: the very same invented person, same age, skin and hair, as an exact 90 degree side profile, nose pointing to the left edge, for a 3D face scan. Same scale and eye height as front.png, whole back of the head visible. "}
if __name__ == "__main__":
    name = sys.argv[1]; out = ROOT / "assets-src/faces" / name; out.mkdir(parents=True, exist_ok=True)
    for v, ask in VIEWS.items():
        if (out / f"{v}.png").exists(): print(v, "kept"); continue
        with tempfile.TemporaryDirectory() as d:  # an empty folder and its sandbox: it can touch nothing else
            if v == "side": shutil.copy(out / "front.png", d)
            r = subprocess.run(["agy", "--model", "gemini-4-hydrogen-low", "--sandbox", "--mode", "accept-edits", "--print-timeout", "300s", "-p", ask.format(who=WHO[name]) + LOOK], cwd=d, capture_output=True, text=True)
            made = pathlib.Path(d) / f"{v}.png"
            if not made.exists(): sys.exit(f"{name} {v}: no picture came back. It said: {(r.stdout + r.stderr)[-600:]}")
            shutil.copy(made, out); print(name, v, "ok")
