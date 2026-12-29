# How each gun is handled, for the game: every hold on every gun worked out on one character's own hands (moves.py, weapon.py), and
# what the hands and the gun's parts do over time (tools/guns/show.py). One character a run, about 2 minutes:
#   Blender -b blender-final/source/rider.blend -P tools/cast/handling.py -- rider out.json
# tools/cast/handling.mjs puts the six together into apps/web/client/handling.json. Everything in the gun's own space (y forward, z up), metres.
import json, os, sys
who, OUTPUT = sys.argv[sys.argv.index("--") + 1:][:2]; HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, "../../blender-final/source")
ALL = ["pip", "needle", "hornet", "wasp", "brute", "ranger", "lancer", "halberd", "kite", "longbow", "gale", "mauler", "knife"]; ids = os.environ.get("GUNS", " ".join(ALL)).split()
sys.argv = ["x", "--", who, "-", SRC + "/clips.npz", SRC + "/work.npz", "/dev/null", "grips", *ids]
sys.path.insert(0, HERE); __file__ = os.path.join(HERE, "moves.py"); exec(compile(open(__file__).read(), __file__, "exec"))
r4 = lambda v: [round(float(x), 5) for x in v]; r3 = lambda v: [round(float(x), 3) for x in v]
NAMES = ("Index", "Middle", "Ring", "Pinky", "Thumb")
hand_ = {s: {"f": r4(h.f), "p": r4(h.p), "bend": r4(h.bend["Index"]), "thumb": r4(h.bend["Thumb"]), "s": h.s} for s, h in H.items()}
res = {"who": who, "hands": hand_, "eye": r4(rest[P + "Head"].inverted() @ (rest[P + "Head"] @ EYE)), "guns": {}}
fing = lambda f: r3([x for n in NAMES for x in f[n]])
for id in ids:
    w = weapon(id); s = w.rec; S_ = G.S; got = {}; nm = lambda h: next((k for k, v in got.items() if v is h), None)
    for k, h in vars(s).items():
        if isinstance(h, S_.Hold): got.setdefault(k, h) if nm(h) is None else None
    plan = {}
    for side, rows in s.plan.items():
        plan[side] = []
        for a, b, h, via in sorted(rows, key=lambda x: x[0]):
            k = nm(h)
            if k is None: k = f"free{sum(x.startswith('free') for x in got)}"; got[k] = h
            plan[side].append([round(max(a, -9), 4), round(min(b, 999), 4), k, *r4(via)])
    holds = {k: {"part": h.part, "w": r4(h.w), "q": r4(((h.q @ G.TURN) if True else h.q)), "f": fing(h.fingers)} for k, h in got.items()}
    if s.trig: holds["pull"] = r3(s.trig[2])
    g = {"holds": holds, "plan": plan}
    if not w.knife:  # how this body stands behind it: the gun's back end in the shoulder, the head to the sight, both elbows
        p = Pose(*clip("rifle-aim-idle" if w.long else "pistol-idle").at(0)); bear(p); SWING.clear()
        for _ in range(12): m, *_ = armed(p := (lambda q: (bear(q), q)[1])(Pose(*clip("rifle-aim-idle" if w.long else "pistol-idle").at(0))), w)
        inv = m.inverted(); g |= {"look": r4(w.look), "level": round(w.ez, 4), "elbow": {sd: r4(inv @ p.at(sd + "ForeArm")) for sd in H}, "back": w.back}
        if "butt" in w.spot: g["butt"] = r4(w.spot["butt"])
        if "eye" in w.spot: g["sight"] = r4(w.spot["eye"])
        # and through the reload: where the elbows are (gun space), 24 looks
        if who == "rider" or True:
            n = 16; T = G.length(s, "reload"); e = {sd: [] for sd in H}; SWING.clear()
            for i in range(n * 3 + 1):
                q = Pose(*clip("rifle-aim-idle" if w.long else "pistol-idle").at(0)); bear(q); m, *_ = armed(q, w, 1, 0, "reload", T * i / (n * 3)); inv = m.inverted()
                if i % 3 == 0: [e[sd].extend(r3(inv @ q.at(sd + "ForeArm"))) for sd in H]
            g["elbows"] = e
    # the same for everyone: when the parts move, what the gun does, the sounds
    tr = lambda t: [[round(a, 4), *r3(v), e] for a, v, e in zip(t.t[1:], t.v[1:], t.e[1:])]
    g["show"] = {"clips": {k: r3(v) for k, v in s.clips.items()}, "cues": sorted(s.cues), "tilt": tr(s.tilt), "press": tr(s.press), "parts": {k: tr(t) for k, t in s.parts.items()}, "home": {k: r4(v) for k, v in s.home.items()}, "up": s.up,
        "vis": {k: [[round(a, 4), int(b)] for a, b in v] for k, v in s.vis.items()}, "bumps": [[round(a, 4), *r4(b)] for a, b in s.bumps], "shots": r3(s.shots), "at": {k: [round(x, 2) for x in v] if hasattr(v, "__len__") and not isinstance(v, str) and len(v) == 3 and not hasattr(v[0], "__len__") else None for k, v in s.at.items()}, "kick": S_.KICK[id], "rate": S_.RULES[id][0], "reload": S_.RULES[id][2]}
    res["guns"][id] = g; print("HANDLED", who, id, len(holds), "holds", getattr(s, "misses", ""), "fits", getattr(s, "scores", ""), flush=True)
json.dump(res, open(OUTPUT, "w"), separators=(",", ":")); print("WROTE", OUTPUT, os.path.getsize(OUTPUT) // 1024, "KB", flush=True)
