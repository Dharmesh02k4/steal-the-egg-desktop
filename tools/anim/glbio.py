"""Minimal GLB reader + animation sampler + forward kinematics (numpy only).

Treats the file strictly as data: JSON chunk + BIN chunk, accessors, nodes, one animation.
"""
import json
import struct
from pathlib import Path
import numpy as np
from quat import q_slerp, q_to_mat, normalize

_COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, path):
        raw = Path(path).read_bytes()
        magic, version, length = struct.unpack_from('<III', raw, 0)
        assert magic == 0x46546C67 and version == 2, 'not a GLB v2'
        off = 12
        self.bin = b''
        while off < length:
            n, kind = struct.unpack_from('<II', raw, off)
            body = raw[off + 8: off + 8 + n]
            if kind == 0x4E4F534A:
                self.doc = json.loads(body.decode('utf8'))
            elif kind == 0x004E4942:
                self.bin = body
            off += 8 + n + (-n % 4)
        self.nodes = self.doc.get('nodes', [])
        self.names = [n.get('name', 'node%d' % i) for i, n in enumerate(self.nodes)]
        self.parent = [-1] * len(self.nodes)
        for i, n in enumerate(self.nodes):
            for c in n.get('children', []):
                self.parent[c] = i

    def accessor(self, i):
        a = self.doc['accessors'][i]
        assert 'sparse' not in a, 'sparse accessors not supported'
        v = self.doc['bufferViews'][a['bufferView']]
        dt, nc = np.dtype(_COMP[a['componentType']]), _NCOMP[a['type']]
        start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride') or dt.itemsize * nc
        if stride == dt.itemsize * nc:
            arr = np.frombuffer(self.bin, dt, a['count'] * nc, start).reshape(a['count'], nc)
        else:
            arr = np.stack([np.frombuffer(self.bin, dt, nc, start + k * stride) for k in range(a['count'])])
        arr = arr.astype(np.float64) if dt.kind == 'f' else arr
        if a.get('normalized'):
            arr = arr / np.iinfo(dt).max
        return arr

    def rest_local(self):
        """Per node (translation[3], rotation xyzw[4], scale[3]) as stored on the nodes."""
        n = len(self.nodes)
        T, R, S = np.zeros((n, 3)), np.tile([0, 0, 0, 1.], (n, 1)), np.ones((n, 3))
        for i, node in enumerate(self.nodes):
            assert 'matrix' not in node, 'matrix nodes not supported'
            if 'translation' in node: T[i] = node['translation']
            if 'rotation' in node: R[i] = node['rotation']
            if 'scale' in node: S[i] = node['scale']
        return T, R, S

    def skin_joints(self):
        s = self.doc['skins'][0]
        return [self.names[j] for j in s['joints']]

    def inverse_bind(self):
        s = self.doc['skins'][0]
        m = self.accessor(s['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)  # column-major -> row/col
        return {self.names[j]: m[k] for k, j in enumerate(s['joints'])}

    def clip(self, index=0):
        """Raw channels: {(node_index, path): (times[K], values[K,C], interpolation)}."""
        a = self.doc['animations'][index]
        out = {}
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            interp = s.get('interpolation', 'LINEAR')
            t = self.accessor(s['input'])[:, 0]
            v = self.accessor(s['output'])
            if interp == 'CUBICSPLINE':
                v = v.reshape(len(t), 3, -1)[:, 1]      # keep the knot values only
                interp = 'LINEAR'
            out[(ch['target']['node'], ch['target']['path'])] = (t, v, interp)
        return a.get('name', ''), out

    def sample(self, times, index=0):
        """Sample the animation at `times` (seconds). Returns local T[F,N,3], R[F,N,4], S[F,N,3]."""
        name, chans = self.clip(index)
        T0, R0, S0 = self.rest_local()
        F = len(times)
        T, R, S = np.tile(T0, (F, 1, 1)), np.tile(R0, (F, 1, 1)), np.tile(S0, (F, 1, 1))
        for (node, path), (t, v, interp) in chans.items():
            if len(t) == 1:
                val = np.tile(v[0], (F, 1))
            else:
                k = np.clip(np.searchsorted(t, times, side='right') - 1, 0, len(t) - 2)
                u = np.clip((times - t[k]) / np.maximum(t[k + 1] - t[k], 1e-12), 0, 1)
                if interp == 'STEP':
                    val = np.where((u >= 1)[:, None], v[k + 1], v[k])
                elif path == 'rotation':
                    val = q_slerp(v[k], v[k + 1], u)
                else:
                    val = v[k] + (v[k + 1] - v[k]) * u[:, None]
            if path == 'translation': T[:, node] = val
            elif path == 'rotation': R[:, node] = normalize(val)
            elif path == 'scale': S[:, node] = val
        return T, R, S

    def duration(self, index=0):
        _, chans = self.clip(index)
        return max(float(t[-1]) for t, _, _ in chans.values())

    def order(self):
        """Node indices parent-first."""
        out, seen = [], set()
        def visit(i):
            if i in seen: return
            if self.parent[i] >= 0: visit(self.parent[i])
            seen.add(i); out.append(i)
        for i in range(len(self.nodes)): visit(i)
        return out

    def fk(self, T, R, S=None):
        """World rotation matrices [F,N,3,3] and positions [F,N,3] from local TRS (scale ignored unless given)."""
        F, N = T.shape[:2]
        Rl = q_to_mat(R)
        Rw, Pw = np.zeros((F, N, 3, 3)), np.zeros((F, N, 3))
        Sw = np.ones((F, N, 3))
        for i in self.order():
            p = self.parent[i]
            if p < 0:
                Rw[:, i], Pw[:, i] = Rl[:, i], T[:, i]
                if S is not None: Sw[:, i] = S[:, i]
            else:
                Rw[:, i] = Rw[:, p] @ Rl[:, i]
                Pw[:, i] = Pw[:, p] + np.einsum('fij,fj->fi', Rw[:, p], T[:, i] * Sw[:, p])
                if S is not None: Sw[:, i] = Sw[:, p] * S[:, i]
        return Rw, Pw
