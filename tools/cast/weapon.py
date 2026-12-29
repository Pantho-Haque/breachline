# The guns of tools/guns in the hands of one of the cast. That tool writes each gun's whole handling (holds, magazine, bolt, shells) for a
# pair of hands; here the same handling is worked out again on this character's own hands, and played on the whole body by moves.py.
import bpy, hashlib, json, os, sys
import numpy as np
from types import SimpleNamespace
from mathutils import Euler, Matrix, Quaternion, Vector
sys.modules.pop("hands", None); sys.path.insert(0, os.environ.get("GUN_TOOLS") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "../guns"))
import show as S
TURN = Quaternion((0, 0, 1), np.pi)  # that tool's hands face +y, the cast faces -y
MOVE = {"auto": "burst rapid auto fire-2".split()}

def take(id, hand, skin, fore=None, belt=(-0.22, 0.10, 0.02)):
    """Builds gun `id` and writes its handling for hands whose rest joints are hand(name) (character space) and whose
    skin is {bone: points}. fore: how far (mm) the front hand comes back."""
    def rig_in(sc):  # in place of that tool's own arms
        s = SELF[0]
        if "spent" in s.g.parts:
            p = s.g.parts.pop("spent"); [bpy.data.objects.remove(o) for o in [*p.children, p]]
        if fore and "fore" in s.at: s.at["fore"] = (s.at["fore"][0], s.at["fore"][1] - fore(s), s.at["fore"][2])
        S.hands.head = lambda n: TURN @ hand(n); S.hands.HANDS.update({k: S.hands.Hand(k) for k in ("Right", "Left")}); s.size = {}
        for k, h in S.hands.HANDS.items():
            s.size[k] = z = (h.chain["Middle"][0] - h.wrist).length / 0.0955; h.rad = {n: r * z for n, r in h.rad.items()}
            h.skin = {b[len(k) + 4:] or "Hand": [TURN @ (v - hand(b)) for v in vs[::max(1, len(vs) // (70 if b.endswith("Hand") else 26))]] for b, vs in skin.items() if b.startswith(k)}
            for c in h.chain.values(): c[3] = c[2] + (c[3] - c[2]) * z
    SELF, name = [], bpy.context.scene.name; S.hands.load = rig_in; S.stage.effects = lambda *a: SimpleNamespace(eject=[]); S.stage.build = lambda sc: (None, None)  # no range, flash or camera
    init = S.Show._init = getattr(S.Show, "_init", S.Show.__init__)
    def start(s, id): SELF.append(s); init(s, id); bpy.context.scene.name = name
    lay = Lay = S.Show.lay if not hasattr(S.Show, "_lay") else S.Show._lay; S.Show._lay = lay
    S.Show.__init__ = start; S.Show.bake = S.finish = lambda s: None
    keep = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/cast/hung"); src = "".join(open(m.__file__).read() for m in (S, S.hands, S.models, S.kit)); count = [0]
    def lay2(s, side, *a, palm=(0.082, 0.0, 0.019), **k):  # a hold is worked out once: the same gun, hand and wish give the same hold
        palm = tuple(x * s.size[side] for x in palm); count[0] += 1; h = S.hands.HANDS[side]; path = os.path.join(keep, "hold_" + hashlib.sha1(repr((src, id, count[0], side, a, palm, k, h.chain, [v[:3] for v in h.skin.values()])).encode()).hexdigest()[:20] + ".json")
        if os.path.exists(path): d = json.load(open(path)); o = S.Hold(a[0], Vector(d["w"]), Quaternion(d["q"]), {n: tuple(x) for n, x in d["b"].items()}); o.score = d["score"]; return o
        o = Lay(s, side, *a, palm=palm, **k); json.dump({"w": o.w[:], "q": o.q[:], "b": o.fingers, "score": getattr(o, "score", 0)}, open(path, "w")); return o
    S.Show.lay = lay2
    S.Show.free = lambda s, side, at, f, p, bends=S.RELAX: S.Hold("body", Vector(belt), S.hands.HANDS[side].turn((0.15, 0.55, -0.8), (0.9, 0.1, 0.3)), bends)  # a free hand waits at the belt
    frames = bpy.context.scene.frame_start, bpy.context.scene.frame_end; S.play(id); bpy.context.scene.frame_start, bpy.context.scene.frame_end = frames
    s = SELF[0]
    if s.trig and s.misses["trigger"] > 1.5:  # shorter fingers: the whole hand sits further forward on the stock, until the finger is on the trigger
        h = S.hands.HANDS["Right"]; ty, tz, r = s.g.pivot["trigger"].y, s.g.pivot["trigger"].z, h.rad["Index"] * 1000; w0 = s.R.w.copy(); best = None
        for mm_ in range(0, 25, 2):
            w = w0 + Vector((0, mm_ * 0.001, 0)); on, d = S.hands.reach(h, S.mm((3, ty + 5 + r, tz - 14)), s.R.q, w); c = d * 1000 + mm_ * 0.05
            if best is None or c < best[0]: best = (c, mm_, w, on, d)
            if d < 0.001: break
        _, mm_, w, on, d = best; pull, d1 = S.hands.reach(h, S.mm((2, ty - 1 + r, tz - 14)), s.R.q, w, start=on); along, _ = S.hands.reach(h, S.mm((13, ty + 8, tz - 13)), s.R.q, w, start=(0, 0.1, 0.2, 0.1))
        s.R.w, s.Rsafe.w = w.copy(), w.copy(); s.R.fingers["Index"], s.Rsafe.fingers["Index"] = on, along; s.trig = (s.R, on, pull); s.misses = {"trigger": round(d * 1000, 1), "pulled": round(d1 * 1000, 1), "hand forward": mm_}
    for k in ("Ls", "Lq"):  # a shell is held by thumb and forefinger, the others curled: one long finger standing up reads as an insult
        h = getattr(s, k, None)
        if h: h.fingers["Middle"] = tuple(max(a, b) if i else (a + b) / 2 for i, (a, b) in enumerate(zip(h.fingers["Index"], h.fingers["Ring"])))
    g = s.g; s.home = {k: Vector(o["home"]) for k, o in g.parts.items()}; s.up = {k: next((p for p, q in g.parts.items() if q is o.parent), None) for k, o in g.parts.items()}; whole(s); return s

def whole(s):
    """Each moving part as one mesh, its rounded edges made real."""
    dg = bpy.context.evaluated_depsgraph_get(); by = {}
    for o in list(s.g.col.objects):
        if o.type == "MESH": by.setdefault(o.parent, []).append(o)
    s.mesh = {}
    for p, obs in by.items():
        new = []
        for o in obs:
            o.hide_viewport = o.hide_render = False
        bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
        for o in obs:
            m = bpy.data.objects.new("part", bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg)); m.matrix_world = o.matrix_local; s.g.col.objects.link(m); new.append(m)
        for o in obs: bpy.data.objects.remove(o)
        with bpy.context.temp_override(active_object=new[0], object=new[0], selected_objects=new, selected_editable_objects=new): bpy.ops.object.join()
        o = new[0]; o.data.transform(o.matrix_basis); o.matrix_basis = Matrix(); o.parent = p; o.name = p.name + ".mesh"; s.mesh[next(k for k, q in s.g.parts.items() if q is p)] = o

def when(s, kind, t):
    """Time t of a movement, on the recording."""
    if kind == "hold": return s.clips["idle"][0] + 0.45
    k = next((x for x in MOVE.get(kind, [kind]) if x in s.clips), "idle"); a, b = s.clips[k]; return min(a + t, b - 0.01)
def length(s, kind): k = next((x for x in MOVE.get(kind, [kind]) if x in s.clips), "idle"); return s.clips[k][1] - s.clips[k][0]

def parts(s, T):
    """Every moving part's place in its parent, and what is out of sight."""
    out, off = {}, set()
    for k in s.g.parts:
        if k == "root": continue
        v = s.parts[k].at(T).copy() if k in s.parts else np.zeros(6)
        for fn in s.extra: v = v + fn(k, T)
        out[k] = Matrix.Translation(s.home[k] + S.mm(v[:3])) @ Euler([S.R(x) for x in v[3:]], "XYZ").to_matrix().to_4x4()
        if k in s.vis:
            on = [b for a, b in s.vis[k] if a <= T + 1e-6]
            if not (on[-1] if on else s.vis[k][0][1] if s.vis[k][0][0] <= 0 else True): off.add(k)
    return out, off

def world(s, g, local, body):
    w = {"root": g, "body": body}
    def at(k):
        if k not in w: w[k] = at(s.up[k]) @ local[k]
        return w[k]
    for k in local: at(k)
    return w

def hand(s, side, T, w):
    """Wrist, turn (from the cast's own rest) and finger bends."""
    def then(k, t): local = parts(s, t)[0]; return w["root"].inverted() @ fetch(s, t, world(s, w["root"], local, w["body"]), local)[k]
    s.rel = then if "body" in w else type(s).rel.__get__(s)  # on its way the hand aims at where the magazine or shell will be on this body: at the belt
    p, q, f = s.hand_at(side, T, w); del s.rel
    if side == "Right" and s.trig:
        k = float(s.press.at(T)[0]); hold = next(x for x in reversed(s.plan["Right"]) if x[0] <= T + 1e-6 or x is s.plan["Right"][0])
        if hold[2] is s.trig[0] and T <= hold[1]: f = {**f, "Index": tuple(u + (v - u) * k for u, v in zip(s.trig[1], s.trig[2]))}
    return p, q @ TURN, f

FETCH = {"mag": ("Lm", 60), "shell": ("Ls", 120), "loader": ("Ll", 90)}  # a load, the hold on it, and how far aside (mm) it is when it is fetched
def fetch(s, T, w, local):
    """In first person a new magazine or shell comes from below the picture; on a whole body it comes from the belt. Returns the parts as the hands see them."""
    k = next((k for k in FETCH if k in local), None); a0 = s.clips.get("reload", (1e9, 0))[0]
    if not k or T < a0 or k == "loader" and T > a0 + 0.62 * s.reload_t: return w
    h = getattr(s, FETCH[k][0]); home = s.home[k].x + (S.mm(s.at["shell_seat"]).x if k == "shell" else 0); x = (home - local[k].translation.x) * 1000 / FETCH[k][1]
    falls = s.id == "pip" and a0 + 0.05 * s.reload_t < T < a0 + 0.368 * s.reload_t; m = 1.0 if falls else S.smooth(max(0.0, min(1.0, (x - 0.12) / 0.80)))  # the pistol's empty one drops by itself while the hand is on its way to the belt
    if m <= 0: return w
    a = w[k]; grip = Matrix.Translation(h.w) @ h.q.to_matrix().to_4x4(); q = (w["body"].to_quaternion() @ S.hands.HANDS["Left"].turn((0.30, 0.45, -0.85), (0.85, -0.45, 0.05))); now = a.to_quaternion() @ h.q; q = now.slerp(q if now.dot(q) >= 0 else -q, 0.55)
    if k == "loader": f = S.hands.HANDS["Left"].f; q = (now @ f).rotation_difference(w["body"].to_quaternion() @ Vector((0.30, 0.45, -0.85))) @ now  # half a turn away: only the fingers are pointed down, or it would flip over
    belt = Matrix.Translation(w["body"] @ Vector((-0.23, 0.15, 0.11))) @ q.to_matrix().to_4x4() @ grip.inverted(); new = Matrix.Translation(a.translation.lerp(belt.translation, m)) @ a.to_quaternion().slerp(belt.to_quaternion(), m).to_matrix().to_4x4(); see = dict(w); see[k] = new
    for c, p in s.up.items():
        if p == k: see[c] = new @ local[c]
    if not falls: local[k] = w[s.up[k]].inverted() @ new
    return see
