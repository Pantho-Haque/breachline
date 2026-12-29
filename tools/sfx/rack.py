#!/usr/bin/env python3
"""Renders ability and UI sounds with VCV Rack 2, without a window: python3 tools/sfx/rack.py [name ...]

Each sound below is a patch. It is saved as assets-src/audio/rack/<group>-<name>.vcv (open it in Rack to change it by
ear) and recorded to assets-src/audio/sfx/<group>/<name>-1.wav; then run `pnpm sfx`.
Runs its own Rack with its own folder, so an open Rack and its patch are left alone. Needs VCV Recorder installed.
"""
import json, math, shutil, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RACK = "/Applications/VCV Rack 2 Free.app/Contents/MacOS/Rack"
PLUGINS = Path.home() / "Library/Application Support/Rack2/plugins-mac-arm64"
semis = lambda hz: 12 * math.log2(hz / 261.6256)          # VCO knob
knob = lambda s: math.log10(max(s, .001) / .001) / 4      # ADSR and Delay time knob (1 ms .. 10 s)

# seconds: how long to record. voices: (Hz, wave 0 sine / 1 triangle / 3 square, decay s, pitch bend in octaves at the hit).
# echo: (time s, feedback, mix) or None.
SOUNDS = {
    "ui/click": dict(seconds=.12, voices=[(900, 1, .035, .8), (1800, 0, .06, 0)], echo=None),
    "ability/reveal": dict(seconds=1.6, voices=[(1250, 0, .5, .04), (2500, 0, .22, 0)], echo=(.28, .35, .35)),
}


def patch(spec, wav):
    mods, cables = [], []

    def mod(plugin, model, params, data=None):
        mods.append(dict(id=len(mods) + 1, plugin=plugin, model=model, version="2.0.3" if plugin == "VCV-Recorder" else "2.6.4",
                         params=[dict(id=k, value=v) for k, v in params.items()], pos=[len(mods) * 13, 0], **({"data": data} if data else {})))
        return len(mods)

    def cable(a, out, b, inp):
        cables.append(dict(id=len(cables) + 1, outputModuleId=a, outputId=out, inputModuleId=b, inputId=inp, color="#3695ef"))

    # The clock's high half plays and records the sound; its low half lets the echo die before the next take.
    clock = mod("Fundamental", "LFO", {2: math.log2(1 / (spec["seconds"] * 2))})
    mix = mod("Fundamental", "VCMixer", {})
    for i, (hz, wave, decay, bend) in enumerate(spec["voices"]):
        env = mod("Fundamental", "ADSR", {0: 0, 1: knob(decay), 2: 0, 3: 0})
        vco = mod("Fundamental", "VCO", {2: semis(hz), 4: bend / 10})  # the envelope is 10 V, 1 V per octave
        vca = mod("Fundamental", "VCA-1", {0: 1, 1: 1})
        cable(clock, 3, env, 4); cable(env, 0, vco, 1); cable(env, 0, vca, 0); cable(vco, wave, vca, 1)
        cable(vca, 0, mix, 1 + i)
    last = mix
    if spec["echo"]:
        t, feedback, wet = spec["echo"]
        last = mod("Fundamental", "Delay", {0: knob(t), 1: feedback, 2: .5, 3: wet})
        cable(mix, 0, last, 4)
    rec = mod("VCV-Recorder", "Recorder", {}, dict(format="wav", path=str(wav), incrementPath=True, sampleRate=48000, depth=24, bitRate=256000))
    cable(last, 0, rec, 2); cable(clock, 3, rec, 0)
    return dict(version="2.6.6", modules=mods, cables=cables)


def render(name):
    spec, group = SOUNDS[name], name.replace("/", "-")
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "user").mkdir(); (tmp / "user" / PLUGINS.name).symlink_to(PLUGINS)
        (tmp / "patch.json").write_text(json.dumps(patch(spec, tmp / "take.wav")))
        vcv = ROOT / f"assets-src/audio/rack/{group}.vcv"
        vcv.parent.mkdir(parents=True, exist_ok=True)
        tar = subprocess.run(["tar", "-C", str(tmp), "-cf", "-", "patch.json"], check=True, capture_output=True).stdout
        subprocess.run(["zstd", "-q", "-f", "-o", str(vcv)], input=tar, check=True)
        rack = subprocess.Popen([RACK, "-h", "-u", str(tmp / "user"), str(vcv)], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:  # the second take is a clean one (the first can start mid-clock); it is whole once the third exists
            end = time.time() + 15 + spec["seconds"] * 6
            while not (tmp / "take-002.wav").exists():
                if time.time() > end or rack.poll() is not None: sys.exit(f"{name}: Rack recorded nothing. Is VCV Recorder installed?")
                time.sleep(.1)
        finally:
            rack.terminate(); rack.wait()
        wav = ROOT / f"assets-src/audio/sfx/{name}-1.wav"
        wav.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(tmp / "take-001.wav", wav)
        print("✓", wav.relative_to(ROOT))


for n in sys.argv[1:] or SOUNDS: render(n)
