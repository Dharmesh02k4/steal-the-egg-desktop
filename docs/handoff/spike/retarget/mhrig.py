"""MakeHuman game_engine target skeletons for the retargeter.

Two bind conventions are produced from the same CC0 MPFB2 data (read through the game's own tools/people/mh.py):

  'a'  MakeHuman rest pose as shipped (A-pose, elbows flexed ~40 deg), every bone keeps its Blender
       head/tail/roll frame (bone points along local +Y) exactly like an MPFB -> Blender -> glTF export.
  'b'  the game's convention (tools/people/body.py + skeletonFor()): the mesh is re-posed so arms and legs
       hang straight down, fingers are curled, and EVERY bone's bind rotation is the identity.

Both are expressed in game space: metres, +Y up, +Z forward, +X = character's left, ground at y = 0
(the bare sole sits SOLE = 3 cm above it, as in body.py).
"""
import os
import sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # python -I does not add the script folder
from quat import normalize, axis_angle, frame   # noqa: E402

REPO = os.environ.get('EGG_REPO', '/home/user/steal-the-egg')
sys.path.insert(0, os.path.join(REPO, 'tools', 'people'))
import mh                      # noqa: E402  (game repo, read-only)
import body as body_mod        # noqa: E402

DATA = os.environ.get('MPFB2', '/tmp/claude-0/s/479615911962/scratchpad/assets-src/anny/anny/data/mpfb2')
C_B2Y = np.array([[1., 0, 0], [0, 0, 1], [0, -1, 0]])     # Blender (Z up, -Y forward) -> Y up: (x, y, z) -> (x, z, -y)
FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')


def vec_roll_to_mat3(nor, roll):
    """Blender's armature.cc vec_roll_to_mat3_normalized: bone rest axes (columns X, Y, Z) in armature space.
    Y = nor (head -> tail); roll rotates about Y after the shortest-arc rotation that takes +Y onto nor."""
    x, y, z = normalize(nor)
    theta, theta_alt = 1 + y, x * x + z * z
    if theta > 6.1e-3 or theta_alt > 2.5e-4 ** 2:
        if theta <= 6.1e-3:
            theta = theta_alt * .5 + theta_alt * theta_alt * .125
        b = np.array([[1 - x * x / theta, x, -x * z / theta],
                      [-x, y, -z],
                      [-x * z / theta, z, 1 - z * z / theta]])      # columns = bone X, Y, Z
    else:
        b = np.diag([-1., -1., 1.])
    return axis_angle([x, y, z], roll) @ b


def bone_rest_yup(head, tail, roll):
    """World rotation (Y-up space) of a Blender bone given Y-up head/tail and Blender roll."""
    return C_B2Y @ vec_roll_to_mat3(C_B2Y.T @ (np.asarray(tail) - np.asarray(head)), roll)


class Target:
    """names (parent-first), parent indices, bind head/tail [B,3], bind world rotation Rbind [B,3,3],
    anatomical frames F [B,3,3] (world axes in the bind pose), mesh V/W/quads for skinning tests."""

    def fk(self, q_local, pelvis_pos=None, root_pos=None, root_q=None):
        """World rotations [F,B,3,3] and head positions [F,B,3] from local quaternions (x,y,z,w).
        pelvis_pos: pelvis head in character space; root_pos / root_q: the root trajectory applied on top."""
        from quat import q_to_mat
        Rl = q_to_mat(q_local)
        Fn, B = Rl.shape[:2]
        Rw, Pw = np.zeros((Fn, B, 3, 3)), np.zeros((Fn, B, 3))
        for i, p in enumerate(self.parent):
            if p < 0:
                Rw[:, i] = Rl[:, i]
                Pw[:, i] = self.head[i]
            else:
                Rw[:, i] = Rw[:, p] @ Rl[:, i]
                Pw[:, i] = Pw[:, p] + np.einsum('fij,j->fi', Rw[:, p], self.offset[i])
                if pelvis_pos is not None and self.names[i] == 'pelvis':
                    Pw[:, i] = pelvis_pos
        if root_q is not None:
            D = q_to_mat(np.asarray(root_q))
            Rw = D[:, None] @ Rw
            Pw = np.einsum('fij,fbj->fbi', D, Pw)
        if root_pos is not None:
            Pw = Pw + np.asarray(root_pos).reshape(-1, 1, 3)
        return Rw, Pw

    def skin_matrices(self, Rw, Pw):
        """4x4 skinning matrices [F,B,4,4] = World * inverse(Bind)."""
        Fn, B = Rw.shape[:2]
        M = np.zeros((Fn, B, 4, 4))
        D = Rw @ np.swapaxes(self.Rbind, -1, -2)[None]          # world delta rotation
        M[..., :3, :3] = D
        M[..., :3, 3] = Pw - np.einsum('fbij,bj->fbi', D, self.head)
        M[..., 3, 3] = 1
        return M

    def skin(self, M, V=None, influences=None):
        """Linear blend skinning of the bind mesh with matrices [B,4,4] for one frame."""
        V = self.V if V is None else V
        W = self.W if influences is None else top_influences(self.W, influences)
        return np.einsum('vb,bij,vj->vi', W, M[:, :3, :3], V) + W @ M[:, :3, 3]


def top_influences(W, k=4):
    order = np.argsort(-W, 1)[:, :k]
    out = np.zeros_like(W)
    np.put_along_axis(out, order, np.take_along_axis(W, order, 1), 1)
    return out / np.maximum(out.sum(1, keepdims=True), 1e-9)


def _order(rig):
    names, seen = [], set()

    def visit(n):
        if n in seen:
            return
        if rig[n]['parent']:
            visit(rig[n]['parent'])
        seen.add(n)
        names.append(n)
    for n in rig:
        visit(n)
    return names


def _point(base, V, spec):
    return base.joint(V, spec['cube_name']) if spec['strategy'] == 'CUBE' else V[spec['vertex_indices']].mean(0)


def anatomical_frames(names, head, tail, knee='lateral'):
    """Anatomical frame of every bone in the MakeHuman REST pose (world axes, columns [primary, secondary, p x s]).

    limbs/hands/fingers: built from joint landmarks (direction + flexion axis / dorsal normal)
    trunk, head, clavicles, feet, toes, Root: identity ("same neutral posture as the source rest pose")
    """
    ix = {n: i for i, n in enumerate(names)}
    H = lambda n: head[ix[n]]
    F = np.tile(np.eye(3), (len(names), 1, 1))
    info = {}
    for s in 'lr':
        u = H('lowerarm_' + s) - H('upperarm_' + s)
        f = H('hand_' + s) - H('lowerarm_' + s)
        elbow = normalize(np.cross(u, f))                      # flexion-positive hinge axis from the modelled bend
        F[ix['upperarm_' + s]] = frame(u, elbow)
        F[ix['lowerarm_' + s]] = frame(f, elbow)
        dorsal = normalize(np.cross(H('index_01_' + s) - H('hand_' + s), H('pinky_01_' + s) - H('hand_' + s)))
        if s == 'r':
            dorsal = -dorsal
        F[ix['hand_' + s]] = frame(H('middle_01_' + s) - H('hand_' + s), dorsal)
        for fn in FINGERS:
            for k in (1, 2, 3):
                b = ix['%s_0%d_%s' % (fn, k, s)]
                F[b] = frame(tail[b] - head[b], dorsal)
        t = H('calf_' + s) - H('thigh_' + s)
        c = H('foot_' + s) - H('calf_' + s)
        knee_geo = normalize(np.cross(t, c))
        kn = np.array([1., 0, 0]) if knee == 'lateral' else knee_geo
        F[ix['thigh_' + s]] = frame(t, kn)
        F[ix['calf_' + s]] = frame(c, kn)
        toe = tail[ix['ball_' + s]] - H('foot_' + s)
        heading = normalize(toe * [1, 0, 1])
        F[ix['foot_' + s]] = F[ix['ball_' + s]] = frame(heading, [0, 1., 0])
        info[s] = dict(elbow_axis=elbow, elbow_bend=float(np.degrees(np.arccos(normalize(u) @ normalize(f)))),
                       knee_axis_geometric=knee_geo, knee_bend=float(np.degrees(np.arccos(normalize(t) @ normalize(c)))),
                       dorsal=dorsal, pronation_deg=float(np.degrees(np.arccos(np.clip(-dorsal @ elbow, -1, 1)))),
                       toe_out_deg=float(np.degrees(np.arctan2(heading[0] * (1 if s == 'l' else -1), heading[2]))))
    return F, info


def build(convention='b', gender='m', knee='lateral', base=None):
    base = base or mh.Base(DATA)
    names = _order(base.rig)
    ix = {n: i for i, n in enumerate(names)}
    t = Target()
    t.convention, t.gender, t.base = convention, gender, base
    t.names = names
    t.parent = [ix[base.rig[n]['parent']] if base.rig[n]['parent'] else -1 for n in names]
    t.roll = np.array([base.rig[n]['roll'] for n in names])
    perm = [base.bones.index(n) for n in names]                 # weights columns in our bone order

    V0 = base.morph(body_mod.MACRO[gender])
    head0 = np.stack([_point(base, V0, base.rig[n]['head']) for n in names])
    tail0 = np.stack([_point(base, V0, base.rig[n]['tail']) for n in names])
    R0 = np.stack([bone_rest_yup(head0[i], tail0[i], t.roll[i]) for i in range(len(names))])
    F0, t.info = anatomical_frames(names, head0, tail0, knee)
    body_idx = base.groups['body']

    if convention == 'a':
        floor = V0[body_idx][:, 1].min()
        scale = body_mod.HEIGHT[gender] / (V0[body_idx][:, 1].max() - floor)
        centre = np.array([0, floor, (head0[ix['thigh_l']][2] + head0[ix['thigh_r']][2]) / 2])
        to_game = lambda p: (np.asarray(p) - centre) * scale + np.array([0, body_mod.SOLE, 0])
        t.V, t.head, t.tail = to_game(V0), to_game(head0), to_game(tail0)
        t.Rbind, t.F, t.G = R0, F0, np.tile(np.eye(3), (len(names), 1, 1))
    else:
        cap = {}
        orig = body_mod.repose

        def spy(b, V, heads, rotations, extra=()):          # capture the per-bone re-pose transforms of body.py
            out, G = orig(b, V, heads, rotations, extra)
            cap['G'] = G
            return out, G
        body_mod.repose = spy
        try:
            bd = body_mod.Body(base, gender)
        finally:
            body_mod.repose = orig
        G = cap['G']
        t.body = bd
        t.V = bd.V
        t.head = np.stack([bd.mh_heads[n] for n in names])
        t.tail = np.stack([bd.to_game(mh.apply(G[n], tail0[i])) for i, n in enumerate(names)])
        t.G = np.stack([G[n][:3, :3] for n in names])           # world rotation rest pose -> game bind pose
        t.F = t.G @ F0                                           # anatomical frames follow the re-pose
        t.Rbind = np.tile(np.eye(3), (len(names), 1, 1))        # identity-rest bones
        scale = bd.scale
    t.scale = scale
    t.W = base.W[:, perm].astype(np.float64)
    t.W = t.W / np.maximum(t.W.sum(1, keepdims=True), 1e-9)
    t.quads = base.F[base.faces('body')]
    t.body_idx = body_idx
    t.offset = np.zeros((len(names), 3))                        # child head in the parent's bind frame
    for i, p in enumerate(t.parent):
        if p >= 0:
            t.offset[i] = t.Rbind[p].T @ (t.head[i] - t.head[p])
    t.ix = ix
    # leg metrics for the pelvis-height scale
    L = lambda a, b: float(np.linalg.norm(t.head[ix[a]] - t.head[ix[b]]))
    t.thigh, t.calf = (L('thigh_l', 'calf_l') + L('thigh_r', 'calf_r')) / 2, (L('calf_l', 'foot_l') + L('calf_r', 'foot_r')) / 2
    # Ankle height when standing flat: measured in the rest pose (the re-pose keeps the sole level).
    floor0 = V0[body_idx][:, 1].min()
    t.ankle = float(((head0[ix['foot_l']][1] + head0[ix['foot_r']][1]) / 2 - floor0) * scale + body_mod.SOLE)
    t.hip_height = t.thigh + t.calf + t.ankle
    t.hip_centre = (t.head[ix['thigh_l']] + t.head[ix['thigh_r']]) / 2
    return t


if __name__ == '__main__':
    np.set_printoptions(precision=4, suppress=True, linewidth=200)
    base = mh.Base(DATA)
    for conv in 'ab':
        t = build(conv, base=base)
        print('convention', conv, 'bones', len(t.names), 'verts', len(t.V), 'scale', round(float(t.scale), 4),
              'thigh %.4f calf %.4f ankle %.4f hip_height %.4f' % (t.thigh, t.calf, t.ankle, t.hip_height))
        print(' info', {k: {a: (np.round(b, 3).tolist() if hasattr(b, '__len__') else round(b, 2)) for a, b in v.items()} for k, v in t.info.items()})
        for i, n in enumerate(t.names):
            if conv == 'a' or n in ('pelvis', 'upperarm_l', 'lowerarm_l', 'hand_l', 'thigh_l', 'calf_l', 'foot_l'):
                print('  %-12s parent=%-12s head=%s tail=%s len=%.4f roll=%7.4f' % (n, t.names[t.parent[i]] if t.parent[i] >= 0 else '-', t.head[i], t.tail[i], np.linalg.norm(t.tail[i] - t.head[i]), t.roll[i]))
