"""Blender 4.3: blender -b -t 4 -P tools/grove.py
Metre-scale flora and mineral formations. Vertex colour stores baked occlusion
and sun exposure. The green channel identifies leaves for seasonal dyes.
"""
from math import pi, cos, sin, tau
from pathlib import Path
from random import Random
import bpy
from mathutils import Vector as V

out = Path(__file__).resolve().parents[1] / 'assets'
bpy.ops.wm.read_factory_settings(use_empty=True)
up = V((0, 0, 1))
origin = V((0, 0, 0))
bark = V((.19, .098, .046))
green = V((.11, .38, .051))


def radial(a):
    return V((cos(a), sin(a), 0))


def point(pos, tint):
    vertices.append(pos)
    colors.append((*tint, 1))
    return len(vertices) - 1


def connect(prev, ring, closed=True):
    for j in range(0 if closed else 1, len(ring)):
        faces.append((prev[j - 1], prev[j], ring[j], ring[j - 1]))


def trunk(nodes, sides=7, color=bark):
    for i, (center, radius) in enumerate(nodes):
        ring = [point(center + radial(j * tau / sides) * radius,
                      color * (.42 + .42 * i / len(nodes)) * (.76 + .42 * (j % 2)))
                for j in range(sides)]
        if i:
            connect(prev, ring)
        prev = ring


def frond(base, a, length, height, arch, breadth, tint, n, split=False):
    direction, side = radial(a), radial(a + pi / 2)
    def spine(t):
        return base + direction * length * t + up * (height * t + arch * sin(pi * t))
    for i in range(n + 1):
        t = i / n
        center = spine(t)
        width = breadth * (.015 + sin(pi * t ** 1.2) ** .68)
        shade = tint * (.32 + .68 * t)
        if split and not low:
            # Narrow individual leaflets bend down on each side of a golden rib.
            ring = [point(center + side * k * .026, shade * 1.4) for k in [-1, 1]]
            if i:
                for k in [-1, 1]:
                    tip = center + side * k * width * rng.uniform(.85, 1.12) + direction * .34 - up * width * .73
                    faces.append((prev[(k+1)//2], ring[(k+1)//2],
                                  point(tip, shade * .56), point(tip - direction * .22 - up * .06, shade * .8)))
        else:
            ring = [point(center + side * k * width - up * abs(k) * width * rng.uniform(.28, .71),
                          shade * (1.22 if k == 0 else rng.uniform(.46, .8))) for k in [-1, 0, 1]]
        if i:
            connect(prev, ring, False)
        prev = ring


def palm():
    n = 4 if low else 24
    nodes = []
    for i in range(n + 1):
        t = i / n
        nodes.append((V((.25 * t*t, .18 * sin(t*pi), 8 * t - .14)),
                      .36 - .155 * t + .13 * (1-t)**9 + .033 * (i % 2)))
    trunk(nodes, 6 if low else 10)
    for i in range(10 if low else 17):
        h = i / (10 if low else 17)
        frond(nodes[-1][0], 2.4 * i, 3.95 - 2.2*h**3, -2.4 + 5*h, 1.34 - .76*h,
              .61 + .13 * sin(i), green * (.42 + 1.12*h), 4 if low else 14, True)


def rosette():
    n = 7 if low else 15
    for i in range(n):
        t = i / n
        frond(origin, i * 2.4, 1.12 - t*.7, .32 + 1.21*t, .49, .195,
              green * rng.uniform(.6, 1.45), 2 if low else 6)


def fir():
    trunk([(origin - up*.15, .4), (up*10, .08)])
    n = 18 if low else 53
    for i in range(n):
        t = i/n
        length = 2.62 * (1 - t) ** .64
        frond(up*(2.55 + 7.55*t), i*2.4, length, -.65 + 1.05*t, -.22,
              length * .52, green * (.44 + .86*t), 2 if low else 5)


def crystal():
    for j in range(4 if low else 9):
        a = j * 2.4
        r = .62 if j == 0 else rng.uniform(.21, .48)
        h = r * rng.uniform(8, 12)
        for i, (t, w) in enumerate([(-.12, 1), (.87, .93), (1, .01)]):
            center = up * h * t + radial(a) * (0 if not j else .4 + t*h*.42)
            ring = [point(center + radial(a + k*tau/6) * w*r,
                          green * [.19, 1.5, 2.4][i] * (.5 + .22 * (k % 3))) for k in range(6)]
            if i:
                connect(prev, ring)
            prev = ring


def hardwood():
    trunk([(origin - up*.3, .45), (up*3, .36), (up*6.5, .12)])
    for i in range(6 if low else 11):
        d = radial(i*2.4)
        end = up*(5.8 + i*.24) + d * (2.35 - i*.17)
        trunk([(up*(3 + i*.21), .16), (end, .06)], 4)
        # Overlap scalloped crowns. Individual sprays break up the silhouette.
        n = 7 if low else 13
        for j, (h, width) in enumerate([(-.7, .18), (0, 1.8), (1, 1.4), (1.6, .09)]):
            ring = [point(end + radial(k*tau/n) * width * rng.uniform(.7, 1.26)
                          + up * (h + rng.uniform(-.43, .43)),
                          green * (.22 + .38*j) * rng.uniform(.56, 1.25)) for k in range(n)]
            if j:
                connect(prev, ring)
            prev = ring
        if not low:
            for k in range(26):
                a = k * 2.4
                frond(end + radial(a) * rng.uniform(1, 1.8) + up*rng.uniform(-.25, 1.02),
                      a, .64, rng.uniform(-.46, .53), .18, .36, green*rng.uniform(.5, 1.6), 2)


def cactus():
    for i in range(4):
        d = radial(i*2.4)
        height = 5 if not i else rng.uniform(2.3, 4.7)
        start = -.15 if not i else 1 + .35*i
        r = .41 if not i else .21
        nodes = [(up*start, r)]
        if i:
            nodes.extend([(up*(start+.05) + d*.7, r), (up*(start+.44) + d*.93, r)])
        off = d * (.93 if i else 0)
        trunk(nodes + [(off+up*height, r), (off+up*(height+r*.8), r*.74),
                       (off+up*(height+r), .01)], 6 if low else 14, green)


def grass():
    for i in range(16 if low else 49):
        d, side = radial(i*2.4), radial(i*2.4+pi/2)
        base = d*rng.random()*.59 - up*.04
        tint = green * rng.uniform(.56, 1.52)
        faces.append((point(base+side*.046, tint*.23), point(base-side*.046, tint*.23),
                      point(base + up*rng.uniform(.2, .54) + d*.23, tint)))


def silhouette(kind):
    """Distant crowns need the profile, but not individual leaflets."""
    if kind == 'crystal':
        for j in range(3):
            d = radial(j*2.4)
            tip = point(d*j + up*(7-j), green*1.8)
            ring = [point(d*.3 + radial(i*tau/4)*.75, green*.3) for i in range(4)]
            for i in range(4):
                faces.append((ring[i-1], ring[i], tip))
        return
    if kind == 'cactus':
        trunk([(origin, .5), (up*5, .32)], 4, green)
        return
    trunk([(origin, .45), (up*8, .24)], 4)
    if kind == 'palm':
        for i in range(9):
            d, side = radial(i*2.4), radial(i*2.4+pi/2)
            root = point(up*8, green*.48)
            tip = point(up*(6.1+.43*i) + d*3.9, green*.84)
            left = point(up*(8.4+.21*i) + d*2 + side*.85, green)
            right = point(up*(8.1+.21*i) + d*2 - side*.85, green*.66)
            faces.extend([(root, right, left), (left, right, tip)])
    elif kind == 'hardwood':
        trunk([(up*4.5, .2), (up*6, 3.6), (up*8, 3.2), (up*9.8, .01)], 6, green)
    else:
        for j in range(3):
            trunk([(up*(1.4+2*j), 2.6-.5*j), (up*(6+2*j), .01)], 5, green)


for i, make in enumerate([palm, rosette, fir, crystal, hardwood, cactus, grass]):
    for detail in range(2 if make in (grass, rosette) else 3):
        low = detail > 0
        rng = Random(i + 793)
        vertices, colors, faces = [], [], []
        if detail == 2:
            silhouette(make.__name__)
        else:
            make()
        name = make.__name__ + ['', 'Low', 'Far'][detail]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        attribute = mesh.color_attributes.new(name='Shade', type='BYTE_COLOR', domain='POINT')
        for v, c in zip(attribute.data, colors):
            v.color = c
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)

bpy.ops.export_scene.gltf(filepath=str(out/'grove.glb'), export_format='GLB',
    export_materials='NONE', export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True, export_texcoords=False,
    export_animations=False, export_cameras=False, export_lights=False)
for i, obj in enumerate(bpy.context.scene.objects):
    obj.location = (i//2 * 9 - 27, i%2 * 11 - 5, 0)
    obj.asset_mark()
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        area.spaces.active.shading.color_type = 'VERTEX'
        area.spaces.active.region_3d.view_distance = 48
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'grove.blend'), compress=True)
