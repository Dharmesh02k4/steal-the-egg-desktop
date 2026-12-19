"""Verify a track-level mirroring recipe for this skeleton against a geometric mirror of the FK result.

Recipe (per keyframe, local/bone space):
  * swap the tracks of every *_l / *_r joint pair,
  * quaternion (x, y, z, w) -> (x, -y, -z, w) for every joint (root and centre joints included),
  * translation (x, y, z) -> (-x, y, z) for root and pelvis (rest offsets of the other joints are already mirror images).
"""
import sys, os, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cliplib import INDEX, JOINTS, PARENTS, JI, J, Clip, quat_rotate
from analyze import qmul, mirror_pose, MIRROR

REST_T = np.array([INDEX['restLocal'][j]['t'] for j in range(J)], dtype=np.float64)


def fk(lq, root_t, pelvis_t):
    F = lq.shape[0]
    wq = np.zeros((F, J, 4)); wp = np.zeros((F, J, 3))
    for j in range(J):
        t = np.repeat(REST_T[j][None], F, axis=0)
        if JOINTS[j] == 'root': t = root_t
        if JOINTS[j] == 'pelvis': t = pelvis_t
        p = PARENTS[j]
        if p < 0:
            wq[:, j] = lq[:, j]; wp[:, j] = t
        else:
            wq[:, j] = qmul(wq[:, p], lq[:, j]); wp[:, j] = wp[:, p] + quat_rotate(wq[:, p], t)
        wq[:, j] /= np.linalg.norm(wq[:, j], axis=1, keepdims=True)
    return wp


def mirror_tracks(lq, root_t, pelvis_t):
    m = lq[:, MIRROR, :].copy()
    m[..., 1] *= -1; m[..., 2] *= -1
    rt = root_t.copy(); rt[:, 0] *= -1
    pt = pelvis_t.copy(); pt[:, 0] *= -1
    return m, rt, pt


if __name__ == '__main__':
    # rest offsets must be mirror images for the recipe to be exact
    asym = max(np.abs(REST_T[j] * np.array([-1, 1, 1]) - REST_T[MIRROR[j]]).max() for j in range(J) if JOINTS[j].endswith('_l'))
    print('max asymmetry of rest offsets between _l and _r joints (m):', float(asym))
    worst = 0
    for cid in sys.argv[1:] or ['walk', 'strafe-left', 'roll-rm', 'turn-left-90', 'pistol-idle', 'walk-carry', 'death-b', 'crawl-rm', 'dodge-left-rm']:
        c = Clip(cid)
        base = fk(c.lq, c.rootT, c.pelvisT)
        e0 = np.abs(base - c.pos).max()
        mq, rt, pt = mirror_tracks(c.lq, c.rootT, c.pelvisT)
        mir = fk(mq, rt, pt)
        e1 = np.linalg.norm(mir - mirror_pose(c.pos), axis=2).max()
        worst = max(worst, e1)
        print(f'{cid:18s} python-FK vs extract {e0:.2e} m | track-mirror vs geometric mirror {e1:.2e} m')
    print('worst', worst)
