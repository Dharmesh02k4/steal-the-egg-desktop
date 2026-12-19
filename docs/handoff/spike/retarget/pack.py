"""Write retargeted clips as one compact binary pack and report sizes for several encodings.

    python -I pack.py [--convention b] [--clips game80|validation|a,b,c] [--out out/pack]

Pack layout ("EGGA" v1, little endian) - trivial to read in JS with DataView / typed arrays:
    u32 magic 'EGGA' | u32 version | u32 jsonBytes | JSON (space padded to 4) | blob
    JSON: { bones[], parents[], bindPosition[[x,y,z]], bindRotation[[x,y,z,w]], clips[{name, frames, duration, loop,
            rootMotion, animated[bone indices], staticQ(byte offset), q(byte offset), pelvis(byte offset), root(byte offset|-1)}] }
    blob per clip:  static quaternions  int16[nStatic*4]      (bones that do not move in this clip, stored once)
                    animated quaternions int16[frames*nAnimated*4]  (x,y,z,w) / 32767
                    pelvis position float32[frames*3]  (character space, metres)
                    root trajectory float32[frames*3]  (only for root-motion clips)
    frame k is at time k * duration / frames (loops, sample k = frames wraps to 0) or k * duration / (frames-1) (one-shots).
"""
import os, sys, json, gzip, struct, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from pipeline import Pipeline
from quat import normalize, q_to_mat, mat_to_q

GAME80 = '''idle-a idle-subtle walk jog sprint strafe-left strafe-right walk-backwards walk-carry walk-stealth run-stealth crouch-idle crouch-walk
turn-left-90 turn-right-90 jump-start jump-air jump-land jump-running jump-2 land-three-point
roll roll-rm dodge-back dodge-left dodge-right slide-start slide slide-exit climbup-1m-rm ledge-climb-up ledge-hang climb-ladder
pistol-idle pistol-idle-aim pistol-aim-neutral pistol-aim-up pistol-aim-down pistol-fire pistol-reload pistol-walk punch-jab punch-cross
melee-hook melee-hook-rec kick-front attack-ground-pound grenade-throw throw-ball weapon-block defend
hit-chest hit-head hit-knockback hit-knockback-rm dizzy idle-hurt walk-injured death-a death-b death-c crawl crawl-rm laytoidle
pick-up pickup-table interact open-door push kneel fixing-kneeling
victory victory-fist-pump cheer-two-arms clapping greeting dance-simple angry tired-hunched yes'''.split()
FINGER = ('thumb', 'index', 'middle', 'ring', 'pinky')


def quant16(q):
    return np.round(np.clip(q, -1, 1) * 32767).astype('<i2')


def dequant16(i):
    return normalize(i.astype(np.float64) / 32767)


def smallest3(q):
    """48-bit 'smallest three': drop the largest component (2 bits), 3 x 15 bits + sign trick -> stored as 3 x uint16."""
    q = q.reshape(-1, 4).copy()
    k = np.abs(q).argmax(1)
    q *= np.sign(q[np.arange(len(q)), k])[:, None]
    rest = np.stack([np.delete(row, kk) for row, kk in zip(q, k)])
    v = np.round((rest / np.sqrt(.5) * .5 + .5) * 16383).astype(np.uint16)       # 14 bits each, index in the top 2 bits of the first
    v[:, 0] |= (k.astype(np.uint16) << 14)
    return v.astype('<u2')


def static_mask(q, tol_deg=0.05):
    d = np.abs(np.sum(q * q[:1], -1)).clip(0, 1)
    return (2 * np.degrees(np.arccos(d))).max(0) < tol_deg


def encode(clips, tgt, bones=None):
    """Returns (bytes of the pack, per-encoding raw sizes)."""
    sel = list(range(len(tgt.names))) if bones is None else bones
    blob = bytearray()
    meta = []
    sizes = dict(float32=0, int16x4=0, small3=0, int16x4_static=0, small3_static=0, frames=0, seconds=0.)
    for c in clips:
        q = c.q[:, sel]
        F, B = q.shape[:2]
        st = static_mask(q)
        anim = np.nonzero(~st)[0]
        pos_bytes = F * 3 * 4 * (2 if c.root_motion else 1)
        sizes['float32'] += F * B * 16 + pos_bytes
        sizes['int16x4'] += F * B * 8 + pos_bytes
        sizes['small3'] += F * B * 6 + pos_bytes
        sizes['int16x4_static'] += st.sum() * 8 + F * len(anim) * 8 + pos_bytes
        sizes['small3_static'] += st.sum() * 6 + F * len(anim) * 6 + pos_bytes
        sizes['frames'] += F; sizes['seconds'] += c.period
        m = dict(name=c.name, frames=F, duration=round(float(c.period), 6), loop=bool(c.loop), rootMotion=bool(c.root_motion),
                 animated=anim.tolist())
        m['staticQ'] = len(blob); blob += quant16(q[0, st]).tobytes()
        m['q'] = len(blob); blob += quant16(q[:, anim]).tobytes()
        blob += b'\0' * (-len(blob) % 4)
        m['pelvis'] = len(blob); blob += c.pelvis.astype('<f4').tobytes()
        m['root'] = -1
        if c.root_motion:
            m['root'] = len(blob); blob += c.root.astype('<f4').tobytes()
        meta.append(m)
    names = [tgt.names[i] for i in sel]
    remap = {b: k for k, b in enumerate(sel)}
    doc = dict(bones=names, parents=[remap.get(tgt.parent[i], -1) for i in sel],
               bindPosition=np.round(tgt.head[sel], 5).tolist(), bindRotation=np.round(mat_to_q(tgt.Rbind[sel]), 6).tolist(),
               convention=tgt.convention, clips=meta)
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    pack = struct.pack('<4sII', b'EGGA', 1, len(js)) + js + bytes(blob)
    return pack, sizes


def decode(pack):
    magic, ver, n = struct.unpack_from('<4sII', pack, 0)
    assert magic == b'EGGA' and ver == 1
    doc = json.loads(pack[12:12 + n])
    base = 12 + n
    out = {}
    B = len(doc['bones'])
    for m in doc['clips']:
        F, an = m['frames'], m['animated']
        st = [b for b in range(B) if b not in set(an)]
        q = np.zeros((F, B, 4))
        q[:, st] = dequant16(np.frombuffer(pack, '<i2', len(st) * 4, base + m['staticQ']).reshape(1, len(st), 4))
        q[:, an] = dequant16(np.frombuffer(pack, '<i2', F * len(an) * 4, base + m['q']).reshape(F, len(an), 4))
        pel = np.frombuffer(pack, '<f4', F * 3, base + m['pelvis']).reshape(F, 3).astype(np.float64)
        root = np.frombuffer(pack, '<f4', F * 3, base + m['root']).reshape(F, 3).astype(np.float64) if m['root'] >= 0 else np.zeros((F, 3))
        out[m['name']] = (q, pel, root)
    return doc, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--convention', default='b')
    ap.add_argument('--clips', default='game80')
    ap.add_argument('--out', default=os.path.join(HERE, 'out', 'pack'))
    a = ap.parse_args()
    from validate import CLIPS
    names = GAME80 if a.clips == 'game80' else CLIPS if a.clips == 'validation' else a.clips.split(',')
    os.makedirs(a.out, exist_ok=True)
    P = Pipeline(a.convention)
    tgt = P.tgt
    clips = [P.clip(n) for n in names]
    pack, sizes = encode(clips, tgt)
    path = os.path.join(a.out, 'clips.%s.egga' % a.convention)
    open(path, 'wb').write(pack)
    body = [i for i, n in enumerate(tgt.names) if n.split('_')[0] not in FINGER]
    pack_body, sizes_body = encode(clips, tgt, body)
    open(os.path.join(a.out, 'clips.%s.body.egga' % a.convention), 'wb').write(pack_body)

    # accuracy of the 16-bit pack: rotation error per bone and end-effector drift through the FK chain
    doc, dec = decode(pack)
    worst_ang, worst_pos = 0., 0.
    for c in clips:
        q, pel, root = dec[c.name]
        d = np.abs(np.sum(q * c.q, -1)).clip(0, 1)
        worst_ang = max(worst_ang, float((2 * np.degrees(np.arccos(d))).max()))
        P0 = tgt.fk(c.q, c.pelvis, c.root, c.root_q)[1]
        P1 = tgt.fk(q, pel, root)[1]
        worst_pos = max(worst_pos, float(np.linalg.norm(P0 - P1, axis=-1).max()))
    gz = lambda b: len(gzip.compress(b, 9))
    n = len(clips)
    rep = dict(convention=a.convention, clips=n, frames=int(sizes['frames']), seconds=round(sizes['seconds'], 2), bones=len(tgt.names), body_bones=len(body),
               pack_bytes=len(pack), pack_gzip=gz(pack), pack_body_bytes=len(pack_body), pack_body_gzip=gz(pack_body),
               raw={k: int(v) for k, v in sizes.items() if k not in ('frames', 'seconds')},
               raw_body={k: int(v) for k, v in sizes_body.items() if k not in ('frames', 'seconds')},
               quant_max_angle_deg=worst_ang, quant_max_joint_drift_mm=worst_pos * 1000,
               static_fraction=float(np.mean([1 - len(m['animated']) / len(doc['bones']) for m in doc['clips']])),
               clips_with_static_fingers=int(sum(1 for m in doc['clips'] if not any(doc['bones'][b].split('_')[0] in FINGER for b in m['animated']))))
    json.dump(rep, open(os.path.join(a.out, 'sizes.%s.json' % a.convention), 'w'), indent=1)
    print(json.dumps(rep, indent=1))
    print('wrote', path)


if __name__ == '__main__':
    main()
