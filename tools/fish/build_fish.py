"""
Sculpted aquarium fish, built headless in Blender:

    blender -b -P tools/fish/build_fish.py -- species.json out_dir [species ...]

Starts from each species' body profile and fin outlines (dumped from
src/worlds/aquarium/fish/species.js by dump.mjs, so eyes, colours and
behaviour still line up), then sculpts the anatomy a loft can't express:

  body  lens-shaped cross-section (laterally compressed), a real mouth with a
        cleft and lips, a raised gill cover with a sharp trailing edge (follows
        the painted gill arc), eye sockets with an orbital rim, a lateral line
        groove, a closed tail end
  fins  pleated membranes with one ridge per fin ray, scalloped edges between
        rays, deep notches in spiny sections, ragged tips on the betta

Then Blender smooths, decimates, bakes ambient occlusion into vertex colours
(Cycles) and exports GLB. Coordinates match the runtime: body-length units,
x +0.5 = nose, -0.5 = tail end of body, y up, z out of the right flank.

Attributes in the GLB (what FishModel.js expects):
  TEXCOORD_0  same layout the canvas painters use (u nose->tail, v round the body)
  TEXCOORD_1  aFin: x = flex 0..1 (base->edge), y = kind (0 median, +-1 paired, 2 tail)
  COLOR_0     baked ambient occlusion
"""
import bpy, bmesh, json, math, os, sys
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
SPECIES = json.load(open(argv[0]))
OUT = argv[1]
ONLY = argv[2:] or list(SPECIES)

# ------------------------------------------------------------------ sculpt settings
SCULPT = {
    'clown': dict(lens=1.35, mouth=dict(y=-0.014, gape=0.07, depth=0.016, lip=0.011, w=0.011),
                  op=0.011, socket=0.007, lateral=0.002, body_tris=6000,
                  fin=dict(spacing=0.032, amp=0.0065, scallop=0.03, spiny={0: (0.0, 0.47, 0.2), 1: (0.0, 0.22, 0.15)})),
    'betta': dict(lens=1.3, mouth=dict(y=0.024, gape=0.055, depth=0.013, lip=0.009, w=0.009),
                  op=0.009, socket=0.006, lateral=0.0015, body_tris=5000,
                  fin=dict(spacing=0.02, amp=0.0075, scallop=0.035, wave=0.09, max_rays=30)),
    'angel': dict(lens=1.6, mouth=dict(y=0.004, gape=0.045, depth=0.011, lip=0.007, w=0.008),
                  op=0.008, socket=0.006, lateral=0.0015, body_tris=5000,
                  fin=dict(spacing=0.028, amp=0.005, scallop=0.025, max_rays=26, spiny={0: (0.0, 0.16, 0.15), 1: (0.0, 0.14, 0.15)})),
    'puffer': dict(lens=1.06, mouth=dict(y=-0.03, gape=0.05, depth=0.018, lip=0.014, w=0.012),
                   op=0.0, socket=0.005, clear=0.014, lateral=0.0, body_tris=5500, bumps=0.003,
                   fin=dict(spacing=0.028, amp=0.005, scallop=0.03)),
    'neon': dict(lens=1.25, mouth=dict(y=0.0, gape=0.06, depth=0.013, lip=0.008, w=0.01),
                 op=0.009, socket=0.006, lateral=0.0, body_tris=1300,
                 fin=dict(spacing=0.05, amp=0.006, scallop=0.025, max_rays=12)),
}


# ------------------------------------------------------------------ helpers (ported from FishModel.js)
def catmull(points, t, k):
    if t <= points[0][0]: return points[0][k]
    n = len(points)
    if t >= points[-1][0]: return points[-1][k]
    i = 0
    while i < n - 2 and t > points[i + 1][0]: i += 1
    p0, p1, p2, p3 = points[max(0, i - 1)], points[i], points[i + 1], points[min(n - 1, i + 2)]
    u = (t - p1[0]) / (p2[0] - p1[0])
    a, b = p1[k], p2[k]
    m1 = (p2[k] - p0[k]) / ((p2[0] - p0[0]) or 1) * (p2[0] - p1[0])
    m2 = (p3[k] - p1[k]) / ((p3[0] - p1[0]) or 1) * (p2[0] - p1[0])
    u2, u3 = u * u, u * u * u
    return (2*u3 - 3*u2 + 1)*a + (u3 - 2*u2 + u)*m1 + (-2*u3 + 3*u2)*b + (u3 - u2)*m2


def body_at(sp, t):
    p = sp['profile']
    return catmull(p, t, 1), catmull(p, t, 2), (catmull(p, t, 3) if len(p[0]) > 3 else 0.0)


def smooth_pts(pts, iters):
    p = [list(x) for x in pts]
    for _ in range(iters):
        q = [p[0]]
        for a, b in zip(p[:-1], p[1:]):
            q.append([a[0]*0.75 + b[0]*0.25, a[1]*0.75 + b[1]*0.25])
            q.append([a[0]*0.25 + b[0]*0.75, a[1]*0.25 + b[1]*0.75])
        q.append(p[-1])
        p = q
    return p


def resample(pts, u):
    n = len(pts) - 1
    f = u * n
    i = min(n - 1, int(math.floor(f)))
    k = f - i
    return [pts[i][0] + (pts[i+1][0] - pts[i][0]) * k, pts[i][1] + (pts[i+1][1] - pts[i][1]) * k]


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(x, w):
    return np.exp(-(x / w) ** 2)


# ------------------------------------------------------------------ body
def build_body(sp, cfg):
    NT, NR = 120, 72
    ts = (np.arange(NT + 1) / NT) ** 1.15
    th = np.arange(NR) / NR * 2 * math.pi
    T, TH = np.meshgrid(ts, th, indexing='ij')           # (NT+1, NR)
    prof = np.array([body_at(sp, t) for t in ts])          # hh, hw, y
    HH, HW, Y0 = prof[:, 0:1], prof[:, 1:2], prof[:, 2:3]
    C, S = np.cos(TH), np.sin(TH)
    belly = sp.get('belly', 1.0)
    X = 0.5 - T
    Yl = Y0 + np.where(C > 0, C * HH, C * HH * belly)
    # lens section: narrower towards the dorsal and ventral edges
    Z = np.sign(S) * np.abs(S) ** cfg['lens'] * HW
    P = np.stack([X, Yl, Z], -1)

    # analytic-ish normals from the grid
    dT = np.gradient(P, axis=0)
    dR = (np.roll(P, -1, axis=1) - np.roll(P, 1, axis=1))
    N = np.cross(dT, dR)
    N /= np.linalg.norm(N, axis=-1, keepdims=True) + 1e-9
    # make sure they point outwards
    out = P - np.stack([X, Y0 + 0 * X, 0 * X], -1)
    flip = np.sign(np.sum(N * out, -1, keepdims=True))
    flip[flip == 0] = 1
    N *= flip

    D = np.zeros_like(T)
    f_side = np.where(TH <= math.pi, TH / math.pi, (2 * math.pi - TH) / math.pi)  # 0 back .. 1 belly
    y_rel = Yl - Y0

    # mouth: a cleft running from the tip back to the jaw corner, with full lips
    # above and below it that stand proud of the snout
    m = cfg['mouth']
    reach = 1 - smoothstep(m['gape'] * 0.7, m['gape'] * 1.15, T)
    corner = m['y'] - 0.25 * m['w'] * smoothstep(0, m['gape'], T)        # corners droop a touch
    dy = Yl - corner
    cleft = -m['depth'] * gauss(dy, m['w'] * 0.45)
    lips = m['lip'] * gauss(np.abs(dy) - m['w'] * 1.1, m['w'] * 0.75)
    front = 1 - smoothstep(0, m['gape'] * 0.9, T)                         # lips fullest at the front
    tipsoft = 0.25 + 0.75 * smoothstep(0, m['gape'] * 0.35, T)              # no pinch at the very tip
    D += (cleft * tipsoft * reach + lips * (0.35 + 0.65 * front) * reach)
    # chin: the lower jaw reads as a separate bone
    D += m['lip'] * 0.5 * gauss(dy + m['w'] * 2.6, m['w'] * 1.2) * reach * (1 - front * 0.5)

    # gill cover: raised plate ending in a sharp edge along the painted gill arc
    if cfg['op'] > 0:
        g = sp.get('gill') or (sp['eye']['t'] + 0.11)
        # quadratic bezier from the painter: (g, .1) (g+.045, .55) (g-.01, .98)
        bt = np.linspace(0, 1, 64)
        bx = (1-bt)**2 * g + 2*(1-bt)*bt * (g + 0.045) + bt**2 * (g - 0.01)
        by = (1-bt)**2 * 0.1 + 2*(1-bt)*bt * 0.55 + bt**2 * 0.98
        t_edge = np.interp(f_side, by, bx)
        on = np.clip(np.sin(np.pi * np.clip((f_side - 0.12) / 0.8, 0, 1)), 0, 1) ** 0.6
        e = T - t_edge
        plate = np.where(e < 0, smoothstep(-0.075, -0.012, e), 0) * 1.0
        groove = -0.4 * gauss(e - 0.008, 0.006)
        preop = -0.35 * gauss(e + 0.055, 0.005) * (f_side > 0.3)   # faint pre-operculum line
        D += cfg['op'] * (plate + groove + preop) * on

    # eye socket: a rim around the eye, a dip under it
    ey = sp['eye']
    ex = 0.5 - ey['t']
    d = np.sqrt((X - ex) ** 2 + (Yl - ey['y']) ** 2)
    flank = smoothstep(0.15, 0.5, np.abs(S))
    r = ey['r']
    D += cfg['socket'] * (gauss(d - r * 1.45, r * 0.35) - 0.8 * gauss(d, r * 1.15)) * flank
    D -= cfg.get('clear', 0) * gauss(d, r * 1.3) * flank         # keep skin off big, forward-set eyes
    D += cfg.get('mound', 0) * gauss(d - r * 1.15, r * 0.55) * flank          # puffer: eyes sit on raised mounds

    # lateral line: a faint groove arching along the flank
    if cfg['lateral'] > 0:
        yl_line = Y0 + HH * (0.55 - 0.45 * smoothstep(0.15, 0.9, T))
        on = smoothstep(sp['eye']['t'] + 0.12, sp['eye']['t'] + 0.2, T) * (1 - smoothstep(0.85, 0.97, T))
        D += -cfg['lateral'] * gauss(Yl - yl_line, 0.006) * on * flank

    # puffer prickles: a scatter of small bumps on the belly and flanks
    if cfg.get('bumps'):
        rng = np.random.default_rng(7)
        pts = rng.uniform([0.12, 0.25], [0.8, 1.0], (180, 2))  # (t, f_side)
        for pt, pf in pts:
            D += cfg['bumps'] * (1 - gauss(d, r * 2)) * gauss(np.hypot((T - pt) * 1.0, (f_side - pf) * 0.45), 0.009)

    P = P + N * D[..., None]

    # ---- to mesh: rings + nose point + tail cap
    verts = [tuple(P[0].mean(0))]   # nose tip
    for i in range(1, NT + 1):
        for j in range(NR):
            verts.append(tuple(P[i, j]))
    tail_c = tuple(P[NT].mean(0))
    verts.append(tail_c)
    vid = lambda i, j: 1 + (i - 1) * NR + (j % NR)
    faces, uvs = [], []
    for j in range(NR):  # nose fan
        faces.append((0, vid(1, j + 1), vid(1, j)))
        uvs.append([(ts[0], (j + 0.5) / NR), (ts[1], (j + 1) / NR), (ts[1], j / NR)])
    for i in range(1, NT):
        for j in range(NR):
            faces.append((vid(i, j), vid(i, j + 1), vid(i + 1, j + 1), vid(i + 1, j)))
            uvs.append([(ts[i], j / NR), (ts[i], (j + 1) / NR), (ts[i + 1], (j + 1) / NR), (ts[i + 1], j / NR)])
    last = len(verts) - 1
    for j in range(NR):  # tail cap
        faces.append((vid(NT, j), vid(NT, j + 1), last))
        uvs.append([(1.0, j / NR), (1.0, (j + 1) / NR), (1.0, (j + 0.5) / NR)])
    ob = make_object('body', verts, faces, uvs, fin=None)
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)     # outward winding (three culls back faces)
    bm.to_mesh(ob.data); bm.free()
    return ob


# ------------------------------------------------------------------ fins
def build_fins(sp, cfg):
    fc = cfg['fin']
    rng = np.random.default_rng(3)
    verts, faces, uvs, fin_uv = [], [], [], []
    for fi, fin in enumerate(sp['fins']):
        base = smooth_pts(fin['base'], 1)
        edge = smooth_pts(fin['edge'], 2)
        # rays: one per `spacing` of outline length
        el = sum(math.dist(a, b) for a, b in zip(edge[:-1], edge[1:]))
        R = max(4, min(fc.get('max_rays', 24), round(el / fc['spacing'])))
        NU = R * 3
        NS = min(12, max(fin.get('ns', 8), 6 if fin.get('kind') == 1 else 9))
        side = fin.get('side', 0)
        z0 = fin.get('z', 0)
        kind = side if fin.get('kind') == 1 else (2 if fin.get('tail') else 0)
        spiny = fc.get('spiny', {}).get(fi) if fin.get('kind') != 1 and not fin.get('tail') else None
        wph = rng.uniform(0, 6.3, 3)
        start = len(verts)
        for i in range(NU + 1):
            u = i / NU
            ph = u * R
            between = 0.5 - 0.5 * math.cos(2 * math.pi * ph)          # 0 on a ray, 1 mid-membrane
            # long flowing fins: a slow uneven wave along the edge
            ray_l = 1 - fc.get('wave', 0) * (0.5 + 0.25 * math.sin(u * 7.0 + wph[0]) + 0.25 * math.sin(u * 13.0 + wph[1]))
            notch = fc['scallop'] * between ** 2
            if spiny and spiny[0] <= u <= spiny[1]:
                notch = max(notch, spiny[2] * between ** 1.2)
            smax = max(0.2, (1 - notch) * ray_l)
            b, e = resample(base, u), resample(edge, u)
            for j in range(NS + 1):
                s = j / NS
                se = s * smax
                x = b[0] + (e[0] - b[0]) * se
                y = b[1] + (e[1] - b[1]) * se
                z = z0
                if side:
                    z = side * (z0 + se * fin.get('splay', 0.08))
                z += fin.get('cup', 0) * math.sin(u * math.pi) * se * (side or 1)
                # pleats: ridge on every ray, strongest near the base
                amp = fc['amp'] * (1 - 0.55 * s) * (0.35 + 0.65 * min(1, s * 6))
                z += amp * math.cos(2 * math.pi * ph) * (side or 1)
                verts.append((x, y, z))
                uvs.append((s, u))
                fin_uv.append((se, kind))
        for i in range(NU):
            for j in range(NS):
                a = start + i * (NS + 1) + j
                bb = a + NS + 1
                faces.append((a, bb, bb + 1, a + 1))
    face_uvs = [[uvs[v] for v in f] for f in faces]
    face_fuv = [[fin_uv[v] for v in f] for f in faces]
    return make_object('fins', verts, faces, face_uvs, fin=face_fuv)


# ------------------------------------------------------------------ blender plumbing
def to_blender(p):
    x, y, z = p
    return (x, -z, y)          # runtime y-up -> blender z-up (the exporter converts back)


def make_object(name, verts, faces, face_uvs, fin=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([to_blender(v) for v in verts], [], faces)
    me.update()
    uv0 = me.uv_layers.new(name='UVMap')
    uv1 = me.uv_layers.new(name='aFin')
    li = 0
    for fi, poly in enumerate(me.polygons):
        for k in range(poly.loop_total):
            u, v = face_uvs[fi][k]
            uv0.data[poly.loop_start + k].uv = (u, 1 - v)         # exporter flips v
            if fin is not None:
                a, b = fin[fi][k]
            else:
                a, b = 0.0, 0.0
            uv1.data[poly.loop_start + k].uv = (a, 1 - b)
    me.uv_layers.active_index = 0
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def add_eye_proxies(sp):
    """Spheres where the runtime eyes sit, only so the AO bake darkens the sockets."""
    ey = sp['eye']
    hh, hw, y = body_at(sp, ey['t'])
    obs = []
    for s in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=ey['r'], segments=16, ring_count=8,
                                             location=to_blender((0.5 - ey['t'], ey['y'], s * hw * 0.86)))
        o = bpy.context.active_object
        o.scale = (1, 0.7, 1)
        obs.append(o)
    return obs


def bake_ao(objs):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.render.bake.target = 'VERTEX_COLORS'
    world = bpy.data.worlds.new('w'); sc.world = world
    mat = bpy.data.materials.new('bake'); mat.use_nodes = True
    for o in objs:
        if not o.data.materials: o.data.materials.append(mat)
        ca = o.data.color_attributes.new('ao', 'BYTE_COLOR', 'CORNER')
        o.data.color_attributes.active_color = ca
    for o in bpy.context.selected_objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    sc.world.light_settings.distance = 0.12
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    # soften: full-strength AO reads as dirt under water
    for o in objs:
        ca = o.data.color_attributes['ao']
        c = np.zeros(len(ca.data) * 4, dtype=np.float32)
        ca.data.foreach_get('color', c)
        c = c.reshape(-1, 4)
        k = 0.7 if o.name == 'body' else 0.55
        c[:, :3] = 1 - k * (1 - c[:, :3])
        c[:, 3] = 1
        ca.data.foreach_set('color', c.ravel())


def build(key):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sp, cfg = SPECIES[key], SCULPT[key]
    body = build_body(sp, cfg)
    # relax the sculpt a touch, then decimate to the budget
    m = body.modifiers.new('relax', 'CORRECTIVE_SMOOTH'); m.iterations = 3; m.factor = 0.35; m.smooth_type = 'LENGTH_WEIGHTED'
    m.use_only_smooth = True
    apply_mods(body)
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    m = body.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, cfg['body_tris'] / tris)
    apply_mods(body)
    fins = build_fins(sp, cfg)
    eyes = add_eye_proxies(sp)
    bake_ao([body, fins])
    for e in eyes: bpy.data.objects.remove(e)
    # separate materials so packing tools never merge body and fins
    for o, n in ((body, 'body'), (fins, 'fins')):
        o.data.materials.clear()
        o.data.materials.append(bpy.data.materials.new(n))
    for o in bpy.context.selected_objects: o.select_set(False)
    body.select_set(True); fins.select_set(True)
    path = os.path.join(OUT, key + '.raw.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_colors=True,
                              export_normals=True, export_texcoords=True, export_materials='PLACEHOLDER',
                              export_yup=True, export_apply=True)
    bt = sum(len(p.vertices) - 2 for p in body.data.polygons)
    ft = sum(len(p.vertices) - 2 for p in fins.data.polygons)
    print(f'BUILT {key}: body {bt} tris, fins {ft} tris -> {path}')


os.makedirs(OUT, exist_ok=True)
for k in ONLY:
    build(k)
