"""Blender 4.3 source for the Caldera collection. Run from the repo root:
blender -b --factory-startup --python-exit-code 1 --python tools/forge.py
Add -- --blend to save an editable copy beside the exported game file.
"""
from math import cos, sin, tau, pi
from pathlib import Path
import sys
import bpy
from mathutils import Vector

out = Path(__file__).resolve().parents[1] / 'assets'
bpy.ops.wm.read_factory_settings(use_empty=True)

# Linear vertex paint + roughness, metalness and emissive strength. A negative
# roughness selects the team's dye at equip time. Each object has one primitive.
def finish(rgb, rough=.55, metal=0, glow=0):
    c = [((int(rgb[i:i+2], 16)/255+.055)/1.055)**2.4 for i in range(0, 6, 2)]
    return c, (rough, metal, glow)

gold = finish('ebb34d', .29, .72)
edge = finish('ffe2a0', .26, .64)
bronze = finish('935034', .42, .66)
jade = finish('147582', .32, .5)
steel = finish('536686', .34, .6)
ink = finish('192134', .5, .32)
slate = finish('343855', .78)
hide = finish('542e2d', .76)
dye = finish('ffffff', -.52, .12)
velvet = finish('9491bc', -.8)
coal = finish('121327', .68)
light = finish('ffb339', .28, .24, 2.2)
aqua = finish('52fff6', .28, .16, 1.5)
fire = finish('ff4517', .3, .2, 2.4)
gem = finish('0fabbc', .22, .4, .25)
points, faces, paint, smooth = [], [], [], []

def emit(verts, polys, mat, soft=False):
    start = len(points)
    points.extend((x, -z, y) for x,y,z in verts)
    paint.extend([mat]*len(verts))
    for face in polys:
        faces.append(tuple(start+i for i in face))
        smooth.append(soft)

def asset(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    assert not mesh.validate(), name
    mesh.attributes.new('_SURFACE', 'FLOAT_VECTOR', 'POINT')
    color = mesh.color_attributes.new(name='Paint', type='FLOAT_COLOR', domain='POINT')
    for i, (rgb, pbr) in enumerate(paint):
        mesh.attributes['_SURFACE'].data[i].vector = pbr
        color.data[i].color = (*rgb,1)
    for poly, soft in zip(mesh.polygons, smooth):
        poly.use_smooth = soft
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    print(name, sum(len(f)-2 for f in faces), 'tris')
    for a in (points, faces, paint, smooth):
        a.clear()

# Coordinates below use game axes, in metres, +Y up, +Z forward.
def loft(mat, rings, n=10, x=0, z=0, soft=True, caps=True, front=False, y=0):
    v, f = [], []
    for j, row in enumerate(rings):
        height, w, *opt = row
        d, offset = (opt + [0])[:2] if opt else (w, 0)
        for i in range(n):
            a = (i+.5)*tau/n
            u, t = x+sin(a)*w, cos(a)*d+offset
            v.append((u, y-t, z+height) if front else (u, y+height, z+t))
            if j:
                k, l = (j-1)*n+i, (j-1)*n+(i+1)%n
                f.append((k,l,l+n,k+n))
    emit(v,f,mat,soft)
    if caps:
        emit(v[:n], [range(n-1,-1,-1)], mat)
        emit(v[-n:], [range(n)], mat)

def rod(mat, start, end, r, tip=None, n=6):
    a, b = Vector(start), Vector(end)
    axis = (b-a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    circle = [u*cos(i*tau/n)+v*sin(i*tau/n) for i in range(n)]
    p = [a+d*r for d in circle]+[b+d*(r if tip is None else tip) for d in circle]
    emit(p, [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[range(n-1,-1,-1),range(n,2*n)],mat)

def plate(mat, xy, z, thickness, bevel=0):
    # Cut a raised, chamfered silhouette from a front-facing plate.
    n = len(xy)
    if sum(x*b-a*y for (x,y),(a,b) in zip(xy,xy[1:]+xy[:1])) < 0:
        xy = xy[::-1]
    cx, cy = (sum(a)/n for a in zip(*xy))
    v = [(x,y,z) for x,y in xy]+[(x,y,z+thickness*(1-bevel)) for x,y in xy]
    f = [tuple(range(n-1,-1,-1))]
    if bevel:
        v.extend((x+(cx-x)*bevel,y+(cy-y)*bevel,z+thickness) for x,y in xy)
    for j in range(2 if bevel else 1):
        for i in range(n):
            k,l = i+j*n,(i+1)%n+j*n
            f.append((k,l,l+n,k+n))
    f.append(range(len(v)-n,len(v)))
    emit(v,f,mat)

def kite(mat,x,y,z,w,h,t=.012):
    plate(mat,[(x-w,y),(x,y+h),(x+w,y),(x,y-h)],z,t,.42)

def annulus(mat, x,y,z, r,width, n=32, up=False):
    v, f = [], []
    for i in range(n):
        a = tau*i/n
        for d in (r-width,r):
            u,t = d*cos(a), d*sin(a)
            v.append((x+u,y,z-t) if up else (x+u,y+t,z))
        j,k = 2*i,2*((i+1)%n)
        f.append((j,j+1,k+1,k))
    emit(v,f,mat)

def wings(x,y,z,k):
    for s in [-1,1]:
        for i in range(3):
            w = (1-i*.18)*s*k
            h = y-i*.25*k
            plate(gold if i!=1 else edge,[(x+s*k*.1,h),(x+w*.68,h+.23*k),
                  (x+w,h+.55*k),(x+w*.76,h+.07*k),(x+s*k*.1,h-.18*k)],z,.12*k,.22)

# Segmented flight suit. Each origin is its bind joint, including the cuffs.
loft(ink,[(-.085,.131,.103),(.018,.19,.145),(.16,.157,.123),(.33,.222,.162),(.41,.223,.14),(.48,.09,.09)],12)
loft(velvet,[(.092,.179,.139),(.19,.192,.15),(.31,.235,.172),(.404,.235,.155),(.463,.157,.116)],12)
loft(hide,[(-.006,.198,.151),(.064,.197,.151)],12)
loft(gold,[(.052,.198,.153),(.066,.198,.153)],12,caps=False)
kite(edge,0,.033,.145,.055,.051)
kite(gem,0,.034,.159,.028,.031)
for s in [-1,1]:
    plate(hide,[(s*.11,.066),(s*.19,.064),(s*.196,-.041),(s*.12,-.047)],.057,.059,.19)
    plate(gold,[(s*.125,.042),(s*.187,.042),(s*.185,.02),(s*.125,.02)],.117,.006)
    rod(bronze,(s*.15,.445,.088),(0,.245,.173),.029,n=5)
    rod(gold,(s*.166,.436,.11),(s*.018,.25,.194),.007,n=4)
wings(0,.28,.181,.148)
kite(ink,0,.251,.194,.061,.089,.018)
kite(gold,0,.25,.212,.05,.069)
kite(aqua,0,.25,.225,.026,.047)
loft(dye,[(.362,.229,.174),(.425,.269,.198),(.48,.237,.212),(.525,.192,.167)],14)
loft(gold,[(.4,.26,.193),(.416,.266,.2)],14,caps=False)
# Compass pack on the back, visible in third person
plate(ink,[(-.145,.327),(-.104,.394),(.104,.394),(.145,.327),(.107,.122),(0,.061),(-.107,.122)],-.213,.123,.18)
for mat,r,z in [(bronze,.111,-.227),(gold,.102,-.24),(ink,.085,-.25)]:
    loft(mat,[(z,r),(z+.017,r)],12,y=.234,front=True,soft=False)
annulus(aqua,0,.234,-.251,.075,.007)
wings(0,.25,-.278,.155)
kite(gold,0,.23,-.289,.046,.083,.015)
kite(aqua,0,.23,-.296,.028,.051,.01)
asset('Harness')

for guard in [False, True]:
    loft(dye,[(-.237,.068),(-.198,.08),(-.03,.094),(.032,.077)],8)
    loft(ink,[(-.225,.074),(-.202,.084)],8)
    loft(gold if guard else steel,[(-.068,.127),(.002,.123),(.058,.081),(.077,.017)],8,soft=False)
    loft(gold,[(-.08,.13),(-.058,.13)],8,caps=False)
    loft(dye if guard else ink,[(-.048,.13),(-.01,.127)],8,caps=False)
    if guard:
        loft(gold,[(-.142,.112),(-.095,.118),(-.077,.095)],8,soft=False)
    asset('SentinelArm' if guard else 'RaiderArm')
loft(coal,[(-.219,.057),(-.14,.074),(-.032,.076),(.04,.049)],8)
loft(steel,[(-.17,.078),(-.074,.089),(-.048,.081)],8,soft=False)
for h in [-.193,-.08]:
    loft(gold,[(h,.079),(h+.023,.087)],8,caps=False)
loft(gem,[(-.14,.083),(-.119,.087)],8,caps=False)
asset('Bracer')
loft(hide,[(-.132,.029,.035),(-.104,.052,.05),(-.041,.062,.053),(.013,.046,.04)],8)
rod(ink,(-.031,-.025,.023),(-.039,-.074,.046),.026,.021)
asset('Glove')
loft(ink,[(-.391,.068,.073),(-.258,.077,.089),(-.098,.1,.111),(.036,.089,.109)],9)
loft(hide,[(-.23,.084,.097),(-.19,.092,.101)],9,caps=False)
loft(gold,[(-.216,.086,.1),(-.205,.089,.102)],9,caps=False)
asset('Thigh')
loft(coal,[(-.35,.055),(-.18,.077),(-.05,.076),(.034,.064)],8)
loft(steel,[(-.28,.071),(-.103,.092),(-.036,.08)],8,soft=False)
loft(dye,[(-.14,.092),(-.09,.096)],8,caps=False)
kite(gold,0,-.072,.075,.064,.094,.024)
kite(ink,0,-.075,.101,.041,.06)
asset('Greave')
loft(ink,[(-.11,.082,.149,.044),(-.077,.094,.159,.044),(-.024,.09,.152,.044),(.047,.083,.096),(.08,.074,.076)],10)
loft(gold,[(-.088,.094,.16,.044),(-.073,.096,.162,.044)],10,caps=False)
loft(dye,[(.021,.094,.11,.014),(.061,.091,.094)],10)
kite(gold,0,.008,.14,.035,.04)
asset('Boot')

# Two free ends of a high collar, or a full sentinel mantle. The origin is the clasp.
for cloak in [False, True]:
    w = .208 if cloak else .076
    h = .92 if cloak else .6
    for j in range(7):
        v = []
        for row in [j,j+1]:
            t = row/7
            for col in range(7):
                u = col/3-1
                v.append((w*(u*(1+.41*t)+(.65*t if not cloak else 0)),
                          -h*t+abs(u)*.108*t*t,-.152*t+.024*cos(u*7+t*1.8)+.012*u*u))
        for i in range(6):
            mat = gold if j==5 or i in (0,5) else dye if j!=6 else velvet
            a = [v[k] for k in (i,i+1,i+8,i+7)]
            emit(a,[(0,1,2,3)],mat)
            emit(a,[(3,2,1,0)],mat)
    asset('Mantle' if cloak else 'Ribbon')

# Winged helm and half mask. Leave the eyes clear for the blink and reveal effects.
loft(ink,[(.071,.334,.339),(.183,.32,.32),(.291,.279,.28),(.364,.179,.193),(.397,.022,.03)],16)
loft(gold,[(.066,.349,.357),(.115,.354,.358),(.137,.334,.344)],16)
loft(dye,[(.142,.335,.348),(.187,.33,.334)],16,caps=False)
for s in [-1,1]:
    plate(gold,[(s*.244,.14),(s*.398,.21),(s*.49,.362),(s*.45,.115),(s*.249,-.05)],.03,.08,.19)
    plate(dye,[(s*.284,.099),(s*.417,.195),(s*.395,.112),(s*.283,.01)],.114,.015)
    rod(gold,(s*.291,.132,.084),(s*.296,-.155,.111),.068,.043)
wings(0,.182,.318,.21)
kite(gold,0,.178,.35,.087,.163,.023)
kite(aqua,0,.178,.374,.042,.082)
rod(dye,(0,.38,.069),(0,.503,-.135),.063,.114)
rod(dye,(0,.503,-.135),(0,.222,-.491),.114,.006)
asset('Helm')

loft(velvet,[(-.301,.081,.074,.045),(-.241,.189,.197,.039),(-.134,.265,.268,.015),(-.057,.279,.292,.008)],16)
loft(dye,[(-.091,.281,.292,.008),(-.061,.283,.302,.008)],16,caps=False)
loft(gold,[(-.069,.285,.304,.007),(-.057,.285,.304,.007)],16,caps=False)
for s in [-1,1]:
    rod(gold,(0,-.225,.254),(s*.185,-.119,.223),.009,.005,n=4)
    rod(jade,(s*.23,-.05,-.165),(s*.12,-.095,-.299),.024,.043)
kite(gold,0,-.144,.297,.04,.059)
kite(light,0,-.144,.31,.019,.033)
asset('Mask')

# Weapons share the same sight line, but have distinct barrels and chambers.
for i, charge in enumerate([light,finish('b490ff',.42,.2,1.15),aqua,fire]):
    rod(hide,(0,-.147,-.03),(0,.001,0),.034,.041)
    loft(ink,[(-.098,.037),(-.073,.068),(.115,.075),(.154,.053)],8,front=True,soft=False)
    loft(gold,[(-.062,.074),(-.04,.076)],8,front=True)
    loft(charge,[(.006,.077),(.084,.079)],8,front=True)
    for s in [-1,1]:
        rod(steel,(s*.067,.028,-.042),(s*.067,.028,.141),.018)
    if i==0:
        loft(charge,[(-.058,.021),(-.026,.049),(.089,.049),(.12,.021)],10,front=True,y=.088)
        for z in [-.024,.071]:
            loft(bronze,[(z,.053),(z+.018,.053)],10,front=True,y=.088)
    if i==1:
        for a in range(6):
            x,y = .085*sin(a*tau/6),.085*cos(a*tau/6)
            rod(steel,(x,y,-.018),(x,y,.101),.034)
            rod(charge,(x,y,.102),(x,y,.108),.022)
    radius = [.033,.065,.117,.054][i]
    loft(bronze,[(.116,.069),(.175,.054),(.303,radius)],10,front=True)
    loft(gold,[(.279,radius+.007),(.313,radius+.009)],10,front=True)
    loft(coal,[(.312,radius*.94),(.316,radius*.94)],10,front=True)
    loft(charge,[(.316,radius*.66),(.322,radius*.64)],10,front=True)
    if i>1:
        for a in range(5):
            x,y=sin(a*tau/5),cos(a*tau/5)
            rod(charge,(.06*x,.06*y,.16),(radius*x,radius*y,.295),.009)
    asset(['Glue','Smoke','Gust','Ember'][i])

# Sunbird relic. Rings of enamel, gold cloisonne and inset amber.
def shell(t, a, extra=0):
    rad = .62*sin(t)*(.36+.06*cos(t))+extra
    return rad*sin(a), -.31*cos(t), rad*cos(a)

sapphire = finish('123e60', .21, .46)
amber = finish('ffb025', .23, .26, .95)
for j,mat in enumerate([gold,bronze,gold,jade,gem,gold,amber,gold,jade,sapphire,jade,gem,gold,bronze,gold,edge]):
    t,b = pi*j/16, pi*(j+1)/16
    v = [shell(k,i*tau/24) for k in [t,b] for i in range(24)]
    f = [(i,(i+1)%24,(i+1)%24+24,i+24) for i in range(24)]
    emit(v,f,mat,True)
for i in range(8):
    a=i*tau/8
    # Tapered flame petals and stepped side panels wrap around the shell.
    for j in range(10):
        v=[]
        for k in [j,j+1]:
            t=pi*(.15+.071*k)
            w=.02+.32*sin(k*pi/10)**2
            v.extend(shell(t,a+s*w,.007 if s else .019) for s in [-1,0,1])
        emit(v,[(0,1,4,3),(1,2,5,4)],gold)
    for mat,r,w,h in [(sapphire,.024,.26,.59),(amber,.034,.147,.41),(light,.04,.067,.19)]:
        t=pi*.504
        v=[shell(t-h,a,r),shell(t,a+w,r),shell(t+h,a,r),
           shell(t,a-w,r),shell(t,a,r+.016)]
        emit(v,[(0,1,4),(1,2,4),(2,3,4),(3,0,4)],mat)
asset('SunEgg')

# Luggage chests: facets and iron straps around a bevelled wooden core.
walnut = finish('754237',.75)
def chest_band(mat,y0,y1,w):
    pts=[(-w,-.82),(-.82,-w),(.82,-w),(w,-.82),(w,.82),(.82,w),(-.82,w),(-w,.82)]
    v=[(x,y,z) for y in (y0,y1) for x,z in pts]
    emit(v,[(i,i+8,(i+1)%8+8,(i+1)%8) for i in range(8)]+[range(8),range(15,7,-1)],mat)

chest_band(walnut,0,1.93,.978)
chest_band(ink,.02,.213,1)
chest_band(steel,1.59,1.94,1)
chest_band(gold,1.56,1.625,1.01)
for x in [-.61,.61]:
    for s in [-1,1]:
        rod(bronze,(x,.166,s*.96),(x,1.966,s*.96),.076,n=4)
        rod(steel,(s*.96,.166,x),(s*.96,1.97,x),.076,n=4)
        kite(gold,0,1.39,s*.993-.039,.246,.394,.083)
        kite(ink,0,1.39,s*1.046-.016,.133,.23,.032)
    rod(bronze,(x,1.935,-.97),(x,1.935,.97),.061,n=4)
asset('Chest')

# A lift envelope, gilded ribs, twin ducted engines and a recovery winch.
envelope = finish('126276',.49,.26)
sail = finish('e5b57b',.76)
loft(ink,[(-6,.3,.11),(-3.8,1.8,.93),(-1,2.49,1.14),(3,1.94,1.13),(6,.57,.77),(7,.05,.17)],12,front=True,soft=False)
profile = [(-9,.41),(-8,1.94),(-6,3.09),(-3,3.89),(0,4.14),(3,3.94),(6,3.31),(8,2.2),(9.47,.12)]
loft(envelope,[(z,w,w*.775) for z,w in profile],16,y=5.68,front=True)
for z,w in profile[1:-1]:
    loft(gold,[(z-.134,w+.055,(w+.055)*.775),(z+.134,w+.055,(w+.055)*.775)],16,y=5.68,front=True,caps=False)
for s in [-1,1]:
    for z in (-5,4):
        rod(bronze,(s*1.34,0,z),(s*3,5,z),.098)
    rod(gold,(s*2.15,.07,-2.88),(s*1.9,.07,3.43),.16)
    for i in range(6):
        rod(light,(s*1.63,.47,i-2.5),(s*(2.44-.11*abs(i-2)),.47,i-2.5),.135)
    rod(steel,(s*1.57,.41,-2.86),(s*4,.4,-3.18),.31)
    loft(steel,[(-5.63,.94),(-4.9,.85),(-3,.91),(-1.87,.44)],10,x=s*3.68,y=.7,front=True,soft=False)
    for mat,z,r in [(gold,-5.71,.97),(aqua,-5.75,.81),(ink,-5.8,.56)]:
        loft(mat,[(z,r),(z+.12,r)],10,x=s*3.68,y=.7,front=True)
    plate(sail,[(s*.89,4.89),(s*5.52,7.26),(s*6,9.14),(s*1.04,7.69)],-7,.24,.14)
    rod(gold,(s*1.04,7.69,-6.94),(s*6,9.14,-6.94),.11)
loft(gold,[(-1.15,1.78),(-.62,1.83)],12)
loft(aqua,[(-1.19,1.47),(-1.15,1.47)],12)
asset('Skyship')

# Nest, bridge and skyline architecture
loft(ink,[(0,.35),(.059,.366),(.135,.252),(.234,.263),(.289,.343)],12,soft=False)
for h,r in [(.024,.372),(.213,.283),(.285,.347)]:
    loft(gold,[(h,r),(h+.018,r)],12)
annulus(light,0,.305,0,.278,.023,24,True)
for i in range(6):
    x,z=sin(tau*i/6),cos(tau*i/6)
    rod(gold,(.318*x,.051,.318*z),(.294*x,.379,.294*z),.042,.005,n=4)
    rod(aqua,(.278*x,.12,.278*z),(.281*x,.208,.281*z),.023,.015,n=4)
asset('Plinth')

loft(slate,[(-.06,.398),(.27,.39),(.49,.304),(2.27,.283),(2.39,.371),(2.59,.389)],8,soft=False)
for h,r in [(.183,.41),(.43,.345),(2.24,.353),(2.481,.409)]:
    loft(gold,[(h,r),(h+.079,r)],8,soft=False)
loft(light,[(2.593,.351),(2.657,.307)],8)
for a in range(4):
    x,z=sin(a*pi/2),cos(a*pi/2)
    rod(bronze,(x*.19,.33,z*.19),(x*.3,2.45,z*.3),.08,.052,n=4)
    rod(aqua,(x*.317,.61,z*.317),(x*.315,2.14,z*.315),.02,.01,n=4)
    rod(gold,(x*.311,2.4,z*.311),(x*.464,3.04,z*.464),.087,.005,n=4)
asset('Beacon')

# Ring of hammered gold on the altar, at floor level
for r,w,mat in [(4.43,.079,gold),(4.24,.03,light),(3.73,.041,gold),(1.3,.067,gold),(1.15,.022,aqua)]:
    annulus(mat,0,.009,0,r,w,72,True)
for i in range(48):
    a=tau*i/48
    u=.043 if i%3==0 else .024
    v=[(r*sin(t),.012,r*cos(t)) for r,t in [(3.76,a),(3.98,a-u),(4.18,a),(3.98,a+u)]]
    emit(v,[(0,1,2,3)], light if i%3==0 else gold)
asset('Dial')

# Winged watchtowers beyond the outermost playable island.
loft(slate,[(-19,8),(-6,4.8),(3,3.1),(12,2.3),(15,2.88),(18,.15)],8,soft=False)
for h,r in [(-5,5.2),(1,3.94),(2,3.85),(11,2.8),(14,3.02)]:
    loft(bronze,[(h,r),(h+.51,r*.98)],8,soft=False)
loft(light,[(14.55,3),(14.86,3)],8)
for s in [-1,1]:
    x=s*3.85
    loft(ink,[(-9,2.83),(-1,1.62),(10,1.03),(15,.075)],6,x=x,soft=False)
    rod(gold,(x,1,1.4),(x,13,.34),.21,.06,n=4)
    plate(gold,[(s*.7,9),(s*6,14),(s*9,24),(s*8,15),(s*4,8)],-.6,1.2,.19)
    plate(jade,[(s*2,10),(s*6,14),(s*8.4,21),(s*7.3,15),(s*4,10)],.62,.39,.12)
    rod(light,(s*2,.12,2.91),(s*1.25,11,2.102),.11,.07,n=4)
kite(gold,0,6.85,2.32,2.1,4.97,1.18)
kite(ink,0,6.85,3.52,1.4,3.1,.32)
kite(aqua,0,6.85,3.86,.79,2.44,.26)
annulus(gold,0,20,-1.2,5.4,.52)
annulus(light,0,20,-1.19,4.4,.13)
kite(gold,0,20,0,1.23,3.32,.46)
kite(light,0,20,.47,.76,2.22,.25)
asset('Watchtower')

bpy.ops.export_scene.gltf(filepath=str(out/'caldera.glb'), export_format='GLB',
    export_materials='NONE', export_vertex_color='ACTIVE',
    export_active_vertex_color_when_no_material=True, export_attributes=True,
    export_texcoords=False, export_animations=False, export_cameras=False, export_lights=False)

if '--blend' in sys.argv:
    # Arrange the editable library in rows AFTER exporting at bind origins.
    # Object scale is only for inspection. Game meshes use local-space vertices.
    objects = list(bpy.context.scene.objects)
    for i, obj in enumerate(objects):
        obj.asset_mark()
        width = max(obj.dimensions)
        obj.scale *= 1.35 / width
        centre = sum((Vector(v) for v in obj.bound_box), Vector()) / 8
        obj.location = Vector(((i % 6 - 2.5) * 1.8, 0, (1.5 - i // 6) * 1.8)) - centre * obj.scale.x
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.shading.color_type = 'VERTEX'
            view.overlay.show_floor = False
            view.overlay.show_axis_x = view.overlay.show_axis_y = False
            view.region_3d.view_rotation = Vector((0,1,-.17)).to_track_quat('-Z', 'Y')
            view.region_3d.view_distance = 10
            view.region_3d.view_perspective = 'ORTHO'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'caldera.blend'), compress=True)
