#!/usr/bin/env python3
"""The taunt video's voices: joins each speaker's four lines into one small MP3 and prints where each line sits.
usage: python3 tools/taunts.py <folder with cricket_hook.wav ...>   (paste the printed cuts into apps/web/client/khocha.ts)"""
import json, pathlib, subprocess, sys, tempfile

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent.parent / "apps/web/public/taunts"
trim = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.03"
for who in ["cricket", "bus", "maa", "mama", "news", "rider"]:
    with tempfile.TemporaryDirectory() as t:
        at, cuts, parts = 0.0, [], []
        for part in ["hook", "hit", "taunt", "end"]:
            f = f"{t}/{part}.wav"
            # no silence at either end, every line equally loud, then 0.3 s of air so MP3 padding never bleeds across
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src / f"{who}_{part}.wav", "-af",
                f"{trim},areverse,{trim},areverse,loudnorm=I=-15:TP=-1.5:LRA=7,aresample=44100,apad=pad_dur=0.3", "-ac", "1", f], check=True)
            n = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]))
            cuts.append([round(at, 2), round(n - 0.3, 2)]); at += n; parts += ["-i", f]
        subprocess.run(["ffmpeg", "-v", "error", "-y", *parts, "-filter_complex", "concat=n=4:v=0:a=1", "-b:a", "64k", out / f"{who}.mp3"], check=True)
        print(who, json.dumps(cuts))
