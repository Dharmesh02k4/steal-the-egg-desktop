"""Deform the real MakeHuman base mesh with retargeted poses (numpy LBS, 4 strongest influences like the game's
GLB export) and draw it flat-shaded with pillow.
    python -I mesh_evidence.py [--convention a|b] [--clips walk,sprint,jump-air,pick-up] [--frames 4]"""
import os, sys, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw
from pipeline import Pipeline
from draw import render_mesh, quads_to_tris, font, BG


def pose_mesh(tgt, c, f, influences=4):
    Rw, Pw = tgt.fk(c.q[f:f + 1], c.pelvis[f:f + 1], c.root[f:f + 1] * 0)      # keep root-motion clips centred
    M = tgt.skin_matrices(Rw, Pw)[0]
    return tgt.skin(M, influences=influences)


def sheet(path, title, tgt, clips, frames_per_clip, views=((0, 'front'), (-90, 'right side')), cell=(300, 420), metres=2.15, S=2,
          pick=None):
    tris = quads_to_tris(tgt.quads)
    cw, ch = cell
    top, left = 40, 96
    rows = len(clips) * len(views)
    img = Image.new('RGB', ((left + cw * frames_per_clip) * S, (top + ch * rows) * S), BG)
    d = ImageDraw.Draw(img)
    d.text((8 * S, 8 * S), title, fill=(20, 20, 24), font=font(15 * S))
    r = 0
    for c in clips:
        n = len(c.times)
        fr = pick[c.name] if pick and c.name in pick else np.linspace(0, n - 1, frames_per_clip + (1 if c.loop else 0)).round().astype(int)[:frames_per_clip]
        meshes = [pose_mesh(tgt, c, int(f)) for f in fr]
        for yaw, vname in views:
            d.text((6 * S, (top + ch * r + ch * .45) * S), '%s\n%s' % (c.name, vname), fill=(70, 70, 76), font=font(12 * S))
            for k, V in enumerate(meshes):
                box = ((left + cw * k) * S, (top + ch * r) * S, (left + cw * (k + 1)) * S, (top + ch * (r + 1)) * S)
                render_mesh(img, box, V, tris, yaw=yaw, pitch=0, centre=(0, 1.0, 0), metres=metres, S=S)
                d.text((box[0] + 6 * S, box[1] + 4 * S), 't=%.2fs' % c.times[fr[k]], fill=(110, 110, 116), font=font(11 * S))
            r += 1
    img = img.resize((img.width // S, img.height // S), Image.LANCZOS)
    img.save(path)
    return path


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--convention', default='b')
    ap.add_argument('--clips', default='walk,sprint,jump-air,pick-up')
    ap.add_argument('--frames', type=int, default=4)
    ap.add_argument('--out', default=os.path.join(HERE, 'out', 'mesh'))
    ap.add_argument('--name', default=None)
    ap.add_argument('--ground', default='pitch')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    P = Pipeline(a.convention)
    tgt = P.tgt
    clips = [P.clip(n, ground=None if a.ground == 'none' else a.ground) for n in a.clips.split(',')]
    p = sheet(os.path.join(a.out, (a.name or 'mesh') + '.%s.png' % a.convention),
              'MakeHuman base mesh skinned by retargeted Mesh2Motion clips (convention %s bind, LBS, 4 influences)' % a.convention,
              tgt, clips, a.frames)
    print(p)
