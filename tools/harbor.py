"""Build assets/harbor.glb: a moored sailing ship for the Sunlit Harbor arena, from Poly Haven (CC0).

    python tools/harbor.py [cache dir]        # needs bpy (Blender as a module); downloads about 9 MB once

The ship is only ever seen from a distance, so normal maps are dropped, the mesh is decimated and
the 1K colour and occlusion/roughness/metal maps are stored as WebP inside the GLB.
"""
import json
import sys
import urllib.request
from pathlib import Path
import bpy

OUT = Path(__file__).resolve().parents[1] / 'assets/harbor.glb'
ASSET, RATIO = 'dutch_ship_medium', 0.42


def fetch(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers={'User-Agent': 'model-packer'})
        path.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return path


def main(cache):
    cache = Path(cache) / ASSET
    files = json.loads(fetch('https://api.polyhaven.com/files/' + ASSET, cache / 'files.json').read_text())
    entry = files['gltf']['1k']['gltf']
    gltf = fetch(entry['url'], cache / entry['url'].split('/')[-1])
    for rel, item in entry['include'].items():
        fetch(item['url'], cache / rel)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(gltf))
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for link in list(mat.node_tree.links):
            if link.to_socket.name == 'Normal':
                mat.node_tree.links.remove(link)
    tris = 0
    for ob in [o for o in bpy.data.objects if o.type == 'MESH']:
        bpy.context.view_layer.objects.active = ob
        mod = ob.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = RATIO
        bpy.ops.object.modifier_apply(modifier=mod.name)
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
        print(ob.name, len(ob.data.loop_triangles), [round(v, 1) for v in ob.dimensions])
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_image_format='WEBP', export_image_quality=78,
                              export_apply=True, export_yup=True, export_animations=False, export_tangents=False)
    print(OUT.name, tris, 'triangles', OUT.stat().st_size // 1024, 'KiB')


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    main(args[0] if args else 'build/polyhaven')
