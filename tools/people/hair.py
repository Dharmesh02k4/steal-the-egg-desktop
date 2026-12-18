"""Hair cuts and helmets: shells grown from the scalp along rays from the skull centre."""
import numpy as np
from part import Part, HAIR, FIXED, rigid, vertex_normals, sstep
from mh import normalize
from outfit import R_HAIR, FLAT_UV, region_uv
from atlas import noise


def hairline(d):
    """Lowest direction (as d.y) that still grows hair. Must match atlas.paint_skin."""
    side = np.abs(d[..., 0])
    front = .5 + .22 * d[..., 2] - .42 * side * sstep(.1, .8, side)
    back = -.1 - .62 * np.maximum(-d[..., 2], 0) ** .8 + .05 * side
    return np.where(d[..., 2] > 0, front, back)


def direction(phi, theta):
    phi, theta = np.broadcast_arrays(np.asarray(phi, float), np.asarray(theta, float))
    return np.stack([np.sin(theta) * np.sin(phi), np.cos(theta), np.sin(theta) * np.cos(phi)], -1)


def edge_angle(phi, line=hairline):
    """Polar angle of the hairline for each azimuth."""
    th = np.linspace(.2, np.pi * .95, 500)
    d = direction(phi[:, None], th[None, :])
    below = d[..., 1] < line(d)
    return th[np.argmax(below, 1)]


class Scalp:
    """Head radius sampled on a (phi, theta) grid from the skull centre."""

    def __init__(self, surface, centre, nphi=72, ntheta=40):
        self.c = np.asarray(centre, float)
        self.surface = surface
        self.phi = np.arange(nphi) / nphi * 2 * np.pi
        self.theta = np.linspace(0, np.pi * .93, ntheta)
        r = np.zeros((nphi, ntheta))
        for i, p in enumerate(self.phi):
            for j, t in enumerate(self.theta):
                h = surface.hit(self.c, direction(p, t), .4)
                r[i, j] = np.linalg.norm(h[0] - self.c) if h is not None else np.nan
        for j in range(ntheta):                                  # rays that leave through the neck hole
            bad = np.isnan(r[:, j])
            r[bad, j] = r[bad, j - 1] if j else .09
        # Ears and other bumps: never dip below the blurred surface.
        b = r.copy()
        for _ in range(3):
            b = (b + np.roll(b, 1, 0) + np.roll(b, -1, 0)) / 3
            b[:, 1:-1] = (b[:, :-2] + b[:, 1:-1] + b[:, 2:]) / 3
        self.r = np.maximum(r, b)
        self.raw = r

    def radius(self, phi, theta):
        """Bilinear lookup."""
        n, m = self.r.shape
        fi = (np.asarray(phi) % (2 * np.pi)) / (2 * np.pi) * n
        fj = np.clip(np.asarray(theta) / self.theta[-1] * (m - 1), 0, m - 1.001)
        i0, j0 = np.floor(fi).astype(int) % n, np.floor(fj).astype(int)
        a, b = fi - np.floor(fi), fj - j0
        i1 = (i0 + 1) % n
        R = self.r
        return (R[i0, j0] * (1 - a) + R[i1, j0] * a) * (1 - b) + (R[i0, j0 + 1] * (1 - a) + R[i1, j0 + 1] * a) * b


def shell(scalp, style, nphi, ntheta, nhang=0, y_stop=None, colour=1., pbr=(.5, 0, 0), slot=HAIR, uv_rect=R_HAIR, line=hairline, taper=True):
    """Grid shell. style(phi, t) -> (thickness, extra angle past the hairline, hang 0..1).

    Hair rows map v 0..0.7 over the scalp and 0.7..1 over the tips, where the strand
    tile's mask frays the edge (see characterModel.js).
    """
    c = scalp.c
    phi = np.arange(nphi + 1) / nphi * 2 * np.pi + np.pi            # seam at the back of the head
    th_edge = edge_angle(phi, line)
    probe = style(phi, np.ones_like(phi))
    hang = probe[2] if nhang else np.zeros_like(phi)
    th_end = th_edge + probe[1]
    rows, shade, vrow = [], [], []
    for j in range(ntheta):
        t = j / (ntheta - 1)
        th = th_end * t ** .9
        thick = style(phi, np.full_like(phi, t))[0]
        if taper:                                                  # hair lies down towards its edge unless it hangs on
            thick = thick * (1 - (1 - hang) * sstep(.72, 1, t)) + .003
        d = direction(phi, th)
        rows.append(c + d * (scalp.radius(phi, th) + thick)[:, None])
        shade.append(np.full(len(phi), .78 + .22 * np.cos(t * np.pi / 2)))
        vrow.append(t * (.74 if nhang else .97))
    end = rows[-1]
    r_end = np.hypot(end[:, 0] - c[0], end[:, 2] - c[2])
    hdir = np.stack([np.sin(phi), np.zeros_like(phi), np.cos(phi)], 1)
    thick_end = probe[0]
    first_hang = len(rows) - 1
    if nhang:
        stop = np.minimum(end[:, 1], end[:, 1] - hang * (end[:, 1] - y_stop))
        for k in range(1, nhang + 1):
            f = k / nhang
            y = end[:, 1] + (stop - end[:, 1]) * f
            r = np.zeros(len(phi))
            for i in range(len(phi)):
                h = scalp.surface.hit([c[0], y[i], c[2]], hdir[i], .3)
                surf = np.hypot(h[0][0] - c[0], h[0][2] - c[2]) if h is not None else 0
                r[i] = max(surf + thick_end[i] * (1 - .35 * f), r_end[i] * (1 - .2 * f * f))
            r[-1] = r[0] = (r[0] + r[-1]) / 2
            r = np.where(hang > .02, (r + np.roll(r, 1) + np.roll(r, -1)) / 3, r_end)
            rows.append(np.stack([c[0] + hdir[:, 0] * r, y, c[2] + hdir[:, 2] * r], 1))
            shade.append(np.full(len(phi), .8 - .12 * f))
            vrow.append(.74 + .23 * f)
    if not taper:                                                  # solid rim (helmets)
        last = rows[-1]
        inward = np.where((hang > .02)[:, None], -hdir, normalize(c - last))
        rows.append(last + inward * (thick_end + .006)[:, None] + [0, .004, 0])
        shade.append(np.full(len(phi), .4))
        vrow.append(1.)
    n = len(rows)
    pos = np.concatenate(rows)
    w = nphi + 1
    q = np.array([[j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i] for j in range(n - 1) for i in range(nphi)])
    tris = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    nrm = vertex_normals(pos, tris)
    if ((pos - c) * nrm).sum() < 0:
        tris, nrm = tris[:, ::-1], -nrm
    uu = np.tile(np.arange(w) / nphi, n) * .98 + .01
    vv = np.repeat(np.array(vrow), w) * .98 + .01
    uv = region_uv(uv_rect, np.stack([uu, vv], 1)) if uv_rect else np.tile(FLAT_UV, (len(pos), 1))
    col = np.concatenate(shade)[:, None] * np.asarray(colour, float)
    out = Part(pos, tris, rigid(len(pos), 'head'), uv=uv, nrm=nrm, col=col, pbr=pbr, slot=slot)
    if nhang and taper:
        # Lining: the underside of hanging hair, seen from below and through the frayed tips.
        lq = q[(q // w).min(1) >= first_hang]
        lt = np.concatenate([lq[:, [0, 1, 2]], lq[:, [0, 2, 3]]])
        if len(lt):
            flip = lt if ((pos - c) * vertex_normals(pos, lt)).sum() < 0 else lt[:, ::-1]
            inner = Part(pos - nrm * .003, flip, out.W, uv=uv, nrm=-nrm, col=col * .5, pbr=pbr, slot=slot).compact()
            out = Part.join([out, inner])
    return out


def strand(points, radius, n, colour=1.):
    """Tapered bundle (ponytail, bun) with the strand texture along its length."""
    from gear import tube
    pos, tris = tube(points, radius, n)
    m = len(points)
    u = np.tile(np.abs(np.arange(n) / n * 2 - 1), m) * .5 + .25
    v = np.repeat(np.linspace(.05, .95, m), n)
    nrm = vertex_normals(pos, tris)
    c = pos.mean(0)
    if ((pos - c) * nrm).sum() < 0:
        tris, nrm = tris[:, ::-1], -nrm
    return Part(pos, tris, rigid(len(pos), 'head'), uv=region_uv(R_HAIR, np.stack([u, v], 1)), nrm=nrm,
                col=np.full((len(pos), 3), .85) * colour, pbr=(.5, 0, 0), slot=HAIR)


def bumps(phi, t, freq, seed):
    d = direction(phi, t * 2.2)
    return noise(d, freq, seed) - .5


def cuts(scalp, J, chin_y, lod):
    """The four selectable styles."""
    f = lambda phi: np.cos(phi)                                    # 1 at the forehead, -1 at the nape
    s = lambda phi: np.abs(np.sin(phi))
    hi = lod == 0
    nphi, nth = (40, 11) if hi else (20, 6)

    def quiff(phi, t):
        front = sstep(.2, .95, f(phi))
        thick = .012 + .02 * (1 - t) ** .7 + front * (.016 + .04 * np.exp(-((t - .72) / .2) ** 2))
        thick *= 1 - .55 * s(phi) * sstep(.35, .9, t)
        thick += bumps(phi, t, 5, 3) * .008 * (1 - .5 * s(phi))
        return np.maximum(thick, .005), .05 + 0 * phi, np.zeros_like(phi)

    def curls(phi, t):
        thick = .03 + .016 * np.sin(np.clip(t, 0, 1) * np.pi) + bumps(phi, t, 9, 5) * .03 + bumps(phi, t, 17, 6) * .012
        return np.maximum(thick, .012), .12 + .08 * s(phi), np.zeros_like(phi)

    def bob(phi, t):
        thick = .02 + .008 * np.sin(np.clip(t, 0, 1) * np.pi) + bumps(phi, t, 4, 8) * .006
        fringe = sstep(.55, .95, f(phi))
        return thick, .34 * fringe + .05, sstep(.72, .3, f(phi))

    def tied(phi, t):
        thick = .008 + .007 * (1 - t) + bumps(phi, t, 6, 9) * .003
        return thick, .05 + 0 * phi, np.zeros_like(phi)

    out = [shell(scalp, quiff, nphi, nth), shell(scalp, curls, nphi, nth + (2 if hi else 0)),
           shell(scalp, bob, nphi, nth, nhang=5 if hi else 3, y_stop=chin_y - .012)]
    cap = shell(scalp, tied, nphi, nth - 1)
    c = scalp.c
    d = normalize(np.array([0, .42, -1.]))
    root = c + d * (scalp.radius(np.pi, np.arccos(d[1])) + .012)
    pts = [root - d * .02, root + d * .012, root + [0, -.012, -.045], root + [0, -.075, -.062], root + [0, -.15, -.05], root + [0, -.215, -.03], root + [0, -.25, -.022]]
    rad = [.016, .024, .027, .025, .021, .014, .005]
    tail = strand(pts, rad, 8 if hi else 5)
    band = strand([root + d * .008, root + d * .02], [.027, .027], 8 if hi else 5, colour=.35)
    out.append(Part.join([cap, tail, band]))
    return out


def helmet(scalp, J, lod, steel, trim_slot, chin_y):
    """Open-faced steel helm: dome to the brow, cheek and neck guard, raised comb."""
    from part import TEAM
    hi = lod == 0
    f = lambda phi: np.cos(phi)

    def brow_line(d):
        side = np.abs(d[..., 0])
        return np.where(d[..., 2] > 0, .30 + .1 * d[..., 2] - .5 * side * sstep(.2, .75, side), hairline(d))

    def dome(phi, t):
        thick = .017 + .004 * (1 - t) + .006 * sstep(.8, 1, t)
        return thick, np.zeros_like(phi), sstep(.5, .1, f(phi))

    col = np.asarray(steel, float)
    shell_ = shell(scalp, dome, 32 if hi else 16, 9 if hi else 5, nhang=3 if hi else 2, y_stop=chin_y + .01,
                   colour=col / .9, pbr=(.5, .55, 0), slot=FIXED, uv_rect=None, line=brow_line, taper=False)
    # Comb from brow to nape in the team colour.
    c = scalp.c
    n = 12 if hi else 7
    th = np.linspace(-1.25, 1.75, n)                               # front (negative) over the crown to the back
    pos, tris = [], []
    for i, a in enumerate(th):
        phi_, t_ = (0 if a < 0 else np.pi), abs(a)
        d = direction(phi_, t_)
        r = scalp.radius(phi_, t_) + .02
        h = .03 * np.sin(np.clip((a + 1.25) / 3.0, 0, 1) * np.pi) ** .6 + .004
        base = c + d * r
        pos += [base + [-.011, 0, 0], base + d * h, base + [.011, 0, 0]]
        if i:
            o = (i - 1) * 3
            tris += [[o, o + 3, o + 4], [o, o + 4, o + 1], [o + 1, o + 4, o + 5], [o + 1, o + 5, o + 2]]
    pos, tris = np.array(pos), np.array(tris)
    nrm = vertex_normals(pos, tris)
    if ((pos - c) * nrm).sum() < 0:
        tris, nrm = tris[:, ::-1], -nrm
    comb = Part(pos, tris, rigid(len(pos), 'head'), uv=np.tile(FLAT_UV, (len(pos), 1)), nrm=nrm, col=(.62, .62, .62), pbr=(.6, .1, 0), slot=trim_slot)
    return Part.join([shell_, comb])
