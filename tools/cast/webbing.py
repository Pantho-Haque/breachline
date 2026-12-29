# (part of high.py) The delivery bag's straps really hold it: thin webbing from the end of each strap, under the arm, back to the bag.
st, bag = parts["straps"], parts["bag"]; a, b = posed(st), posed(bag); body_ = [under, *hung_]
from mathutils.bvhtree import BVHTree
def trunk(c):  # no arms: the webbing runs under them
    o = whole if c == under else parts[c.name[6:]]; arm_ = {g.index for g in o.vertex_groups if any(x in g.name for x in ("Arm", "Hand"))}
    off = {v.index for v in o.data.vertices if sum(g.weight for g in v.groups if g.group in arm_) > 0.3}
    return BVHTree.FromPolygons([v.co for v in c.data.vertices], [tuple(p.vertices) for p in c.data.polygons if not off & set(p.vertices)])
trees = [trunk(c) for c in body_]
bm = bmesh.new(); bm.from_mesh(st.data); dl = bm.verts.layers.deform.verify(); gi = st.vertex_groups[P + "Spine1"].index if st.vertex_groups.get(P + "Spine1") else st.vertex_groups.new(name=P + "Spine1").index
inv = np.linalg.inv(np.array(st.matrix_world.inverted() @ rig.matrix_world @ rig.pose.bones[P + "Spine1"].matrix @ rig.pose.bones[P + "Spine1"].bone.matrix_local.inverted() @ rig.matrix_world.inverted() @ st.matrix_world))
for sx in (1, -1):
    front = a[(a[:, 0] * sx > 0) & (a[:, 1] < 0)]; low = front[front[:, 2] < front[:, 2].min() + 0.02].mean(0); side = b[b[:, 0] * sx > 0]; end = side[side[:, 1] < side[:, 1].min() + 0.05]; end = end[end[:, 2] < end[:, 2].min() + 0.08].mean(0)
    p0, p3 = Vector(low) + Vector((0, 0, 0.012)), Vector(end) + Vector((0, 0.01, 0.02)); mid = Vector((sx * 0.30, (p0.y + p3.y) / 2, (p0.z + p3.z) / 2 - 0.03)); rows = []
    for i in range(33):
        t = i / 32; p = p0 * (1 - t) ** 2 + mid * 2 * t * (1 - t) + p3 * t * t
        core = Vector((0, p.y * 0.3, p.z)); d = (p - core).normalized(); hits = [h[0] for tr in trees for h in [tr.ray_cast(core + d * 0.6, -d)] if h[0]]
        r_ = max([(h - core).length for h in hits] or [0]) + 0.004
        if t < 0.9: p = core + d * r_
        rows.append(p)
    prev = None
    for i, p in enumerate(rows):
        run = (rows[min(i + 1, 32)] - rows[max(i - 1, 0)]).normalized(); outw = Vector((p.x, p.y * 0.7, 0)).normalized(); across = run.cross(outw).normalized()
        ring = []
        for u, h in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
            q = p + across * u * 0.0095 + outw * h * 0.0022; v = bm.verts.new((inv @ np.array([*q, 1]))[:3]); v[dl][gi] = 1.0; ring.append(v)
        if prev: [bm.faces.new((prev[j], prev[(j + 1) % 4], ring[(j + 1) % 4], ring[j])) for j in range(4)]
        else: bm.faces.new(ring)
        prev = ring
    bm.faces.new(prev[::-1])
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(st.data); bm.free(); st.data.update()
