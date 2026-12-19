"""Survey of the Mesh2Motion clip library: frame counts, fps, root/pelvis motion, loop closure, scale channels."""
import sys, os, json, glob
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from glbio import Glb
from quat import q_to_mat, rot_angle

M = sys.argv[1] if len(sys.argv) > 1 else '/home/user/scottpetrovic/mesh2motion-app/static/assets/human/'
np.set_printoptions(precision=4, suppress=True, linewidth=220)
sk = Glb(M + 'skeleton.glb')
T0, R0, S0 = sk.rest_local()
rows = []
for path in sorted(glob.glob(M + 'animations/*.glb')):
    g = Glb(path)
    name = os.path.basename(path)[:-4]
    assert g.names == sk.names and g.parent == sk.parent, name
    t0, r0, s0 = g.rest_local()
    restdiff = max(np.abs(t0 - T0).max(), np.abs(np.abs(np.sum(r0 * R0, -1)) - 1).max())
    aname, ch = g.clip()
    times = sorted({round(float(x), 6) for t, _, _ in ch.values() for x in t})
    dur = times[-1]
    dts = np.diff(times)
    fps = 1 / np.median(dts) if len(dts) else 0
    nF = int(round(dur * 24)) + 1
    tt = np.arange(nF) / 24
    T, R, S = g.sample(tt)
    Rw, Pw = g.fk(T, R)
    ni = {n: i for i, n in enumerate(g.names)}
    root, pel = ni['root'], ni['pelvis']
    rootT = np.ptp(T[:, root], 0); rootR = rot_angle(q_to_mat(R[:, root]) @ q_to_mat(R[0, root]).T).max()
    armT = np.abs(T[:, ni['Armature']]).max()
    pelW = Pw[:, pel]
    scl = np.abs(S - 1).max()
    othT = max(np.ptp(T[:, i], 0).max() for i in range(len(g.names)) if i not in (root, pel))
    # loop closure: mean joint distance first vs last frame
    close = np.linalg.norm(Pw[0] - Pw[-1], axis=-1).mean()
    rows.append(dict(name=name, anim=aname, frames=nF, dur=round(dur, 4), fps=round(float(fps), 2), restdiff=float(restdiff),
                     rootT=rootT.round(3).tolist(), rootRdeg=round(float(rootR), 2), pelvisRange=np.ptp(pelW, 0).round(3).tolist(),
                     pelvisNet=(pelW[-1] - pelW[0]).round(3).tolist(), pelvisY=[round(float(pelW[:, 1].min()), 3), round(float(pelW[:, 1].max()), 3)],
                     scaleDev=float(scl), otherT=round(float(othT), 5), close=round(float(close), 4), minY=round(float(Pw[:, :, 1].min()), 3)))
json.dump(rows, open(os.path.join(HERE, 'out', 'survey.json'), 'w'), indent=0)
print('clips', len(rows), 'total frames@24', sum(r['frames'] for r in rows), 'total seconds', round(sum(r['dur'] for r in rows), 1))
print('max restdiff', max(r['restdiff'] for r in rows), 'max scaleDev', max(r['scaleDev'] for r in rows), 'max otherT', max(r['otherT'] for r in rows))
print('fps set', sorted({r['fps'] for r in rows}))
print('%-28s %4s %6s %-22s %6s %-22s %-22s %-14s %6s %6s' % ('clip', 'F', 'dur', 'rootT range', 'rootR', 'pelvis range (world)', 'pelvis net', 'pelvis y', 'close', 'minY'))
for r in rows:
    print('%-28s %4d %6.3f %-22s %6.1f %-22s %-22s %-14s %6.3f %6.3f' % (r['name'], r['frames'], r['dur'], r['rootT'], r['rootRdeg'], r['pelvisRange'], r['pelvisNet'], r['pelvisY'], r['close'], r['minY']))
