"""Morph a MakeHuman body, bake it into the game's bind pose and runtime skeleton."""
import numpy as np
from mh import Base, repose, apply, rot_between, axis_angle, normalize

# Runtime bones. Every bone has an identity rest rotation: limbs hang straight
# down the Y axis, so the game's procedural animation can drive plain Euler angles.
BONES = ['root', 'base', 'body', 'chest', 'neck', 'head',
         'uR', 'lR', 'palmR', 'uL', 'lL', 'palmL',
         'thighR', 'kneeR', 'footR', 'thighL', 'kneeL', 'footL', 'cloth']
PARENT = {'root': None, 'base': 'root', 'body': 'base', 'chest': 'body', 'neck': 'chest', 'head': 'neck',
          'uR': 'chest', 'lR': 'uR', 'palmR': 'lR', 'uL': 'chest', 'lL': 'uL', 'palmL': 'lL',
          'thighR': 'base', 'kneeR': 'thighR', 'footR': 'kneeR', 'thighL': 'base', 'kneeL': 'thighL', 'footL': 'kneeL',
          'cloth': 'chest'}
BI = {b: i for i, b in enumerate(BONES)}

FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')

MACRO = {
    'm': {'macrodetails/universal-male-young-maxmuscle-averageweight': .12,
          'macrodetails/caucasian-male-young': .4, 'macrodetails/asian-male-young': .3, 'macrodetails/african-male-young': .3,
          'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions': .5},
    'f': {'macrodetails/universal-female-young-averagemuscle-averageweight': .8,
          'macrodetails/universal-female-young-maxmuscle-averageweight': .2,
          'macrodetails/caucasian-female-young': .4, 'macrodetails/asian-female-young': .3, 'macrodetails/african-female-young': .3,
          'macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions': .5,
          'breast/female-young-averagemuscle-averageweight-mincup-averagefirmness': .35},
}
HEIGHT = {'m': 1.775, 'f': 1.665}     # barefoot
SOLE = .03                             # boot sole under the foot; the mesh origin is the ground


def source_bone(name):
    """Runtime bone that takes over a MakeHuman game-rig bone's weights."""
    side = 'L' if name.endswith('_l') else 'R' if name.endswith('_r') else ''
    stem = name[:-2] if side else name
    if stem in ('Root', 'pelvis'):
        return 'base'
    if stem in ('spine_01', 'spine_02'):
        return 'body'
    if stem in ('spine_03', 'clavicle'):
        return 'chest'
    if stem == 'neck_01':
        return 'neck'
    if stem == 'head':
        return 'head'
    if stem == 'upperarm':
        return 'u' + side
    if stem == 'lowerarm':
        return 'l' + side
    if stem == 'hand' or stem.split('_')[0] in FINGERS:
        return 'palm' + side
    if stem == 'thigh':
        return 'thigh' + side
    if stem == 'calf':
        return 'knee' + side
    if stem in ('foot', 'ball'):
        return 'foot' + side
    raise KeyError(name)


class Body:
    def __init__(self, base: Base, gender, grip=(1.0, .55)):
        """grip: finger curl for the right (weapon) and left hand, 0 flat to 1 fist."""
        self.base, self.gender = base, gender
        V = base.morph(MACRO[gender])
        j = base.joints(V)
        down = np.array([0, -1., 0])
        rot = {}
        for side, curl in (('r', grip[0]), ('l', grip[1])):
            sgn = 1 if side == 'l' else -1
            sh, el, wr = j['upperarm_' + side], j['lowerarm_' + side], j['hand_' + side]
            Ru = rot_between(el - sh, down)
            Rl = rot_between(wr - el, Ru.T @ down)
            mid = base.joint(V, 'joint-%s-finger-3-1' % side)
            idx = base.joint(V, 'joint-%s-finger-2-1' % side)
            pinky = base.joint(V, 'joint-%s-finger-5-1' % side)
            f = normalize(mid - wr)
            k = idx - pinky
            k = normalize(k - f * (k @ f))
            src = np.stack([f, k, np.cross(f, k)], 1)
            dst = np.stack([down, [0, 0, 1.], np.cross(down, [0, 0, 1.])], 1)
            rot['upperarm_' + side] = Ru
            rot['lowerarm_' + side] = Rl
            rot['hand_' + side] = (Ru @ Rl).T @ (dst @ src.T)
            hip, kn, an = j['thigh_' + side], j['calf_' + side], j['foot_' + side]
            Rt = rot_between(kn - hip, down)
            Rc = rot_between(an - kn, Rt.T @ down)
            rot['thigh_' + side] = Rt
            rot['calf_' + side] = Rc
            rot['foot_' + side] = (Rt @ Rc).T          # the sole stays level
            # Relaxed or gripping fingers, curled about the knuckle line.
            for name, angles in (('index', (.75, 1.1, .7)), ('middle', (.85, 1.2, .75)),
                                 ('ring', (.9, 1.25, .75)), ('pinky', (.95, 1.25, .75))):
                for n, a in enumerate(angles, 1):
                    rot['%s_0%d_%s' % (name, n, side)] = axis_angle(k, -sgn * a * curl)
            palm_n = np.cross(f, k)
            rot['thumb_01_' + side] = axis_angle(f, sgn * .55 * curl) @ axis_angle(palm_n, -sgn * .25 * curl)
            rot['thumb_02_' + side] = axis_angle(k, -sgn * .35 * curl)
            rot['thumb_03_' + side] = axis_angle(k, -sgn * .45 * curl)
        V, G = repose(base, V, j, rot)
        heads = {b: apply(G[base.rig[b]['parent']] if base.rig[b]['parent'] else np.eye(4), j[b]) for b in base.bones}

        body_idx = base.groups['body']
        floor = V[body_idx][:, 1].min()
        scale = HEIGHT[gender] / (V[body_idx][:, 1].max() - floor)
        centre = np.array([0, floor, (heads['thigh_l'][2] + heads['thigh_r'][2]) / 2])
        lift = np.array([0, SOLE, 0])
        self.to_game = lambda p: (np.asarray(p) - centre) * scale + lift
        self.V = self.to_game(V)
        self.scale = scale
        self.rel = HEIGHT[gender] / HEIGHT['m']               # size relative to the male body
        H = {b: self.to_game(p) for b, p in heads.items()}
        self.mh_heads = H

        # Runtime joints. Legs and arms are exactly vertical after the re-pose.
        def avg(a, b):
            m = (H[a] + H[b]) / 2
            return np.array([0, m[1], m[2]])
        J = {'root': np.zeros(3)}
        J['base'] = avg('thigh_l', 'thigh_r')
        J['body'] = H['spine_01'] * [0, 1, 1]
        J['chest'] = H['spine_03'] * [0, 1, 1]
        J['neck'] = H['neck_01'] * [0, 1, 1]
        J['head'] = H['head'] * [0, 1, 1]
        for side, S in (('r', 'R'), ('l', 'L')):
            J['u' + S], J['l' + S], J['palm' + S] = H['upperarm_' + side], H['lowerarm_' + side], H['hand_' + side]
            J['thigh' + S], J['knee' + S], J['foot' + S] = H['thigh_' + side], H['calf_' + side], H['foot_' + side]
        # Symmetrise so one set of animation constants fits both sides.
        for a in ('u', 'l', 'palm', 'thigh', 'knee', 'foot'):
            r, l = J[a + 'R'], J[a + 'L']
            m = np.array([(l[0] - r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2])
            J[a + 'L'], J[a + 'R'] = m, m * [-1, 1, 1]
        for S in 'RL':
            x, z = J['u' + S][0], J['u' + S][2]
            for a in ('l', 'palm'):
                J[a + S] = np.array([x, J[a + S][1], z])
            x, z = J['thigh' + S][0], J['thigh' + S][2]
            for a in ('knee', 'foot'):
                J[a + S] = np.array([x, J[a + S][1], z])
        J['cloth'] = np.array([0, J['neck'][1] - .03, J['neck'][2] - .09])
        self.J = J

        # Collapse the 53 source bones onto the runtime set.
        W = np.zeros((len(V), len(BONES)), np.float32)
        for i, name in enumerate(base.bones):
            W[:, BI[source_bone(name)]] += base.W[:, i]
        self.W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)

    def knuckles(self, side):
        """Wrist-to-knuckle frame of a hand in game space (for prop grips)."""
        return {k: self.mh_heads['%s_01_%s' % (k, side)] for k in ('index', 'middle', 'pinky', 'thumb')}


def lbs(V, W, J, local):
    """Pose check: runtime-bone skinning with {bone: 3x3 local rotation}."""
    G = {}
    def glob(b):
        if b not in G:
            P = glob(PARENT[b]) if PARENT[b] else np.eye(4)
            L = np.eye(4)
            R = local.get(b, np.eye(3))
            L[:3, :3] = R
            L[:3, 3] = J[b] - R @ J[b]
            G[b] = P @ L
        return G[b]
    mats = np.stack([glob(b) for b in BONES])
    return np.einsum('vb,bij,vj->vi', W, mats[:, :3, :3], V) + W @ mats[:, :3, 3]
