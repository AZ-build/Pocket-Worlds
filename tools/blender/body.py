"""Fuse a dumped creature rig into one smooth skinned surface.

usage: python body.py in.json out.bin [voxel=0.012] [faces=9000] [smooth=10]
"""
import sys, json, struct, math
import numpy as np
import bpy, bmesh
from mathutils.kdtree import KDTree

src, out = sys.argv[1], sys.argv[2]
voxel = float(sys.argv[3]) if len(sys.argv) > 3 else 0.012
target = int(sys.argv[4]) if len(sys.argv) > 4 else 9000
smooth_it = int(sys.argv[5]) if len(sys.argv) > 5 else 10

d = json.load(open(src))
names = d['names']
bpy.ops.wm.read_factory_settings(use_empty=True)

# --- source points with colours and drivers (for transferring later)
SP, SC, SD = [], [], []
objs = []
for k, p in enumerate(d['prims']):
    pos = np.array(p['pos'], dtype=np.float64).reshape(-1, 3)
    col = np.array(p['col'], dtype=np.float64).reshape(-1, 3)
    drv = p['drivers'] if p['driver'] < 0 else [p['driver']] * len(pos)
    SP.append(pos); SC.append(col); SD.extend(drv)
    # three.js is y-up; keep coordinates as they are (we never render in Blender)
    me = bpy.data.meshes.new(f'p{k}')
    idx = np.array(p['idx']).reshape(-1, 3)
    me.from_pydata(pos.tolist(), [], idx.tolist())
    me.update()
    ob = bpy.data.objects.new(f'p{k}', me)
    bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me); bm.free()
    objs.append(ob)
SP = np.concatenate(SP); SC = np.concatenate(SC); SD = np.array(SD)
SPRIM = np.concatenate([[k] * len(p) for k, p in enumerate(d['prims']) for p in [np.array(p['pos']).reshape(-1, 3)]])

# a source point hidden inside another part should not lend its colour to the skin
from mathutils.bvhtree import BVHTree
from mathutils import Vector
dg = bpy.context.evaluated_depsgraph_get()
trees = [BVHTree.FromObject(ob, dg) for ob in objs]
outside = np.ones(len(SP), dtype=bool)
for i, p in enumerate(SP):
    v = Vector(p)
    for k, tr in enumerate(trees):
        if k == SPRIM[i]: continue
        loc, nor, _, dist = tr.find_nearest(v)
        if loc is not None and (v - loc).dot(nor) < -0.002:
            outside[i] = False; break
print('outside source points', outside.sum(), 'of', len(SP))

# --- fuse: join, voxel remesh (union of all volumes), smooth the creases, decimate
bpy.ops.object.select_all(action='DESELECT')
for ob in objs: ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.data.remesh_voxel_size = voxel
body.data.remesh_voxel_adaptivity = 0
bpy.ops.object.voxel_remesh()
print('remeshed faces', len(body.data.polygons))

m = body.modifiers.new('smooth', 'LAPLACIANSMOOTH')
m.iterations = smooth_it; m.lambda_factor = 0.6; m.use_volume_preserve = True; m.use_normalized = True
bpy.ops.object.modifier_apply(modifier='smooth')
ratio = min(1.0, target / max(1, len(body.data.polygons)))
m = body.modifiers.new('dec', 'DECIMATE'); m.ratio = ratio
bpy.ops.object.modifier_apply(modifier='dec')
m = body.modifiers.new('tri', 'TRIANGULATE')
bpy.ops.object.modifier_apply(modifier='tri')

me = body.data
me.update()
n = len(me.vertices)
V = np.zeros(n * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
N = np.zeros(n * 3); me.vertices.foreach_get('normal', N); N = N.reshape(-1, 3)
F = np.zeros(len(me.polygons) * 3, dtype=np.int64); me.polygons.foreach_get('vertices', F)
print('final verts', n, 'tris', len(F) // 3)

# --- colours + weights from the nearest source points (inverse-distance blend)
kd = KDTree(len(SP))
for i, p in enumerate(SP): kd.insert(p, i)
kd.balance()
kdo = KDTree(int(outside.sum()))
oidx = np.nonzero(outside)[0]
for j, i in enumerate(oidx): kdo.insert(SP[i], int(i))
kdo.balance()
nb = len(names)
W = np.zeros((n, nb)); C = np.zeros((n, 3))
K = 10
for i in range(n):
    hits = kd.find_n(V[i], K)
    ws = 0
    for co, j, dist in hits:
        w = 1.0 / (dist + 0.004) ** 3
        W[i, SD[j]] += w; ws += w
    W[i] /= ws
    cs = 0
    for co, j, dist in kdo.find_n(V[i], 4):
        w = 1.0 / (dist + 0.002) ** 2
        C[i] += SC[j] * w; cs += w
    C[i] /= cs

# smooth weights (and slightly colours) over the surface so joints bend softly
adj = [[] for _ in range(n)]
for e in me.edges:
    a, b = e.vertices; adj[a].append(b); adj[b].append(a)
for it in range(4):
    W2 = W.copy(); C2 = C.copy()
    for i in range(n):
        if adj[i]:
            W2[i] = 0.5 * W[i] + 0.5 * W[adj[i]].mean(axis=0)
            C2[i] = (0.85 * C[i] + 0.15 * C[adj[i]].mean(axis=0)) if it < 2 else C[i]
    W, C = W2, C2

top = np.argsort(-W, axis=1)[:, :4]
tw = np.take_along_axis(W, top, axis=1)
tw = tw / tw.sum(axis=1, keepdims=True)
twq = np.floor(tw * 255 + 0.5).astype(np.int64)
twq[:, 0] += 255 - twq.sum(axis=1)

# --- write: header json, then arrays (aligned to 4 bytes)
def lin2u8(c):  # stored sRGB-encoded for precision in darks; the loader converts back to linear
    c = np.clip(c, 0, 1)
    s = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    return np.clip(np.floor(s * 255 + 0.5), 0, 255).astype(np.uint8)
idx32 = n > 65535
head = json.dumps({'srgb': True, 'n': n, 'nIdx': len(F), 'idx32': idx32, 'names': names, 'bind': d['bind']}).encode()
parts = [
    V.astype(np.float32).tobytes(),
    np.clip(np.round(N * 127), -127, 127).astype(np.int8).tobytes(),
    lin2u8(C).tobytes(),
    top.astype(np.uint8).tobytes(),
    twq.astype(np.uint8).tobytes(),
    F.astype(np.uint32 if idx32 else np.uint16).tobytes(),
]
with open(out, 'wb') as f:
    f.write(struct.pack('<I', len(head))); f.write(head)
    pos = 4 + len(head)
    for p in parts:
        pad = (-pos) % 4; f.write(b'\0' * pad); pos += pad
        f.write(p); pos += len(p)
    f.write(b'\0' * ((-pos) % 4))
print('wrote', out)
