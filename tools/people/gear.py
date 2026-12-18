"""Equipment built around a dressed body: pack, belt, straps, armour, cape, glasses."""
import numpy as np
import bpy  # noqa: F401 (makes mathutils importable)
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from body import BI, BONES
from part import (Part, FIXED, TEAM, ACCENT, srgb, rigid, blend, loft, box, transform, vertex_normals, smooth, sstep,
                  quads_to_tris)
from mh import normalize, axis_angle
from outfit import FLAT_UV, face_any, radial_floor

CANVAS, WEB, LEATHER = srgb('4a4838'), srgb('1c1c1e'), srgb('3a2a1e')
STEEL, DARK_STEEL, BRONZE = srgb('727985'), srgb('3a3d44'), srgb('8a6a3c')
METAL = (.5, .55, 0)


class Surface:
    """Ray casts and nearest-vertex weights against one or more parts."""

    def __init__(self, parts, arms=True):
        p = Part.join(parts)
        if not arms:                                           # sleeves hang beside the hips
            w = sum(p.W[:, BI[b + S]] for b in ('u', 'l', 'palm') for S in 'RL')
            p = p.copy()
            p.tris = p.tris[(w[p.tris] < .5).all(1)]
        self.part = p
        self.tree = BVHTree.FromPolygons([Vector(v) for v in p.pos], [tuple(int(i) for i in t) for t in p.tris])
        used = np.unique(p.tris)
        self.kd = KDTree(len(used))
        for i in used:
            self.kd.insert(Vector(p.pos[i]), int(i))
        self.kd.balance()

    def hit(self, origin, direction, far=1.):
        """Farthest surface point along a ray from inside the body (None if it misses)."""
        o, d = Vector(origin), Vector(normalize(np.asarray(direction, float)))
        best = None
        for _ in range(6):
            loc, nrm, idx, dist = self.tree.ray_cast(o, d, far)
            if loc is None:
                break
            best = (np.array(loc), np.array(nrm))
            o = loc + d * 1e-4
        return best

    def weights(self, pos):
        return np.stack([self.part.W[self.kd.find(Vector(p))[1]] for p in pos])


def flat(part):
    part.uv[:] = FLAT_UV
    return part


def solid(pos, tris, W, colour, pbr=(.8, 0, 0), slot=FIXED, weld=False):
    return flat(Part(pos, tris, W, nrm=vertex_normals(pos, tris, weld), col=colour, pbr=pbr, slot=slot))


def ribbon(points, normals, width_dir, width, thick, W, colour, pbr=(.85, 0, 0), slot=FIXED, closed=False):
    """Strap lying on a surface: top face plus two edge walls."""
    pts = np.asarray(points) + np.asarray(normals) * thick
    n = len(pts)
    wd = np.broadcast_to(np.asarray(width_dir, float), pts.shape)
    wd = normalize(wd - normals * np.sum(wd * normals, 1, keepdims=True))
    a, b = pts - wd * width / 2, pts + wd * width / 2
    a0, b0 = a - normals * thick, b - normals * thick
    pos = np.concatenate([a, b, a, a0, b, b0])
    tris = []
    last = n if closed else n - 1
    for i in range(last):
        j = (i + 1) % n
        for o0, o1, flip in ((0, n, False), (2 * n, 3 * n, True), (4 * n, 5 * n, False)):
            q = [o0 + i, o0 + j, o1 + j, o1 + i]
            if flip:
                q = q[::-1]
            tris += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]
    tris = np.array(tris)
    nrm = np.concatenate([normals] * 2 + [-wd, -wd, wd, wd])
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    flip = (fn * nrm[tris[:, 0]]).sum(1) < 0
    tris[flip] = tris[flip][:, ::-1]
    Wn = np.concatenate([W] * 6)
    col = np.tile(colour, (len(pos), 1)) * np.concatenate([np.ones(2 * n), np.full(4 * n, .6)])[:, None]
    return flat(Part(pos, tris, Wn, nrm=nrm, col=col, pbr=pbr, slot=slot))


def ring_around(surface, centre, y, n=32, clear=.01):
    """Body cross-section at a height as a smooth loop that clears the cloth."""
    ang = np.arange(n) / n * 2 * np.pi
    dirs = np.stack([np.sin(ang), np.zeros(n), np.cos(ang)], 1)
    r = np.zeros(n)
    for i in range(n):
        for dy in (-.02, 0, .02):                              # hems and folds near this height
            h = surface.hit([centre[0], y + dy, centre[2]], dirs[i])
            if h is not None:
                r[i] = max(r[i], np.hypot(h[0][0] - centre[0], h[0][2] - centre[2]))
    r = np.where(r > 0, r, r[r > 0].mean())
    for _ in range(3):
        r = np.maximum(r, (np.roll(r, 1) + r + np.roll(r, -1)) / 3)
    r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4 + clear
    pts = np.stack([centre[0] + dirs[:, 0] * r, np.full(n, y), centre[2] + dirs[:, 2] * r], 1)
    tangent = np.roll(pts, -1, 0) - np.roll(pts, 1, 0)
    nrm = normalize(np.stack([tangent[:, 2], np.zeros(n), -tangent[:, 0]], 1))
    nrm *= np.sign((nrm * dirs).sum(1))[:, None]
    return pts, nrm


def belt(surface, J, y, width=.045, colour=WEB, pouches=True, colour_pouch=CANVAS):
    pts, nrm = ring_around(surface, J['body'], y)
    W = surface.weights(pts - nrm * .012)
    parts = [ribbon(pts, nrm, [0, 1, 0], width, .007, W, colour, closed=True)]
    # Buckle and pouches ride on the belt.
    def frame(angle):
        i = int(round(angle / (2 * np.pi) * len(pts))) % len(pts)
        p, n = pts[i], nrm[i]
        t = normalize(np.cross([0, 1, 0], n))
        return i, p, n, np.stack([t, [0, 1, 0], n], 1)
    i, p, n, R = frame(0)
    bp, bt = box([0, 0, 0], (.02, .017, .004))
    parts.append(solid(transform(bp, R, p + n * .011), bt, np.tile(W[i], (len(bp), 1)), srgb('8d8a80'), (.4, .8, 0)))
    for ang, (w, h, d) in ((.95, (.032, .042, .017)), (1.55, (.024, .036, .015)), (-1.05, (.036, .046, .019)), (-2.3, (.038, .034, .016)), (2.45, (.028, .04, .016))) if pouches else ():
        i, p, n, R = frame(ang)
        rings = [((0, -h, d), w * .8, d * .8, .5), ((0, -h * .8, d), w, d, .45), ((0, h * .5, d), w, d, .45), ((0, h * .86, d), w * 1.04, d * 1.06, .45), ((0, h, d), w * .85, d * .7, .5)]
        lp, lt = loft(rings, n=10)
        q = solid(transform(lp, R, p + n * .004 + [0, -.014, 0]), lt, np.tile(W[i], (len(lp), 1)), colour_pouch, (.93, 0, 0), weld=True)
        q.col = q.col * np.where(lp[:, 1] > h * .45, .78, 1.)[:, None]          # darker flap
        parts.append(q)
    return Part.join(parts)


def shoulder_straps(surface, J, x, top, bottom, width=.04, colour=WEB):
    """Pack straps: up the chest from the belt, over each shoulder and down the back, joined by a sternum strap."""
    parts, cz, arc_y = [], J['chest'][2] + .01, top - .09
    rays = [((y, 0.), (0, 0, 1)) for y in np.linspace(bottom, arc_y, 9)[:-1]]
    rays += [((arc_y, 0.), (0, np.sin(a), np.cos(a))) for a in np.linspace(0, np.pi, 9)]
    rays += [((y, 0.), (0, 0, -1)) for y in np.linspace(arc_y, bottom, 9)[1:]]
    for sx in (-1, 1):
        pts, nrm = [], []
        for (y, _), d in rays:
            h = surface.hit([sx * x, y, cz], d)
            if h is not None:
                pts.append(h[0])
                nrm.append(normalize(np.asarray(d, float) * .6 + h[1] * .4))
        pts, nrm = np.array(pts), np.array(nrm)
        chain = np.array([[i, i + 1] for i in range(len(pts) - 1)])
        pts = smooth(pts, chain, steps=2) + nrm * .005
        parts.append(ribbon(pts, nrm, [1, 0, 0], width, .007, surface.weights(pts - nrm * .012), colour))
    y = arc_y - .1
    row = [surface.hit([u * x, y, cz], [0, 0, 1]) for u in np.linspace(-1, 1, 7)]
    pts = np.array([h[0] for h in row]) + [0, 0, .006]
    parts.append(ribbon(pts, np.tile([0, 0, 1.], (len(pts), 1)), [0, 1, 0], .022, .006, surface.weights(pts - [0, 0, .014]), colour))
    return Part.join(parts)


def backpack(surface, J, colour=CANVAS, flap_slot=TEAM):
    """Canvas rucksack: main bag, flap in the team dye, side pockets, rolled blanket."""
    top, bottom = J['uL'][1] - .015, J['body'][1] - .01
    back = min(surface.hit([0, y, J['chest'][2]], [0, 0, -1])[0][2] for y in np.linspace(bottom, top, 6))
    depth, half = .13, .145
    cz = back - depth / 2 + .012
    h = top - bottom
    rings = [((0, bottom + h * t, cz - .01 * np.sin(t * np.pi)), half * w, depth / 2 * d, .55)
             for t, w, d in ((0, .82, .8), (.06, .95, .98), (.3, 1, 1.05), (.7, .97, 1), (.92, .9, .9), (1, .72, .7))]
    pos, tris = loft(rings, n=16)
    W = rigid(len(pos), 'chest')
    parts = [solid(pos, tris, W, colour, (.92, 0, 0), weld=True)]
    # Flap over the top and down the outer face.
    fl = [((0, bottom + h * t, cz - depth * .08 - .012 * np.sin(t * np.pi)), half * w + .006, depth / 2 * d + .008, .6)
          for t, w, d in ((.56, .96, .92), (.75, .97, 1), (.93, .9, .92), (1.02, .7, .7))]
    fp, ft = loft(fl, n=16)
    keep = fp[:, 2] < cz + depth * .2
    parts.append(solid(fp, ft[keep[ft].all(1)], rigid(len(fp), 'chest'), (.62, .62, .62), (.88, 0, 0), slot=flap_slot, weld=True))
    for sx in (-1, 1):
        sp, st = loft([((sx * (half + .012), bottom + h * t, cz - .005), .034 * w, .05 * w, .6) for t, w in ((.05, .8), (.1, 1), (.36, 1), (.42, .75))], n=10)
        parts.append(solid(sp, st, rigid(len(sp), 'chest'), colour * .85, (.92, 0, 0), weld=True))
    # Bedroll strapped under the bag.
    R = axis_angle([0, 0, 1], np.pi / 2)
    rp, rt = loft([((0, t, 0), .052 * w, .052 * w) for t, w in ((-.17, .7), (-.16, 1), (.16, 1), (.17, .7))], n=12)
    rp = transform(rp, R, [0, bottom - .035, cz - .005])
    parts.append(solid(rp, rt, rigid(len(rp), 'chest'), srgb('6b6048'), (.95, 0, 0), weld=True))
    for sx in (-.09, .09):
        bp, bt = loft([((0, t, 0), .056, .056) for t in (-.012, .012)], n=12, caps=False)
        bp = transform(bp, R, [sx, bottom - .035, cz - .005])
        parts.append(solid(bp, bt, rigid(len(bp), 'chest'), WEB, weld=True))
    return Part.join(parts)


def plate(suit, base, region, cuts, offset, bone, colour, pbr=METAL, steps=6, lip=.012, trim=None):
    """Rigid armour plate: a smoothed, inflated copy of part of a clothing layer.

    base: that layer's full vertex array. region: vertices allowed in the plate.
    cuts: [(field(P) -> [N], sign)] straight edges; the plate is where every field is
    positive, sign +1 for a lower bound in y and -1 for an upper bound.
    """
    from outfit import add_lip, boundary_edges
    from atlas import fbm
    F = suit.F
    fm = region[F].all(1)
    for f, _ in cuts:
        fm &= (f(suit.V) > 0)[F].any(1)
    pos = smooth(base, suit.edges, weight=region.astype(float), steps=steps)
    pos = pos + normalize(smooth(suit.N, suit.edges, steps=3)) * offset
    for f, sgn in cuts:
        v = f(pos)
        bad = v < 0
        pos[bad, 1] -= v[bad] * sgn
    p = suit.piece(fm, pos, col=colour, pbr=pbr, W=rigid(len(suit.V), bone))
    if p is None:
        return None
    # Hammered, worn metal: uneven tone instead of a texture.
    p.col = p.col * (.8 + .4 * fbm(p.pos, 30, 3, 7))[:, None]
    if trim is not None:
        p.col[np.unique(boundary_edges(p.tris))] = trim
    return flat(add_lip(p, lip))


def pauldron(J, S, scale, colour, trim, slot_trim=FIXED):
    """Layered shoulder guard."""
    sx = 1 if S == 'L' else -1
    c = J['u' + S] + np.array([sx * .012, .035, 0]) * scale
    parts = []
    for k, (drop, size, bone) in enumerate(((0, 1., 'chest'), (.055, .9, 'u' + S))):
        rings = []
        for t in np.linspace(0, 1, 6):
            a = t * np.pi * .5
            rings.append(((0, np.cos(a) * .07 * size, 0), .092 * size * np.sin(a) + .004, .1 * size * np.sin(a) + .004))
        pos, tris = loft(rings[::-1], n=14, caps=False)
        pos = transform(pos, axis_angle([0, 0, 1], -sx * .5), c - [0, drop * scale, 0])
        pos = (pos - c) * scale + c
        p = solid(pos, tris, rigid(len(pos), bone), colour, METAL, weld=True)
        rimv = pos[:, 1] < pos[:, 1].min() + .012
        p.col[rimv] = trim
        if slot_trim != FIXED:
            p.slot[rimv] = slot_trim
            p.pbr[rimv] = (.5, .2, 0)
        # Close the underside so the shell is not see-through from below.
        inner = p.copy()
        inner.tris = inner.tris[:, ::-1]
        inner.nrm = -inner.nrm
        inner.pos = inner.pos - p.nrm * .004
        inner.col *= .4
        parts += [p, inner]
    return Part.join(parts)


def cape(surface, J, scale, length=.78, slot=TEAM, n=9):
    """Half cape hung from the shoulders, weighted to swing on the cloth bone."""
    cols, rows = n, n
    top = J['uL'][1] + .035
    half = J['uL'][0] + .02
    pos, wc = [], []
    for r in range(rows):
        t = r / (rows - 1)
        y = top - t * length
        for c in range(cols):
            u = c / (cols - 1) * 2 - 1
            x = u * half * (1 + .12 * t)
            h = surface.hit([x * .8, max(y, J['base'][1]), J['chest'][2]], [0, 0, -1])
            zb = h[0][2] if h is not None else J['chest'][2] - .12
            z = min(zb, J['chest'][2] - .1) - .03 - .05 * t - .018 * np.cos(u * np.pi * 2.5) * t - .05 * (1 - np.abs(u)) * 0
            if r == 0:
                z += .05 * (np.abs(u) ** 2)
                y2 = y - .03 * np.abs(u) ** 2
            else:
                y2 = y
            pos.append([x, y2, z])
            wc.append(sstep(.02, .45, t))
    pos, wc = np.array(pos), np.array(wc)
    quads = [[r * cols + c, r * cols + c + 1, (r + 1) * cols + c + 1, (r + 1) * cols + c] for r in range(rows - 1) for c in range(cols - 1)]
    tris = quads_to_tris(np.array(quads))
    if vertex_normals(pos, tris)[:, 2].sum() > 0:               # the outer face looks backwards
        tris = tris[:, ::-1]
    W = blend(len(pos), [('chest', 1 - wc), ('cloth', wc)])
    shade = (.6 + .12 * np.cos(np.linspace(-1, 1, cols) * np.pi * 2.5))[None, :].repeat(rows, 0).ravel()
    outer = flat(Part(pos, tris, W, col=np.stack([shade] * 3, 1), pbr=(.9, 0, 0), slot=slot))
    fn = outer.nrm
    inner = flat(Part(pos - fn * .004, tris[:, ::-1], W, nrm=-fn, col=np.stack([shade * .55] * 3, 1), pbr=(.95, 0, 0), slot=slot))
    # Clasp chain across the collar bones.
    return Part.join([outer, inner])


def tube(points, radius, n=6, closed=False):
    """Swept tube through points (constant or per-point radius)."""
    P = np.asarray(points, float)
    m = len(P)
    r = np.broadcast_to(np.asarray(radius, float), (m,))
    pos, tris = [], []
    up = np.array([0, 1., 0])
    prev = None
    for i in range(m):
        t = normalize(P[(i + 1) % m] - P[i - 1]) if closed else normalize(P[min(i + 1, m - 1)] - P[max(i - 1, 0)])
        a = np.cross(t, up if abs(t @ up) < .95 else [1, 0, 0])
        if prev is not None:
            a = prev - t * (prev @ t)
        a = normalize(a)
        prev = a
        b = np.cross(t, a)
        for k in range(n):
            ang = k / n * 2 * np.pi
            pos.append(P[i] + (a * np.cos(ang) + b * np.sin(ang)) * r[i])
    last = m if closed else m - 1
    for i in range(last):
        j = (i + 1) % m
        for k in range(n):
            k2 = (k + 1) % n
            tris += [[i * n + k, j * n + k, j * n + k2], [i * n + k, j * n + k2, i * n + k2]]
    return np.array(pos), np.array(tris)


def glasses(shared_eye, eye_r, ear, colour, square=.55, head_bone='head'):
    """Acetate frames; square < 1 squares the lens off."""
    ex, ey, ez = shared_eye
    parts = []
    zf = ez + eye_r + .011
    for sx in (-1, 1):
        a = np.linspace(0, 2 * np.pi, 16, endpoint=False)
        sq = lambda t: np.sign(t) * np.abs(t) ** square
        loop = np.stack([sx * (ex + .003) + .0235 * sq(np.cos(a)), ey - .003 + .0175 * sq(np.sin(a)), np.full_like(a, zf)], 1)
        pos, tris = tube(loop, .0019, 5, closed=True)
        parts.append(solid(pos, tris, rigid(len(pos), head_bone), colour, (.3, 0, 0), weld=True))
        arm = [[sx * (ex + .028), ey + .004, zf], [sx * ear[0] * .98, ey + .006, zf - .05], [sx * ear[0], ey + .004, ear[2] + .01], [sx * ear[0] * .98, ey - .014, ear[2] - .015]]
        pos, tris = tube(arm, [.0018, .0017, .0015, .0012], 5)
        parts.append(solid(pos, tris, rigid(len(pos), head_bone), colour, (.3, 0, 0), weld=True))
    pos, tris = tube([[-(ex - .021), ey + .002, zf], [0, ey + .005, zf + .002], [ex - .021, ey + .002, zf]], .0019, 5)
    parts.append(solid(pos, tris, rigid(len(pos), head_bone), colour, (.3, 0, 0), weld=True))
    return Part.join(parts)


def raider_kit(surface, J):
    """Everything a stealer carries."""
    top, bottom = J['uL'][1] + .02, J['base'][1] + .085
    return Part.join([backpack(surface, J), shoulder_straps(surface, J, J['uL'][0] * .55, top, bottom),
                      belt(surface, J, J['base'][1] + .075)])


def guard_armour(suit, surface, J, boot_top, lod):
    """Steel over dark fatigues: cuirass, bracers, greaves, pauldrons, belt and a team cape."""
    from outfit import collar_field
    body, V = suit.body, suit.V
    W = body.W
    arm = suit.w_arm['R'] + suit.w_arm['L']
    leg = suit.w_leg['R'] + suit.w_leg['L']
    above = lambda y0: (lambda P: P[:, 1] - y0, 1)
    below = lambda y1: (lambda P: y1 - P[:, 1], -1)
    collar = (lambda P: -.035 - collar_field(suit, .0, P), -1)
    parts = [plate(suit, suit.jacket_pos, (arm < .3) & (leg < .5), [above(J['body'][1] + .02), collar], .02, 'chest', STEEL, trim=BRONZE, steps=5)]
    for S in 'RL':
        fore = (W[:, BI['l' + S]] + W[:, BI['palm' + S]] > .5) & (suit.w_arm[S] > .5)
        parts.append(plate(suit, suit.jacket_pos, fore, [above(J['palm' + S][1] + .055), below(J['l' + S][1] - .03)], .014, 'l' + S, STEEL, steps=1, trim=BRONZE))
        k = J['knee' + S]
        top = (lambda P, k=k: k[1] - .06 + .125 * sstep(-.03, .03, P[:, 2] - k[2]) - P[:, 1], -1)
        parts.append(plate(suit, suit.trouser_pos, suit.w_leg[S] > .5, [above(boot_top + .012), top], .02, 'knee' + S, STEEL, steps=1, trim=BRONZE))
        parts.append(pauldron(J, S, body.rel, STEEL, (.62, .62, .62), slot_trim=TEAM))
    parts.append(belt(surface, J, J['base'][1] + .06, width=.05, colour=LEATHER, pouches=False))
    return Part.join(parts), cape(surface, J, body.rel, n=9 if lod == 0 else 6)
