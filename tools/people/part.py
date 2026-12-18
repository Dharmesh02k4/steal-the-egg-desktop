"""Renderable mesh pieces: geometry helpers shared by clothing, gear and hair."""
import numpy as np
from body import BONES, BI
from mh import normalize

# Tint slots resolved per character at load. FIXED keeps the painted colour.
FIXED, SKIN, HAIR, ACCENT, TEAM = 0, 1, 2, 3, 4
# Second colour, blended in by the atlas mask (brows, stubble, hairline).
NONE, MASK_HAIR, MASK_BEARD = 0, 1, 2


def srgb(hexstr):
    """'8a5cff' to a linear RGB triple."""
    c = np.array([int(hexstr[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


class Part:
    """Triangle soup with every vertex attribute the game needs."""

    def __init__(self, pos, tris, W, uv=None, nrm=None, col=(1, 1, 1), pbr=(.7, 0, 0), slot=FIXED, mask=NONE):
        n = len(pos)
        self.pos = np.asarray(pos, np.float64)
        self.tris = np.asarray(tris, np.int64).reshape(-1, 3)
        self.W = np.asarray(W, np.float32)
        self.uv = np.zeros((n, 2)) if uv is None else np.asarray(uv, np.float64)
        self.nrm = vertex_normals(self.pos, self.tris) if nrm is None else np.asarray(nrm, np.float64)
        self.col = np.broadcast_to(np.asarray(col, np.float64), (n, 3)).copy()
        self.pbr = np.broadcast_to(np.asarray(pbr, np.float64), (n, 3)).copy()
        self.slot = np.broadcast_to(np.asarray(slot, np.int64), (n,)).copy()
        self.mask = np.broadcast_to(np.asarray(mask, np.int64), (n,)).copy()

    @staticmethod
    def join(parts):
        parts = [p for p in parts if p is not None and len(p.tris)]
        off = np.cumsum([0] + [len(p.pos) for p in parts])
        out = Part.__new__(Part)
        for k in ('pos', 'W', 'uv', 'nrm', 'col', 'pbr', 'slot', 'mask'):
            setattr(out, k, np.concatenate([getattr(p, k) for p in parts]))
        out.tris = np.concatenate([p.tris + o for p, o in zip(parts, off)])
        return out

    def compact(self):
        """Drop vertices no triangle uses."""
        used = np.unique(self.tris)
        remap = np.full(len(self.pos), -1)
        remap[used] = np.arange(len(used))
        for k in ('pos', 'W', 'uv', 'nrm', 'col', 'pbr', 'slot', 'mask'):
            setattr(self, k, getattr(self, k)[used])
        self.tris = remap[self.tris]
        return self

    def copy(self):
        out = Part.__new__(Part)
        for k in ('pos', 'W', 'uv', 'nrm', 'col', 'pbr', 'slot', 'mask', 'tris'):
            setattr(out, k, getattr(self, k).copy())
        return out


def rigid(n, bone):
    W = np.zeros((n, len(BONES)), np.float32)
    W[:, BI[bone]] = 1
    return W


def blend(n, pairs):
    """pairs: [(bone, weights[n])]."""
    W = np.zeros((n, len(BONES)), np.float32)
    for bone, w in pairs:
        W[:, BI[bone]] += w
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)


def quads_to_tris(F):
    F = np.asarray(F)
    return np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])


def vertex_normals(pos, tris, weld=True):
    """Area-weighted normals. Vertices sharing a position share a normal."""
    a, b, c = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    if weld:
        key = np.round(pos * 20000).astype(np.int64)
        _, inv = np.unique(key, axis=0, return_inverse=True)
        inv = inv.ravel()
        acc = np.zeros((inv.max() + 1, 3))
        for i in range(3):
            np.add.at(acc, inv[tris[:, i]], fn)
        return normalize(acc[inv])
    acc = np.zeros_like(pos)
    for i in range(3):
        np.add.at(acc, tris[:, i], fn)
    return normalize(acc)


def adjacency(n, tris):
    """Unique undirected edges [E,2]."""
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    e = np.sort(e, 1)
    return np.unique(e, axis=0)


def smooth(values, edges, weight=None, steps=1, k=.5):
    """Laplacian smoothing of any per-vertex array. weight [N] in 0..1 limits it."""
    v = np.asarray(values, np.float64).copy()
    n = len(v)
    deg = np.zeros(n)
    np.add.at(deg, edges[:, 0], 1)
    np.add.at(deg, edges[:, 1], 1)
    deg = np.maximum(deg, 1)
    w = k if weight is None else k * np.asarray(weight)
    w = np.reshape(w, (-1,) + (1,) * (v.ndim - 1)) if np.ndim(w) else w
    for _ in range(steps):
        acc = np.zeros_like(v)
        np.add.at(acc, edges[:, 0], v[edges[:, 1]])
        np.add.at(acc, edges[:, 1], v[edges[:, 0]])
        avg = acc / deg.reshape((-1,) + (1,) * (v.ndim - 1))
        v = v + (avg - v) * w
    return v


def sstep(a, b, x):
    t = np.clip((np.asarray(x, np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---- primitives for gear ----
def loft(rings, n=12, caps=True, closed=True):
    """Rings bottom to top: (centre xyz, radius x, radius z[, squareness])."""
    pos = []
    for r in rings:
        c, rx, rz = np.asarray(r[0], float), r[1], r[2]
        e = r[3] if len(r) > 3 else 1
        a = np.arange(n) / n * 2 * np.pi
        s, co = np.sin(a), np.cos(a)
        sq = lambda t: np.sign(t) * np.abs(t) ** e
        pos.append(np.stack([c[0] + rx * sq(s), np.full(n, c[1]), c[2] + rz * sq(co)], 1))
    pos = np.concatenate(pos)
    tris = []
    m = len(rings)
    for j in range(m - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            tris += [[a, b, a + n], [b, b + n, a + n]]
    if caps:
        base = len(pos)
        pos = np.concatenate([pos, [np.mean(pos[:n], 0)], [np.mean(pos[-n:], 0)]])
        for i in range(n):
            tris.append([base, (i + 1) % n, i])
            tris.append([base + 1, (m - 1) * n + i, (m - 1) * n + (i + 1) % n])
    return pos, np.array(tris)


def box(centre, half, bevel=0.):
    """Axis-aligned box with split corners for hard shading (24 vertices)."""
    c, h = np.asarray(centre, float), np.asarray(half, float)
    pos, tris = [], []
    for axis in range(3):
        for sgn in (-1, 1):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            base = len(pos)
            for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3)
                p[axis], p[u], p[v] = sgn * h[axis], du * h[u], dv * h[v]
                pos.append(c + p)
            q = [0, 1, 2, 3] if sgn > 0 else [0, 3, 2, 1]
            tris += [[base + q[0], base + q[1], base + q[2]], [base + q[0], base + q[2], base + q[3]]]
    return np.array(pos), np.array(tris)


def transform(pos, rot=None, move=(0, 0, 0)):
    pos = np.asarray(pos, float)
    if rot is not None:
        pos = pos @ np.asarray(rot).T
    return pos + np.asarray(move, float)
