"""armpose.py clip[:frame] ... : left/right arm pose relative to the chest (spine_03) frame -> candidates for carry/aim poses."""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cliplib import *
from analyze import delta_from_bind
import numpy as np
def frame_axes(c, f):
    q = delta_from_bind(c, 'spine_03')[f]
    fwd = quat_rotate(q, np.array([0, 0, 1.0])); left = quat_rotate(q, np.array([1.0, 0, 0])); up = quat_rotate(q, np.array([0, 1.0, 0]))
    return fwd, left, up
def arm(c, f, s):
    fwd, left, up = frame_axes(c, f)
    ch = c.p('spine_03')[f]; sh = c.p('upperarm_' + s)[f]; el = c.p('lowerarm_' + s)[f]; ha = c.p('hand_' + s)[f]
    d = ha - ch; e = el - ch
    ua = el - sh; fa = ha - el
    flex = 180 - math.degrees(math.acos(np.clip(np.dot(ua, fa) / (np.linalg.norm(ua) * np.linalg.norm(fa)), -1, 1)))
    return (f"hand(fwd {d @ fwd:+.2f} left {d @ left:+.2f} up {d @ up:+.2f}) elbow(fwd {e @ fwd:+.2f} left {e @ left:+.2f} up {e @ up:+.2f}) "
            f"elbowFlex {flex:5.1f} handY {ha[1]:.2f} forearm(fwd {fa @ fwd / np.linalg.norm(fa):+.2f} left {fa @ left / np.linalg.norm(fa):+.2f} up {fa @ up / np.linalg.norm(fa):+.2f})")
if __name__ == '__main__':
    for a in sys.argv[1:]:
        cid, _, fr = a.partition(':')
        c = Clip(cid)
        frs = [int(x) for x in fr.split(',')] if fr else [0]
        for f in frs:
            f = f % c.F
            print(f"{cid:22s} f{f:3d} L: {arm(c, f, 'l')}")
            print(f"{'':22s}      R: {arm(c, f, 'r')}")
