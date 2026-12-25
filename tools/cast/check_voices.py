"""Hear every clip back: Gemini writes down what each MP3 says and it is compared with cast.json. One request per hero.

  ~/Desktop/OpenMontage/.venv/bin/python tools/cast/check_voices.py [hero ...]
"""
import base64, difflib, json, os, pathlib, re, sys, urllib.request
ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, os.path.expanduser(os.environ.get("OPENMONTAGE", "~/Desktop/OpenMontage")))
import tools.base_tool  # noqa: F401,E402  loads the API key into the environment
key = os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY")
MODEL = os.environ.get("STT_MODEL", "gemini-flash-latest")
cast, bad = json.loads((ROOT / "tools/cast/cast.json").read_text()), 0
clean = lambda t: re.sub(r"[\s,.!?।'\"-]+", "", t)
for who in sys.argv[1:] or cast:
    lines = cast[who]["lines"]
    parts = [{"text": f"Here are {len(lines)} separate Bangla audio clips. Write down exactly what is said in each, in Bangla script, as a JSON array of {len(lines)} strings. Do not complete or correct anything; use \"\" for silence."}]
    for cue in lines:
        parts.append({"inlineData": {"mimeType": "audio/mp3", "data": base64.b64encode((ROOT / f"apps/web/public/voice/heroes/{who}/{cue}.mp3").read_bytes()).decode()}})
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        json.dumps({"contents": [{"parts": parts}], "generationConfig": {"responseMimeType": "application/json", "temperature": 0}}).encode(), {"x-goog-api-key": key, "Content-Type": "application/json"})
    try: got = json.loads(json.load(urllib.request.urlopen(req, timeout=80))["candidates"][0]["content"]["parts"][0]["text"])
    except Exception as e:
        print(who, "not checked:", str(e)[:200], (e.read().decode()[:300] if hasattr(e, "read") else "")); bad += 1; continue
    for (cue, want), heard in zip(lines.items(), got):
        score = difflib.SequenceMatcher(None, clean(want), clean(heard)).ratio()
        bad += score < 0.7
        print(f"{'ok ' if score >= 0.7 else 'BAD'} {who}/{cue} {score:.2f}" + ("" if score >= 0.85 else f"\n     want: {want}\n     said: {heard}"))
sys.exit(bad > 0)
