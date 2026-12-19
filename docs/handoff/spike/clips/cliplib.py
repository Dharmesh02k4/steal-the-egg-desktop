"""Shared loader for the extracted clip data (data/index.json + data/<clip>.f32)."""
import json, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, 'data')

with open(os.path.join(DATA, 'index.json')) as fh:
    INDEX = json.load(fh)
JOINTS = INDEX['joints']
PARENTS = INDEX['parents']
JI = {n: i for i, n in enumerate(JOINTS)}
J = len(JOINTS)
CLIPS = {c['id']: c for c in INDEX['clips']}
REST_WORLD = np.array(INDEX['skeletonRestWorld'], dtype=np.float64)


class Clip:
    def __init__(self, cid):
        m = CLIPS[cid]
        self.id = cid
        self.meta = m
        self.fps = m['fps']
        self.F = F = m['frames']
        self.duration = m['duration']
        raw = np.fromfile(os.path.join(DATA, cid + '.f32'), dtype='<f4').astype(np.float64)
        o = 0
        self.pos = raw[o:o + F * J * 3].reshape(F, J, 3); o += F * J * 3
        self.wq = raw[o:o + F * J * 4].reshape(F, J, 4); o += F * J * 4
        self.lq = raw[o:o + F * J * 4].reshape(F, J, 4); o += F * J * 4
        self.rootT = raw[o:o + F * 3].reshape(F, 3); o += F * 3
        self.pelvisT = raw[o:o + F * 3].reshape(F, 3); o += F * 3
        assert o == raw.size, (cid, o, raw.size)

    def p(self, name):
        return self.pos[:, JI[name], :]


def quat_rotate(q, v):
    """Rotate vector(s) v by quaternion(s) q (x,y,z,w)."""
    q = np.asarray(q, dtype=np.float64); v = np.asarray(v, dtype=np.float64)
    u = q[..., :3]; w = q[..., 3:4]
    t = 2.0 * np.cross(u, v)
    return v + w * t + np.cross(u, t)
