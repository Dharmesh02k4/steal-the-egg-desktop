"""Clothing layers cut from MakeHuman's body-suit helper, plus the visible skin."""
import numpy as np
from body import BONES, BI, SOLE
from part import (Part, FIXED, SKIN, HAIR, ACCENT, TEAM, NONE, MASK_HAIR, MASK_BEARD, srgb, quads_to_tris,
                  vertex_normals, adjacency, smooth, sstep)
from mh import normalize

# Atlas regions in pixels of a 2048 square: x0, y0, x1, y1 (y down).
ATLAS = 2048
R_HEAD = (0, 0, 1024, 2048)
R_CLOTH = (1024, 0, 2048, 1024)
R_HANDS = (1024, 1024, 2048, 1536)
R_HAIR = (1024, 1536, 1536, 2048)
R_EYES = (1536, 1536, 2048, 1792)
R_FLAT = (1536, 1792, 2048, 2048)     # plain white, flat normal: untextured gear
FLAT_UV = np.array([(R_FLAT[0] + R_FLAT[2]) / 2, (R_FLAT[1] + R_FLAT[3]) / 2]) / ATLAS

# Cloth tile layout (fractions of the tile): part -> (u0, v0, u1, v1)
CLOTH_RECT = {
    'torso': (.0, .0, .5, .58), 'legR': (.5, .0, .75, .62), 'legL': (.75, .0, 1., .62),
    'armR': (.0, .6, .25, 1.), 'armL': (.25, .6, .5, 1.), 'footR': (.5, .64, .75, 1.), 'footL': (.75, .64, 1., 1.),
}


def region_uv(rect, uv):
    """Map tile-local uv (0..1, v down) into atlas coordinates."""
    x0, y0, x1, y1 = rect
    return np.stack([(x0 + uv[..., 0] * (x1 - x0)) / ATLAS, (y0 + uv[..., 1] * (y1 - y0)) / ATLAS], -1)


class Suit:
    """Shared analysis of the body-suit helper for one body."""

    def __init__(self, body):
        self.body = body
        base = body.base
        self.vid = base.groups['helper-tights']
        self.F = base.F[base.faces('helper-tights')]
        self.tris = quads_to_tris(self.F)
        self.V = body.V
        self.N = np.zeros_like(self.V)
        local = {v: i for i, v in enumerate(self.vid)}
        lt = np.vectorize(local.get)(self.tris)
        self.N[self.vid] = vertex_normals(self.V[self.vid], lt)
        self.edges = adjacency(len(self.V), self.tris)
        W = body.W
        g = lambda *names: sum(W[:, BI[n]] for n in names)
        self.w_arm = {'R': g('uR', 'lR', 'palmR'), 'L': g('uL', 'lL', 'palmL')}
        self.w_leg = {'R': g('thighR', 'kneeR', 'footR'), 'L': g('thighL', 'kneeL', 'footL')}
        self.w_foot = {'R': g('footR'), 'L': g('footL')}
        self.w_torso = g('base', 'body', 'chest', 'neck', 'head')
        self.fc = self.V[self.F].mean(1)                       # face centres
        # Face part for UV islands.
        fw = lambda w: w[self.F].mean(1)
        cand = {'torso': fw(self.w_torso), 'armR': fw(self.w_arm['R']), 'armL': fw(self.w_arm['L']),
                'legR': fw(self.w_leg['R'] - self.w_foot['R']), 'legL': fw(self.w_leg['L'] - self.w_foot['L']),
                'footR': fw(self.w_foot['R']), 'footL': fw(self.w_foot['L'])}
        names = list(cand)
        self.part = np.array(names)[np.argmax(np.stack([cand[n] for n in names]), 0)]
        J = body.J
        # A boot shaft belongs to the leg island up to the ankle; below it is the foot island.
        low = self.fc[:, 1] < J['footL'][1] + .035
        for S in 'RL':
            self.part[low & (self.part == 'leg' + S)] = 'foot' + S
            self.part[~low & (self.part == 'foot' + S)] = 'leg' + S

    def _unwrap(self, part, P):
        """Angle around a body part's axis and distance along it for points P."""
        J = self.body.J
        S = part[-1]
        sx = 1 if S == 'L' else -1
        if part == 'torso':
            top = J['head'][1]
            a = np.arctan2(P[:, 0], -(P[:, 2] - J['chest'][2]))              # seam down the front (zip line)
            t = (top - P[:, 1]) / (top - (J['base'][1] - .16))
        elif part.startswith('arm'):
            c = J['u' + S]
            a = np.arctan2(P[:, 2] - c[2], (P[:, 0] - c[0]) * sx)            # seam on the inner arm
            t = (c[1] + .09 - P[:, 1]) / (c[1] + .09 - (J['palm' + S][1] - .05))
        elif part.startswith('leg'):
            c = J['thigh' + S]
            a = np.arctan2(P[:, 2] - c[2], (P[:, 0] - c[0]) * sx)            # seam on the inner leg
            t = (c[1] + .17 - P[:, 1]) / (c[1] + .17 - (J['foot' + S][1] - .06))
        else:
            c = J['foot' + S]
            a = np.arctan2((P[:, 0] - c[0]) * sx, P[:, 1] - .065)            # around the foot, seam under the sole
            t = (P[:, 2] - (c[2] - .1)) / .36
        return a, t

    def corner_uv(self, faces):
        """Cylindrical unwrap per body part. Returns uv [n,4,2] in cloth-tile space."""
        out = np.zeros((len(faces), 4, 2))
        for fi, f in enumerate(faces):
            part = self.part[f]
            a, t = self._unwrap(part, self.V[self.F[f]])
            d = a - a[0]
            a = a[0] + np.where(d > np.pi, d - 2 * np.pi, np.where(d < -np.pi, d + 2 * np.pi, d))
            x0, y0, x1, y1 = CLOTH_RECT[part]
            out[fi, :, 0] = x0 + np.clip(.5 + a / (2 * np.pi) * .9, 0, 1) * (x1 - x0)
            out[fi, :, 1] = y0 + np.clip(.03 + t * .94, 0, 1) * (y1 - y0)
        return out

    def piece(self, face_mask, pos, col=(1, 1, 1), pbr=(.8, 0, 0), slot=FIXED, lip=0.0, W=None):
        """Cut faces out of the suit as their own layer.

        pos: full vertex array for this layer (already offset/shaped).
        lip: fold every open edge inward by this much to give the cloth thickness.
        """
        faces = np.nonzero(face_mask)[0]
        if not len(faces):
            return None
        cuv = self.corner_uv(faces)
        quads = self.F[faces]
        # Weld corners that share a vertex and (nearly) a UV.
        key = np.concatenate([quads.reshape(-1, 1), np.round(cuv.reshape(-1, 2) * 4096)], 1).astype(np.int64)
        uniq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.ravel()
        src = quads.reshape(-1)[first]
        nq = inv.reshape(-1, 4)
        P = pos[src]
        tris = quads_to_tris(nq)
        Wt = (self.body.W if W is None else W)[src]
        col = np.asarray(col, float)
        col = col[src] if col.ndim == 2 else col
        pbr = np.asarray(pbr, float)
        pbr = pbr[src] if pbr.ndim == 2 else pbr
        slot = np.asarray(slot)
        slot = slot[src] if slot.ndim == 1 else slot
        part = Part(P, tris, Wt, uv=region_uv(R_CLOTH, cuv.reshape(-1, 2)[first]), col=col, pbr=pbr, slot=slot)
        part.src = src
        if lip:
            part = add_lip(part, lip)
        return part


def boundary_edges(tris):
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    key = np.sort(e, 1)
    _, idx, cnt = np.unique(key, axis=0, return_index=True, return_counts=True)
    return e[idx[cnt == 1]]


def add_lip(part, depth):
    """Fold open edges inward (against the normal) so cloth has a visible edge."""
    pos_key = np.round(part.pos * 20000).astype(np.int64)
    _, canon = np.unique(pos_key, axis=0, return_inverse=True)
    canon = canon.ravel()
    raw = np.concatenate([part.tris[:, [0, 1]], part.tris[:, [1, 2]], part.tris[:, [2, 0]]])
    key = np.sort(canon[raw], 1)
    _, idx, cnt = np.unique(key, axis=0, return_index=True, return_counts=True)
    bd = raw[idx[cnt == 1]]
    if not len(bd):
        return part
    verts = np.unique(bd)
    new = np.full(len(part.pos), -1)
    new[verts] = len(part.pos) + np.arange(len(verts))
    out = part.copy()
    for k in ('W', 'uv', 'nrm', 'pbr', 'slot', 'mask'):
        setattr(out, k, np.concatenate([getattr(part, k), getattr(part, k)[verts]]))
    # Clamped hems leave sliver faces with wild normals: fold along the smoothed surface direction.
    soft = normalize(smooth(part.nrm, adjacency(len(part.pos), part.tris), steps=6))
    out.pos = np.concatenate([part.pos, part.pos[verts] - soft[verts] * depth])
    out.col = np.concatenate([part.col, part.col[verts] * .5])
    a, b = bd[:, 0], bd[:, 1]
    out.tris = np.concatenate([part.tris, np.stack([b, a, new[a]], 1), np.stack([b, new[a], new[b]], 1)])
    if hasattr(part, 'src'):
        out.src = np.concatenate([part.src, part.src[verts]])
    return out


def radial_floor(pos, axis_xz, rmin, mask):
    """Push points away from a vertical axis until they are at least rmin from it."""
    d = pos[:, [0, 2]] - axis_xz
    r = np.maximum(np.linalg.norm(d, axis=1), 1e-6)
    k = np.where(mask > 0, np.maximum(r, r + (rmin - r) * mask) / r, 1)
    out = pos.copy()
    out[:, [0, 2]] = axis_xz + d * k[:, None]
    return out


def boots(suit, top, shaft=.012, colour='2b2019', sole_colour='0d0d0e', rough=.55):
    """Leather boots from the suit's feet: thick sole, welt and a shaft up the calf."""
    body, V, N = suit.body, suit.V, suit.N
    J = body.J
    pos = V + N * shaft
    y = V[:, 1]
    col = np.tile(srgb(colour), (len(V), 1))
    pbr = np.tile([rough, 0, 0], (len(V), 1)).astype(float)
    foot = suit.w_foot['R'] + suit.w_foot['L']
    for S in 'RL':
        m = sstep(.0, .04, y - J['foot' + S][1]) * (suit.w_leg[S] > .5)
        pos = radial_floor(pos, J['foot' + S][[0, 2]], .06 * body.scale, m)
    # Sole: flatten the underside into a slab that juts out past the upper.
    under = (y < SOLE + .016) & (foot > .3)
    welt = (y >= SOLE + .016) & (y < SOLE + .034) & (foot > .3)
    out_dir = normalize(N * [1, 0, 1])
    pos[under, 1] = 0
    pos[under] += out_dir[under] * .006
    pos[welt, 1] = SOLE
    pos[welt] += out_dir[welt] * .007
    col[under | welt] = srgb(sole_colour)
    pbr[under | welt] = [.9, 0, 0]
    high = y > top
    pos[high, 1] = top
    return suit.piece(face_any(suit, y < top), pos, col=col, pbr=pbr, lip=.012)


def collar_field(suit, height, V=None):
    """Positive above a stand-up collar line that hugs the neck and dips at the front."""
    J, V = suit.body.J, suit.V if V is None else V
    r = np.hypot(V[:, 0], V[:, 2] - J['neck'][2])
    return V[:, 1] - (J['neck'][1] + height) - 1.6 * np.maximum(0, r - .062 * suit.body.scale) + .03 * sstep(0, .08, V[:, 2] - J['neck'][2])


def face_any(suit, mask):
    return mask[suit.F].any(1)


def stealer_clothes(suit, female=False, jacket=((.5, .5, .5), TEAM), trouser_colour='3b3a35', boot_colour='2b2019', gaiter=True):
    """Field jacket (team dye by default), cargo trousers, boots and a neck gaiter."""
    body, V, N = suit.body, suit.V, suit.N
    J = body.J
    y = V[:, 1]
    hem = J['base'][1] + .035
    boot_top = J['footL'][1] + .21
    arm = suit.w_arm['R'] + suit.w_arm['L']
    is_arm = np.char.startswith(suit.part, 'arm')
    cf = collar_field(suit, .0)

    # Jacket: soften the anatomy underneath, then let it stand off the body.
    soft = smooth(V, suit.edges, weight=np.clip(1 - arm * .6, 0, 1) * sstep(hem - .12, hem, y), steps=10)
    waist = np.exp(-((y - (J['body'][1] + .03)) / .12) ** 2) * (1 - arm)
    jp = soft + N * (.019 + (.006 if female else .02) * waist + .006 * (1 - arm))[:, None]
    cuff = sstep(J['palmL'][1] + .07, J['palmL'][1] + .03, y) * arm
    jp -= N * (.009 * cuff)[:, None]
    low = (y < hem) & (arm < .5)
    jp[low, 1] = hem                                           # straight hem
    jp += normalize(N * [1, 0, 1]) * (.014 * sstep(hem + .1, hem, y) * (arm < .5))[:, None]
    up = cf > 0
    jp[up, 1] -= cf[up]                                        # collar line
    jp[up] += normalize(N[up] * [1, 0, 1]) * .008
    jacket = suit.piece((face_any(suit, (y > hem)) | is_arm) & face_any(suit, cf < 0),
                        jp, col=jacket[0], pbr=(.82, 0, 0), slot=jacket[1], lip=.014)

    # Trousers: loose through the thigh, straight below the knee, bloused over the boot.
    softer = smooth(V, suit.edges, weight=(suit.w_leg['R'] + suit.w_leg['L'] > .5) * sstep(boot_top, boot_top + .1, y), steps=4)
    tp = softer + N * (.013 + .006 * sstep(J['kneeL'][1], J['base'][1], y))[:, None]
    for S in 'RL':
        k = J['knee' + S]
        own = suit.w_leg[S] > .5
        tp = radial_floor(tp, k[[0, 2]], .074 * body.scale, sstep(k[1] + .06, k[1] - .1, y) * own)
        blouse = np.exp(-((y - (boot_top + .04)) / .04) ** 2) * own
        tp += normalize(N * [1, 0, 1]) * (.014 * blouse)[:, None]
    trousers = suit.piece(face_any(suit, y < hem + .06) & face_any(suit, y > boot_top - .05) & ~is_arm,
                          tp, col=srgb(trouser_colour), pbr=(.86, 0, 0))

    # Neck gaiter: bunched tube in the accent colour.
    bunch = sstep(-.05, .0, cf) * sstep(.075, .03, cf)
    gp = V + N * (.005 + .013 * bunch)[:, None]
    over = cf > .075
    gp[over, 1] -= cf[over] - .075
    suit.jacket_pos, suit.trouser_pos = jp, tp
    out = {'jacket': jacket, 'trousers': trousers, 'boots': boots(suit, boot_top, colour=boot_colour)}
    if gaiter:
        out['gaiter'] = suit.piece(face_any(suit, cf > -.05) & face_any(suit, cf < .075), gp, col=(.7, .7, .7), pbr=(.93, 0, 0), slot=ACCENT, lip=.005)
    return out


def skull_centre(body, shared):
    """Centre of the cranium for this body (hair and helmets grow from it)."""
    F = body.base.F[shared.faces][shared.head]
    v = body.V[np.unique(F)]
    return np.array([0, v[:, 1].max() - .105 * body.rel, v[:, 2].min() + (v[:, 2].max() - v[:, 2].min()) * .44])


def chin_height(body, shared):
    F = body.base.F[shared.faces][shared.head]
    v = body.V[np.unique(F)]
    eye = body.V[body.base.groups['helper-l-eye']].mean(0)
    return v[(np.abs(v[:, 0]) < .01) & (v[:, 2] > eye[2] - .03)][:, 1].min(), eye, np.linalg.norm(body.V[body.base.groups['helper-l-eye']] - eye, axis=1).max()


def islands(corner_ids):
    """Connected components of faces [n,k] that share UV indices."""
    parent = {}
    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for f in corner_ids:
        r = find(f[0])
        for c in f[1:]:
            parent[find(c)] = r
    return np.array([find(f[0]) for f in corner_ids])


def pack(uv, corner_ids, rect, pad=10):
    """Shelf-pack UV islands into an atlas rectangle at one common scale."""
    isl = islands(corner_ids)
    ids = np.unique(isl)
    box = {}
    for i in ids:
        pts = uv[np.unique(corner_ids[isl == i])]
        box[i] = (pts.min(0), pts.max(0))
    order = sorted(ids, key=lambda i: -(box[i][1][1] - box[i][0][1]))
    W, H = rect[2] - rect[0], rect[3] - rect[1]

    def layout(s):
        x = y = row = 0
        place = {}
        for i in order:
            w, h = (box[i][1] - box[i][0]) * s + pad
            if x + w > W:
                x, y, row = 0, y + row, 0
            if x + w > W or y + h > H:
                return None
            place[i] = (x + pad / 2, y + pad / 2)
            x, row = x + w, max(row, h)
        return place
    lo, hi = 1., 20000.
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if layout(mid) else (lo, mid)
    place = layout(lo)
    out = np.zeros_like(uv)
    for i in ids:
        vt = np.unique(corner_ids[isl == i])
        p = (uv[vt] - box[i][0]) * lo + place[i]
        out[vt] = (p + [rect[0], rect[1]]) / ATLAS
    return out


class Shared:
    """Topology choices made once on the male body so both genders share one atlas."""

    def __init__(self, body):
        base, V, W, J = body.base, body.V, body.W, body.J
        self.faces = base.faces('body')
        F = base.F[self.faces]
        fc = V[F].mean(1)
        palm = (W[:, BI['palmR']] + W[:, BI['palmL']])[F].mean(1)
        r = np.hypot(fc[:, 0], fc[:, 2] - J['neck'][2])
        self.head = fc[:, 1] > J['neck'][1] - .06 + .9 * np.maximum(0, r - .07)
        self.hands = (palm > .5) | ((palm > .12) & (fc[:, 1] < J['palmL'][1] + .035))
        vt = base.VT * [1, -1] + [0, 1]                       # v down, like the atlas
        self.uv = {'head': pack(vt, base.FT[self.faces][self.head], R_HEAD),
                   'hands': pack(vt, base.FT[self.faces][self.hands], R_HANDS)}
        lip = sum(np.linalg.norm(base.target('mouth/mouth-%slip-volume-incr' % k), axis=1) for k in ('upper', 'lower'))
        self.lip = np.clip(lip / lip.max() * 2.5, 0, 1)
        lips = V[self.lip > .5]
        eye = V[base.groups['helper-l-eye']]
        self.eye = eye.mean(0)
        self.eye_r = np.linalg.norm(eye - self.eye, axis=1).max()
        self.mouth_y = lips[:, 1].mean()
        head_v = V[np.unique(F[self.head])]
        self.chin_y = head_v[(np.abs(head_v[:, 0]) < .01) & (head_v[:, 2] > self.eye[2] - .03)][:, 1].min()
        self.split_y = (self.eye[1] + self.mouth_y) / 2 - .004
        self.upper = V[:, 1] > self.split_y
        top = head_v[:, 1].max()
        self.skull = np.array([0, top - .105, head_v[:, 2].min() + (head_v[:, 2].max() - head_v[:, 2].min()) * .44])


def skin_parts(body, shared):
    """Head, neck and hands from the body mesh (everything else is under cloth)."""
    base = body.base
    F, FT = base.F[shared.faces], base.FT[shared.faces]
    V, W = body.V, body.W
    out = {}
    for name, m in (('head', shared.head), ('hands', shared.hands)):
        q, qt = F[m], FT[m]
        key = np.stack([q.reshape(-1), qt.reshape(-1)], 1)
        uniq, inv = np.unique(key, axis=0, return_inverse=True)
        src = uniq[:, 0]
        tris = quads_to_tris(inv.ravel().reshape(-1, 4))
        pbr = np.tile([.5, 0, 0], (len(src), 1)).astype(float)
        pbr[:, 0] -= .16 * shared.lip[src]
        mask = np.where(shared.upper[src], MASK_HAIR, MASK_BEARD) if name == 'head' else NONE
        part = Part(V[src], tris, W[src], uv=shared.uv[name][uniq[:, 1]], pbr=pbr, slot=SKIN, mask=mask)
        part.src, part.lip, part.hand = src, shared.lip[src], np.full(len(src), float(name == 'hands'))
        out[name] = part
    return out


EYE = 5        # tint slot: fixed colour, UV shifted per character to pick an iris


def eyes(body):
    """MakeHuman's eyeballs with a front-on planar UV into the iris tile."""
    base = body.base
    parts = []
    for side in 'lr':
        F = base.F[base.faces('helper-%s-eye' % side)]
        ids, inv = np.unique(F, return_inverse=True)
        P = body.V[ids]
        c = P.mean(0)
        r = np.linalg.norm(P - c, axis=1).max()
        d = (P - c) / r
        front = d[:, 2] > 0
        k = np.where(front, 1, 1 / np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6))   # back half folds to the rim
        uv = np.stack([.5 + d[:, 0] * k * .47, .5 - d[:, 1] * k * .47], 1)
        tile = (R_EYES[0], R_EYES[1], R_EYES[0] + 256, R_EYES[1] + 256)
        parts.append(Part(P, quads_to_tris(inv.reshape(-1, 4)), body.W[ids], uv=region_uv(tile, uv),
                          nrm=normalize(P - c), pbr=(.12, 0, 0), slot=EYE))
    return Part.join(parts)
