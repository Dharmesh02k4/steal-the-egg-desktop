"""Decimation, occlusion and a minimal GLB writer."""
import json
import struct
import numpy as np
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from part import Part, vertex_normals
from mh import normalize


def occlusion(pos, tris, nrm, extra=None, rays=24, reach=.12, seed=1):
    """Per-vertex ambient occlusion (0 open .. 1 buried) by hemisphere ray casts."""
    P, T = pos, tris
    if extra is not None:
        P = np.concatenate([pos, extra[0]])
        T = np.concatenate([tris, extra[1] + len(pos)])
    tree = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(int(i) for i in t) for t in T])
    rng = np.random.RandomState(seed)
    d = normalize(rng.normal(size=(rays, 3)))
    out = np.zeros(len(pos))
    for i in range(len(pos)):
        n = nrm[i]
        o = Vector(pos[i] + n * 1e-3)
        hit = 0
        for r in d:
            r = r if r @ n > 0 else -r
            r = normalize(r + n * .35)
            if tree.ray_cast(o, Vector(r), reach)[0] is not None:
                hit += 1
        out[i] = hit / rays
    return out


def decimate(part, ratio):
    """Collapse-decimate keeping UV seams; other attributes follow the nearest source vertex."""
    if ratio >= .999:
        return part
    mesh = bpy.data.meshes.new('tmp')
    mesh.from_pydata([tuple(p) for p in part.pos], [], [tuple(int(i) for i in t) for t in part.tris])
    mesh.update()
    uv = mesh.uv_layers.new(name='uv')
    loops = np.zeros(len(mesh.loops), np.int32)
    mesh.loops.foreach_get('vertex_index', loops)
    uv.data.foreach_set('uv', part.uv[loops].astype(np.float32).ravel())
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)     # weld seams; UVs stay per corner
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new('tmp', mesh)
    bpy.context.collection.objects.link(obj)
    mod = obj.modifiers.new('d', 'DECIMATE')
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {'UV'}
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    m2 = bpy.data.meshes.new_from_object(ev)
    m2.calc_loop_triangles()
    n = len(m2.loop_triangles)
    lt = np.zeros(n * 3, np.int32)
    m2.loop_triangles.foreach_get('loops', lt)
    lv = np.zeros(len(m2.loops), np.int32)
    m2.loops.foreach_get('vertex_index', lv)
    co = np.zeros(len(m2.vertices) * 3, np.float32)
    m2.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3).astype(np.float64)
    luv = np.zeros(len(m2.loops) * 2, np.float32)
    m2.uv_layers[0].data.foreach_get('uv', luv)
    luv = luv.reshape(-1, 2)
    key = np.concatenate([lv[lt][:, None], np.round(luv[lt] * 8192)], 1).astype(np.int64)
    uniq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    vid = lv[lt][first]
    pos = co[vid]
    tris = inv.ravel().reshape(-1, 3)
    kd = KDTree(len(part.pos))
    for i, p in enumerate(part.pos):
        kd.insert(Vector(p), i)
    kd.balance()
    near = np.array([kd.find(Vector(p))[1] for p in pos])
    out = Part(pos, tris, part.W[near], uv=luv[lt][first].astype(np.float64), col=part.col[near], pbr=part.pbr[near],
               slot=part.slot[near], mask=part.mask[near])
    # Shading follows the full-resolution surface.
    out.nrm = normalize(part.nrm[near] * .65 + out.nrm * .35)
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    bpy.data.meshes.remove(m2)
    return out


def drop_degenerate(part):
    a, b, c = (part.pos[part.tris[:, i]] for i in range(3))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    part.tris = part.tris[area > 1e-10]
    return part.compact()


def write_glb(path, meshes, extras):
    """meshes: {name: Part}. Attributes are quantised where the game can read them directly."""
    blob = bytearray()
    views, accessors, gl_meshes, nodes = [], [], [], []

    def add(arr, comp, typ, normalized=False, target=34962, minmax=False):
        nonlocal blob
        while len(blob) % 4:
            blob += b'\0'
        data = np.ascontiguousarray(arr).tobytes()
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target})
        blob += data
        acc = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(arr), 'type': typ}
        if normalized:
            acc['normalized'] = True
        if minmax:
            acc['min'], acc['max'] = arr.min(0).tolist(), arr.max(0).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    for name, p in meshes.items():
        n = len(p.pos)
        # Four strongest influences, bytes summing to 255.
        order = np.argsort(-p.W, 1)[:, :4]
        w = np.take_along_axis(p.W, order, 1)
        w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
        wb = np.round(w * 255).astype(np.int32)
        wb[:, 0] += 255 - wb.sum(1)
        order = np.where(wb > 0, order, 0)
        col4 = np.full((n, 4), 255, np.uint8)
        col4[:, :3] = np.round(np.clip(p.col, 0, 1) ** (1 / 2.2) * 255)   # gamma-packed, linearised at load
        surf = np.zeros((n, 4), np.uint8)
        surf[:, :3] = np.round(np.clip(p.pbr / [1, 1, 4], 0, 1) * 255)     # roughness, metalness, emission / 4
        surf[:, 3] = p.slot + 16 * p.mask
        attrs = {
            'POSITION': add(p.pos.astype(np.float32), 5126, 'VEC3', minmax=True),
            'NORMAL': add(normalize(p.nrm).astype(np.float32), 5126, 'VEC3'),
            'TEXCOORD_0': add(np.round(np.clip(p.uv, 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', True),
            'COLOR_0': add(col4, 5121, 'VEC4', True),
            '_SURFACE': add(surf, 5121, 'VEC4'),
            'JOINTS_0': add(order.astype(np.uint8), 5121, 'VEC4'),
            'WEIGHTS_0': add(wb.astype(np.uint8), 5121, 'VEC4', True),
        }
        idx = add(p.tris.astype(np.uint16 if n < 65536 else np.uint32).reshape(-1), 5123 if n < 65536 else 5125, 'SCALAR', target=34963)
        gl_meshes.append({'primitives': [{'attributes': attrs, 'indices': idx}]})
        nodes.append({'name': name, 'mesh': len(gl_meshes) - 1})
    while len(blob) % 4:
        blob += b'\0'
    doc = {'asset': {'version': '2.0', 'generator': 'steal-the-egg tools/people'},
           'scene': 0, 'scenes': [{'nodes': list(range(len(nodes))), 'extras': extras}],
           'nodes': nodes, 'meshes': gl_meshes, 'accessors': accessors, 'bufferViews': views,
           'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        f.write(struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
