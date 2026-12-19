"""Skeleton evidence sheets: source vs retargeted target, front + side, 8 frames.
    python -I sheets.py [--convention b] [--clips walk,sprint,...]"""
import os, sys, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from pipeline import Pipeline
from draw import skeleton_sheet

ap = argparse.ArgumentParser()
ap.add_argument('--convention', default='b')
ap.add_argument('--clips', default='walk,sprint,jump-air,pick-up,pistol-aim-neutral,crawl,roll,climbup-1m-rm,rest-pose')
ap.add_argument('--ground', default='pitch')
ap.add_argument('--out', default=os.path.join(HERE, 'out', 'sheets'))
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
P = Pipeline(a.convention)
src, tgt = P.src, P.tgt
for name in a.clips.split(','):
    c = P.clip(name, ground=None if a.ground == 'none' else a.ground)
    Rw, Pw = tgt.fk(c.q, c.pelvis, c.root, c.root_q)
    n = len(c.times)
    frames = np.unique(np.linspace(0, n - 1, 8).round().astype(int)).tolist()
    while len(frames) < 8:
        frames.append(frames[-1])
    # bone tails for end bones so heads, hands and toes are visible
    tails = {}
    for b in ('head', 'hand_l', 'hand_r', 'ball_l', 'ball_r'):
        i = tgt.ix[b]
        tails[i] = Pw[:, i] + np.einsum('fij,j->fi', Rw[:, i] @ tgt.Rbind[i].T, tgt.tail[i] - tgt.head[i])
    srcP = c.src_P.copy()
    note = ''
    if c.root_motion:                      # draw relative to the root so the figure stays in its cell
        srcP = srcP - c.src_rootT[:, None]
        Pw = Pw - c.root[:, None]
        for i in tails: tails[i] = tails[i] - c.root
        note = '   [drawn relative to the root; root travels (%.2f, %.2f, %.2f) m]' % tuple(c.root[-1] - c.root[0])
    p = skeleton_sheet(os.path.join(a.out, '%s.%s.png' % (name, a.convention)),
                       '%s  ->  MakeHuman game_engine rig (convention %s)   red = left, blue = right, %d Hz, pelvis scale %.3f' % (name, a.convention, round(c.fps), c.scale) + note,
                       frames, srcP, src.names, src.parent, Pw, tgt.names, tgt.parent, tails,
                       labels=['t=%.2fs' % c.times[f] for f in frames])
    print(p)
