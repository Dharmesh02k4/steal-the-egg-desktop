#!/usr/bin/env python
"""Step 2 of the catalogue: per-clip numbers from the world-space joint tracks written by extract.mjs.

    /opt/bpyenv/bin/python analyze.py     -> catalog.json, timelines.json

Conventions measured (see README.md): metres, +Y up, +Z forward, +X = character's left, ground at Y=0.
Heading / yaw is the rotation about +Y in degrees: 0 = facing +Z, +90 = facing +X (a LEFT turn).
"""
import json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cliplib import INDEX, JOINTS, PARENTS, JI, J, CLIPS, REST_WORLD, Clip, quat_rotate, HERE

UP = np.array([0.0, 1.0, 0.0])
ANKLE_REST = float(REST_WORLD[JI['foot_l']][1])       # 0.098 m  (ankle joint height when standing)
BALL_REST = float(REST_WORLD[JI['ball_l']][1])        # 0.015 m
TOE_REST = float(REST_WORLD[JI['ball_leaf_l']][1])    # 0.012 m
THIGH = float(np.linalg.norm(REST_WORLD[JI['thigh_l']] - REST_WORLD[JI['calf_l']]))
CALF = float(np.linalg.norm(REST_WORLD[JI['calf_l']] - REST_WORLD[JI['foot_l']]))
LEG = THIGH + CALF
HIP_H = float(REST_WORLD[JI['thigh_l']][1])
PELVIS_REST_H = float(REST_WORLD[JI['pelvis']][1])

MAJOR = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
         'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
MI = np.array([JI[n] for n in MAJOR])

# contact thresholds
H_BALL = 0.020      # ball joint this close to its standing height  -> grounded
H_ANK = 0.015       # ankle joint this close to its standing height -> grounded (heel phase)
V_VERT = 0.60       # m/s, max vertical speed of the contact point while in contact
V_SLIP_ABS = 0.35   # m/s, max horizontal slip relative to the ground frame
V_SLIP_REL = 0.50   # ... or this fraction of the ground-frame speed, whichever is larger


def mirror_index():
    idx = []
    for n in JOINTS:
        if n.endswith('_l'):
            idx.append(JI[n[:-2] + '_r'])
        elif n.endswith('_r'):
            idx.append(JI[n[:-2] + '_l'])
        else:
            idx.append(JI[n])
    return np.array(idx)


MIRROR = mirror_index()


def mirror_pose(p):
    """Mirror world positions across the sagittal (YZ) plane and swap left/right joints."""
    m = p[..., MIRROR, :].copy()
    m[..., 0] *= -1.0
    return m


def qmul(a, b):
    ax, ay, az, aw = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    bx, by, bz, bw = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    return np.stack([aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw,
                     aw * bw - ax * bx - ay * by - az * bz], axis=-1)


def qconj(q):
    return q * np.array([-1.0, -1.0, -1.0, 1.0])


def bind_world_quats():
    out = np.zeros((J, 4))
    for j in range(J):
        r = np.array(INDEX['restLocal'][j]['r'], dtype=np.float64)
        out[j] = r if PARENTS[j] < 0 else qmul(out[PARENTS[j]], r)
        out[j] /= np.linalg.norm(out[j])
    return out


BIND_WQ = bind_world_quats()


def delta_from_bind(c, joint):
    """World-space rotation that takes the joint from its bind orientation to its animated orientation."""
    return qmul(c.wq[:, JI[joint]], qconj(BIND_WQ[JI[joint]]))


def yaw_deg(v):
    return np.degrees(np.arctan2(v[..., 0], v[..., 2]))


def unwrap_deg(yaw, ok):
    """Unwrap a heading track, holding the last reliable value where ok is False."""
    y = np.array(yaw, dtype=np.float64)
    last = None
    for i in range(len(y)):
        if ok[i]:
            last = y[i]
        elif last is not None:
            y[i] = last
    if last is None:
        return np.zeros_like(y)
    first = y[np.argmax(ok)]
    y[:np.argmax(ok)] = first
    return np.degrees(np.unwrap(np.radians(y)))


def axis_label(yaw):
    a = (yaw + 180.0) % 360.0 - 180.0
    if abs(a) <= 45: return '+Z'
    if abs(a) >= 135: return '-Z'
    return '+X' if a > 0 else '-X'


def rnd(x, n=4):
    if isinstance(x, (list, tuple, np.ndarray)):
        return [rnd(v, n) for v in x]
    if x is None:
        return None
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    if isinstance(x, (int, np.integer)):
        return int(x)
    x = float(x)
    if not math.isfinite(x):
        return None
    return round(x, n)


def runs(mask, cyclic=False):
    """[start, end] (inclusive) runs of True. With cyclic=True a run may wrap (start > end)."""
    n = len(mask)
    if n == 0 or not mask.any():
        return []
    if mask.all():
        return [[0, n - 1]]
    out = []
    i = 0
    while i < n:
        if mask[i]:
            j = i
            while j + 1 < n and mask[j + 1]:
                j += 1
            out.append([i, j])
            i = j + 1
        else:
            i += 1
    if cyclic and len(out) >= 2 and out[0][0] == 0 and out[-1][1] == n - 1:
        out[0][0] = out[-1][0]
        out.pop()
    return out


def fill_gaps(mask, max_gap, min_len, cyclic=False):
    m = mask.copy()
    n = len(m)
    if max_gap > 0:
        for s, e in runs(~m, cyclic):
            length = (e - s) % n + 1
            interior = cyclic or (s > 0 and e < n - 1)
            if length <= max_gap and interior:
                k = s
                for _ in range(length):
                    m[k % n] = True
                    k += 1
    if min_len > 1:
        for s, e in runs(m, cyclic):
            length = (e - s) % n + 1
            if length < min_len:
                k = s
                for _ in range(length):
                    m[k % n] = False
                    k += 1
    return m


def posture(c, f):
    """Coarse posture label for one frame."""
    pel = c.p('pelvis')[f]
    spine = c.p('neck_01')[f] - pel
    tilt = math.degrees(math.acos(max(-1.0, min(1.0, spine[1] / (np.linalg.norm(spine) + 1e-9)))))
    low = float(np.delete(c.pos[f, :, 1], JI['root']).min())      # lowest BODY joint (the root joint itself sits on the ground)
    feet_low = min(c.p('ball_l')[f][1], c.p('ball_r')[f][1], c.p('foot_l')[f][1] - ANKLE_REST + BALL_REST, c.p('foot_r')[f][1] - ANKLE_REST + BALL_REST)
    knees = min(c.p('calf_l')[f][1], c.p('calf_r')[f][1])
    hands = min(c.p('hand_l')[f][1], c.p('hand_r')[f][1])
    if low > 0.12:
        return 'airborne', tilt
    if tilt > 60:
        fwd = quat_rotate(delta_from_bind(c, 'pelvis')[f], np.array([0.0, 0.0, 1.0]))
        if tilt > 120:
            return 'inverted', tilt
        if pel[1] < 0.45:
            return ('prone' if fwd[1] < -0.3 else 'supine' if fwd[1] > 0.3 else 'lying-side'), tilt
        return 'bent-over', tilt
    if pel[1] >= 0.78:
        return 'standing', tilt
    if knees < 0.14 and pel[1] < 0.72:
        return 'kneeling', tilt
    if pel[1] < 0.32:
        return 'sitting', tilt
    if pel[1] < 0.62:
        return 'crouch-deep', tilt
    return 'crouch', tilt


def analyze(cid, anchors):
    c = Clip(cid)
    F, fps = c.F, c.fps
    dt = 1.0 / fps
    pos = c.pos
    man = c.meta['manifest'] or {}
    e = {'id': cid, 'file': c.meta['file'], 'name': c.meta['gltfName'], 'tags': man.get('tags'), 'source': man.get('source'),
         'fps': fps, 'frames': F, 'duration': rnd(c.duration, 5), 'manifest_loop': man.get('loop'), 'manifest_root_motion': man.get('root_motion')}
    tl = {}

    # ------------------------------------------------------------------ root joint
    root = c.p('root')
    root_fwd = quat_rotate(delta_from_bind(c, 'root'), np.array([0.0, 0.0, 1.0]))
    root_up = quat_rotate(delta_from_bind(c, 'root'), UP)
    root_yaw = unwrap_deg(yaw_deg(root_fwd), np.ones(F, bool))
    root_rng = root.max(axis=0) - root.min(axis=0)
    root_animated = bool(root_rng.max() > 0.005 or (root_yaw.max() - root_yaw.min()) > 0.5)
    e['root'] = {
        'animated': root_animated,
        'start': rnd(root[0]), 'net': rnd(root[-1] - root[0]), 'range': rnd(root_rng),
        'path_len_xz': rnd(float(np.linalg.norm(np.diff(root[:, [0, 2]], axis=0), axis=1).sum())),
        'yaw_start_deg': rnd(root_yaw[0], 2), 'yaw_net_deg': rnd(root_yaw[-1] - root_yaw[0], 2),
        'tilt_max_deg': rnd(float(np.degrees(np.arccos(np.clip(root_up[:, 1], -1, 1))).max()), 2),
        'constant_offset': bool((not root_animated) and np.linalg.norm(root[0]) > 0.005),
    }

    # Positions relative to the root joint (root translation and yaw removed) = what the mesh does
    # when the game extracts root motion.
    cy, sy = np.cos(np.radians(-root_yaw)), np.sin(np.radians(-root_yaw))
    d = pos - root[:, None, :]
    rel = np.empty_like(d)
    rel[..., 0] = d[..., 0] * cy[:, None] + d[..., 2] * sy[:, None]
    rel[..., 1] = d[..., 1]
    rel[..., 2] = -d[..., 0] * sy[:, None] + d[..., 2] * cy[:, None]

    # ------------------------------------------------------------------ pelvis track and headings
    pel = c.p('pelvis')
    left = c.p('thigh_l') - c.p('thigh_r')
    hip_fwd = np.cross(left, UP)
    hip_ok = (np.hypot(hip_fwd[:, 0], hip_fwd[:, 2]) / (np.linalg.norm(left, axis=1) + 1e-9)) > 0.5
    pel_yaw = unwrap_deg(yaw_deg(hip_fwd), hip_ok)
    sh = c.p('upperarm_l') - c.p('upperarm_r')
    sh_fwd = np.cross(sh, UP)
    sh_ok = (np.hypot(sh_fwd[:, 0], sh_fwd[:, 2]) / (np.linalg.norm(sh, axis=1) + 1e-9)) > 0.5
    chest_yaw = unwrap_deg(yaw_deg(sh_fwd), sh_ok)
    head_fwd = quat_rotate(delta_from_bind(c, 'head'), np.array([0.0, 0.0, 1.0]))
    head_yaw0 = float(yaw_deg(head_fwd[0]))
    head_pitch0 = float(np.degrees(np.arcsin(np.clip(head_fwd[0, 1], -1, 1))))
    toes0 = 0.5 * ((c.p('ball_l')[0] - c.p('foot_l')[0]) + (c.p('ball_r')[0] - c.p('foot_r')[0]))
    pel_xz = pel[:, [0, 2]]
    exc = np.linalg.norm(pel_xz - pel_xz[0], axis=1)
    net_xz = pel_xz[-1] - pel_xz[0]
    e['pelvis'] = {
        'start': rnd(pel[0]), 'end': rnd(pel[-1]),
        'net_xz': rnd(net_xz), 'net_dist_xz': rnd(float(np.linalg.norm(net_xz))),
        'path_len_xz': rnd(float(np.linalg.norm(np.diff(pel_xz, axis=0), axis=1).sum())),
        'max_excursion_xz': rnd(float(exc.max())),
        'range_x': rnd([pel[:, 0].min(), pel[:, 0].max()]), 'range_z': rnd([pel[:, 2].min(), pel[:, 2].max()]),
        'height_min': rnd(pel[:, 1].min()), 'height_max': rnd(pel[:, 1].max()), 'height_mean': rnd(pel[:, 1].mean()),
        'height_start': rnd(pel[0, 1]), 'height_end': rnd(pel[-1, 1]),
        'height_min_frame': int(pel[:, 1].argmin()), 'height_max_frame': int(pel[:, 1].argmax()),
        'yaw_start_deg': rnd(pel_yaw[0], 1), 'yaw_end_deg': rnd(pel_yaw[-1], 1), 'yaw_net_deg': rnd(pel_yaw[-1] - pel_yaw[0], 1),
        'yaw_range_deg': rnd([pel_yaw.min(), pel_yaw.max()], 1),
    }
    e['facing0'] = {
        'pelvis_yaw_deg': rnd(pel_yaw[0], 1), 'chest_yaw_deg': rnd(chest_yaw[0], 1), 'head_yaw_deg': rnd(head_yaw0, 1),
        'head_pitch_deg': rnd(head_pitch0, 1), 'toes_yaw_deg': rnd(float(yaw_deg(toes0)), 1),
        'forward_axis': axis_label(float(pel_yaw[0])) if hip_ok[0] else None,
        'reliable': bool(hip_ok[0]),
    }

    # ------------------------------------------------------------------ motion type
    net_world = pos[-1, JI['pelvis']] - pos[0, JI['pelvis']]
    if root_animated and (root_rng[[0, 2]].max() > 0.05 or abs(root_yaw[-1] - root_yaw[0]) > 5 or root_rng[1] > 0.05):
        mtype = 'root-motion (root joint)'
    elif float(np.linalg.norm(net_xz)) > 0.15:
        mtype = 'travel baked in pelvis'
    elif float(exc.max()) > 0.30:
        mtype = 'in-place with pelvis excursion'
    else:
        mtype = 'in-place'
    e['motion_type'] = mtype
    e['net_displacement'] = rnd(net_world)
    e['net_heading_change_deg'] = rnd((pel_yaw[-1] - pel_yaw[0]) if hip_ok[0] and hip_ok[-1] else float('nan'), 1)

    # ------------------------------------------------------------------ loop closure (on root-relative pose)
    q = rel
    loop = {}
    if F >= 4:
        step_first = q[1] - q[0]
        step_last = q[-1] - q[-2]
        wrap = q[0] - q[-1]
        gap = np.linalg.norm(wrap, axis=1)
        steps = np.linalg.norm(np.diff(q, axis=0), axis=2).max(axis=1)           # per-interval max joint step
        acc = np.linalg.norm(q[2:] - 2 * q[1:-1] + q[:-2], axis=2).max(axis=1)     # internal second differences
        A = float(acc.max()) if len(acc) else 0.0
        u = 0.5 * (step_first + step_last)
        uu = float((u * u).sum())
        delta = float((wrap * u).sum() / uu) if uu > 1e-10 else 0.0
        resid = float(np.linalg.norm(wrap - delta * u, axis=1).max())
        dv = float(np.linalg.norm(step_first - step_last, axis=1).max() * fps)
        a_closed = float(np.linalg.norm(step_first - step_last, axis=1).max())
        a_open = float(max(np.linalg.norm(wrap - step_last, axis=1).max(), np.linalg.norm(step_first - wrap, axis=1).max()))
        gap_max = float(gap.max())
        med_step = float(np.median(steps))
        u_max = float(np.linalg.norm(u, axis=1).max())
        nu = float(np.sqrt(uu))
        rho_open = float(np.linalg.norm(wrap - u) / nu) if nu > 1e-9 else 0.0     # relative mismatch of "wrap = one normal frame step"
        extent = float(np.linalg.norm(q.max(axis=0) - q.min(axis=0), axis=1).max())   # largest joint excursion over the clip
        static = bool(extent < 0.010)
        if static:
            ltype = 'static pose'
        elif 0.6 <= delta <= 1.5 and rho_open <= 0.5 and gap_max <= 2.5 * u_max + 1e-4:
            ltype = 'open'                      # last frame is one step BEFORE the first: period = F frames
        elif gap_max <= 0.006:
            ltype = 'closed'                    # last frame duplicates the first: period = F-1 frames
        elif 0.5 <= delta <= 2.0 and rho_open <= 1.3 and gap_max <= 2.5 * u_max:
            ltype = 'open'
        elif gap_max <= max(0.02, 0.25 * u_max):
            ltype = 'closed'
        elif gap_max <= 0.10:
            ltype = 'near-loop'                 # returns to within 10 cm of the start pose: loop only with a cross-fade
        else:
            ltype = 'one-shot'
        seam_acc = {'closed': a_closed, 'open': a_open, 'near-loop': a_closed}.get(ltype)
        hitch = (seam_acc / A) if (seam_acc is not None and A > 1e-6) else None
        if ltype == 'static pose':
            quality = 'A'
        elif ltype == 'one-shot':
            quality = None
        elif ltype == 'near-loop':
            quality = 'C'
        elif ltype == 'open':
            quality = 'A' if (rho_open <= 0.5 and (hitch is None or hitch <= 1.5)) else 'B' if rho_open <= 1.0 else 'C'
        else:
            quality = 'A' if (gap_max <= 0.006 and (hitch is None or hitch <= 1.5)) else 'B' if (gap_max <= 0.02 and (hitch is None or hitch <= 3.0)) else 'C'
        period_frames = (F - 1) if ltype in ('closed', 'near-loop', 'static pose') else (F if ltype == 'open' else None)
        loop = {
            'type': ltype, 'quality': quality,
            'period_frames': period_frames, 'period_s': rnd(period_frames / fps, 5) if period_frames else None,
            'seam_gap_max_m': rnd(gap_max), 'seam_gap_mean_m': rnd(float(gap.mean())),
            'seam_gap_world_max_m': rnd(float(np.linalg.norm(pos[0] - pos[-1], axis=1).max())),
            'seam_velocity_mismatch_ms': rnd(dv, 3),
            'first_step_speed_ms': rnd(float(np.linalg.norm(step_first, axis=1).max() * fps), 3),
            'last_step_speed_ms': rnd(float(np.linalg.norm(step_last, axis=1).max() * fps), 3),
            'seam_delta_frames': rnd(delta, 2), 'seam_residual_m': rnd(resid),
            'seam_accel_closed_m': rnd(a_closed), 'seam_accel_open_m': rnd(a_open), 'internal_accel_max_m': rnd(A),
            'hitch_ratio': rnd(hitch, 2), 'median_step_m': rnd(med_step), 'seam_open_mismatch': rnd(rho_open, 2), 'joint_extent_max_m': rnd(extent),
        }
    else:
        steps = np.linalg.norm(np.diff(q, axis=0), axis=2).max(axis=1) if F > 1 else np.zeros(0)
        static = bool(F < 2 or float(np.linalg.norm(q.max(axis=0) - q.min(axis=0), axis=1).max()) < 0.010)
        loop = {'type': 'static pose' if static else 'one-shot', 'quality': 'A' if static else None, 'period_frames': F - 1 if static else None,
                'period_s': rnd((F - 1) / fps, 5) if static else None,
                'seam_gap_max_m': rnd(float(np.linalg.norm(q[0] - q[-1], axis=1).max()))}
    e['loop'] = loop
    ltype = loop['type']
    cyclic = ltype in ('closed', 'near-loop', 'open', 'static pose')
    N = loop['period_frames'] if cyclic else F          # frames in the cyclic sequence
    if cyclic and N < 2:
        cyclic, N = False, F

    # ------------------------------------------------------------------ foot contacts (world space)
    # A foot is "grounded" when its ball joint or ankle joint is within a few cm of its standing height.
    # It is "in contact" over a frame interval when it is grounded at both ends, hardly moves vertically
    # and moves WITH the ground: for in-place locomotion the ground slides under the body at -travel
    # velocity, so the planted foot moves at that velocity (first estimated as the median over all
    # grounded intervals); for static or root-motion clips that velocity is ~0.
    def cyc(a):
        return a[:N] if cyclic else a

    nxt = (lambda a: np.roll(a, -1, axis=0)) if cyclic else (lambda a: np.concatenate([a[1:], a[-1:]], axis=0))
    nI = N if cyclic else N - 1                       # number of frame intervals
    feet = {}
    stack = []
    for s in 'lr':
        ank = cyc(c.p('foot_' + s)); ball = cyc(c.p('ball_' + s))
        ha = ank[:, 1] - ANKLE_REST; hb = ball[:, 1] - BALL_REST
        g_ball = hb < H_BALL; g_ank = ha < H_ANK
        grounded = g_ball | g_ank
        d_ball = (nxt(ball) - ball)[:nI]; d_ank = (nxt(ank) - ank)[:nI]
        gb2 = (g_ball & nxt(g_ball))[:nI]; ga2 = (g_ank & nxt(g_ank))[:nI]; both = (grounded & nxt(grounded))[:nI]
        vel = np.where(gb2[:, None], d_ball, np.where(ga2[:, None], d_ank, d_ball)) * fps    # contact-point velocity
        feet[s] = dict(ha=ha, hb=hb, grounded=grounded, both=both, vel=vel)
        stack.append(vel[both & (np.abs(vel[:, 1]) <= V_VERT)])
    stack = np.concatenate(stack, axis=0)
    vg0 = np.array([np.median(stack[:, 0]), 0.0, np.median(stack[:, 2])]) if len(stack) >= 2 else np.zeros(3)
    g0 = float(np.linalg.norm(vg0))
    ghat = vg0 / g0 if g0 > 1e-9 else np.zeros(3)
    max_gap = max(1, int(round(0.045 * fps)))
    min_len = max(2, int(round(0.07 * fps)))
    for s in 'lr':
        f_ = feet[s]
        v = f_['vel']
        ok = f_['both'] & (np.abs(v[:, 1]) <= V_VERT)
        if g0 >= 0.2:
            along = v @ ghat
            perp = np.linalg.norm((v - along[:, None] * ghat)[:, [0, 2]], axis=1)
            ok &= (along >= 0.25 * g0) & (along <= 2.0 * g0 + 0.3) & (perp <= max(V_SLIP_ABS, V_SLIP_REL * g0))
        else:
            ok &= np.linalg.norm(v[:, [0, 2]], axis=1) <= V_SLIP_ABS
        cm = np.zeros(N, bool)
        idx = np.nonzero(ok)[0]
        cm[idx] = True
        cm[(idx + 1) % N if cyclic else np.minimum(idx + 1, N - 1)] = True
        f_['contact'] = fill_gaps(cm, max_gap, min_len, cyclic)
        # interval-level mask after gap filling: both ends in contact
        f_['iv'] = (f_['contact'] & nxt(f_['contact']))[:nI] & f_['both']
    cl, cr = feet['l']['contact'], feet['r']['contact']
    pelc = cyc(pel)
    dpel = (nxt(pelc) - pelc)[:nI] * fps
    acc = np.concatenate([feet[s]['vel'][feet[s]['iv']] for s in 'lr'], axis=0)
    accr = np.concatenate([(feet[s]['vel'] - dpel)[feet[s]['iv']] for s in 'lr'], axis=0)
    vg = acc.mean(axis=0) if len(acc) else np.zeros(3)
    vg[1] = 0.0
    vrel = accr.mean(axis=0) if len(accr) else np.zeros(3)
    along_all = (acc @ (vg / np.linalg.norm(vg))) if (len(acc) and np.linalg.norm(vg) > 1e-6) else np.zeros(len(acc))
    # Natural ("intended") ground speed = ground travel per cycle / cycle time. Per frame interval the ground
    # velocity is the mean velocity of the feet in contact. Intervals where a foot is at ground height but not
    # moving with the ground are (a) skipped in run-type gaits (that is the flight phase / a skating landing
    # frame) and (b) kept at their own slow value in walk-type gaits (eased, hand-keyed stance ends).
    height_grounded = feet['l']['grounded'] | feet['r']['grounded']
    run_type = bool((~height_grounded).mean() > 0.05)
    gk = np.full(nI, np.nan)
    if np.linalg.norm(vg) > 1e-6:
        gh = vg / np.linalg.norm(vg)
        al = {s: feet[s]['vel'] @ gh for s in 'lr'}
        for k in range(nI):
            acc_k = [al[s][k] for s in 'lr' if feet[s]['iv'][k]]
            if acc_k:
                gk[k] = float(np.mean(acc_k))
            elif not run_type:
                slow = [al[s][k] for s in 'lr' if feet[s]['both'][k] and abs(feet[s]['vel'][k, 1]) <= V_VERT]
                if slow:
                    gk[k] = float(max(slow))
    covered = float(np.mean(~np.isnan(gk))) if nI else 0.0
    cycle_speed = float(np.nanmean(gk)) if covered > 0 else 0.0
    stance_median = float(np.median(along_all)) if len(along_all) else 0.0
    gdir = (vg / np.linalg.norm(vg)) if np.linalg.norm(vg) > 1e-6 else np.zeros(3)
    vg_natural = gdir * cycle_speed                     # ground-frame velocity used for the headline speed

    def strikes(mask):
        return [r[0] for r in runs(mask, cyclic) if not (mask.all())]

    def lifts(mask):
        return [r[1] for r in runs(mask, cyclic) if not (mask.all())]

    BODY = [j for j in range(J) if JOINTS[j] != 'root']          # the root joint sits at y=0 in every non-RM clip: never count it as 'body'
    low_all = cyc(pos)[:, BODY, 1].min(axis=1)
    airborne = (~feet['l']['grounded']) & (~feet['r']['grounded']) & (low_all > 0.06)
    span = float(N if cyclic else max(1, N - 1))
    con = {
        'cyclic_frames': N if cyclic else None,
        'L': runs(cl, cyclic), 'R': runs(cr, cyclic),
        'duty_L': rnd(float(cl.mean()), 3), 'duty_R': rnd(float(cr.mean()), 3),
        'double_support_frac': rnd(float((cl & cr).mean()), 3), 'no_foot_contact_frac': rnd(float(((~cl) & (~cr)).mean()), 3),
        'airborne_frac': rnd(float(airborne.mean()), 3), 'airborne': runs(airborne, cyclic),
        'strike_frames_L': strikes(cl), 'strike_frames_R': strikes(cr), 'liftoff_frames_L': lifts(cl), 'liftoff_frames_R': lifts(cr),
        'strike_phase_L': rnd([k / span for k in strikes(cl)], 3), 'strike_phase_R': rnd([k / span for k in strikes(cr)], 3),
        'liftoff_phase_L': rnd([k / span for k in lifts(cl)], 3), 'liftoff_phase_R': rnd([k / span for k in lifts(cr)], 3),
        'both_feet_planted_whole_clip': bool(cl.all() and cr.all()),
        'ground_frame_velocity': rnd(vg, 3), 'stance_intervals': int(len(acc)),
        'stance_speed_mean': rnd(float(np.linalg.norm(vg)), 3),
        'stance_speed_min': rnd(float(along_all.min()) if len(along_all) else 0.0, 3),
        'stance_speed_max': rnd(float(along_all.max()) if len(along_all) else 0.0, 3),
        'stance_speed_rel_pelvis': rnd(float(np.linalg.norm(vrel[[0, 2]])), 3),
        'stance_speed_median': rnd(stance_median, 3),
        'cycle_travel_speed': rnd(cycle_speed, 3), 'cycle_ground_coverage': rnd(covered, 3), 'run_type': run_type,
        'foot_min_height_L': rnd(float(min(feet['l']['ha'].min(), feet['l']['hb'].min())), 3),
        'foot_min_height_R': rnd(float(min(feet['r']['ha'].min(), feet['r']['hb'].min())), 3),
    }
    e['contacts'] = con

    # ------------------------------------------------------------------ locomotion estimate
    dur_eff = (N / fps) if cyclic else c.duration
    # mean pelvis velocity: zero for an in-place cycle; net displacement / time when travel is authored
    if cyclic and not root_animated:
        pel_mean_v = np.zeros(3)
    else:
        pel_mean_v = (pos[-1, JI['pelvis']] - pos[0, JI['pelvis']]) / max(c.duration, 1e-6)
    travel = pel_mean_v - vg_natural
    travel[1] = 0.0
    speed = float(np.linalg.norm(travel))
    nL, nR = len(strikes(cl)), len(strikes(cr))
    upright = bool(pel[:, 1].mean() > 0.40)
    if not upright:
        # prone / crawling / lying: the feet drag along the ground, so foot contacts say nothing about travel
        travel = pel_mean_v.copy(); travel[1] = 0.0
        speed = float(np.linalg.norm(travel))
    is_loco = bool(cyclic and speed > 0.25 and nL >= 1 and nR >= 1 and len(acc) >= 2 and upright)
    travel_yaw = float(yaw_deg(travel)) if speed > 1e-6 else None
    rel_dir = None
    label = None
    if travel_yaw is not None and hip_ok[0]:
        rel_dir = (travel_yaw - float(pel_yaw[0]) + 180.0) % 360.0 - 180.0
    if travel_yaw is not None:
        ty = (travel_yaw + 180.0) % 360.0 - 180.0      # direction in the clip's root frame (+Z = forward)
        label = 'forward' if abs(ty) <= 45 else 'backward' if abs(ty) >= 135 else ('left' if ty > 0 else 'right')
    phase_peak = None
    asym = None
    if is_loco and cyclic and speed > 1e-6:
        tdir = travel / speed
        dlr = ((cyc(c.p('foot_l')) - cyc(c.p('foot_r'))) @ tdir)
        k = np.arange(N)
        z = (dlr * np.exp(-2j * np.pi * k / N)).sum()
        phase_peak = float((np.angle(z) / (2 * np.pi)) % 1.0)       # phase at which the left foot is furthest ahead (1st harmonic)
        half = cyc(rel)
        if N % 2 == 0:
            other = np.roll(half, -N // 2, axis=0)
        else:
            other = 0.5 * (np.roll(half, -(N // 2), axis=0) + np.roll(half, -(N // 2 + 1), axis=0))
        asym = float(np.linalg.norm(half[:, MI] - mirror_pose(other)[:, MI], axis=2).mean())
    flight = run_type
    e['locomotion'] = {
        'is_locomotion_cycle': is_loco,
        'ground_speed_ms': rnd(speed, 3), 'travel_velocity': rnd(travel, 3),
        'travel_yaw_deg': rnd(travel_yaw, 1), 'travel_rel_pelvis_facing_deg': rnd(rel_dir, 1), 'direction': label if speed > 0.25 else None,
        'speed_in_leg_lengths_per_s': rnd(speed / LEG, 3),
        'cycle_s': rnd(dur_eff, 4) if (is_loco and cyclic) else None,
        'steps_per_cycle': (nL + nR) if is_loco else None,
        'cadence_steps_per_s': rnd((nL + nR) / dur_eff, 3) if is_loco and dur_eff > 0 else None,
        'stride_length_m': rnd(speed * dur_eff / max(1, nL), 3) if (is_loco and cyclic) else None,
        'gait': ('run (flight phase)' if flight else 'walk (double support)') if is_loco else None,
        'phase_left_foot_ahead_peak': rnd(phase_peak, 3), 'half_cycle_mirror_error_m': rnd(asym, 4),
        'stance_speed_uniformity': rnd((con['stance_speed_max'] - con['stance_speed_min']) / con['stance_speed_mean'], 2) if con['stance_speed_mean'] > 0.05 else None,
    }

    # ------------------------------------------------------------------ extremes
    hl, hr = c.p('hand_l'), c.p('hand_r')
    vel_all = np.linalg.norm(np.diff(pos, axis=0), axis=2) * fps if F > 1 else np.zeros((1, J))
    vl = vel_all[:, JI['hand_l']]; vr = vel_all[:, JI['hand_r']]
    chest = c.p('spine_03')
    fwd0 = np.array([math.sin(math.radians(float(pel_yaw[0]))), 0.0, math.cos(math.radians(float(pel_yaw[0])))])
    reach_l = ((hl - chest) @ fwd0); reach_r = ((hr - chest) @ fwd0)
    e['hands'] = {
        'max_height': rnd(float(max(hl[:, 1].max(), hr[:, 1].max()))),
        'L_max_height': rnd(float(hl[:, 1].max())), 'L_max_height_frame': int(hl[:, 1].argmax()),
        'R_max_height': rnd(float(hr[:, 1].max())), 'R_max_height_frame': int(hr[:, 1].argmax()),
        'L_min_height': rnd(float(hl[:, 1].min())), 'R_min_height': rnd(float(hr[:, 1].min())),
        'L_height_start': rnd(float(hl[0, 1])), 'R_height_start': rnd(float(hr[0, 1])),
        'L_max_speed_ms': rnd(float(vl.max()), 2), 'L_max_speed_frame': int(vl.argmax()),
        'R_max_speed_ms': rnd(float(vr.max()), 2), 'R_max_speed_frame': int(vr.argmax()),
        'L_max_forward_reach': rnd(float(reach_l.max())), 'L_max_forward_reach_frame': int(reach_l.argmax()),
        'R_max_forward_reach': rnd(float(reach_r.max())), 'R_max_forward_reach_frame': int(reach_r.argmax()),
    }
    head = c.p('head')
    e['head'] = {'min_height': rnd(float(head[:, 1].min())), 'max_height': rnd(float(head[:, 1].max())), 'height_start': rnd(float(head[0, 1])), 'height_end': rnd(float(head[-1, 1]))}
    bpos = pos[:, BODY]
    e['bounds'] = {'min': rnd(bpos.reshape(-1, 3).min(axis=0), 3), 'max': rnd(bpos.reshape(-1, 3).max(axis=0), 3), 'lowest_joint_height': rnd(float(bpos[:, :, 1].min()), 3),
                   'lowest_joint_height_frame': int(bpos[:, :, 1].min(axis=1).argmin()), 'highest_lowest_joint_height': rnd(float(bpos[:, :, 1].min(axis=1).max()), 3)}

    # ------------------------------------------------------------------ activity per body part
    def travel_from_start(name):
        p = rel[:, JI[name]]
        return float(np.linalg.norm(p - p[0], axis=1).max())

    def path_rel_pelvis(name):
        p = rel[:, JI[name]] - rel[:, JI['pelvis']]
        return float(np.linalg.norm(np.diff(p, axis=0), axis=1).sum()) if F > 1 else 0.0

    feet_travel = max(travel_from_start('ball_l'), travel_from_start('ball_r'), travel_from_start('foot_l'), travel_from_start('foot_r'))
    al, ar = path_rel_pelvis('hand_l'), path_rel_pelvis('hand_r')
    e['activity'] = {
        'feet_max_travel_m': rnd(feet_travel, 3), 'feet_static': bool(feet_travel < 0.03),
        'pelvis_max_travel_m': rnd(travel_from_start('pelvis'), 3),
        'hand_L_path_m': rnd(al, 3), 'hand_R_path_m': rnd(ar, 3),
        'head_path_m': rnd(path_rel_pelvis('head'), 3),
        'dominant_hand': 'R' if ar > 1.5 * al + 0.05 else 'L' if al > 1.5 * ar + 0.05 else 'both' if max(al, ar) > 0.15 else 'none',
        'max_joint_speed_ms': rnd(float(vel_all.max()), 2), 'mean_major_joint_speed_ms': rnd(float(vel_all[:, MI].mean()), 3),
    }
    still = (vel_all.max(axis=1) < 0.06) if F > 1 else np.ones(1, bool)
    head_still = 0
    for v in still:
        if v: head_still += 1
        else: break
    tail_still = 0
    for v in still[::-1]:
        if v: tail_still += 1
        else: break
    e['holds'] = {'static_head_frames': int(head_still), 'static_tail_frames': int(tail_still)}

    # ------------------------------------------------------------------ start / end poses
    def pose_block(f):
        p = rel[f]
        lab, tilt = posture(c, f)
        b = {'posture': lab, 'torso_tilt_deg': rnd(tilt, 1), 'pelvis_height': rnd(float(pos[f, JI['pelvis'], 1]))}
        best = None
        for name, ap in anchors.items():
            dd = np.linalg.norm(p[MI] - ap[MI], axis=1)
            b['d_' + name + '_mean'] = rnd(float(dd.mean()))
            b['d_' + name + '_max'] = rnd(float(dd.max()))
            if name != 'rest' and (best is None or dd.mean() < best[1]):
                best = (name, float(dd.mean()))
        b['near_idle'] = bool(b['d_idle-a_mean'] <= 0.06 and b['d_idle-a_max'] <= 0.16)
        b['near_rest'] = bool(b['d_rest_mean'] <= 0.06 and b['d_rest_max'] <= 0.16)
        b['nearest_anchor'] = best[0] if best else None
        b['nearest_anchor_mean_m'] = rnd(best[1]) if best else None
        return b

    e['start_pose'] = pose_block(0)
    e['end_pose'] = pose_block(F - 1)

    # ------------------------------------------------------------------ events
    ev = {}
    air = np.zeros(F, bool)
    air[:N] = airborne
    ar_runs = runs(air[:N], cyclic)
    if ar_runs:
        longest = max(ar_runs, key=lambda r: (r[1] - r[0]) % N)
        ev['takeoff_frame'] = int(longest[0]); ev['landing_frame'] = int((longest[1] + 1) % N if cyclic else min(F - 1, longest[1] + 1))
        ev['flight_time_s'] = rnd((((longest[1] - longest[0]) % N) + 1) / fps, 3)
    ev['pelvis_apex_frame'] = int(pel[:, 1].argmax()); ev['pelvis_apex_gain_m'] = rnd(float(pel[:, 1].max() - pel[0, 1]))
    ev['pelvis_lowest_frame'] = int(pel[:, 1].argmin()); ev['pelvis_drop_m'] = rnd(float(pel[0, 1] - pel[:, 1].min()))
    e['events'] = ev

    # ------------------------------------------------------------------ per-frame timeline (for trimming decisions)
    cfull = np.zeros((2, F), bool)
    cfull[0, :N] = cl; cfull[1, :N] = cr
    if cyclic and N < F:
        cfull[:, N:] = cfull[:, :F - N]
    tl = {
        'pelvis_y': rnd(pel[:, 1], 3), 'pelvis_x': rnd(pel[:, 0], 3), 'pelvis_z': rnd(pel[:, 2], 3),
        'root_x': rnd(root[:, 0], 3), 'root_y': rnd(root[:, 1], 3), 'root_z': rnd(root[:, 2], 3), 'root_yaw': rnd(root_yaw, 1),
        'pelvis_yaw': rnd(pel_yaw, 1),
        'contact_L': ''.join('1' if v else '0' for v in cfull[0]), 'contact_R': ''.join('1' if v else '0' for v in cfull[1]),
        'hand_L_y': rnd(hl[:, 1], 3), 'hand_R_y': rnd(hr[:, 1], 3), 'head_y': rnd(head[:, 1], 3),
        'lowest_y': rnd(pos[:, BODY, 1].min(axis=1), 3),
        'max_joint_speed': rnd(np.concatenate([vel_all.max(axis=1), vel_all.max(axis=1)[-1:]]) if F > 1 else [0.0], 2),
        'hand_L_speed': rnd(np.concatenate([vl, vl[-1:]]) if F > 1 else [0.0], 2), 'hand_R_speed': rnd(np.concatenate([vr, vr[-1:]]) if F > 1 else [0.0], 2),
    }
    return e, tl, rel


def main():
    # anchor poses (root-relative == world for these in-place clips)
    anchor_ids = ['idle-a', 'idle-subtle', 'pistol-idle', 'pistol-idle-aim', 'pistol-aim-neutral', 'crouch-idle', 'fighting-idle',
                  'rifle-idle', 'one-hand-weapon-idle', 'idle-sword', 'idle-shield', 'idle-hurt', 'idle-foldarms', 'kneel@end',
                  'levitate-idle', 'jump-air', 'zombie-idle', 'slide', 'spell-simple-idle', 'ninjajump-idle', 'crawl', 'sitting-idle', 'polearm-idle', 'idle-torch', 'idle-lantern']
    anchors = {'rest': REST_WORLD.copy()}
    for a in anchor_ids:
        cid, _, which = a.partition('@')
        cc = Clip(cid)
        anchors[a] = cc.pos[-1 if which == 'end' else 0].copy()
    catalog, timelines, firsts, lasts = [], {}, {}, {}
    for cid in sorted(CLIPS):
        e, tl, rel = analyze(cid, anchors)
        catalog.append(e); timelines[cid] = tl
        firsts[cid] = rel[0]; lasts[cid] = rel[-1]
    ids = [e['id'] for e in catalog]
    # ---- chains: end pose of A ~ start pose of B (root-relative), and mirror pairs
    Fm = np.stack([firsts[i][MI] for i in ids]); Lm = np.stack([lasts[i][MI] for i in ids])
    D = np.linalg.norm(Lm[:, None] - Fm[None], axis=3)          # [A_end, B_start, joint]
    Dmean, Dmax = D.mean(axis=2), D.max(axis=2)
    for a, e in enumerate(catalog):
        order = np.argsort(Dmean[a])
        e['chains_into'] = [{'clip': ids[b], 'mean_m': rnd(float(Dmean[a, b])), 'max_m': rnd(float(Dmax[a, b]))} for b in order[:8] if Dmean[a, b] <= 0.05]
    # mirror pairs: same frame count and mirrored pose track matches
    by_frames = {}
    for e in catalog:
        by_frames.setdefault((e['frames'], e['fps']), []).append(e['id'])
    cache = {}
    def relpos(cid):
        if cid not in cache:
            cc = Clip(cid)
            cache[cid] = cc.pos - cc.p('root')[:, None, :] * np.array([1, 0, 1.0])
        return cache[cid]
    byid = {e['id']: e for e in catalog}
    for e in catalog:
        e['mirror_of'] = []
        e['same_pose_track_as'] = []
    for key, group in by_frames.items():
        if len(group) < 2:
            continue
        for i, a in enumerate(group):
            pa = relpos(a)
            for b in group[i + 1:]:
                pb = relpos(b)
                dm = float(np.linalg.norm(pa[:, MI] - mirror_pose(pb)[:, MI], axis=2).mean())
                ds = float(np.linalg.norm(pa[:, MI] - pb[:, MI], axis=2).mean())
                if dm < 0.02:
                    byid[a]['mirror_of'].append({'clip': b, 'mean_m': rnd(dm)}); byid[b]['mirror_of'].append({'clip': a, 'mean_m': rnd(dm)})
                if ds < 0.005:
                    byid[a]['same_pose_track_as'].append({'clip': b, 'mean_m': rnd(ds)}); byid[b]['same_pose_track_as'].append({'clip': a, 'mean_m': rnd(ds)})
    meta = {
        'generated_by': 'analyze.py', 'library': INDEX['library'], 'clip_count': len(catalog),
        'units': 'metres, seconds, degrees', 'axes': {'up': '+Y', 'forward': '+Z', 'character_left': '+X', 'ground': 'Y=0'},
        'yaw_convention': 'rotation about +Y; 0 = facing +Z, +90 = facing +X (turn to the left)',
        'skeleton': {
            'joint_count': J, 'joints': JOINTS, 'parents': PARENTS,
            'thigh_m': rnd(THIGH), 'calf_m': rnd(CALF), 'leg_length_m': rnd(LEG), 'hip_joint_height_m': rnd(HIP_H),
            'pelvis_joint_height_m': rnd(PELVIS_REST_H), 'ankle_joint_height_m': rnd(ANKLE_REST), 'ball_joint_height_m': rnd(BALL_REST),
            'head_joint_height_m': rnd(float(REST_WORLD[JI['head']][1])), 'mesh_height_m': 1.829,
            'root_rest_rotation_xyzw': INDEX['restLocal'][JI['root']]['r'],
        },
        'thresholds': {'H_BALL': H_BALL, 'H_ANK': H_ANK, 'V_VERT': V_VERT, 'V_SLIP_ABS': V_SLIP_ABS, 'V_SLIP_REL': V_SLIP_REL,
                       'near_pose_mean_m': 0.06, 'near_pose_max_m': 0.16, 'chain_mean_m': 0.05},
        'anchors': list(anchors.keys()),
    }
    with open(os.path.join(HERE, 'catalog.json'), 'w') as fh:
        json.dump({'meta': meta, 'clips': catalog}, fh, indent=1)
    with open(os.path.join(HERE, 'timelines.json'), 'w') as fh:
        json.dump(timelines, fh)
    print('wrote catalog.json with', len(catalog), 'clips')


if __name__ == '__main__':
    main()
