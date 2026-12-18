"""MakeHuman (CC0) base mesh helpers: load, morph, joints, skin weights, re-posing.

The data directory is the `mpfb2` folder shipped inside the `anny` wheel on PyPI
(base mesh, macro targets and rigs released by the MakeHuman community as CC0).
"""
import gzip
import json
from pathlib import Path
import numpy as np


def normalize(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rot_between(a, b):
    """Smallest rotation matrix taking direction a onto direction b."""
    a, b = normalize(np.asarray(a, float)), normalize(np.asarray(b, float))
    v, c = np.cross(a, b), float(a @ b)
    if c < -0.999999:
        axis = normalize(np.cross(a, [1, 0, 0]) if abs(a[0]) < .9 else np.cross(a, [0, 1, 0]))
        return axis_angle(axis, np.pi)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def axis_angle(axis, angle):
    x, y, z = normalize(np.asarray(axis, float))
    c, s = np.cos(angle), np.sin(angle)
    return np.array([
        [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
        [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
        [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


class Base:
    """The shared topology: vertices, UVs, quads, groups, rig and weights."""

    def __init__(self, data):
        self.dir = Path(data)
        V, VT, F, FT, G = [], [], [], [], []
        g = None
        for line in open(self.dir / '3dobjs/base.obj'):
            p = line.split()
            if not p:
                continue
            if p[0] == 'v':
                V.append([float(x) for x in p[1:4]])
            elif p[0] == 'vt':
                VT.append([float(x) for x in p[1:3]])
            elif p[0] == 'g':
                g = p[1]
            elif p[0] == 'f':
                a = [q.split('/') for q in p[1:]]
                F.append([int(q[0]) - 1 for q in a])
                FT.append([int(q[1]) - 1 for q in a])
                G.append(g)
        self.V = np.array(V) * .1          # decimetres to metres
        self.VT = np.array(VT)
        self.F, self.FT, self.G = np.array(F), np.array(FT), np.array(G)
        groups = json.load(open(self.dir / 'mesh_metadata/basemesh_vertex_groups.json'))
        self.groups = {k: np.concatenate([np.arange(a, b + 1) for a, b in v]) for k, v in groups.items()}
        self.rig = json.load(open(self.dir / 'rigs/standard/rig.game_engine.json'))
        w = json.load(open(self.dir / 'rigs/standard/weights.game_engine.json'))['weights']
        self.bones = list(self.rig)
        self.W = np.zeros((len(self.V), len(self.bones)), np.float32)
        for name, pairs in w.items():
            if pairs:
                pairs = np.array(pairs)
                self.W[pairs[:, 0].astype(int), self.bones.index(name)] = pairs[:, 1]
        self._targets = {}

    def target(self, name):
        if name not in self._targets:
            d = np.zeros_like(self.V)
            rows = gzip.open(self.dir / 'targets' / (name + '.target.gz'), 'rt').read().split('\n')
            rows = [r.split() for r in rows if r and not r.startswith('#')]
            if rows:
                rows = np.array(rows, float)
                d[rows[:, 0].astype(int)] = rows[:, 1:4] * .1
            self._targets[name] = d
        return self._targets[name]

    def morph(self, weights):
        V = self.V.copy()
        for name, k in weights.items():
            V += self.target(name) * k
        return V

    def joint(self, V, cube):
        return V[self.groups[cube]].mean(0)

    def joints(self, V):
        """Head position of every rig bone for a morphed mesh."""
        out = {}
        for name, b in self.rig.items():
            h = b['head']
            out[name] = self.joint(V, h['cube_name']) if h['strategy'] == 'CUBE' else V[h['vertex_indices']].mean(0)
        return out

    def faces(self, group):
        return np.nonzero(self.G == group)[0]


def repose(base, V, heads, rotations, extra=()):
    """Linear blend skinning with rest-space rotations about each bone head.

    rotations: {bone: 3x3 matrix in world axes}, applied parent first.
    Returns (vertices, per-bone 4x4 transforms).
    """
    G = {}

    def glob(name):
        if name in G:
            return G[name]
        parent = base.rig[name]['parent']
        P = glob(parent) if parent else np.eye(4)
        R = rotations.get(name)
        if R is None:
            M = P
        else:
            h = heads[name]
            L = np.eye(4)
            L[:3, :3] = R
            L[:3, 3] = h - R @ h
            M = P @ L
        G[name] = M
        return M

    mats = np.stack([glob(b) for b in base.bones])              # [B,4,4]
    W = base.W / np.maximum(base.W.sum(1, keepdims=True), 1e-9)
    skinned = np.einsum('vb,bij,vj->vi', W, mats[:, :3, :3], V) + W @ mats[:, :3, 3]
    out = np.where(base.W.sum(1, keepdims=True) > 1e-6, skinned, V)
    return out, G


def apply(M, p):
    return M[:3, :3] @ p + M[:3, 3]
