"""Offline retargeter: Mesh2Motion (UE-mannequin style, 66 joints) clip -> MakeHuman game_engine rig (53 bones).

Maths (see README.md for the derivation). Everything is in one world: metres, right-handed, +Y up, +Z forward,
+X = character's left. Rotation matrices act on column vectors, quaternions are (x, y, z, w).

  Rs_w(b, f)   source bone world rotation at frame f (FK of the glTF clip, includes the armature's -90 deg X root)
  Ls(b)        source ANATOMICAL frame in source-bone-local axes  = Rs_rest(b)^T  Fs(b)
  Lt(b)        target ANATOMICAL frame in target-bone-local axes  = Rt_bind(b)^T  Ft(b)
  C(b)         constant per-bone offset                            = Ls(b) Lt(b)^T
  Rt_w(b, f)   = Rs_w(b, f) C(b)                 <=>  Rt_w Lt == Rs_w Ls  (anatomical frames coincide in world space)
               = [Rs_w(b,f) Rs_ref(b)^-1] Rt_bind(b)   with the aligned reference pose Rs_ref = (Ft Fs^T) Rs_rest
  q_local(b,f) = quat( Rt_w(parent(b), f)^T Rt_w(b, f) )            parent first
  pelvis(f)    = s * hipCentre_s(f) - D_pelvis(f) (hipCentre_t_bind - pelvisHead_t_bind),  s = hipHeight_t / hipHeight_s
  root(f)      = s * rootTranslation_s(f)   for "-rm" clips, 0 otherwise (the Mesh2Motion root never rotates)
"""
import os
import sys
import json
import argparse
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glbio import Glb                                                         # noqa: E402
from quat import (normalize, frame, q_to_mat, mat_to_q, q_slerp, q_continuous)   # noqa: E402

FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')
DECODED = os.path.join(HERE, 'out', 'decoded')


class Source:
    """The Mesh2Motion skeleton, its rest pose and anatomical frames."""

    def __init__(self, decoded=DECODED):
        self.dir = decoded
        self.sk = sk = Glb(os.path.join(decoded, 'skeleton.glb'))
        self.names, self.parent = sk.names, sk.parent
        self.ix = ix = {n: i for i, n in enumerate(sk.names)}
        self.T0, self.R0, _ = sk.rest_local()
        Rw, Pw = sk.fk(self.T0[None], self.R0[None])
        self.Rw0, self.Pw0 = Rw[0], Pw[0]
        P, R = self.Pw0, self.Rw0
        self.child = {}
        for i, p in enumerate(self.parent):
            if p >= 0:
                self.child.setdefault(sk.names[p], []).append(sk.names[i])
        F = np.tile(np.eye(3), (len(sk.names), 1, 1))
        self.info = {}
        for s in 'lr':
            H = lambda n: P[ix[n + '_' + s]]
            elbow = R[ix['lowerarm_' + s]][:, 0]         # flexion axis = lowerarm local +X (verified over all 250 clips)
            knee = R[ix['calf_' + s]][:, 0]              # flexion axis = calf local +X (perfect hinge in the data)
            F[ix['upperarm_' + s]] = frame(H('lowerarm') - H('upperarm'), elbow)
            F[ix['lowerarm_' + s]] = frame(H('hand') - H('lowerarm'), elbow)
            dorsal = normalize(np.cross(H('index_01') - H('hand'), H('pinky_01') - H('hand'))) * (1 if s == 'l' else -1)
            F[ix['hand_' + s]] = frame(H('middle_01') - H('hand'), dorsal)
            for fn in FINGERS:
                chain = ['%s_0%d' % (fn, k) for k in (1, 2, 3)] + [fn + '_04_leaf']
                for a, b in zip(chain[:-1], chain[1:]):
                    F[ix[a + '_' + s]] = frame(H(b) - H(a), dorsal)
            F[ix['thigh_' + s]] = frame(H('calf') - H('thigh'), knee)
            F[ix['calf_' + s]] = frame(H('foot') - H('calf'), knee)
            heading = normalize((H('ball_leaf') - H('foot')) * [1, 0, 1])
            F[ix['foot_' + s]] = F[ix['ball_' + s]] = frame(heading, [0, 1., 0])
            self.info[s] = dict(elbow_axis=elbow, knee_axis=knee, dorsal=dorsal)
        self.F = F
        self.L = np.swapaxes(self.Rw0, -1, -2) @ F          # anatomical frames in bone-local axes
        L = lambda a, b: float(np.linalg.norm(P[ix[a]] - P[ix[b]]))
        self.thigh = (L('thigh_l', 'calf_l') + L('thigh_r', 'calf_r')) / 2
        self.calf = (L('calf_l', 'foot_l') + L('calf_r', 'foot_r')) / 2
        self.ankle = float((P[ix['foot_l']][1] + P[ix['foot_r']][1]) / 2)      # rest pose stands flat on y = 0
        self.hip_height = self.thigh + self.calf + self.ankle

    def load(self, name):
        return Glb(os.path.join(self.dir, 'animations', name + '.glb'))

    @staticmethod
    def timing(g):
        """Native frame rate, duration and loop closure of a clip.
        closure: 'dup'  last key == first key (period = duration)
                 'wrap' last key is about one frame before the first (period = duration + 1/fps)
                 'open' not a loop"""
        _, ch = g.clip()
        times = np.unique(np.concatenate([t for t, _, _ in ch.values()]))
        dur = float(times[-1])
        fps = int(round(1 / np.diff(times).min())) if len(times) > 1 else 24
        if fps not in (24, 30, 60):
            fps = 24
        n = int(round(dur * fps)) + 1
        T, R, _ = g.sample(np.arange(n) / fps)
        _, Pw = g.fk(T, R)
        step = np.linalg.norm(Pw[1:] - Pw[:-1], axis=-1).mean(1) if n > 1 else np.zeros(1)
        wrap = float(np.linalg.norm(Pw[0] - Pw[-1], axis=-1).mean())
        med = float(np.median(step)) if n > 1 else 0.
        closure = 'dup' if (wrap < 0.004 or wrap < 0.3 * med) else ('wrap' if wrap < 2.5 * med else 'open')
        return dict(fps=fps, duration=dur, frames=n, wrap=wrap, step=med, closure=closure)

    def sample(self, g, times, period=None):
        """Local TRS at `times`; for t beyond the last key of a looping clip blend back to the first key."""
        dur = g.duration()
        T, R, S = g.sample(np.minimum(times, dur))
        over = times > dur + 1e-9
        if period is not None and period > dur + 1e-9 and over.any():
            u = ((times[over] - dur) / (period - dur))
            T0, R0, _ = g.sample(np.zeros(1))
            T[over] = T[over] + (T0 - T[over]) * u[:, None, None]
            R[over] = q_slerp(R[over], np.broadcast_to(R0, R[over].shape), u[:, None])
        return T, R


class Clip:
    pass


def offsets(src, tgt):
    """C(b) = Ls(b) Lt(b)^T for every target bone, and the source node index it reads."""
    smap = np.array([src.ix['root' if n == 'Root' else n] for n in tgt.names])
    Lt = np.swapaxes(tgt.Rbind, -1, -2) @ tgt.F
    C = src.L[smap] @ np.swapaxes(Lt, -1, -2)
    return smap, C


def retarget(src, tgt, name, fps=30, loop=None, root_motion=None, g=None, times=None, mirror=False):
    """Returns a Clip with q[F,B,4] local quaternions (target bone order, parent first),
    pelvis[F,3] pelvis-head position in character space, root[F,3] root trajectory."""
    g = g or src.load(name)
    tm = Source.timing(g)
    if loop is None:
        loop = tm['closure'] != 'open' and tm['duration'] > 0.3
    if root_motion is None:
        root_motion = name.endswith('-rm')
    period = tm['duration'] + (1 / tm['fps'] if (loop and tm['closure'] == 'wrap') else 0)
    if times is None:
        n = max(1, int(round(period * fps)))
        times = np.arange(n if loop else n + 1) * (period / n)
    T, R = src.sample(g, times, period if loop else None)
    if mirror:
        T, R = mirror_source(src, T, R)
    Rs, Ps = g.fk(T, R)
    smap, C = offsets(src, tgt)
    ix = tgt.ix

    # The source root: translation only in the 13 "-rm" clips, never animated in rotation, but two idles
    # (idle-listening, idle-subtle) hold it at a constant 23 degree yaw, so it is handled as a full rigid transform.
    root = src.ix['root']
    rootT = T[:, root] - src.T0[root]
    Droot = Rs[:, root] @ src.Rw0[root].T                        # world delta rotation of the source root
    s = tgt.hip_height / src.hip_height

    Rt = Rs[:, smap] @ C[None]                                   # target world rotations
    hc = (Ps[:, src.ix['thigh_l']] + Ps[:, src.ix['thigh_r']]) / 2
    if root_motion:                                              # pose relative to the moving root frame
        inv = np.swapaxes(Droot, -1, -2)
        Rt = inv[:, None] @ Rt
        hc = np.einsum('fij,fj->fi', inv, hc - rootT)
        root_pos, root_q = s * rootT, q_continuous(mat_to_q(Droot)[:, None])[:, 0]
    else:                                                        # in place: whatever the root did is baked into the pelvis
        root_pos, root_q = np.zeros_like(rootT), np.tile([0, 0, 0, 1.], (len(times), 1))
    Rt[:, ix['Root']] = tgt.Rbind[ix['Root']]                    # the Root bone itself never leaves its bind pose

    Rl = np.empty_like(Rt)
    for i, p in enumerate(tgt.parent):
        Rl[:, i] = Rt[:, i] if p < 0 else np.swapaxes(Rt[:, p], -1, -2) @ Rt[:, i]
    q = q_continuous(mat_to_q(Rl))

    Dp = Rt[:, ix['pelvis']] @ tgt.Rbind[ix['pelvis']].T
    pelvis = s * hc - np.einsum('fij,j->fi', Dp, tgt.hip_centre - tgt.head[ix['pelvis']])

    c = Clip()
    c.name, c.fps, c.loop, c.root_motion = name, len(times) / period if (loop and period > 0) else fps, bool(loop), bool(root_motion)
    c.times, c.period, c.timing = times, period, tm
    c.q, c.pelvis = q, pelvis                                    # pelvis: head position in character (root) space
    c.root, c.root_q = root_pos, root_q                          # root trajectory (zero / identity for in-place clips)
    c.scale = s
    c.src_R, c.src_P, c.src_rootT, c.src_Droot = Rs, Ps, rootT, Droot   # kept for validation / drawing
    c.Rt = Rt                                                    # character-space world rotations
    return c


def mirror_source(src, T, R):
    """Mirror a sampled source pose left<->right (reflect X): swap _l/_r nodes, reflect translations and rotations.
    Valid because the Mesh2Motion rest skeleton is mirror symmetric with mirrored bone rolls."""
    swap = np.arange(len(src.names))
    for n, i in src.ix.items():
        if n.endswith('_l'):
            j = src.ix[n[:-2] + '_r']
            swap[i], swap[j] = j, i
    T2, R2 = T[:, swap] * [-1, 1, 1], R[:, swap] * [1, -1, -1, 1]
    return T2, R2


def save_npz(c, tgt, path):
    np.savez_compressed(path, q=c.q.astype(np.float32), pelvis=c.pelvis.astype(np.float32), root=c.root.astype(np.float32), root_q=c.root_q.astype(np.float32),
                        times=c.times, period=c.period, loop=c.loop, root_motion=c.root_motion, bones=np.array(tgt.names))


def main():
    import mhrig
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--convention', default='b', choices=['a', 'b'])
    ap.add_argument('--gender', default='m', choices=['m', 'f'])
    ap.add_argument('--fps', type=float, default=30)
    ap.add_argument('--clips', default='walk,jog,sprint')
    ap.add_argument('--out', default=os.path.join(HERE, 'out', 'npz'))
    a = ap.parse_args()
    src = Source()
    tgt = mhrig.build(a.convention, a.gender)
    os.makedirs(a.out, exist_ok=True)
    names = sorted(f[:-4] for f in os.listdir(os.path.join(src.dir, 'animations'))) if a.clips == 'all' else a.clips.split(',')
    for n in names:
        c = retarget(src, tgt, n, a.fps)
        save_npz(c, tgt, os.path.join(a.out, '%s.%s.npz' % (n, a.convention)))
        print('%-24s frames %4d  period %.3fs  loop %-5s rm %-5s scale %.4f' % (n, len(c.times), c.period, c.loop, c.root_motion, c.scale))


if __name__ == '__main__':
    main()
