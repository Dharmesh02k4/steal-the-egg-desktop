"""Pack CC0 Poly Haven scans into the two-texture layout of src/client/materials.js.

    python tools/terrain.py [cache dir]        # needs numpy and pillow; downloads about 12 MB once

<kind>A.webp  rgb = albedo (sRGB), a = ambient occlusion
<kind>N.webp  rg = tangent normal (OpenGL), b = roughness, a = height
Albedo is rescaled in linear light to the brightness of the procedural texture it replaces, so
arena tints, ash and lighting keep their balance.
"""
import json
import sys
import urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / 'assets/terrain'
# kind -> (Poly Haven asset, mean linear luminance of the procedural texture, quarter turns)
SETS = {'rock': ('rock_face_03', .06, 0), 'brick': ('medieval_blocks_05', .115, 0), 'wood': ('weathered_planks', .09, 1)}
MAPS = {'Diffuse': 'jpg', 'nor_gl': 'jpg', 'Rough': 'jpg', 'AO': 'jpg', 'Displacement': 'png'}
SIZE = 1024


def fetch(url, path):
    if not path.exists():
        req = urllib.request.Request(url, headers={'User-Agent': 'texture-packer'})
        path.write_bytes(urllib.request.urlopen(req, timeout=120).read())
    return path


def main(cache):
    cache = Path(cache)
    cache.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, (asset, level, turns) in SETS.items():
        files = json.loads(fetch('https://api.polyhaven.com/files/' + asset, cache / (asset + '.json')).read_text())
        img = {}
        for name, ext in MAPS.items():
            url = files[name]['1k'][ext]['url']
            im = Image.open(fetch(url, cache / url.split('/')[-1]))
            if im.mode.startswith('I'):                                   # 16-bit height
                a = np.asarray(im, np.float64)
                im = Image.fromarray((a / max(a.max(), 1) * 255).astype(np.uint8))
            im = im.convert('RGB' if name in ('Diffuse', 'nor_gl') else 'L').resize((SIZE, SIZE), Image.LANCZOS)
            img[name] = np.rot90(np.asarray(im, np.float64) / 255, turns)
        lin = np.where(img['Diffuse'] <= .04045, img['Diffuse'] / 12.92, ((img['Diffuse'] + .055) / 1.055) ** 2.4)
        lum = lin @ [.2126, .7152, .0722]
        lin = np.clip(lin * (level / lum.mean()), 0, 1)
        srgb = np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055)
        nor = img['nor_gl'][..., :2] * 2 - 1
        for _ in range(turns):                                            # a quarter turn of the image turns the vectors too
            nor = np.stack([-nor[..., 1], nor[..., 0]], -1)
        h = img['Displacement']
        h = (h - h.min()) / max(h.max() - h.min(), 1e-6)
        A = np.dstack([srgb, img['AO']])
        N = np.dstack([nor * .5 + .5, img['Rough'], h])
        for suffix, data, quality in (('A', A, 82), ('N', N, 88)):
            path = OUT / (kind + suffix + '.webp')
            Image.fromarray((np.clip(data, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(path, quality=quality, method=6, exact=True)
            print(path.name, path.stat().st_size // 1024, 'KiB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'build/polyhaven')
