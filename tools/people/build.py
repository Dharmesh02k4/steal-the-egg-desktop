"""Build assets/people.glb and its texture atlas from the MakeHuman CC0 base mesh.

    pip download anny==0.6.2 --no-deps && unzip anny-*.whl 'anny/data/mpfb2/*' -d mh
    python tools/people/build.py mh/anny/data/mpfb2

Needs numpy, pillow and bpy (Blender as a Python module) for decimation and ray casts.
"""
import sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from mh import Base
from body import Body, BONES, PARENT
from part import Part, FIXED, TEAM, srgb
import gear
import hair
import outfit
import export
import atlas

OUT = Path(__file__).resolve().parents[2] / 'assets'
# (high, low) triangle ratios per piece.
LOD = {'head': (.62, .2), 'hands': (.22, .075), 'eyes': (1, .5), 'jacket': (1, .4), 'trousers': (1, .42),
       'boots': (1, .36), 'gaiter': (1, .45), 'kit': (1, .42), 'armour': (.85, .34)}


def build_gender(body, shared):
    g, J = body.gender, body.J
    suit = outfit.Suit(body)
    skin = outfit.skin_parts(body, shared)
    eyes = outfit.eyes(body)
    # Drop what can never be seen (inside of the mouth, sockets behind the eyes)
    # and let contact shadows darken creases through the vertex colour.
    head = skin['head']
    ao = export.occlusion(head.pos, head.tris, head.nrm, extra=(eyes.pos, eyes.tris), rays=24, reach=.5)
    head.tris = head.tris[~(ao[head.tris] > .995).all(1)]
    near = export.occlusion(head.pos, head.tris, head.nrm, extra=(eyes.pos, eyes.tris), rays=24, reach=.03)
    head.col = head.col * (1 - .5 * np.clip(near, 0, 1) ** 1.3)[:, None]
    clothes = outfit.stealer_clothes(suit, g == 'f')
    fatigues = outfit.stealer_clothes(suit, g == 'f', jacket=(srgb('2f3035'), FIXED), trouser_colour='27282c', boot_colour='151516', gaiter=False)
    for kind, name in enumerate(('jacket', 'trousers', 'boots', 'gaiter')):
        for set_ in (clothes, fatigues):
            if name in set_:
                set_[name].kind = np.full(len(set_[name].pos), float(kind))
    dressed = gear.Surface([clothes['jacket'], clothes['trousers']], arms=False)
    kit = gear.raider_kit(dressed, J)
    scalp = hair.Scalp(gear.Surface([head]), outfit.skull_centre(body, shared))
    chin_y, eye, eye_r = outfit.chin_height(body, shared)
    ear = scalp.surface.hit([0, eye[1], scalp.c[2] - .012], [1, 0, 0], .2)[0]
    high = {'head': head, 'hands': skin['hands'], 'eyes': eyes, **clothes}
    out = {}
    for lod in (0, 1):
        def dec(part, name):
            return export.drop_degenerate(export.decimate(part.copy().compact(), LOD[name][lod]))
        out['%sHead%d' % (g, lod)] = Part.join([dec(head, 'head'), dec(eyes, 'eyes')])
        out['%sHands%d' % (g, lod)] = dec(skin['hands'], 'hands')
        out['%sRaider%d' % (g, lod)] = Part.join([dec(clothes[k], k) for k in clothes] + [dec(kit, 'kit')])
        armour, cape = gear.guard_armour(suit, dressed, J, J['footL'][1] + .21, lod)
        helm = hair.helmet(scalp, J, lod, gear.STEEL, TEAM, chin_y)
        out['%sSentinel%d' % (g, lod)] = Part.join([dec(fatigues[k], k) for k in fatigues] + [dec(armour, 'armour'), cape, helm])
        for i, cut in enumerate(hair.cuts(scalp, J, chin_y, lod)):
            out['%sHair%d_%d' % (g, i, lod)] = cut
    for i, (colour, square) in enumerate(((srgb('27406e'), .9), (srgb('101012'), .5))):
        out['%sGlasses%d' % (g, i + 1)] = gear.glasses(eye, eye_r, ear, colour, square)
    return out, high


def paint(high, shared, body, size):
    cv = atlas.Canvas(size)
    img, cover = cv.bake([high['head'], high['hands']], extra=('lip', 'hand'))
    centre = body.J['palmL'][0]
    lm = {'eye': shared.eye, 'eye_r': shared.eye_r, 'mouth_y': shared.mouth_y, 'chin_y': shared.chin_y, 'split_y': shared.split_y,
          'skull': shared.skull, 'J': body.J,
          'palm_dir': lambda P: np.clip((centre - np.abs(P[..., 0])) / .012, 0, 1)}
    atlas.paint_skin(cv, img, cover, lm)
    img, cover = cv.bake([high[k] for k in ('trousers', 'gaiter', 'jacket', 'boots')], extra=('kind',))
    atlas.paint_cloth(cv, img, cover, lm)
    atlas.paint_eyes(cv)
    atlas.paint_hair(cv)
    atlas.finish(cv, OUT)


def main(data, size=2048, textures=True):
    base = Base(data)
    bodies = {g: Body(base, g) for g in 'mf'}
    shared = outfit.Shared(bodies['m'])
    meshes, skeleton, high = {}, {}, {}
    for g in 'mf':
        m, high[g] = build_gender(bodies[g], shared)
        meshes.update(m)
        skeleton[g] = {k: np.round(v, 4).tolist() for k, v in bodies[g].J.items()}
    for k, v in meshes.items():
        print('%-12s %6d tris %6d verts' % (k, len(v.tris), len(v.pos)))
    extras = {'bones': BONES, 'parents': [BONES.index(PARENT[b]) if PARENT[b] else -1 for b in BONES], 'joints': skeleton}
    export.write_glb(OUT / 'people.glb', meshes, extras)
    print('people.glb', (OUT / 'people.glb').stat().st_size // 1024, 'KiB')
    if textures:
        paint(high['m'], shared, bodies['m'], size)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    main(args[0], size=1024 if '--draft' in sys.argv else 2048, textures='--no-textures' not in sys.argv)
