"""Optional foot-grounding pass for a retargeted clip.

Plain FK retargeting reproduces every limb direction exactly, so the ANKLE follows the (scaled) source ankle.
The two feet are shaped differently though (MakeHuman: shorter forefoot, longer heel than the Mesh2Motion
mannequin), so the SOLE does not: the forefoot floats ~2 cm while the heel is raised and the heel dips ~1 cm
at heel strike.  This pass restores the sole contacts, weighted by a soft contact estimate from the source:

  1. forefoot: pitch the foot about its lateral axis through the ankle until min(ball, toe) clearance equals the
     scaled source forefoot clearance (never below ground). Limb directions are untouched. |pitch| <= max_pitch.
  2. heel: move the ankle vertically with an analytic two-bone IK (swing the leg about the hip, then change the
     knee flexion about the anatomical hinge axis). The knee change is capped (max_knee) because a nearly
     straight leg needs a large angle for a small length change.
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from quat import normalize, mat_to_q, q_continuous
from feet import contact_weights, smoothstep, smooth5


def rot_axis(axis, ang):
    """Batched Rodrigues: axis [F,3] (unit), ang [F] -> [F,3,3]."""
    x, y, z = axis[:, 0], axis[:, 1], axis[:, 2]
    c, s = np.cos(ang), np.sin(ang)
    C = 1 - c
    return np.stack([np.stack([c + x * x * C, x * y * C - z * s, x * z * C + y * s], -1),
                     np.stack([y * x * C + z * s, c + y * y * C, y * z * C - x * s], -1),
                     np.stack([z * x * C - y * s, z * y * C + x * s, c + z * z * C], -1)], -2)


def rot_between_b(a, b):
    """Batched shortest-arc rotation taking unit a onto unit b."""
    v = np.cross(a, b)
    s = np.linalg.norm(v, axis=1)
    c = np.sum(a * b, 1)
    axis = np.where(s[:, None] > 1e-9, v / np.maximum(s, 1e-12)[:, None], np.array([1., 0, 0]))
    return rot_axis(axis, np.arctan2(s, c))


def smooth3(x, loop):
    if len(x) < 3:
        return x
    if loop:
        return .25 * np.roll(x, 1, 0) + .5 * x + .25 * np.roll(x, -1, 0)
    y = x.copy()
    y[1:-1] = .25 * x[:-2] + .5 * x[1:-1] + .25 * x[2:]
    return y


def ground_feet(src, tgt, c, ps, pt, do_pitch=True, do_ik=True, max_pitch=np.radians(10), max_knee=np.radians(8), min_flex=np.radians(2)):
    """Edits c.q in place (thigh, calf, foot, ball of both legs). Returns diagnostics."""
    ix = tgt.ix
    Rb = tgt.Rbind
    Rw, Pw = tgt.fk(c.q, c.pelvis, c.root, c.root_q)
    Rw = Rw.copy(); Pw = Pw.copy()
    Ds = c.src_R @ np.swapaxes(src.Rw0, -1, -2)[None]
    F = len(c.times)
    dt = c.period / F if c.loop else (c.times[1] - c.times[0] if F > 1 else 1 / 30)
    ws = {}
    for sd in 'lr':
        ws[sd] = ps.world(sd, Ds, c.src_P, src.Pw0)
        ws[sd][..., 1] -= ps.p[sd][:, 1]
    wcon = dict(zip('lr', contact_weights(ws['l'], ws['r'], dt, c.loop, c.root_motion)))
    up = np.array([0, 1., 0])
    s = c.scale
    diag = {}
    for sd in 'lr':
        it, ic, ifo, ib = ix['thigh_' + sd], ix['calf_' + sd], ix['foot_' + sd], ix['ball_' + sd]
        cs = ws[sd][..., 1]                                   # source heel, ball, toe clearance [F,3]
        goal = s * np.maximum(cs, 0)
        wc = wcon[sd]
        near = lambda x: 1 - smoothstep(0.012, 0.04, x)
        w_heel, w_fore = wc * near(cs[:, 0]), wc * near(cs[:, 1:].min(1))
        D = lambda i: Rw[:, i] @ Rb[i].T
        hpos, kpos, apos = Pw[:, it], Pw[:, ic], Pw[:, ifo]
        L1, L2 = np.linalg.norm(tgt.head[ic] - tgt.head[it]), np.linalg.norm(tgt.head[ifo] - tgt.head[ic])
        d_ik = np.zeros(F)
        if do_ik:
            heel = apos + np.einsum('fij,j->fi', D(ifo), pt.p[sd][0] - tgt.head[ifo])
            err = heel[:, 1] - pt.p[sd][0, 1] - goal[:, 0]
            dy = smooth5(-smooth5(w_heel, c.loop) * err, c.loop)
            v = apos - hpos
            l = np.linalg.norm(v, axis=1)
            cosphi = np.clip((l * l - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1)
            phi = np.arccos(cosphi)                            # knee flexion (0 = straight)
            leg = lambda ph: np.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * np.cos(ph))
            lmax, lmin = leg(np.maximum(phi - max_knee, np.minimum(phi, min_flex))), leg(phi + max_knee)
            t = np.ones(F)
            for _ in range(18):                                # largest fraction of dy that respects the knee cap
                ln = np.linalg.norm(v + (t * dy)[:, None] * up, axis=1)
                bad = (ln > lmax) | (ln < lmin)
                t = np.where(bad, t * .8, t)
            dy = dy * np.where(np.abs(dy) > 1e-7, t, 1)
            v2 = v + dy[:, None] * up
            l2 = np.clip(np.linalg.norm(v2, axis=1), lmin, lmax)
            Q = rot_between_b(normalize(v), normalize(v2))
            m = np.einsum('fij,j->fi', Q @ D(it), tgt.F[it][:, 1])   # knee hinge axis after the swing
            m = normalize(m - np.sum(m * normalize(v2), 1, keepdims=True) * normalize(v2))
            alpha = lambda ll: np.arccos(np.clip((L1 * L1 + ll * ll - L2 * L2) / (2 * L1 * ll), -1, 1))
            phi2 = np.arccos(np.clip((l2 * l2 - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1))
            a1, a2 = alpha(l), alpha(l2)
            Rt_new = rot_axis(m, -(a2 - a1)) @ Q @ Rw[:, it]
            Rc_new = rot_axis(m, (phi2 - a2) - (phi - a1)) @ Q @ Rw[:, ic]
            Rw[:, it], Rw[:, ic] = Rt_new, Rc_new
            Pw[:, ic] = hpos + np.einsum('fij,j->fi', Rt_new @ Rb[it].T, tgt.head[ic] - tgt.head[it])
            new_a = Pw[:, ic] + np.einsum('fij,j->fi', Rc_new @ Rb[ic].T, tgt.head[ifo] - tgt.head[ic])
            shift = new_a - apos
            Pw[:, ifo] = new_a
            Pw[:, ib] = Pw[:, ib] + shift
            apos = new_a
            d_ik = shift[:, 1]
        d_pitch = np.zeros(F)
        if do_pitch:
            Df, Dt = D(ifo), D(ib)
            head = np.einsum('fij,j->fi', Df, tgt.F[ifo] @ np.array([1., 0, 0]) if False else tgt.F[ifo][:, 0])
            flat = head * [1, 0, 1]
            ok = np.linalg.norm(flat, axis=1) > .35               # foot not pointing straight up/down
            hdir = normalize(np.where(ok[:, None], flat, [0, 0, 1.]))
            m = np.cross(up, hdir)                                 # lateral axis; +angle about it = toes down
            rb = np.einsum('fij,j->fi', Df, pt.p[sd][1] - tgt.head[ifo])          # ankle -> ball probe
            rj = np.einsum('fij,j->fi', Df, tgt.head[ib] - tgt.head[ifo])         # ankle -> toe joint
            rt = np.einsum('fij,j->fi', Dt, pt.p[sd][2] - tgt.head[ib])           # toe joint -> toe probe (toe keeps its world rotation)
            g = goal[:, 1:].min(1)
            delta = np.zeros(F)
            def fore(dl):
                Rm = rot_axis(m, dl)
                yb = apos[:, 1] + np.einsum('fij,fj->fi', Rm, rb)[:, 1] - pt.p[sd][1, 1]
                yt = apos[:, 1] + np.einsum('fij,fj->fi', Rm, rj)[:, 1] + rt[:, 1] - pt.p[sd][2, 1]
                return np.minimum(yb, yt)
            for _ in range(6):                                     # secant / Newton on the forefoot clearance
                f0 = fore(delta) - g
                f1 = fore(delta + 1e-3) - g
                slope = (f1 - f0) / 1e-3
                slope = np.where(np.abs(slope) < 1e-3, -1e-3, slope)
                delta = np.clip(delta - f0 / slope, -max_pitch, max_pitch)
            delta = smooth5(delta * smooth5(w_fore * ok, c.loop), c.loop)
            Rm = rot_axis(m, delta)
            Rw[:, ifo] = Rm @ Rw[:, ifo]
            Pw[:, ib] = apos + np.einsum('fij,fj->fi', Rm, rj)
            d_pitch = delta
        # back to local rotations (the toe keeps its world rotation)
        Rl = {it: np.swapaxes(Rw[:, tgt.parent[it]], -1, -2) @ Rw[:, it], ic: np.swapaxes(Rw[:, it], -1, -2) @ Rw[:, ic],
              ifo: np.swapaxes(Rw[:, ic], -1, -2) @ Rw[:, ifo], ib: np.swapaxes(Rw[:, ifo], -1, -2) @ Rw[:, ib]}
        for i, R in Rl.items():
            c.q[:, i] = q_continuous(mat_to_q(R))
        diag[sd] = dict(contact=wc, ik_dy=d_ik, pitch=d_pitch, w_heel=w_heel, w_fore=w_fore)
    return diag
