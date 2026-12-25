"""Speak the cast's lines (cast.json) with Google Gemini TTS, through the OpenMontage project, which holds the API key.

  ~/Desktop/OpenMontage/.venv/bin/python tools/cast/voices.py [hero ...]

Raw WAVs stay in assets-src/voices/<hero>/ (not committed); the game's MP3s go to apps/web/public/voice/heroes/<hero>/<cue>.mp3.
One request per hero, cut at the pauses. Finished lines are kept: delete a WAV (and _all.wav) to say it anew.
"""
import json, math, os, pathlib, re, signal, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
MONTAGE = pathlib.Path(os.environ.get("OPENMONTAGE", "~/Desktop/OpenMontage")).expanduser()
sys.path.insert(0, str(MONTAGE))
from tools.audio.gemini_tts import GeminiTTS  # noqa: E402

TRIM = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.03"
MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")  # free tier, 2026-12: 10 requests a day per model
signal.signal(signal.SIGALRM, lambda *_: (_ for _ in ()).throw(TimeoutError("no answer in 100 s: probably the daily limit")))


def split(wav, texts):
    """Where each line sits in a recording: [(start, end)]. Of all pauses, take the ones that give every line its share
    of the speaking time (by letters) and are long."""
    log = subprocess.run(["ffmpeg", "-i", wav, "-af", "silencedetect=noise=-38dB:d=0.2", "-f", "null", "-"], capture_output=True, text=True).stderr
    end = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav]))
    gaps = list(zip(map(float, re.findall(r"silence_start: ([-\d.]+)", log)), map(float, re.findall(r"silence_end: ([\d.]+)", log))))
    lead = gaps[0][1] if gaps and gaps[0][0] <= 0.05 else 0.0
    tail = gaps[-1][0] if gaps and gaps[-1][1] >= end - 0.05 else end
    gaps = [g for g in gaps if g[0] > lead and g[1] < tail]
    n = len(texts)
    if len(gaps) < n - 1: raise ValueError(f"{len(gaps)} pauses for {n} lines in {wav}")
    quiet = lambda x, y: sum(q - p for p, q in gaps if p >= x and q <= y)
    rate = (tail - lead - quiet(lead, tail)) / sum(map(len, texts))
    best = {-1: (0.0, [])}  # last gap used -> (cost, gaps used so far)
    for i, text in enumerate(texts):
        step, last = {}, i == n - 1
        for g, (cost, used) in best.items():
            x = gaps[g][1] if g >= 0 else lead
            for h in ([len(gaps)] if last else range(g + 1, len(gaps))):
                y = tail if last else gaps[h][0]
                said, want = max(y - x - quiet(x, y), 0.01), len(text) * rate
                c = cost + math.log(said / want) ** 2 * 4 - (0 if last else min(gaps[h][1] - gaps[h][0], 2.0))
                if h not in step or c < step[h][0]: step[h] = (c, used + [h])
        best = step
    cuts = min(best.values())[1][:-1]
    mids = [0.0] + [(gaps[h][0] + gaps[h][1]) / 2 for h in cuts] + [end]
    return list(zip(mids, mids[1:]))


def record(who, c, cues, folder):
    """One request for all the missing lines, then one WAV each."""
    whole = folder / "_all.wav"
    if not whole.exists():
        signal.alarm(100)
        r = GeminiTTS().execute({"model_id": MODEL, "voice_id": c["voice"], "output_path": str(whole),
            "text": "\n\n[long pause]\n\n".join(c["lines"][k] for k in cues),
            "style": c["style"] + " These are separate game lines: read each one fully, then stay silent for two seconds."})
        signal.alarm(0)
        if not r.success: raise RuntimeError(str(r.error)[:300])
    for k, (a, b) in zip(cues, split(whole, [c["lines"][k] for k in cues])):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", whole, "-ss", str(a), "-to", str(b), folder / f"{k}.wav"], check=True)


cast = json.loads((ROOT / "tools/cast/cast.json").read_text())
failed = []
for who in sys.argv[1:] or cast:
    c, folder = cast[who], ROOT / f"assets-src/voices/{who}"
    folder.mkdir(parents=True, exist_ok=True)
    todo = [k for k in c["lines"] if not (folder / f"{k}.wav").exists()]
    try:
        if todo: record(who, c, todo, folder)
    except Exception as e:
        print(who, "failed:", e, flush=True); failed.append(who); continue
    for cue, text in c["lines"].items():
        wav, mp3 = folder / f"{cue}.wav", ROOT / f"apps/web/public/voice/heroes/{who}/{cue}.mp3"
        mp3.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", wav, "-af", f"{TRIM},areverse,{TRIM},areverse,loudnorm=I=-15:TP=-1.5:LRA=7",
                        "-ar", "44100", "-ac", "1", "-b:a", "64k", mp3], check=True)
        n = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]))
        print(f"{who}/{cue} {n:.2f}s, {len(text) / n:.0f} letters/s" + ("  <- check the length" if not 0.6 < n < 6 else ""), flush=True)
if failed: sys.exit("Missing: " + ", ".join(failed))
