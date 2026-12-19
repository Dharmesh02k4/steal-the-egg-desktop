"""Retarget CC0 Mesh2Motion clips onto the game skeleton and pack them into assets/motion.bin.

    git clone --depth 1 https://github.com/scottpetrovic/mesh2motion-app m2m
    node tools/anim/decode_clips.mjs m2m/static/assets/human build/m2m     # undo meshopt compression
    python tools/anim/build.py build/m2m                                    # needs numpy

World space on both sides: metres, +Y up, +Z forward, +X the character's left.
The game skeleton binds with identity rotations (people.glb extras), so a bone's world rotation is

    Rt(b, f) = [Rs(b, f) Rs_rest(b)^T] A(b)^T

where Rs is the source bone's world rotation and A(b) is the smallest rotation that turns the source
bone's rest direction onto the game bone's bind direction (T-pose arms come down to the sides).
"""
import json
import struct
import sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from glbio import Glb                                              # noqa: E402
from quat import normalize, q_to_mat, mat_to_q, q_continuous, rot_between   # noqa: E402

ROOT = HERE.parents[1]
FPS = 30
# Game bone -> (source joint, source joint that gives the bone's direction, game joint that gives it).
MAP = {
    'base': ('pelvis', None, None), 'body': ('spine_02', None, None), 'chest': ('spine_03', None, None),
    'neck': ('neck_01', None, None), 'head': ('head', None, None),
    'uR': ('upperarm_r', 'lowerarm_r', 'lR'), 'lR': ('lowerarm_r', 'hand_r', 'palmR'), 'palmR': ('hand_r', 'middle_01_r', None),
    'uL': ('upperarm_l', 'lowerarm_l', 'lL'), 'lL': ('lowerarm_l', 'hand_l', 'palmL'), 'palmL': ('hand_l', 'middle_01_l', None),
    'thighR': ('thigh_r', 'calf_r', 'kneeR'), 'kneeR': ('calf_r', 'foot_r', 'footR'), 'footR': ('foot_r', None, None),
    'thighL': ('thigh_l', 'calf_l', 'kneeL'), 'kneeL': ('calf_l', 'foot_l', 'footL'), 'footL': ('foot_l', None, None),
}
BONES = list(MAP)
PARENT = {'base': None, 'body': 'base', 'chest': 'body', 'neck': 'chest', 'head': 'neck', 'uR': 'chest', 'lR': 'uR', 'palmR': 'lR',
          'uL': 'chest', 'lL': 'uL', 'palmL': 'lL', 'thighR': 'base', 'kneeR': 'thighR', 'footR': 'kneeR',
          'thighL': 'base', 'kneeL': 'thighL', 'footL': 'kneeL'}
# name in the pack -> (source clip, loop, options). gait: natural ground speed of the source clip in m/s.
CLIPS = {
    'idle': ('idle-a', True, {}),
    'walk': ('walk', True, {'gait': 0.76}),
    'run': ('jog', True, {'gait': 4.72}),
    'sprint': ('sprint', True, {'gait': 7.12}),
    'air': ('jump-air', True, {}),
    'fall': ('freefall', True, {}),
    'land': ('jump-land', False, {'still': True}),
    'crawl': ('crawl', True, {'still': True}),
    'mantle': ('climbup-1m-rm', False, {'root': True}),
    'interact': ('interact', True, {}),
    'dizzy': ('dizzy', True, {}),
    'win': ('victory', True, {}),
    'cheer': ('cheer-two-arms', True, {}),
    'lose': ('tired-hunched', True, {}),
    'power': ('power-up', False, {'still': True}),
    'clap': ('clapping', True, {}),
    'dance': ('dance-simple', True, {}),
    'dab': ('dab', False, {'still': True}),
    'greet': ('greeting', False, {'still': True}),
}


def people():
    raw = (ROOT / 'assets/people.glb').read_bytes()
    n = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + n])
    ex = doc.get('extras') or doc['scenes'][0].get('extras') or doc['asset']['extras']
    return {k: np.array(v) for k, v in ex['joints']['m'].items()}


def sample(g, loop):
    """Local TRS at FPS. Loops return exactly one period without repeating the first frame."""
    dur = g.duration()
    first = g.sample(np.array([0., dur]))
    Pw = g.fk(first[0], first[1])[1]
    closed = np.linalg.norm(Pw[0] - Pw[1], axis=-1).mean() < 0.004
    period = dur if (closed or not loop) else dur + 1 / 24
    n = max(1, round(period * FPS))
    times = np.arange(n if loop else n + 1) * (period / n)
    T, R, _ = g.sample(np.minimum(times, dur))
    if loop and not closed:                                       # ease the open seam back to the first frame
        over = times > dur
        u = (times[over] - dur) * 24
        T[over] += (first[0][0] - T[over]) * u[:, None, None]
        Ra, Rb = R[over], np.broadcast_to(first[1][0], R[over].shape)
        Rb = np.where((Ra * Rb).sum(-1, keepdims=True) < 0, -Rb, Rb)
        R[over] = normalize(Ra + (Rb - Ra) * u[:, None, None])
    return T, R, period


def main(src_dir):
    src = Path(src_dir)
    sk = Glb(src / 'skeleton.glb')
    ix = {n: i for i, n in enumerate(sk.names)}
    T0, R0, _ = sk.rest_local()
    Rw0, Pw0 = (a[0] for a in sk.fk(T0[None], R0[None]))
    J = people()
    hip_t = float(J['base'][1])
    ankle_t = float(J['footL'][1])
    hip_s = float(Pw0[ix['pelvis']][1])
    ankle_s = float((Pw0[ix['foot_l']][1] + Pw0[ix['foot_r']][1]) / 2)
    s = (hip_t - ankle_t) / (hip_s - ankle_s)                     # leg length ratio
    smap = np.array([ix[MAP[b][0]] for b in BONES])
    A = np.tile(np.eye(3), (len(BONES), 1, 1))
    for i, b in enumerate(BONES):
        sj, sc, tc = MAP[b]
        if sc is None:
            continue
        d_src = Pw0[ix[sc]] - Pw0[ix[sj]]
        d_tgt = (J[tc] - J[b]) if tc else np.array([0., -1., 0.])  # hands continue down the forearm
        A[i] = rot_between(d_src, d_tgt)
    C = np.swapaxes(Rw0[smap], -1, -2) @ np.swapaxes(A, -1, -2)  # Rt = Rs C
    par = [BONES.index(PARENT[b]) if PARENT[b] else -1 for b in BONES]
    off = {b: (J[b] - J[PARENT[b]]) if PARENT[b] else J[b] for b in BONES}
    header = {'fps': FPS, 'bones': BONES, 'hip': hip_t, 'clips': {}}
    blobs, at = [], 0
    for name, (file, loop, opt) in CLIPS.items():
        g = Glb(src / 'animations' / (file + '.glb'))
        T, R, period = sample(g, loop)
        F = len(T)
        Rs, Ps = g.fk(T, R)
        root = ix['root']
        if opt.get('root'):                                       # pose relative to the moving root
            rt = T[:, root] - T0[root]
            Ps = Ps - rt[:, None]
        Rt = Rs[:, smap] @ C[None]
        Rl = np.empty_like(Rt)
        for i, p in enumerate(par):
            Rl[:, i] = Rt[:, i] if p < 0 else np.swapaxes(Rt[:, p], -1, -2) @ Rt[:, i]
        q = q_continuous(mat_to_q(Rl))
        pel = Ps[:, ix['pelvis']]
        base = np.stack([s * (pel[:, 0] - Pw0[ix['pelvis']][0]), hip_t + s * (pel[:, 1] - hip_s), s * (pel[:, 2] - Pw0[ix['pelvis']][2])], 1)
        if opt.get('still'):                                      # one-shots keep their travel out of the pelvis
            base[:, [0, 2]] -= np.linspace(base[0, [0, 2]], base[-1, [0, 2]], F)
        # Ground the lower ankle where the source's lower ankle is: proportions differ between the skeletons.
        Pt = np.zeros((F, len(BONES), 3))
        for i, b in enumerate(BONES):
            Pt[:, i] = base if par[i] < 0 else Pt[:, par[i]] + np.einsum('fij,j->fi', Rt[:, par[i]], off[b])
        low_t = np.minimum(Pt[:, BONES.index('footL'), 1], Pt[:, BONES.index('footR'), 1])
        low_s = np.minimum(Ps[:, ix['foot_l'], 1], Ps[:, ix['foot_r'], 1])
        fix = (ankle_t + s * (low_s - ankle_s)) - low_t
        if name not in ('crawl', 'roll', 'getup', 'mantle'):
            base[:, 1] += fix
        info = {'frames': F, 'loop': loop, 'period': round(float(period), 5), 'at': at}
        if opt.get('gait'):                                       # natural speed and left heel strike phase
            fl = Ps[:, ix['foot_l']] - pel
            info['speed'] = round(opt['gait'] * s, 3)          # natural ground speed measured on the source skeleton
            info['strike'] = round(float(np.argmax(fl[:, 2]) / F), 4)
        header['clips'][name] = info
        qi = np.clip(np.round(q * 32767), -32767, 32767).astype('<i2').tobytes()
        bi = (base / hip_t).astype('<f4').tobytes()
        blobs += [qi, bi]
        at += len(qi) + len(bi)
        print('%-9s %-18s frames %3d period %.3f %s' % (name, file, F, period, {k: info[k] for k in ('speed', 'strike') if k in info}))
    js = json.dumps(header, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    out = ROOT / 'assets/motion.bin'
    out.write_bytes(struct.pack('<I', len(js)) + js + b''.join(blobs))
    print(out, out.stat().st_size // 1024, 'KiB')


if __name__ == '__main__':
    main(sys.argv[1])
