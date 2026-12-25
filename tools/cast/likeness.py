# Bend a body's head to the pictures of an invented person (tools/cast/faces.json), then lay those pictures on its skin.
# Loaded by kit.py: bend() goes after make_body(), wear() after head().
import json
import numpy as np
FACES = "/Users/guess/Desktop/mine/breachline/assets-src/faces/"
def tps(src, dst):
    """Smooth 2D map taking each src point to its dst point."""
    s, d = np.array(src, float), np.array(dst, float); n = len(s)
    def k(a): r = ((a[:, None] - s[None]) ** 2).sum(-1); return np.where(r > 0, r * np.log(np.maximum(r, 1e-18)), 0)
    p = np.c_[np.ones(n), s]; m = np.block([[k(s) + np.eye(n) * 1e-7, p], [p.T, np.zeros((3, 3))]]); w = np.linalg.solve(m, np.r_[d, np.zeros((3, d.shape[1]))])
    return lambda q: np.c_[k(np.array(q, float)), np.ones(len(q)), np.array(q, float)] @ w
DEEP = (0, 1, 5, 7, 8, 9, 15, 20)  # side points on the middle line: nose tip, bridge, under the nose, lips, chin, under the chin, forehead, brow
def bend(who):
    """anchors.json: where each point sits on the shared head mesh. faces.json: the same points, same order, in the person's pictures (pixels; null = not visible)."""
    global look
    here = os.path.dirname(KIT); f = json.load(open(os.path.join(here, "faces.json"))).get(who); look = None
    if not f: print(who, "has no pictures yet: plain face"); return
    A = json.load(open(os.path.join(here, "anchors.json"))); mid = lambda g: sum(points(g), Vector()) / len(points(g))
    a, b = mid("helper-l-eye"), mid("helper-r-eye"); o = np.array([0, (a.y + b.y) / 2, (a.z + b.z) / 2]); co = np.array([v.co for v in body.data.vertices]); at = lambda q: np.array([np.array(w) @ co[v] for v, w in q]) - o
    P = f["front"]; m = at(A["front"]); mx, mz = (P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2; wide = lambda i, j: (m[j, 0] - m[i, 0]) / (P[j][0] - P[i][0])
    k = f.get("mm", 1000 * (-m[19, 2] / (P[19][1] - mz) + wide(24, 25)) / 2) / 1000; look = dict(f, who=who, o=o, k=k, mid=(mx, mz))  # metres per pixel: the head keeps the size of its body
    near = np.clip((co[:, 2] - (o[2] - 0.165)) / 0.05, 0, 1) * (abs(co[:, 0]) < 0.14); near = near * near * (3 - 2 * near)
    use = [i for i, p in enumerate(P) if p]; q = co[:, [0, 2]] - o[[0, 2]]; co[:, [0, 2]] += (tps(m[use][:, [0, 2]], [((P[i][0] - mx) * k, (mz - P[i][1]) * k) for i in use])(q) - q) * near[:, None]
    if not f.get("side"):  # no side picture yet: the profile stays as it was
        look["side_uv"] = None; print(who, "front only, mm per pixel", round(k * 1000, 3)); body.data.vertices.foreach_set("co", co.ravel()); body.data.update(); return
    S = f["side"]; m = at(A["side"]); ks = (m[3, 2] - m[9, 2]) / (S[9][1] - S[3][1]); deep = [i for i in DEEP if S[i]]; d = np.array([S[i][0] * ks - m[i, 1] for i in deep]); d = np.clip((d - np.median(d)) * 0.8, -0.007, 0.007)
    order = np.argsort(m[deep, 2]); q = co - o; front = np.clip((0.045 - q[:, 1]) / 0.05, 0, 1) * np.clip(1 - (abs(q[:, 0]) / 0.055) ** 2, 0, 1); co[:, 1] += np.interp(q[:, 2], m[deep, 2][order], d[order]) * front * near  # the profile
    m = at(A["side"]); use = [i for i, p in enumerate(S) if p]; look["side_uv"] = tps(m[use][:, 1:], [S[i] for i in use]); print(who, "mm per pixel", round(k * 1000, 3), "side", round(ks * 1000, 3), "profile mm", dict(zip(deep, (d * 1000).round(1).tolist())))
    body.data.vertices.foreach_set("co", co.ravel()); body.data.update()
def wear():
    """The brows are in the picture. Front picture where the skin faces forward, side pictures round the corner, painted skin everywhere else."""
    if not look: return
    bpy.data.objects.remove(bpy.data.objects[NAME + "_brows"]); me = sk.data; k, o = look["k"], look["o"]; m = me.materials[0]; nt = m.node_tree; N, L = nt.nodes, nt.links; b = N["Principled BSDF"]
    co = np.array([v.co for v in me.vertices]) - o; no = np.array([v.normal for v in me.vertices]); s01 = lambda x, a, c: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (c - a), 0, 1))
    li = np.array([l.vertex_index for l in me.loops]); (W, H), (fx, fz) = look.get("size", (864, 1152)), look["mid"]; side = look["side_uv"]
    def uv(name, u, v): lay = me.uv_layers.new(name=name); lay.data.foreach_set("uv", np.c_[u / W, 1 - v / H][li].astype("f").ravel())
    uv("front", fx + co[:, 0] / k, fz - co[:, 2] / k); low = s01(co[:, 2], -0.135, -0.105)
    wf = np.maximum(s01(-no[:, 1], 0.25, 0.70), 1 - s01(abs(co[:, 0]), 0.022, 0.045)) * s01(-co[:, 1], -0.060, -0.040); wf = wf if side else s01(-no[:, 1], 0.10, 0.42) * s01(-co[:, 1], -0.060, -0.030); keep = low * (abs(co[:, 0]) < 0.11)
    if side: q = side(co[:, [1, 2]]); uv("side", q[:, 0], q[:, 1])
    att = me.color_attributes.new("photo", "FLOAT_COLOR", "POINT"); att.data.foreach_set("color", np.c_[wf, keep * (s01(-co[:, 1], -0.150, -0.120) if side else wf), co[:, 0] > 0, np.ones(len(co))].astype("f").ravel())
    old = b.inputs["Base Color"].links[0].from_socket; at = N.new("ShaderNodeAttribute"); at.attribute_name = "photo"; sp = N.new("ShaderNodeSeparateColor"); L.new(at.outputs["Color"], sp.inputs[0])
    def pic(f, layer): t = N.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(FACES + look["who"] + "/" + f, check_existing=True); t.image.reload(); t.extension = "EXTEND"; u = N.new("ShaderNodeUVMap"); u.uv_map = layer; L.new(u.outputs[0], t.inputs[0]); return t.outputs[0]
    def mix(f, a, c, kind="MIX"):
        n = N.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = kind
        for i, v in ((0, f), (6, a), (7, c)):
            if hasattr(v, "links"): L.new(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[2]
    c = pic("front.png", "front")
    if side: c = mix(sp.outputs[0], mix(1.0, pic("side.png", "side"), (*look.get("side_tint", (1, 1, 1)), 1), "MULTIPLY"), c)
    c = mix(1.0, c, (*look.get("tint", (1, 1, 1)), 1), "MULTIPLY"); L.new(mix(sp.outputs[1], old, c), b.inputs["Base Color"])
def hairline(o, side=0.034, top=0.084):
    """Let ready-made hair fade out in front of the picture's own hairline: `side` metres behind the eyes, `top` metres above them."""
    if not look: return
    m = o.data.materials[0]; nt = m.node_tree; b = nt.nodes["Principled BSDF"]; co = np.array([v.co for v in o.data.vertices]) - look["o"]; f = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
    w = np.maximum(f((co[:, 1] - side) / 0.02), f((co[:, 2] - top) / 0.016)); a = o.data.color_attributes.new("hairline", "FLOAT_COLOR", "POINT"); a.data.foreach_set("color", np.c_[w, w, w, np.ones(len(w))].astype("f").ravel())
    n = nt.nodes.new("ShaderNodeAttribute"); n.attribute_name = "hairline"; x = nt.nodes.new("ShaderNodeMath"); x.operation = "MULTIPLY"
    nt.links.new(b.inputs["Alpha"].links[0].from_socket, x.inputs[0]); nt.links.new(n.outputs["Fac"], x.inputs[1]); nt.links.new(x.outputs[0], b.inputs["Alpha"])
