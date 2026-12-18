"""Paint the shared character atlas from positions baked into UV space.

albedo  RGB: detail that multiplies the per-character tint (204 = neutral)
detail  RG : tangent-space normal, B: mask that swaps the tint for hair colour
"""
import numpy as np
from PIL import Image
from soft import raster, dilate
from part import sstep
import outfit

NEUTRAL = .8


# ---- noise ----
def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 362437) & 0xffffffff
    h = (h ^ (h >> 13)) * 1274126177 & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffff) / 65535.


def noise(P, freq, seed=0):
    """Value noise in 0..1 for points P [...,3]; freq scalar or per axis."""
    q = P * np.asarray(freq, np.float64)
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out


def fbm(P, freq, octaves=4, seed=0, gain=.5):
    a, s, total = 1., 0., 0.
    freq = np.asarray(freq, np.float64)
    for o in range(octaves):
        s = s + a * noise(P, freq * 2 ** o, seed + o * 17)
        total += a
        a *= gain
    return s / total


def ridged(P, freq, octaves=3, seed=0):
    a, s, total = 1., 0., 0.
    freq = np.asarray(freq, np.float64)
    for o in range(octaves):
        s = s + a * (1 - np.abs(noise(P, freq * 2 ** o, seed + o * 31) * 2 - 1))
        total += a
        a *= .5
    return s / total


def gauss(x, c, w):
    return np.exp(-((x - c) / w) ** 2)


class Canvas:
    def __init__(self, size):
        self.size = size
        self.albedo = np.full((size, size, 3), NEUTRAL, np.float32)
        self.height = np.zeros((size, size), np.float32)      # metres, becomes the normal map
        self.mask = np.zeros((size, size), np.float32)
        self.cover = np.zeros((size, size), bool)

    def bake(self, parts, extra=None):
        """Rasterise parts into the atlas. Returns (P, N, extras, covered) images."""
        S = self.size
        attrs = []
        tri_xy = []
        for p in parts:
            a = [p.pos, p.nrm]
            if extra:
                a += [np.reshape(getattr(p, k, np.zeros(len(p.pos))), (len(p.pos), -1)) for k in extra]
            a = np.concatenate(a, 1)
            attrs.append(a[p.tris])
            tri_xy.append(p.uv[p.tris] * S)
        img, cover = raster(np.concatenate(tri_xy), np.concatenate(attrs), (S, S), attrs[0].shape[-1])
        return img, cover


def region(rect, size):
    k = size / outfit.ATLAS
    x0, y0, x1, y1 = (int(round(v * k)) for v in rect)
    return slice(y0, y1), slice(x0, x1)


def paint_skin(cv, img, cover, lm):
    """Head and hands. lm: landmarks (eye centre, eye radius, mouth y, ...)."""
    P = img[..., :3].astype(np.float64)
    lip, hand = img[..., 6], img[..., 7]
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    ey, ez, ex, er = lm['eye'][1], lm['eye'][2], lm['eye'][0], lm['eye_r']
    front = sstep(ez - .075, ez - .04, z)
    face = cover & (hand < .5)
    # Colour zones: flushed cheeks, nose and ears; sallow forehead; shadowed sockets.
    red = (gauss(x, .042, .022) * gauss(y, ey - .04, .022) + gauss(x, 0, .014) * gauss(y, ey - .038, .02) * 1.1) * front
    red = red + .8 * sstep(.068, .08, x) * gauss(y, ey - .01, .04)                       # ears
    socket = gauss(x, ex, .019) * gauss(y, ey, .012) * front
    mottle = fbm(P, 160, 3, 5) - .5
    blotch = fbm(P, 28, 2, 9) - .5
    a = np.ones(P.shape[:2] + (3,))
    a *= 1 + np.stack([.05 * red, -.07 * red, -.06 * red], -1)
    a *= (1 - .2 * socket)[..., None]
    a *= 1 + (mottle * .07 + blotch * .06)[..., None] * [1, 1.25, 1.3]
    # Lips: vertical creases, colour from the mesh's own lip region.
    lipc = np.clip(lip * 1.6, 0, 1)
    crease = noise(P, [900, 60, 60], 3)
    a = a * (1 - lipc[..., None]) + lipc[..., None] * np.array([.94, .63, .62]) * (.9 + .16 * crease[..., None])
    # Hands: paler palms.
    palm = lm['palm_dir'](P) * hand
    a *= 1 + palm[..., None] * [.1, .08, .08]
    height = (mottle * 1.2 + noise(P, 700, 11) * .8) * .00012 + lipc * (crease - .5) * .0004
    # ---- hair-coloured mask: brows, lash line, scalp, stubble ----
    u = np.clip((x - .008) / .05, 0, 1.15)
    yb = ey + .0185 + .0052 * np.sin(np.pi * np.clip(u * 1.2, 0, 1) ** .9) - .0045 * u * u
    th = .0045 * (1 - .5 * u) + .0008
    strands = .55 + .45 * noise(P, [170, 1500, 170], 21)
    brow = gauss(y, yb, th) * sstep(0, .08, u) * sstep(1.15, .92, u) * front * strands * 1.15
    d_eye = np.linalg.norm(P - np.array([0, ey, ez]) - np.sign(P[..., :1]) * [ex, 0, 0], axis=-1)
    lash = sstep(er + .0032, er + .0012, d_eye) * front * np.where(y > ey - .001, .95, .45)
    c = np.array(lm['skull'])
    d = (P - c) / np.maximum(np.linalg.norm(P - c, axis=-1, keepdims=True), 1e-6)
    side = np.abs(d[..., 0])
    # Hairline: high on the forehead, down past the temples, round the ear and across the nape.
    line = np.where(d[..., 2] > 0, .5 + .22 * d[..., 2] - .42 * side * sstep(.1, .8, side), -.1 - .62 * np.maximum(-d[..., 2], 0) ** .8 + .05 * side)
    edge = (fbm(P, 240, 2, 31) - .5) * .09
    scalp = sstep(-.03, .05, d[..., 1] - line + edge) * (y > lm['mouth_y'] - .035) * (.84 + .16 * noise(P, 900, 33))
    scalp *= 1 - sstep(.072, .08, x) * sstep(ey + .035, ey + .02, y)                     # keep the ears clear
    # Beard and moustache (shown only on characters that wear one).
    my, cy = lm['mouth_y'], lm['chin_y']
    cheek_line = my + .012 + .55 * np.maximum(0, x - .028)
    jaw = sstep(.006, -.006, y - cheek_line) * sstep(cy - .05, cy - .028, y) * sstep(ez - .13, ez - .1, z)
    stache = gauss(y, my + .0125, .0065) * sstep(.036, .026, x)
    clear = np.clip(lip * 2.2, 0, 1) + gauss(y, my - .012, .006) * sstep(.02, .012, x) * .7
    beard = np.clip(jaw + stache, 0, 1) * (1 - np.clip(clear, 0, 1)) * (.62 + .38 * noise(P, [1100, 380, 1100], 41)) * (y < ey - .02)
    upper = y > lm['split_y']
    m = np.where(upper, np.clip(brow + lash + scalp, 0, 1), beard) * (hand < .5)
    cv.albedo[cover] = (a * NEUTRAL)[cover]
    cv.height[cover] = height[cover]
    cv.mask[face] = m[face]
    cv.cover |= cover


def paint_eyes(cv):
    S = cv.size
    k = S / outfit.ATLAS
    n = int(round(256 * k))
    yy, xx = np.mgrid[0:n, 0:n]
    px, py = (xx + .5) / n - .5, (yy + .5) / n - .5
    r = np.hypot(px, py) / .47
    ang = np.arctan2(py, px)
    P = np.stack([px * 40, py * 40, np.zeros_like(px)], -1)
    for i, (inner, outer) in enumerate((((.36, .2, .08), (.16, .08, .035)), ((.42, .5, .56), (.13, .2, .28)))):
        fib = noise(np.stack([ang * 9, r * 7, np.zeros_like(r)], -1), 1, 7 + i) * .5 + noise(np.stack([ang * 26, r * 3, np.zeros_like(r)], -1), 1, 9) * .5
        iris = np.array(outer) + (np.array(inner) - np.array(outer)) * (sstep(.47, .2, r) * (.55 + .7 * fib))[..., None]
        sclera = np.array([.9, .87, .84]) * (1 - .35 * sstep(.6, 1.05, r))[..., None] * (1 + (noise(P, 1.5, 3) - .5)[..., None] * [.02, .05, .05])
        col = np.where((r < .49)[..., None], iris, sclera)
        col *= (1 - .75 * gauss(r, .49, .035))[..., None]              # limbal ring
        col = np.where((r < .17)[..., None], .015, col)
        rect = (outfit.R_EYES[0] + 256 * i, outfit.R_EYES[1], outfit.R_EYES[0] + 256 * (i + 1), outfit.R_EYES[1] + 256)
        sy, sx = region(rect, S)
        cv.albedo[sy, sx] = (col * NEUTRAL)[: sy.stop - sy.start, : sx.stop - sx.start]
        cv.cover[sy, sx] = True


def paint_hair(cv):
    """Strand tile: u across the strands, v along them."""
    sy, sx = region(outfit.R_HAIR, cv.size)
    h, w = sy.stop - sy.start, sx.stop - sx.start
    yy, xx = np.mgrid[0:h, 0:w]
    P = np.stack([xx / w, yy / h, np.zeros((h, w))], -1)
    fine = noise(P, [260, 5, 1], 3)
    clump = noise(P, [46, 2.5, 1], 5)
    wisp = noise(P, [110, 9, 1], 8)
    cv.albedo[sy, sx] = (NEUTRAL * (.52 + .3 * fine + .26 * clump + .12 * wisp))[..., None] * [1, .98, .95]
    cv.height[sy, sx] = (fine * .5 + clump * 1.1 + wisp * .4) * .0011
    # Opacity in the mask channel: solid over the scalp, strands of uneven length at the tips.
    v = P[..., 1]
    reach = .72 + .27 * (.55 * noise(P * [1, 0, 0], [90, 1, 1], 13) + .45 * noise(P * [1, 0, 0], [300, 1, 1], 14))
    cv.mask[sy, sx] = sstep(reach + .01, reach - .01, v)
    cv.cover[sy, sx] = True


def paint_cloth(cv, img, cover, lm):
    """Jacket, trousers, boots and gaiter: folds, seams, pockets, wear."""
    P = img[..., :3].astype(np.float64)
    N = img[..., 3:6].astype(np.float64)
    kind = np.round(img[..., 6]).astype(int)          # 0 jacket 1 trousers 2 boots 3 gaiter
    J = lm['J']
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    ax = np.abs(x)
    grain = noise(P, 520, 2) - .5
    weave = np.sin(P @ np.array([300., 430., 230.])) * np.sin(P @ np.array([-370., 200., 330.]))
    h = grain * .00016 + weave * .00005
    a = np.ones(P.shape[:2] + (3,))
    dirt = fbm(P, 22, 3, 12)
    a *= (1 + (fbm(P, 55, 3, 4) - .5) * .16 + (dirt - .5) * .12)[..., None]

    arm_x = J['uL'][0]
    on_arm = ax > arm_x - .055
    elbow, wrist, shoulder = J['lL'][1], J['palmL'][1], J['uL'][1]
    knee, hip, ankle = J['kneeL'][1], J['base'][1], J['footL'][1]
    jk, tr, bt, gt = kind == 0, kind == 1, kind == 2, kind == 3

    # Compression folds ring the joints; drape folds hang from shoulders and seat.
    ring = ridged(P, [9, 30, 9], 2, 3) - .5
    fold = np.zeros_like(y)
    fold += jk * on_arm * (gauss(y, elbow, .075) * 1.0 + gauss(y, wrist + .06, .05) * .8 + .12) * ring
    fold += jk * ~on_arm * (gauss(y, J['body'][1] + .0, .07) * .9 + gauss(y, shoulder - .04, .05) * sstep(.1, .16, ax) * .8 + .08) * (ridged(P, [12, 22, 12], 2, 6) - .5)
    fold += tr * (gauss(y, knee, .09) * 1.0 + gauss(y, hip - .03, .06) * .9 + gauss(y, ankle + .26, .05) * 1.2 + .1) * (ridged(P, [10, 30, 10], 2, 8) - .5)
    drape = ridged(np.stack([np.arctan2(x, z + .02) * .16, y * .12, np.zeros_like(y)], -1), [26, 26, 1], 2, 14) - .5
    fold += (jk * ~on_arm * .3 + tr * .3) * drape
    fold += gt * 1.2 * (ridged(P, [20, 60, 20], 2, 18) - .5)
    h += fold * .009
    a *= (1 + fold * .2)[..., None]

    def line(d, w, depth=1.):
        """Stitched seam: a groove with a raised lip either side."""
        nonlocal h, a
        g = gauss(d, 0, w)
        h += (-g + .6 * gauss(np.abs(d), w * 2.2, w)) * .0011 * depth
        a *= (1 - .3 * g * depth)[..., None]

    fz = z - J['chest'][2]
    # Jacket: zip, yoke, side and sleeve seams, chest pockets, waistband.
    zipm = jk & ~on_arm & (fz > 0)
    line(np.where(zipm, x, 9), .0035, 1.4)
    teeth = zipm * gauss(x, 0, .005) * (np.sin(y * 1400) * .5 + .5)
    h += teeth * .0009
    a *= (1 - .45 * gauss(np.where(zipm, x, 9), 0, .006))[..., None]
    line(np.where(jk & ~on_arm & (fz > 0), ax - .012, 9), .0016, .7)
    line(np.where(jk & ~on_arm, y - (shoulder + .005 - .22 * np.maximum(0, .16 - ax)), 9), .0022)        # yoke
    line(np.where(jk & ~on_arm & (ax > .08), fz + .012, 9), .002, .8)                                     # side seams
    line(np.where(jk & on_arm, z - J['uL'][2] + .02 + (y - elbow) * .06, 9), .002, .7)                    # sleeve seam
    line(np.where(jk & on_arm, y - (wrist + .055), 9), .0025, 1.2)                                        # cuff
    line(np.where(jk & ~on_arm, y - (hip + .075), 9), .0025, 1.2)                                         # waistband
    for sy_, w_, h_ in ((shoulder - .145, .052, .058),):
        px, py = ax - .095, y - sy_
        box = np.maximum(np.abs(px) - w_, np.abs(py) - h_)
        pm = jk & ~on_arm & (fz > .02)
        line(np.where(pm, box, 9), .0022, 1.1)
        line(np.where(pm & (np.abs(px) < w_), py - h_ * .42, 9), .002, 1.0)                               # flap
        h += pm * sstep(.004, -.004, box) * .0012
    # Trousers: out- and in-seams, fly, cargo pockets, knee panels.
    side_d = z - J['thighL'][2] - .012
    line(np.where(tr & (ax > J['thighL'][0] + .02), side_d, 9), .002, .9)
    line(np.where(tr & (ax < J['thighL'][0] - .02) & (y < hip - .06), side_d, 9), .002, .7)
    line(np.where(tr & (z > 0) & (y > hip - .12), ax - .016, 9), .0018, .8)
    cy_, cw, ch = (hip + knee) / 2 + .02, .062, .075
    pm = tr & (ax > J['thighL'][0] + .035)
    box = np.maximum(np.abs(z - J['thighL'][2] - .005) - cw, np.abs(y - cy_) - ch)
    line(np.where(pm, box, 9), .0025, 1.2)
    line(np.where(pm & (np.abs(z - J['thighL'][2] - .005) < cw), y - (cy_ + ch * .45), 9), .0022, 1.1)
    h += pm * sstep(.004, -.004, box) * .0022
    kp = tr & (z > J['kneeL'][2] + .02)
    kbox = np.maximum(np.abs(ax - J['kneeL'][0]) - .05, np.abs(y - knee - .01) - .075)
    line(np.where(kp, kbox, 9), .0022, 1.0)
    a *= (1 - .1 * kp * sstep(.004, -.004, kbox))[..., None]
    # Dust and scuffs collect low down.
    dust = sstep(knee + .05, ankle - .02, y) * (.35 + .65 * dirt)
    a = a * (1 - .22 * dust[..., None] * tr[..., None]) + (tr * dust * .22)[..., None] * np.array([1.5, 1.38, 1.2])
    # Boots: leather grain, toe cap, laces, scuffed toes, ribbed sole.
    lg = ridged(P, 420, 2, 23) - .5
    h += bt * lg * .00035
    a *= (1 + bt * lg * .22)[..., None]
    toe_z = J['footL'][2] + .12
    line(np.where(bt & (y < ankle + .02), z - toe_z, 9), .0025, 1.2)
    front = bt & (z > J['footL'][2] + .01) & (np.abs(ax - J['footL'][0]) < .03) & (y > ankle - .035)
    lace_t = (y + (z - J['footL'][2]) * .9) * 62
    h += front * (gauss((lace_t % 1), .5, .16) * .0016 - gauss(ax - J['footL'][0], 0, .006) * .0006)
    a *= (1 - .35 * front * gauss((lace_t % 1), .5, .2))[..., None]
    line(np.where(bt & (y > ankle - .03), np.abs(ax - J['footL'][0]) - .034 + (z < J['footL'][2]) * 9, 9), .002, .8)
    scuff = bt * sstep(.5, .75, fbm(P, 60, 3, 27)) * sstep(ankle + .05, ankle - .04, y)
    a = a * (1 - .3 * scuff[..., None]) + (.3 * scuff)[..., None] * np.array([1.7, 1.55, 1.35])
    sole = bt & (y < outfit.SOLE + .004)
    h += sole * (np.sin(z * 520) * .5 + .5) * .0012
    cv.albedo[cover] = np.clip(a * NEUTRAL, 0, 1)[cover]
    cv.height[cover] = h[cover] * .28            # cloth texels are about 3.5 times the size finish() assumes
    cv.cover |= cover


def finish(cv, out_dir, strength=1.):
    k = cv.size / outfit.ATLAS
    # Height (metres) to a tangent-space normal. A texel spans roughly half a
    # millimetre at full size.
    texel = .00045 / k
    gx = (np.roll(cv.height, -1, 1) - np.roll(cv.height, 1, 1)) / (2 * texel)
    gy = (np.roll(cv.height, -1, 0) - np.roll(cv.height, 1, 0)) / (2 * texel)
    nx, ny = -gx * strength, -gy * strength
    ln = np.sqrt(nx * nx + ny * ny + 1)
    detail = np.stack([nx / ln * .5 + .5, ny / ln * .5 + .5, cv.mask], -1)
    detail[~cv.cover] = (.5, .5, 0)
    # Bleed past island edges so mip levels never pull in the neutral background.
    albedo = dilate(cv.albedo, cv.cover, 8)
    detail = dilate(detail, cv.cover, 8)
    Image.fromarray((np.clip(albedo, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)).save(out_dir / 'people-albedo.webp', quality=90, method=6)
    Image.fromarray((np.clip(detail, 0, 1) * 255 + .5).astype(np.uint8)).save(out_dir / 'people-detail.webp', quality=92, method=6)
