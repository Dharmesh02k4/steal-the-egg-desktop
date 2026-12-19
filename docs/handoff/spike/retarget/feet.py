"""Sole contact probes (heel, ball, toe tip) taken from the real meshes, and their clearance over a clip."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np


def probes_from_mesh(V, wfoot, ankle, ball, heading=np.array([0, 0, 1.])):
    """Three lowest-sole points of one foot in the bind pose: (heel, ball, toe). V: foot vertices (weight > .5)."""
    z = V @ heading
    zmin, zmax = z.min(), z.max()
    L = zmax - zmin
    ymin = V[:, 1].min()
    def low(mask, tol):
        P = V[mask]
        P = P[P[:, 1] < P[:, 1].min() + tol]
        return P.mean(0)
    heel = low(z < zmin + .22 * L, .004)
    ballp = low(np.abs(z - ball @ heading) < .02, .004)
    toe = low(z > zmax - .10 * L, .006)
    return np.stack([heel, ballp, toe]), dict(length=float(L), heel_behind_ankle=float(ankle @ heading - zmin), toe_ahead_of_ankle=float(zmax - ankle @ heading), ymin=float(ymin))


class FootProbes:
    """Probe points per side with the bone each one rides on. clearance() = height above the standing height."""

    def __init__(self):
        self.p, self.bone, self.info = {}, {}, {}

    @classmethod
    def for_target(cls, tgt):
        o = cls()
        for s in 'lr':
            w = tgt.W[:, tgt.ix['foot_' + s]] + tgt.W[:, tgt.ix['ball_' + s]]
            idx = tgt.body_idx[w[tgt.body_idx] > .5]
            head = tgt.F[tgt.ix['foot_' + s]][:, 0]
            o.p[s], o.info[s] = probes_from_mesh(tgt.V[idx], w[idx], tgt.head[tgt.ix['foot_' + s]], tgt.head[tgt.ix['ball_' + s]], head)
            o.bone[s] = [tgt.ix['foot_' + s], tgt.ix['foot_' + s], tgt.ix['ball_' + s]]
        return o

    @classmethod
    def for_source(cls, src, smesh):
        o = cls()
        names = [src.names[i] for i in smesh.node]
        for s in 'lr':
            sel = np.array([n in ('foot_' + s, 'ball_' + s, 'ball_leaf_' + s) for n in names])
            w = (smesh.W * sel[smesh.J]).sum(1)
            head = src.F[src.ix['foot_' + s]][:, 0]
            o.p[s], o.info[s] = probes_from_mesh(smesh.V[w > .5], w[w > .5], src.Pw0[src.ix['foot_' + s]], src.Pw0[src.ix['ball_' + s]], head)
            o.bone[s] = [src.ix['foot_' + s], src.ix['foot_' + s], src.ix['ball_' + s]]
        return o

    def world(self, s, D, P, head):
        """Probe positions [F,3,3] given per-bone world delta rotations D[F,B,3,3], bone head positions P[F,B,3]
        and the bind head positions head[B,3]."""
        b = self.bone[s]
        return P[:, b] + np.einsum('fkij,kj->fki', D[:, b], self.p[s] - head[b])

    def clearance(self, s, D, P, head):
        """[F,3] heights of heel/ball/toe above their standing heights."""
        return self.world(s, D, P, head)[..., 1] - self.p[s][:, 1]


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def velocity(P, dt, loop):
    """Central differences along axis 0 (cyclic for loops)."""
    if len(P) < 2:
        return np.zeros_like(P)
    if loop:
        return (np.roll(P, -1, 0) - np.roll(P, 1, 0)) / (2 * dt)
    v = np.gradient(P, dt, axis=0)
    return v


def smooth5(x, loop):
    """Binomial [1,4,6,4,1]/16 along axis 0 (cyclic for loops, edge-clamped otherwise)."""
    k = np.array([1, 4, 6, 4, 1]) / 16.
    n = len(x)
    if n < 3:
        return x
    idx = np.arange(n)[:, None] + np.arange(-2, 3)[None]
    idx = idx % n if loop else np.clip(idx, 0, n - 1)
    return np.tensordot(x[idx], k, axes=([1], [0]))


def dilate3(x, loop):
    """Temporal max over +-1 frame: closes single-frame dropouts of a contact weight."""
    n = len(x)
    if n < 3:
        return x
    idx = np.arange(n)[:, None] + np.arange(-1, 2)[None]
    idx = idx % n if loop else np.clip(idx, 0, n - 1)
    return x[idx].max(1)


def contact_weights(wl, wr, dt, loop, world_fixed, band=(0.012, 0.04), floor=-0.05):
    """Soft contact weight [F] per foot from SOURCE probe trajectories wl, wr [F,3,3] (heel, ball, toe world positions,
    heights already relative to the standing height).

    A foot supports the body when its lowest probe is near the ground AND it moves with the ground:
      * root-motion clips (world_fixed): the ground is still, so the probe must be (nearly) still
      * in-place clips: the ground velocity is unknown; it is taken from whichever probe of either foot is lowest
    Velocities are differentiated per probe and only then selected, so a heel->ball->toe hand-over never
    shows up as a velocity spike.
    """
    F = len(wl)
    ar = np.arange(F)
    low = [w[..., 1].min(1) for w in (wl, wr)]
    k = [w[..., 1].argmin(1) for w in (wl, wr)]
    vel = [velocity(w, dt, loop)[ar, kk] for w, kk in zip((wl, wr), k)]
    if world_fixed:
        vg = np.zeros((F, 3))
    else:
        pick = (low[1] < low[0])[:, None]
        vg = np.where(pick, vel[1], vel[0]) * [1, 0, 1]
    out = []
    for i in range(2):
        h = (1 - smoothstep(band[0], band[1], low[i])) * (low[i] > floor)
        slip = np.linalg.norm((vel[i] - vg) * [1, 0, 1], axis=1)
        vy = np.abs(vel[i][:, 1])
        tol = 0.25 + 0.3 * np.linalg.norm(vg, axis=1)
        m = (1 - smoothstep(tol, 2 * tol, slip)) * (1 - smoothstep(0.25, 0.6, vy))
        out.append(np.minimum(h, dilate3(h * m, loop)))
    return out
