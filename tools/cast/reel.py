# Every movement, one after another on one timeline (markers name them); run at the end of moves.py. Same frames for everyone.
CHARGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../assets-src/charge/charge.blend"); A_, B_ = weapon(PAIR[0]), weapon(PAIR[1]); KN = weapon("knife")
BODY = [("Hips", 0.13), ("Spine1", 0.13), ("Spine2", 0.14), ("Neck", 0.07), ("Head", 0.11)] + [(s + b, r) for s in ("Left", "Right") for b, r in (("Arm", 0.06), ("ForeArm", 0.05), ("Hand", 0.03), ("Leg", 0.055), ("Foot", 0.045))]
lie = lambda p: min(p.low(), min(p.at(n).z - r for n, r in BODY) - FLOOR)
stand = lambda w: "rifle-aim-idle" if w.long else "pistol-idle"
class Out: pass
mix = lambda a, b, k: (a * (1 - k) + b * k).normalized()  # keeps going the way it started, where slerp would change its mind half way
def body(name, f, floor="sole", w=None, **k):
    c = clip(name, **k); p = Pose(*c.at(f))
    if w: bear(p, 1.0 if floor != "lie" else 0)
    if floor == "sole":
        p.ground()
        if "idle" in name: p.plant()
    elif floor == "air": p.hips.z += c.lift; p.run()  # both feet leave the floor: held to the lowest step of the whole movement
    elif floor == "lie":
        x = lie(p); p.hips.z -= x if x < 0 or f > c.n * 0.6 else 0; p.run()
    return p
def lifted(name, **k):
    c = clip(name, **k)
    if not hasattr(c, "lift"): c.lift = 0.0; c.lift = -min((lambda p: (bear(p), p.low())[1])(Pose(*c.at(f))) for f in np.arange(0, c.n - 1, 0.5))
def frame(p, w=None, g=None, parts=None, off=(), short=0.0, ball=None): r = Out(); r.p, r.w, r.g, r.parts, r.off, r.short, r.ball = p, w, g, parts or {}, off, short, ball; return r
def held(name, w, f, kind="hold", t=0.0, aim=1.0, low=0.0, floor="sole", **k):
    p = body(name, f, floor, w, **k); return frame(p, w, *armed(p, w, aim, low, kind, t))

def seat_hand(p, side, wrist, turn, fingers, pole):
    """An arm to a wrist, the clip's own fingers kept."""
    keep = {n: p.b[n].copy() for n in order if side + "Hand" in n and n != P + side + "Hand"}; s = p.arm(side, wrist, turn, {}, pole, True); p.b.update(keep); p.run(); return s
def work_on(kind, f):
    q, hip, hands_, names = W[kind + "/turn"][f], W[kind + "/hip"][f], W[kind + "/hands"][f], [P + str(n).split(":")[-1] for n in W[kind + "/names"]]; k = (head("Hips").z - FLOOR) / WORK_HIP; turn = dict(zip(names, (Quaternion(x) for x in q)))
    p = Pose({}, Vector((hip[0], hip[1], hip[2] * k + FLOOR)))
    for n in order: p.b[n] = ((p.m[parent[n]] @ rel[n]).to_quaternion() if parent[n] else rq[n]).inverted() @ turn.get(n, Quaternion()) @ rq[n]; m = (p.m[parent[n]] @ rel[n] if parent[n] else rest[n].copy()) @ p.b[n].to_matrix().to_4x4(); m.translation = m.translation if parent[n] else p.hips; p.m[n] = m
    p.b = {n: v.normalized() for n, v in p.b.items()}; p.run(); up = lie(p); p.hips.z -= up; p.run(); p.foot("Left"); worst = 0
    want = {side: Vector(hands_[i + 2]) + (Vector(hands_[i]) - Vector(hands_[i + 2])) * H[side].size + Vector((0, -0.51, FLOOR)) for i, side in enumerate(("Right", "Left"))}
    for _ in range(40):  # leans in just far enough for both arms
        if all((want[s] - p.at(s + "Arm")).length <= sum(ARM[s][:2]) * 0.994 for s in want): break
        p.turn("Spine", Quaternion(X, R(0.4)))
    for i, side in enumerate(("Right", "Left")):
        wr, to = (Vector(hands_[j]) for j in (i, i + 2)); size = H[side].size; at = to + (wr - to) * size + Vector((0, -0.51, FLOOR)); worst = max(worst, seat_hand(p, side, at, turn[P + side + "Hand"], None, p.at(side + "ForeArm") - (p.at(side + "Arm") + p.at(side + "Hand")) / 2))
    r = frame(p, None, short=worst); r.charge = True; return r
WORK_HIP = 0.9828  # the hip height of the body the plant was made on

def throw(f):
    p = body("throw", f, "sole", None, loop=False); r = frame(p); q = p.hand("Right"); h = H["Right"]; mid = lambda m: m @ (h.f * 0.095 * h.size + h.p * 0.040); go = 60  # let go over the head, the arm on its way forward (at 46 it still swings back)
    if f <= go: p.fingers("Right", {n: ((0.05, 0.62, 0.62, 0.35) if n != "Thumb" else (0.55, 0.35, 0.35, 0.25)) for n in RELAX}); r.ball = mid(q); throw.last = r.ball.copy()
    else: t = (f - go) / 30; at = throw.last + Vector((0, -11, 1.8)) * t + Vector((0, 0, -4.9 * t * t)); r.ball = at if at.z > FLOOR + 0.04 else None; p.fingers("Right", OPENED)
    return r
def dying(name, f, w):
    c = clip(name, loop=False); s = 9
    if f <= s: p = body(name, f, "lie", w, loop=False); r = frame(p, w, *armed(p, w, 1 - 0.6 * f / s, 0.2 * f / s, "hold", 0, look=1 - f / s)); dying.g = r.g.copy(); dying.to = {}; dying.b = {n: p.b[n].copy() for n in order if 'Arm' in n or 'Hand' in n or 'Shoulder' in n}; return r
    p = body(name, f, "lie", None, loop=False); t = (f - s) / 30; x = min(1, t / 0.42); q0 = dying.g.to_quaternion(); flat = Quaternion(Z, R(35)) @ FRONT @ Quaternion(Y, R(88)); z0 = dying.g.translation.z; down = FLOOR + 0.022; hop = 0.05 * math.sin(math.pi * min(1, max(0, (t - 0.42) / 0.22)))
    g = q0.slerp(flat, smooth(min(1, t / 0.46))).to_matrix().to_4x4(); a = dying.g.translation; g.translation = Vector((a.x - 0.22 * x, a.y - 0.10 * x, z0 + (down - z0) * x * x + (hop if x >= 1 else 0))); parts, off = G.parts(w.rec, G.when(w.rec, "hold", 0)); k = ramp(f, s, s + 8)
    for side in H: p.fingers(side, mixf(OPENED, RELAX, k))
    for n, q in dying.b.items(): u = ramp(f, s, s + (14 if "Hand" not in n else 8)); to = p.b[n] if dying.to.get(n, q).dot(p.b[n]) >= 0 else -p.b[n]; dying.to[n] = to.copy(); p.b[n] = mix(q, to, u)
    p.run()
    return frame(p, w, g, parts, off)

def gun_moves(w):
    n = stand(w); one, many = G.length(w.rec, "fire"), G.length(w.rec, "auto"); a = int(round(one * 30)); b = int(round(many * 30)); r = int(round(G.length(w.rec, "reload") * 30))
    nm = S_NAME[w.id]; return [(f"{nm}: hold", 45, lambda f: held(n, w, f)), (f"{nm}: fire", 110, lambda f: held(n, w, f, *(("fire", f / 30) if f < a else ("auto", (f - a) / 30) if f < a + b else ("hold", 0)))), (f"{nm}: reload", 150, lambda f: held(n, w, f, *(("reload", f / 30) if f < r else ("hold", 0))))]
S_NAME = {k: k.capitalize() for k in (*PAIR, "knife")}; [lifted(x) for x in ("run-forward",)]; lifted("jump-back", loop=False)
crouch = lambda f, kind="hold", t=0.0: held("crouch-idle", A_, f, kind, t)
fire_ = lambda f: ("fire", f / 30) if f < 45 else ("hold", 0)
PLAN = [*gun_moves(A_), *gun_moves(B_), ("walk forward", 60, lambda f: held("walk-forward", A_, f)), ("walk back", 84, lambda f: held("walk-back", A_, f)), ("step left", 62, lambda f: held("strafe-left", A_, f)), ("step right", 92, lambda f: held("strafe-right", A_, f)),
    ("run", 75, lambda f: held("run-forward", A_, f, aim=0.0, low=1.0, floor="air")), ("crouch", 60, crouch), ("crouch walk", 59, lambda f: held("crouch-walk", A_, f)), ("crouch fire", 60, lambda f: crouch(f, *fire_(f))),
    ("jump", 50, lambda f: held("jump-back", A_, f, floor="air", loop=False)), ("hit", 19, lambda f: held("hit", A_, f, loop=False)),
    ("knife", 65, lambda f: (lambda p: frame(p, KN, *armed(p, KN)))(body("knife", f, loop=False))), ("throw", 84, throw), ("plant", 127, lambda f: work_on("plant", f)), ("defuse", 202, lambda f: work_on("defuse", f)), ("death, back", 90, lambda f: dying("death-back", f, A_)), ("death, front", 104, lambda f: dying("death-front", f, A_))]
if os.environ.get("ONLY"): PLAN = [x for x in PLAN if any(k in x[0] for k in os.environ["ONLY"].split(","))]

# ---------- worked out frame by frame ----------
F, marks, note = [], [], []; at = 1
for name, n, fn in PLAN:
    a = time.time(); SWING.clear(); got_ = [fn(f) for f in range(n)]
    if F and name not in ("plant", "defuse", "death, back", "death, front"):  # eases in from where the last one ended
        last = F[-1]; near_ = {n: q.copy() for n, q in last.p.b.items()}
        for i in range(min(9, n - 1)):
            k = smooth((i + 1) / 10); p = got_[i].p; near_ = {n: q if q.dot(near_[n]) >= 0 else -q for n, q in p.b.items()}; p.b = {n: mix(last.p.b[n], q, k) for n, q in near_.items()}; p.hips = last.p.hips.lerp(p.hips, k); p.run(); z0 = p.hips.z; up_ = lie(p) if name[:5] in ("death", "plant") else p.low(); p.hips.z -= up_ if up_ < 0 or name not in ("run", "jump", "throw") and name[:5] != "death" else 0; p.run(); dz = Vector((0, 0, p.hips.z - z0))
            if last.w is got_[i].w and last.g and got_[i].g: q = last.g.to_quaternion().slerp(got_[i].g.to_quaternion(), k); t_ = last.g.translation.lerp(got_[i].g.translation, k); got_[i].g = Matrix.Translation(t_ + dz) @ q.to_matrix().to_4x4()
    marks.append((name, at, n)); at += n; F += got_; note.append((name, round(max(x.short for x in got_) * 100, 1), max(range(n), key=lambda i: got_[i].short), round((time.time() - a) / n * 1000)))
print(who, "arm short (cm), at frame, ms a frame:", note, flush=True)
"""Measured on every frame: how far the lowest sole, knee or body part is from the floor, and the biggest turn of a joint in one frame."""
for name, a, n in marks:
    fr = F[a - 1:a - 1 + n]; z = [(lie(x.p) if name.startswith(("death", "plant", "defuse")) else x.p.low()) * 100 for x in fr]; j = max(((math.degrees(2 * math.acos(min(1.0, abs(fr[i].p.b[b].normalized().dot(fr[i - 1].p.b[b].normalized()))))), b[10:], i) for i in range(1, n) for b in order), default=(0, '', 0))
    print("CHECK", who, name, "| floor", round(min(z), 1), "to", round(max(z), 1), "cm | fastest joint", round(j[0]), "deg", j[1], "frame", j[2], "| turns over 45", [(i, b[10:], round(d)) for i in range(1, n) for b in order if "Hand" not in b[14:] for d in [math.degrees(2 * math.acos(min(1.0, abs(fr[i].p.b[b].normalized().dot(fr[i - 1].p.b[b].normalized())))))] if d > 45][:6], "| wrists over 60 at", [i for i in range(n) if max(map(abs, fr[i].p.bend("Right") + fr[i].p.bend("Left"))) > 60][:12], "| most bent", *(f"{sd[0]} {min(x)}..{max(x)}" for sd in ("Right", "Left") for x in zip(*(q.p.bend(sd) for q in fr[::3]))), flush=True)

# ---------- keys ----------
root_ = rig; rows = {}; N = len(F); prev = {}
for n in order:
    v = np.zeros((N, 4)); last = None
    for i, x in enumerate(F):
        q = x.p.b[n].normalized(); q = -q if last is not None and last.dot(q) < 0 else q; last = q; v[i] = q
    for c in range(4): rows[(f'pose.bones["{n}"].rotation_quaternion', c)] = (v[:, c], 1, False)
    rig.pose.bones[n].rotation_mode = "QUATERNION"
hq = rest[P + "Hips"].to_quaternion().inverted(); v = np.array([hq @ (x.p.hips - rest[P + "Hips"].translation) for x in F])
for c in range(3): rows[(f'pose.bones["{P}Hips"].location', c)] = (v[:, c], 1, False)
curves(rig, who + "_moves", rows)
def track(o, name, ms):  # a thing that is only there some of the time
    q = np.zeros((N, 4)); l = np.zeros((N, 3)); last = (Matrix(), Quaternion())
    for i, m in enumerate(ms):
        if m is not None: r = m.to_quaternion(); r = -r if last[1].dot(r) < 0 else r; last = (m, r)
        l[i], q[i] = last[0].translation, last[1]
    o.rotation_mode = "QUATERNION"; rows = {("location", c): (l[:, c], 1, False) for c in range(3)}; rows.update({("rotation_quaternion", c): (q[:, c], 1, False) for c in range(4)}); curves(o, name, rows)
def seen(o, shown): curves(o, o.name + "_seen", {(p, 0): (1.0 - np.asarray(shown, float), 1, True) for p in ("hide_viewport", "hide_render")})
own = bpy.data.collections[who]
for w in W_.values():
    s_ = w.rec; w.root.parent = rig; w.root.matrix_parent_inverse = Matrix(); track(w.root, f"{who}_{w.id}", [x.g if x.w is w else None for x in F])
    for k in s_.home.keys() - {"root"}: track(s_.g.parts[k], f"{who}_{w.id}_{k}", [x.parts.get(k) if x.w is w else None for x in F])
    for k, o in s_.mesh.items(): seen(o, [x.w is w and k not in x.off for x in F])
    c = s_.g.col; sc.collection.children.unlink(c); own.children.link(c); c.name = f"{who}_{w.id}"
me = bpy.data.meshes.new(who + "_ball"); import bmesh
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.034); [setattr(f, "smooth", True) for f in bm.faces]; bm.to_mesh(me); bm.free(); ball = bpy.data.objects.new(who + "_ball", me); own.objects.link(ball); ball.parent = rig
mt = bpy.data.materials.new("throwing_ball"); mt.use_nodes = True; b_ = mt.node_tree.nodes["Principled BSDF"]; b_.inputs["Base Color"].default_value = (0.02, 0.16, 0.13, 1); b_.inputs["Roughness"].default_value = 0.35; me.materials.append(mt); track(ball, who + "_ball", [Matrix.Translation(x.ball) if x.ball else None for x in F]); ball.rotation_mode = "XYZ"
seen_ball = [x.ball is not None for x in F]; bpy.context.view_layer.update()
a = ball.animation_data.action; bag = anim_utils.action_get_channelbag_for_slot(a, ball.animation_data.action_slot)
for p_ in ("hide_viewport", "hide_render"):
    fc = bag.fcurves.new(p_); [fc.keyframe_points.insert(i + 1, 0.0 if on else 1.0).__setattr__("interpolation", "CONSTANT") for i, on in enumerate(seen_ball) if i == 0 or on != seen_ball[i - 1]]
start = next((a for n, a, _ in marks if n == "plant"), None)
if start:
    with bpy.data.libraries.load(CHARGE) as (src, lib): lib.collections = ["Charge"]
    c = lib.collections[0]; own.children.link(c); c.name = who + "_charge"; done = set()
    for o in c.all_objects:
        if o.parent is None: o.parent = rig; o.matrix_parent_inverse = Matrix.Translation((0, -0.51, FLOOR))
        ad = o.animation_data
        if ad and ad.action and ad.action.name not in done:
            done.add(ad.action.name)
            for fc in anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot).fcurves:
                k = fc.keyframe_points; co = np.zeros(len(k) * 2, np.float32); k.foreach_get("co", co); co = co.reshape(-1, 2); keep = int((co[:, 0] <= 329).sum())
                while len(k) > keep: k.remove(k[-1], fast=True)
                co = co[:keep]; hd = [np.zeros(keep * 2, np.float32) for _ in (0, 1)]; k.foreach_get("handle_left", hd[0]); k.foreach_get("handle_right", hd[1]); co[:, 0] += start - 1; hd[0][::2] += start - 1; hd[1][::2] += start - 1; k.foreach_set("co", co.ravel()); k.foreach_set("handle_left", hd[0]); k.foreach_set("handle_right", hd[1]); fc.update()
        if o.type in ("MESH", "LIGHT"):
            if not (o.animation_data and o.animation_data.action): seen(o, [start <= i + 1 < start + 329 for i in range(N)])
            else:
                bag = anim_utils.action_get_channelbag_for_slot(o.animation_data.action, o.animation_data.action_slot)
                for p_ in ("hide_viewport", "hide_render"):
                    if any(fc.data_path == p_ for fc in bag.fcurves): continue
                    fc = bag.fcurves.new(p_); [fc.keyframe_points.insert(f_, x_).__setattr__("interpolation", "CONSTANT") for f_, x_ in ((1, 1.0), (start, 0.0), (start + 329, 1.0))]
sc.frame_start, sc.frame_end = 1, N; [sc.timeline_markers.new(n, frame=a) for n, a, _ in marks]; sc.frame_set(1); bpy.ops.file.pack_all(); bpy.ops.wm.save_as_mainfile(filepath=out, compress=True); print(who, "SAVED", N, "frames", round(time.time() - t0), "s", flush=True)
