"""posematch.py A[:frame] B  -> which frame of clip B best matches the given frame of clip A (root-relative, 19 major joints)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cliplib import *
import numpy as np
MAJOR = ['pelvis', 'spine_02', 'spine_03', 'neck_01', 'head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
MI = [JI[n] for n in MAJOR]
LOWER = [JI[n] for n in ['pelvis', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']]
def rel(c): return c.pos - c.p('root')[:, None, :]
def match(a, fa, b, idx=MI, horizontal_free=False):
    A = rel(Clip(a)) if isinstance(a, str) else a
    B = rel(Clip(b)) if isinstance(b, str) else b
    fa = fa % len(A)
    out = []
    for f in range(len(B)):
        d = A[fa][idx] - B[f][idx]
        if horizontal_free:
            d = d - np.array([d[:, 0].mean(), 0, d[:, 2].mean()])
        n = np.linalg.norm(d, axis=1)
        out.append((n.mean(), n.max()))
    k = int(np.argmin([o[0] for o in out]))
    return k, out[k][0], out[k][1]
if __name__ == '__main__':
    args = sys.argv[1:]
    pairs = [(args[i], args[i + 1]) for i in range(0, len(args) - 1, 2)]
    for a, b in pairs:
        ca, _, fa = a.partition(':')
        fa = int(fa) if fa else 0
        k, m, x = match(ca, fa, b)
        k2, m2, x2 = match(ca, fa, b, LOWER)
        print(f"{ca} f{fa} ~ {b} f{k}: mean {m:.3f} max {x:.3f} m   (legs+pelvis only: f{k2} mean {m2:.3f} max {x2:.3f})")
