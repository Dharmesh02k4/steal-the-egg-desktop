"""One-call pipeline: source + target + sole probes, retarget, optional grounding."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
import mhrig
from retarget import Source, retarget
from feet import FootProbes
from ground import ground_feet


class Pipeline:
    def __init__(self, convention='b', gender='m', knee='lateral', base=None):
        from validate import SourceMesh
        self.src = Source()
        self.tgt = mhrig.build(convention, gender, knee, base)
        self.smesh = SourceMesh(self.src)
        self.ps = FootProbes.for_source(self.src, self.smesh)
        self.pt = FootProbes.for_target(self.tgt)

    def clip(self, name, fps=30, ground='pitch', **kw):
        """ground: None (pure FK), 'pitch' (forefoot pitch only, limbs untouched), 'full' (pitch + capped ankle IK)."""
        c = retarget(self.src, self.tgt, name, fps, **kw)
        c.ground = None
        if ground:
            c.ground = ground_feet(self.src, self.tgt, c, self.ps, self.pt, do_pitch=True, do_ik=(ground == 'full'))
        return c
