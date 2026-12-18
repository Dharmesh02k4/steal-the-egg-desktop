"""Tiny software rasteriser: bake attributes into UV space and render previews."""
import numpy as np


def raster(tri_xy, tri_attr, size, attr_dim, depth=None):
    """Rasterise triangles. tri_xy [T,3,2] in pixels, tri_attr [T,3,A].

    Returns (image [H,W,A], mask [H,W]). With depth [T,3] a z-buffer keeps the
    nearest sample (smaller is nearer); without it later triangles win.
    """
    W, H = size
    img = np.zeros((H, W, attr_dim), np.float32)
    mask = np.zeros((H, W), bool)
    zbuf = np.full((H, W), np.inf, np.float32) if depth is not None else None
    lo = np.floor(tri_xy.min(1)).astype(int)
    hi = np.ceil(tri_xy.max(1)).astype(int)
    for t in range(len(tri_xy)):
        x0, y0 = max(lo[t, 0], 0), max(lo[t, 1], 0)
        x1, y1 = min(hi[t, 0], W - 1), min(hi[t, 1], H - 1)
        if x1 < x0 or y1 < y0:
            continue
        (ax, ay), (bx, by), (cx, cy) = tri_xy[t]
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        xs = np.arange(x0, x1 + 1) + .5
        ys = np.arange(y0, y1 + 1) + .5
        X, Y = np.meshgrid(xs, ys)
        u = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / den
        v = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / den
        w = 1 - u - v
        e = -1e-4
        inside = (u >= e) & (v >= e) & (w >= e)
        if not inside.any():
            continue
        sl = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        if zbuf is not None:
            z = u * depth[t, 0] + v * depth[t, 1] + w * depth[t, 2]
            inside &= z < zbuf[sl]
            zbuf[sl][inside] = z[inside]
        a = u[..., None] * tri_attr[t, 0] + v[..., None] * tri_attr[t, 1] + w[..., None] * tri_attr[t, 2]
        img[sl][inside] = a[inside]
        mask[sl][inside] = True
    return img, mask


def dilate(img, mask, steps=4):
    """Bleed colours past island edges so bilinear filtering never samples gaps."""
    img, mask = img.copy(), mask.copy()
    for _ in range(steps):
        acc = np.zeros_like(img)
        cnt = np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            m = np.roll(mask, (dy, dx), (0, 1))
            acc += np.roll(img, (dy, dx), (0, 1)) * m[..., None]
            cnt += m
        grow = ~mask & (cnt > 0)
        img[grow] = acc[grow] / cnt[grow][:, None]
        mask |= grow
    return img


def preview(V, tris, colors=None, size=(420, 760), view='front', normals=None, crop=None):
    """Shaded orthographic preview. V in metres, y up. Returns uint8 image."""
    V = np.asarray(V, float)
    if view == 'side':
        P = np.stack([-V[:, 2], V[:, 1], V[:, 0]], 1)
    elif view == 'back':
        P = np.stack([-V[:, 0], V[:, 1], -V[:, 2]], 1)
    elif view == 'q':        # three-quarter
        c, s = np.cos(.6), np.sin(.6)
        P = np.stack([V[:, 0] * c - V[:, 2] * s, V[:, 1], V[:, 0] * s + V[:, 2] * c], 1)
    else:
        P = V.copy()
    if crop is None:
        lo, hi = P[np.unique(tris)].min(0), P[np.unique(tris)].max(0)
    else:
        lo, hi = np.array(crop[0], float), np.array(crop[1], float)
    W, H = size
    s = min((W - 8) / (hi[0] - lo[0]), (H - 8) / (hi[1] - lo[1]))
    xy = np.stack([(P[:, 0] - (lo[0] + hi[0]) / 2) * s + W / 2, H / 2 - (P[:, 1] - (lo[1] + hi[1]) / 2) * s], 1)
    a, b, c = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]
    fn = np.cross(b - a, c - a)
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    if normals is None:
        vn = np.zeros_like(P)
        for i in range(3):
            np.add.at(vn, tris[:, i], fn)
        vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    else:
        vn = normals
    L = np.array([.35, .5, .8]) / np.linalg.norm([.35, .5, .8])
    shade = np.clip(vn @ L, 0, 1) * .8 + .2 + .25 * np.clip(vn @ np.array([-.7, .2, .3]), 0, 1)
    col = np.ones((len(P), 3)) * .78 if colors is None else np.asarray(colors, float)
    attr = col * shade[:, None]
    img, mask = raster(xy[tris], attr[tris], size, 3, depth=-P[:, 2][tris])
    img[~mask] = (.16, .17, .2)
    return (np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
