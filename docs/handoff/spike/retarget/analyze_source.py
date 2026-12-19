"""Data-driven facts about the Mesh2Motion rig: hinge axes of elbows/knees, twist ranges, finger activity."""
import sys, os, glob, json
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from glbio import Glb
from quat import q_to_mat, mat_to_q, rot_log, swing_twist, q_mul, q_conj, normalize

np.set_printoptions(precision=4, suppress=True, linewidth=220)
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out/decoded/')
sk = Glb(SRC + 'skeleton.glb')
ni = {n: i for i, n in enumerate(sk.names)}
T0, R0, S0 = sk.rest_local()
Rw0, Pw0 = sk.fk(T0[None], R0[None]); Rw0, Pw0 = Rw0[0], Pw0[0]
acc = {}
twist = {}
fing = {}
maxang = {}
for path in sorted(glob.glob(SRC + 'animations/*.glb')):
    g = Glb(path)
    name = os.path.basename(path)[:-4]
    n = int(round(g.duration() * 24)) + 1
    T, R, S = g.sample(np.arange(n) / 24)
    for b in ('lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r', 'hand_l', 'hand_r', 'upperarm_l', 'upperarm_r', 'foot_l', 'thigh_l', 'ball_l'):
        rel = q_mul(q_conj(R0[ni[b]]), R[:, ni[b]])          # rotation away from the rest local rotation, in the child's frame
        acc.setdefault(b, []).append(rot_log(q_to_mat(rel)))
        sw, tw, ang = swing_twist(rel, [0, 1, 0])             # Blender bones point along local +Y
        twist.setdefault(b, []).append(np.degrees(ang))
    f = [i for n_, i in ni.items() if n_.split('_')[0] in ('thumb', 'index', 'middle', 'ring', 'pinky') and 'leaf' not in n_]
    rel = q_mul(q_conj(R0[f]), R[:, f])
    a = 2 * np.degrees(np.arccos(np.clip(np.abs(rel[..., 3]), 0, 1)))
    fing[name] = (float(a.mean()), float(a.max()), float(np.ptp(a, 0).max()))
print('dominant local rotation axis (child frame, relative to rest) over all clips:')
for b, v in acc.items():
    v = np.concatenate(v)
    mean = v.mean(0)
    u, s, vt = np.linalg.svd(v, full_matrices=False)
    ax = vt[0] * np.sign(vt[0] @ mean)
    print('%-12s mean rotvec(deg)=%s  PC1 axis=%s  var explained=%.3f %.3f %.3f  angle range along PC1 = %.1f .. %.1f deg' % (
        b, np.degrees(mean), ax, *(s ** 2 / (s ** 2).sum()), np.degrees((v @ ax).min()), np.degrees((v @ ax).max())))
print('\ntwist about the bone axis (local +Y), degrees, relative to rest: percentiles 1/50/99, min, max')
for b, v in twist.items():
    v = np.concatenate(v)
    print('%-12s p1=%7.1f p50=%7.1f p99=%7.1f min=%7.1f max=%7.1f' % (b, *np.percentile(v, [1, 50, 99]), v.min(), v.max()))
print('\nrest geometry checks')
for s in 'lr':
    u = Pw0[ni['lowerarm_' + s]] - Pw0[ni['upperarm_' + s]]; f = Pw0[ni['hand_' + s]] - Pw0[ni['lowerarm_' + s]]
    t = Pw0[ni['calf_' + s]] - Pw0[ni['thigh_' + s]]; c = Pw0[ni['foot_' + s]] - Pw0[ni['calf_' + s]]
    print(s, 'elbow bend deg', np.degrees(np.arccos(normalize(u) @ normalize(f))), 'geometric elbow axis', normalize(np.cross(u, f)),
          '| knee bend', np.degrees(np.arccos(normalize(t) @ normalize(c))), 'geometric knee axis', normalize(np.cross(t, c)))
    print(s, 'lowerarm rest world axes X,Y,Z:', Rw0[ni['lowerarm_' + s]][:, 0], Rw0[ni['lowerarm_' + s]][:, 1], Rw0[ni['lowerarm_' + s]][:, 2])
    print(s, 'calf rest world axes X,Y,Z:', Rw0[ni['calf_' + s]][:, 0], Rw0[ni['calf_' + s]][:, 1], Rw0[ni['calf_' + s]][:, 2])
    print(s, 'hand rest world axes X,Y,Z:', Rw0[ni['hand_' + s]][:, 0], Rw0[ni['hand_' + s]][:, 1], Rw0[ni['hand_' + s]][:, 2])
    print(s, 'foot rest world axes X,Y,Z:', Rw0[ni['foot_' + s]][:, 0], Rw0[ni['foot_' + s]][:, 1], Rw0[ni['foot_' + s]][:, 2])
    print(s, 'upperarm len', np.linalg.norm(u), 'lowerarm', np.linalg.norm(f), 'thigh', np.linalg.norm(t), 'calf', np.linalg.norm(c))
act = sorted(fing.items(), key=lambda kv: -kv[1][2])
print('\nfinger activity: clips whose finger joints move by more than 5 deg within the clip:', sum(1 for k, v in fing.items() if v[2] > 5), 'of', len(fing))
print('clips with static fingers (<1 deg range):', sum(1 for k, v in fing.items() if v[2] < 1))
print('most active:', [(k, round(v[2], 1)) for k, v in act[:12]])
print('mean finger deviation from rest, per clip (deg): median %.1f, max %.1f' % (np.median([v[0] for v in fing.values()]), max(v[0] for v in fing.values())))
json.dump(fing, open(os.path.join(HERE, 'out/finger_activity.json'), 'w'))
