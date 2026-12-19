"""Numerical validation of the retargeter.
    python -I validate.py [--convention a|b|both] [--gender m|f] [--clips a,b,c|all] [--ground none|pitch|full] [--no-penetration]
Writes out/validation.<convention><suffix>.json and .md"""
import os, sys, json, argparse, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
import mhrig
from glbio import Glb
from retarget import Source, retarget, offsets
from quat import normalize, angle_between, rot_angle, q_mul, q_conj, swing_twist, mat_to_q
from feet import FootProbes, contact_weights
from ground import ground_feet

CLIPS = ['rest-pose', 'idle-a', 'walk', 'jog', 'sprint', 'strafe-left', 'walk-backwards', 'jump-start', 'jump-air', 'jump-land',
         'roll', 'climbup-1m-rm', 'pistol-aim-neutral', 'pick-up', 'crawl', 'hit-knockback', 'victory']
LIMBS = [('upperarm', 'lowerarm'), ('lowerarm', 'hand'), ('thigh', 'calf'), ('calf', 'foot')]
ARM = ('upperarm', 'lowerarm', 'hand', 'thumb', 'index', 'middle', 'ring', 'pinky')


def winding(points, a, b, c, chunk=48):
    """Generalised winding number of points against triangles (a, b, c): ~1 inside a closed surface, ~0 outside."""
    out = np.empty(len(points))
    for i in range(0, len(points), chunk):
        p = points[i:i + chunk, None, :]
        A, B, C = a[None] - p, b[None] - p, c[None] - p
        la, lb, lc = np.linalg.norm(A, axis=-1), np.linalg.norm(B, axis=-1), np.linalg.norm(C, axis=-1)
        num = np.einsum('pti,pti->pt', A, np.cross(B, C))
        den = la * lb * lc + np.einsum('pti,pti->pt', A, B) * lc + np.einsum('pti,pti->pt', B, C) * la + np.einsum('pti,pti->pt', C, A) * lb
        out[i:i + chunk] = np.arctan2(num, den).sum(1) / (2 * np.pi)
    return np.abs(out)


class SourceMesh:
    """The Mesh2Motion mannequin (model.glb): the baseline for 'how much does the SOURCE penetrate' and for its sole."""

    def __init__(self, src):
        g = Glb(os.path.join(src.dir, 'model.glb'))
        prim = g.doc['meshes'][0]['primitives'][0]
        self.V = g.accessor(prim['attributes']['POSITION'])
        self.J = g.accessor(prim['attributes']['JOINTS_0']).astype(int)
        self.W = g.accessor(prim['attributes']['WEIGHTS_0'])
        self.tris = g.accessor(prim['indices']).reshape(-1, 3).astype(int)
        joints = g.skin_joints()
        ib = g.inverse_bind()
        self.node = np.array([src.ix[n] for n in joints])
        self.ibm = np.stack([ib[n] for n in joints])
        arm = np.array([any(n.startswith(a) for a in ARM) for n in joints])
        armw = (self.W * arm[self.J]).sum(1)
        self.torso = self.tris[(armw[self.tris] < .5).all(1)]
        self.height = float(self.V[:, 1].max())

    def skin(self, Rw, Pw):
        """Rw [N,3,3], Pw [N,3] source node world transforms for one frame."""
        M = np.zeros((len(self.node), 4, 4))
        M[:, :3, :3], M[:, :3, 3], M[:, 3, 3] = Rw[self.node], Pw[self.node], 1
        M = M @ self.ibm
        Vh = np.concatenate([self.V, np.ones((len(self.V), 1))], 1)
        return np.einsum('vk,vkij,vj->vi', self.W, M[self.J], Vh)[:, :3]


def penetration(points, V, tris):
    """(inside flags, signed clearance in metres: <0 inside) of probe points against a mesh sub-surface."""
    a, b, c = V[tris[:, 0]], V[tris[:, 1]], V[tris[:, 2]]
    inside = winding(points, a, b, c) > .5
    verts = V[np.unique(tris)]
    d = np.linalg.norm(points[:, None] - verts[None], axis=-1).min(1)      # distance to the nearest surface vertex
    return inside, np.where(inside, -d, d)


class Ctx:
    def __init__(self, conv, gender='m', pen=True):
        self.src = Source()
        self.tgt = tgt = mhrig.build(conv, gender)
        tris = np.concatenate([tgt.quads[:, [0, 1, 2]], tgt.quads[:, [0, 2, 3]]])
        arm = np.array([any(n.startswith(a) for a in ARM) for n in tgt.names])
        armw = tgt.W[:, arm].sum(1)
        self.torso_tris = tris[(armw[tris] < .5).all(1)]
        self.smesh = SourceMesh(self.src)
        self.ps = FootProbes.for_source(self.src, self.smesh)
        self.pt = FootProbes.for_target(tgt)
        self.pen = pen


def sole_stats(ctx, c, q=None):
    """Sole clearance of the target (lowest of heel/ball/toe probes, relative to standing) on source-contact frames."""
    src, tgt, ps, pt = ctx.src, ctx.tgt, ctx.ps, ctx.pt
    Rw, Pw = tgt.fk(c.q if q is None else q, c.pelvis, c.root, c.root_q)
    Dt = Rw @ np.swapaxes(tgt.Rbind, -1, -2)[None]
    Ds = c.src_R @ np.swapaxes(src.Rw0, -1, -2)[None]
    F = len(c.times)
    dt = c.period / F if c.loop else (c.times[1] - c.times[0] if F > 1 else 1 / 30)
    ws = {}
    for sd in 'lr':
        ws[sd] = ps.world(sd, Ds, c.src_P, src.Pw0)
        ws[sd][..., 1] -= ps.p[sd][:, 1]
    w = dict(zip('lr', contact_weights(ws['l'], ws['r'], dt, c.loop, c.root_motion)))
    lt, ls = [], []
    for sd in 'lr':
        ct = pt.clearance(sd, Dt, Pw, tgt.head)
        con = w[sd] > .5
        lt.append(ct.min(1)[con]); ls.append(ws[sd][..., 1].min(1)[con])
    lt, ls = np.concatenate(lt) * 1000, np.concatenate(ls) * 1000 * c.scale
    if not len(lt):
        return dict(n=0)
    return dict(n=int(len(lt)), src_min=float(ls.min()), src_mean=float(ls.mean()), src_max=float(ls.max()),
                min=float(lt.min()), mean=float(lt.mean()), max=float(lt.max()), abs_err=float(np.abs(lt - np.maximum(ls, 0)).mean()),
                float10=int((lt > 10).sum()), pen10=int((lt < -10).sum()))


def validate_clip(ctx, name, ground='pitch', fps=30):
    src, tgt = ctx.src, ctx.tgt
    c = retarget(src, tgt, name, fps)
    q_fk = c.q.copy()
    r = dict(clip=name, frames=len(c.times), loop=c.loop, root_motion=c.root_motion, period=round(c.period, 4), closure=c.timing['closure'],
             src_fps=c.timing['fps'])
    r['sole_fk'] = sole_stats(ctx, c)
    if ground:
        dg = ground_feet(src, tgt, c, ctx.ps, ctx.pt, do_pitch=True, do_ik=(ground == 'full'))
        r['sole_grounded'] = sole_stats(ctx, c)
        r['ground_pitch_max_deg'] = float(np.degrees(max(np.abs(dg[s]['pitch']).max() for s in 'lr')))
        r['ground_ik_max_mm'] = float(1000 * max(np.abs(dg[s]['ik_dy']).max() for s in 'lr'))
    Rw, Pw = tgt.fk(c.q, c.pelvis, c.root, c.root_q)
    ix, six = tgt.ix, src.ix
    Ps = c.src_P
    r['nan'] = bool(not (np.isfinite(c.q).all() and np.isfinite(c.pelvis).all() and np.isfinite(c.root).all()))
    r['quat_norm_err'] = float(np.abs(np.linalg.norm(c.q, axis=-1) - 1).max())

    # 1. bone direction error on landmark bones (limbs, hand)
    ang = {}
    for a, b in LIMBS + [('hand', 'middle_01')]:
        for s in 'lr':
            ang[a + '_' + s] = angle_between(Ps[:, six[b + '_' + s]] - Ps[:, six[a + '_' + s]], Pw[:, ix[b + '_' + s]] - Pw[:, ix[a + '_' + s]])
    limb = np.stack([ang[a + '_' + s] for a, _ in LIMBS for s in 'lr'])
    r['dir_limb_mean'], r['dir_limb_max'] = float(limb.mean()), float(limb.max())
    r['dir_hand_max'] = float(max(ang['hand_l'].max(), ang['hand_r'].max()))
    fing = []
    for fn in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for s in 'lr':
            for k in (1, 2):
                a, b = '%s_0%d_%s' % (fn, k, s), '%s_0%d_%s' % (fn, k + 1, s)
                fing.append(angle_between(Ps[:, six[b]] - Ps[:, six[a]], Pw[:, ix[b]] - Pw[:, ix[a]]))
    r['dir_finger_max'] = float(np.max(fing))
    # delta-transferred bones (trunk, head, clavicles, feet): world delta from rest must equal the source's
    smap, C = offsets(src, tgt)
    dmax, off = 0., {}
    for b in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'clavicle_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r'):
        Ds = c.src_R[:, six[b]] @ src.Rw0[six[b]].T
        Dt = Rw[:, ix[b]] @ tgt.Rbind[ix[b]].T @ tgt.G[ix[b]]
        e = rot_angle(Ds @ np.swapaxes(Dt, -1, -2))
        if not (ground and b.startswith('foot')):
            dmax = max(dmax, float(e.max()))
    r['delta_trunk_max'] = dmax

    # 2. left/right symmetry: retarget(mirror(source)) == mirror(retarget(source))
    cm = retarget(src, tgt, name, fps, mirror=True)
    Rm, Pm = tgt.fk(cm.q, cm.pelvis, cm.root * [-1, 1, 1], cm.root_q * [1, -1, -1, 1])
    swap = np.array([ix[n[:-2] + ('_r' if n.endswith('_l') else '_l')] if n[-2:] in ('_l', '_r') else i for i, n in enumerate(tgt.names)])
    Pfk = tgt.fk(q_fk, c.pelvis, c.root, c.root_q)[1]
    r['mirror_pos_err_mm'] = float(np.linalg.norm(Pm[:, swap] * [-1, 1, 1] - Pfk, axis=-1).max() * 1000)

    # 3. continuity: no hemisphere flips, no per-frame step larger than the source's own
    many = len(c.q) > 1
    dots = np.sum(c.q[1:] * c.q[:-1], -1) if many else np.ones((1, len(tgt.names)))
    r['quat_min_dot'] = float(dots.min())
    step_t = 2 * np.degrees(np.arccos(np.clip(np.abs(dots), 0, 1)))
    Rs_l = np.empty_like(c.src_R)
    for i, p in enumerate(src.parent):
        Rs_l[:, i] = c.src_R[:, i] if p < 0 else np.swapaxes(c.src_R[:, p], -1, -2) @ c.src_R[:, i]
    step_s = rot_angle(Rs_l[1:, smap] @ np.swapaxes(Rs_l[:-1, smap], -1, -2)) if many else np.zeros((1, len(tgt.names)))
    r['step_max_deg_target'], r['step_max_deg_source'] = float(step_t.max()), float(step_s.max())
    r['step_excess_deg'] = float((step_t - step_s).max())

    # 4. proportions: wrist position relative to the pelvis, target vs scaled source
    s = c.scale
    hd = [np.linalg.norm((Pw[:, ix['hand_' + sd]] - Pw[:, ix['pelvis']]) - (Ps[:, six['hand_' + sd]] - Ps[:, six['pelvis']]) * s, axis=-1) for sd in 'lr']
    r['hand_offset_mean_cm'], r['hand_offset_max_cm'] = float(np.mean(hd) * 100), float(np.max(hd) * 100)

    # 5. twist carried by upper arm / forearm / hand relative to the bind pose (candy-wrapper risk under LBS)
    for b in ('upperarm', 'lowerarm', 'hand'):
        v = []
        for sd in 'lr':
            i = ix[b + '_' + sd]
            axis_local = normalize(tgt.Rbind[i].T @ tgt.F[i][:, 0])
            q0 = mat_to_q(tgt.Rbind[tgt.parent[i]].T @ tgt.Rbind[i])
            v.append(np.degrees(swing_twist(q_mul(q_conj(q0), c.q[:, i]), axis_local)[2]))
        r['twist_%s_max' % b] = float(np.abs(v).max())

    # 6. hands vs torso: target (MakeHuman mesh) against source (Mesh2Motion mannequin)
    if ctx.pen:
        frames = np.arange(0, len(c.times), 2)
        Mall = tgt.skin_matrices(Rw, Pw)
        tin, tcl, sin_, scl = [], [], [], []
        for f in frames:
            Vt = tgt.skin(Mall[f], influences=4)
            probes = np.stack([Pw[f, ix[p + '_' + sd]] for sd in 'lr' for p in ('hand', 'middle_01')])
            i_, c_ = penetration(probes, Vt, ctx.torso_tris)
            tin.append(i_); tcl.append(c_)
            Vs = ctx.smesh.skin(c.src_R[f], c.src_P[f])
            probes = np.stack([Ps[f, six[p + '_' + sd]] for sd in 'lr' for p in ('hand', 'middle_01')])
            i_, c_ = penetration(probes, Vs, ctx.smesh.torso)
            sin_.append(i_); scl.append(c_)
        tin, tcl, sin_, scl = map(np.array, (tin, tcl, sin_, scl))
        r['pen_frames_tested'] = int(len(frames))
        r['pen_target_frames'], r['pen_source_frames'] = int(tin.any(1).sum()), int(sin_.any(1).sum())
        r['hand_clear_target_cm'], r['hand_clear_source_cm'] = float(tcl.min() * 100), float(scl.min() * 100 * s)
        r['hand_clear_worse_cm'] = float(max(0., (scl * s - tcl).max()) * 100) if (tcl < 0.03).any() else 0.

    # 7. natural locomotion speed of looping clips (ground speed under the stance foot, target scale)
    if c.loop and len(c.times) > 8:
        v = []
        for sd in 'lr':
            p = Pw[:, ix['ball_' + sd]]
            vel = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) / (2 * c.period / len(c.times))
            st = (p[:, 1] - p[:, 1].min()) < 0.015
            if st.sum() >= 3:
                v.append(vel[st][:, [0, 2]])
        if v:
            m = np.median(np.concatenate(v), 0)
            r['stance_speed_mps'] = float(np.linalg.norm(m))
            r['travel_dir_xz'] = (-m / max(np.linalg.norm(m), 1e-9)).round(2).tolist()
    return r


COLS = [('clip', 'clip'), ('frames', 'F@30'), ('closure', 'loop'), ('dir_limb_mean', 'limb dir mean°'), ('dir_limb_max', 'limb dir max°'),
        ('dir_hand_max', 'hand dir max°'), ('dir_finger_max', 'finger dir max°'), ('delta_trunk_max', 'trunk Δ max°'),
        ('sole_fk.n', 'contact F'), ('sole_fk.abs_err', 'sole |err| FK mm'), ('sole_fk.min', 'FK min'), ('sole_fk.max', 'FK max'),
        ('sole_grounded.abs_err', 'sole |err| grounded mm'), ('sole_grounded.min', 'gr. min'), ('sole_grounded.max', 'gr. max'),
        ('ground_pitch_max_deg', 'pitch max°'),
        ('mirror_pos_err_mm', 'mirror mm'), ('quat_min_dot', 'min q·q'), ('step_excess_deg', 'step excess°'),
        ('hand_offset_max_cm', 'wrist offset max cm'), ('twist_hand_max', 'hand twist°'), ('twist_lowerarm_max', 'forearm twist°'),
        ('pen_source_frames', 'pen F src'), ('pen_target_frames', 'pen F tgt'), ('hand_clear_source_cm', 'clear src cm'), ('hand_clear_target_cm', 'clear tgt cm'),
        ('stance_speed_mps', 'speed m/s'), ('nan', 'NaN')]


def get(r, key):
    for k in key.split('.'):
        r = r.get(k) if isinstance(r, dict) else None
        if r is None:
            return None
    return r


def table(rows):
    out = ['| ' + ' | '.join(h for _, h in COLS) + ' |', '|' + '---|' * len(COLS)]
    def fmt(v):
        if v is None: return ''
        if isinstance(v, bool): return 'yes' if v else 'no'
        if isinstance(v, float): return ('%.3f' % v) if abs(v) < 1 else ('%.2f' % v) if abs(v) < 10 else ('%.1f' % v)
        return str(v)
    for r in rows:
        out.append('| ' + ' | '.join(fmt(get(r, k)) for k, _ in COLS) + ' |')
    return '\n'.join(out)


def run(conv, clips, pen=True, ground='pitch', gender='m', suffix=''):
    ctx = Ctx(conv, gender, pen)
    rows = []
    for n in clips:
        t0 = time.time()
        r = validate_clip(ctx, n, ground)
        rows.append(r)
        sf, sg = r['sole_fk'], r.get('sole_grounded', {})
        print('%-22s limb %.4f/%.4f deg | sole FK |err| %5.1f mm [%6.1f..%5.1f] -> %5.1f mm [%6.1f..%5.1f] (n=%3d) | mirror %.3f mm | mindot %.3f | step+ %.2f | wrist %4.1f cm | pen s/t %s/%s clear %s/%s cm [%.1fs]' % (
            n, r['dir_limb_mean'], r['dir_limb_max'], sf.get('abs_err', 0), sf.get('min', 0), sf.get('max', 0), sg.get('abs_err', 0), sg.get('min', 0), sg.get('max', 0), sf['n'],
            r['mirror_pos_err_mm'], r['quat_min_dot'], r['step_excess_deg'], r['hand_offset_max_cm'], r.get('pen_source_frames'), r.get('pen_target_frames'),
            ('%.1f' % r['hand_clear_source_cm']) if 'hand_clear_source_cm' in r else '-', ('%.1f' % r['hand_clear_target_cm']) if 'hand_clear_target_cm' in r else '-', time.time() - t0), flush=True)
    base = os.path.join(HERE, 'out', 'validation.%s%s' % (conv, suffix))
    json.dump(rows, open(base + '.json', 'w'), indent=1)
    open(base + '.md', 'w').write(table(rows) + '\n')
    return rows


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--convention', default='both')
    ap.add_argument('--gender', default='m')
    ap.add_argument('--clips', default=','.join(CLIPS))
    ap.add_argument('--ground', default='pitch')
    ap.add_argument('--no-penetration', action='store_true')
    ap.add_argument('--suffix', default='')
    a = ap.parse_args()
    clips = sorted(f[:-4] for f in os.listdir(os.path.join(HERE, 'out', 'decoded', 'animations'))) if a.clips == 'all' else a.clips.split(',')
    for conv in (['a', 'b'] if a.convention == 'both' else [a.convention]):
        print('== convention', conv, 'gender', a.gender, 'ground', a.ground)
        run(conv, clips, not a.no_penetration, None if a.ground == 'none' else a.ground, a.gender, a.suffix)
