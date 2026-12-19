"""Pillow-only evidence drawing: skeleton sheets (source vs retargeted target) and flat-shaded mesh renders."""
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from quat import normalize, axis_angle   # noqa: E402

LEFT, RIGHT, MID = (214, 64, 54), (40, 108, 214), (60, 60, 66)
BG = (247, 246, 242)


def font(size):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf'):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def side_of(name):
    return LEFT if name.endswith('_l') else RIGHT if name.endswith('_r') else MID


def draw_skeleton(d, P, names, parent, origin, scale, view, width=3, skip=('Armature',), tails=None, alpha=None):
    """P [N,3] joint positions. view 'front' (x right, y up) or 'side' (z right, y up; seen from the character's right)."""
    ax = (0, -1) if view == 'front' else (2, 0)          # (screen axis, depth axis sign: draw far first)
    depth = P[:, 2] if view == 'front' else -P[:, 0]     # larger = nearer to the viewer
    def xy(p):
        return (origin[0] + p[ax[0]] * scale, origin[1] - p[1] * scale)
    segs = []
    for i, p in enumerate(parent):
        if p < 0 or names[p] in skip or names[i] in skip or names[p].lower() == 'root':
            continue
        segs.append(((depth[i] + depth[p]) / 2, P[p], P[i], side_of(names[i])))
    if tails is not None:
        for i, t in tails.items():
            segs.append((depth[i], P[i], t, side_of(names[i])))
    for _, a, b, col in sorted(segs, key=lambda s: s[0]):
        d.line([xy(a), xy(b)], fill=col, width=width)
    for i in range(len(P)):
        if names[i] in skip or names[i].lower() == 'root':
            continue
        if any(names[i].startswith(f) for f in ('thumb', 'index', 'middle', 'ring', 'pinky')):
            continue
        x, y = xy(P[i]); r = width * .9
        d.ellipse([x - r, y - r, x + r, y + r], fill=(20, 20, 24))


def skeleton_sheet(path, title, frames, src_P, src_names, src_parent, tgt_P, tgt_names, tgt_parent, tgt_tails=None,
                   labels=None, cell=(230, 300), metres=2.25):
    """4 rows (source front, target front, source side, target side) x len(frames) columns."""
    n = len(frames)
    cw, ch = cell
    S = 2                                                # supersample
    top, left = 46, 84
    img = Image.new('RGB', ((left + cw * n) * S, (top + ch * 4) * S), BG)
    d = ImageDraw.Draw(img)
    f1, f2 = font(15 * S), font(12 * S)
    d.text((8 * S, 8 * S), title, fill=(20, 20, 24), font=f1)
    rows = [('source\nfront', 'front', 0), ('target\nfront', 'front', 1), ('source\nside', 'side', 0), ('target\nside', 'side', 1)]
    scale = ch * S * .92 / metres
    for r, (lab, view, which) in enumerate(rows):
        y0 = (top + ch * r) * S
        d.text((8 * S, y0 + ch * S * .42), lab, fill=(70, 70, 76), font=f2)
        ground = y0 + ch * S * .95
        d.line([(left * S, ground), ((left + cw * n) * S, ground)], fill=(150, 146, 136), width=S)
        for c, f in enumerate(frames):
            ox = (left + cw * c + cw / 2) * S
            if which == 0:
                draw_skeleton(d, src_P[f], src_names, src_parent, (ox, ground), scale, view, width=2 * S)
            else:
                tails = None if tgt_tails is None else {i: t[f] for i, t in tgt_tails.items()}
                draw_skeleton(d, tgt_P[f], tgt_names, tgt_parent, (ox, ground), scale, view, width=2 * S, tails=tails)
            if r == 0:
                d.text((ox - 20 * S, (top - 16) * S), labels[c] if labels else 'f%d' % f, fill=(90, 90, 96), font=f2)
    for c in range(1, n):
        x = (left + cw * c) * S
        d.line([(x, top * S), (x, (top + ch * 4) * S)], fill=(228, 226, 220), width=S)
    img = img.resize((img.width // S, img.height // S), Image.LANCZOS)
    img.save(path)
    return path


def view_matrix(yaw_deg=0., pitch_deg=0.):
    """World -> camera rotation. yaw turns the camera around the character (0 = looking at its front)."""
    return axis_angle([1, 0, 0], np.radians(pitch_deg)) @ axis_angle([0, 1, 0], np.radians(-yaw_deg))


def render_mesh(img, box, V, tris, yaw=0., pitch=0., centre=(0, .95, 0), metres=2.1, colour=(206, 160, 130),
                ground=0.0, S=2, tint=None, light=(-.35, .55, .75)):
    """Painter's-algorithm flat shading of one mesh into `box` (x0, y0, x1, y1) of a supersampled image."""
    x0, y0, x1, y1 = box
    R = view_matrix(yaw, pitch)
    P = (V - np.asarray(centre)) @ R.T
    scale = (y1 - y0) / metres
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    X = cx + P[:, 0] * scale
    Y = cy - P[:, 1] * scale
    a, b, c = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]
    n = np.cross(b - a, c - a)
    area = np.linalg.norm(n, axis=1)
    n = n / np.maximum(area, 1e-12)[:, None]
    front = n[:, 2] > 0
    z = (a[:, 2] + b[:, 2] + c[:, 2]) / 3
    L = normalize(np.array(light))
    lam = np.clip(n @ L, 0, 1)
    rim = np.clip(n @ normalize(np.array([.6, .2, .5])), 0, 1)
    shade = .30 + .62 * lam + .12 * rim
    shade *= .72 + .28 * np.clip(n[:, 2], 0, 1) ** .5          # darken grazing faces -> readable silhouette / creases
    col = np.asarray(colour, float)[None] * shade[:, None]
    if tint is not None:
        col = col * tint[tris].mean(1)
    col = np.clip(col, 0, 255).astype(np.uint8)
    d = ImageDraw.Draw(img)
    gy = cy - (ground - centre[1]) * np.cos(np.radians(pitch)) * scale
    d.line([(x0, gy), (x1, gy)], fill=(150, 146, 136), width=S)
    order = np.argsort(z)
    order = order[front[order] & (area[order] > 1e-12)]
    for i in order:
        t = tris[i]
        d.polygon([(X[t[0]], Y[t[0]]), (X[t[1]], Y[t[1]]), (X[t[2]], Y[t[2]])], fill=tuple(col[i]))


def quads_to_tris(q):
    return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
