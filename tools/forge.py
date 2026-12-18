"""Blender source for the Caldera collection (4.3 to 5.x). Run from the repo root:
blender -b --factory-startup --python-exit-code 1 --python tools/forge.py
or, with the bpy module installed (pip install bpy): python tools/forge.py
Add -- --blend (or --blend with plain Python) to save an editable copy beside the exported game file.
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

# ---- Props and scenery: weathered iron, bronze, timber and basalt. ----
# The character gear above keeps its own palette, so rebind the names from here on.
def tone(mat, k):
    return [min(1, c*k) for c in mat[0]], mat[1]

def box(mat, x0, y0, z0, x1, y1, z1):
    v = [(x,y,z) for x in (x0,x1) for y in (y0,y1) for z in (z0,z1)]
    emit(v, [(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)], mat)

def panel(mat, phi, y0, y1, r, w):
    # A flat quad standing just off a tower wall whose face points along phi.
    nx, nz, tx, tz = sin(phi), cos(phi), cos(phi), -sin(phi)
    v = [(nx*r+tx*u, y, nz*r+tz*u) for u,y in [(-w,y0),(w,y0),(w,y1),(-w,y1)]]
    emit(v, [(0,1,2,3)], mat)

gold = finish('8f7038', .42, .9)
edge = finish('b89a58', .36, .9)
bronze = finish('5b4330', .5, .85)
jade = finish('4e6f62', .62, .35)
steel = finish('43464b', .46, .9)
ink = finish('1d1c1c', .58, .55)
slate = finish('3c3a38', .9)
hide = finish('34261d', .8)
coal = finish('0e0e0f', .72)
iron = finish('262524', .56, .8)
stone = finish('46433f', .92)
timber = finish('4b3828', .86)
canvas = finish('8c836f', .88)
lamp = finish('ffa64a', .4, 0, 2.0)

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

sapphire = finish('14304f', .2, .3)
amber = finish('ffb025', .23, .26, .95)
garnet = finish('5a1418', .22, .25)
relic = finish('d0a348', .28, 1)
for j,mat in enumerate([relic,bronze,relic,sapphire,relic,relic,amber,relic,relic,sapphire,relic,garnet,relic,bronze,relic,edge]):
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
        emit(v,[(0,1,4,3),(1,2,5,4)],relic)
    for mat,r,w,h in [(sapphire,.024,.26,.59),(amber,.034,.147,.41),(light,.04,.067,.19)]:
        t=pi*.504
        v=[shell(t-h,a,r),shell(t,a+w,r),shell(t+h,a,r),
           shell(t,a-w,r),shell(t,a,r+.016)]
        emit(v,[(0,1,4),(1,2,4),(2,3,4),(3,0,4)],mat)
asset('SunEgg')

# Supply chests: plank sides, an overhanging lid, iron straps and corner irons.
for i in range(4):
    # Each side is five planks of slightly different age, with dark gaps between them.
    for j in range(5):
        u0, u1 = -.9+j*.36+.012, -.9+(j+1)*.36-.012
        mat = tone(timber, [1,.82,1.12,.9,1.04][(j+i)%5])
        if i == 0: box(mat, u0, .12, .86, u1, 1.5, .93)
        if i == 1: box(mat, u0, .12, -.93, u1, 1.5, -.86)
        if i == 2: box(mat, .86, .12, u0, .93, 1.5, u1)
        if i == 3: box(mat, -.93, .12, u0, -.86, 1.5, u1)
box(tone(timber,.45), -.88, .1, -.88, .88, 1.5, .88)
for j in range(5):
    box(tone(timber, [1.08,.86,1,.92,1.14][j]), -1, 1.62, -.98+j*.392+.012, 1, 1.9, -.98+(j+1)*.392-.012)
box(tone(timber,.7), -.97, 1.5, -.97, .97, 1.64, .97)
box(iron, -.99, 0, -.99, .99, .14, .99)
for x in [-.56,.56]:
    box(iron, x-.07, .1, -1.0, x+.07, 1.93, -.94)
    box(iron, x-.07, .1, .94, x+.07, 1.93, 1.0)
    box(iron, x-.07, 1.88, -1.03, x+.07, 1.945, 1.03)
for x in [-.93,.93]:
    for z in [-.93,.93]:
        rod(iron,(x,.1,z),(x,1.52,z),.075,n=4)
for z in [-1,1]:
    plate(steel,[(-.16,1.2),(.16,1.2),(.16,1.62),(-.16,1.62)],z*.985-.02,.04,.2)
    plate(coal,[(-.04,1.3),(.04,1.3),(.04,1.42),(-.04,1.42)],z*1.02-.02,.04)
asset('Chest')

# A lift envelope, gilded ribs, twin ducted engines and a recovery winch.
envelope = tone(canvas, .92)
sail = tone(canvas, 1.15)
net = finish('5e5038',.8)
loft(timber,[(-6,.3,.11),(-3.8,1.8,.93),(-1,2.49,1.14),(3,1.94,1.13),(6,.57,.77),(7,.05,.17)],12,front=True,soft=False)
profile = [(-9,.41),(-8,1.94),(-6,3.09),(-3,3.89),(0,4.14),(3,3.94),(6,3.31),(8,2.2),(9.47,.12)]
loft(envelope,[(z,w,w*.775) for z,w in profile],16,y=5.68,front=True)
for z,w in profile[1:-1]:
    loft(net,[(z-.1,w+.045,(w+.045)*.775),(z+.1,w+.045,(w+.045)*.775)],16,y=5.68,front=True,caps=False)
for s in [-1,1]:
    for z in (-5,4):
        rod(net,(s*1.34,0,z),(s*3,5,z),.07)
    rod(tone(timber,1.3),(s*2.15,.07,-2.88),(s*1.9,.07,3.43),.16)
    for i in range(6):
        rod(lamp,(s*1.63,.47,i-2.5),(s*(2.44-.11*abs(i-2)),.47,i-2.5),.135)
    rod(steel,(s*1.57,.41,-2.86),(s*4,.4,-3.18),.31)
    loft(steel,[(-5.63,.94),(-4.9,.85),(-3,.91),(-1.87,.44)],10,x=s*3.68,y=.7,front=True,soft=False)
    for mat,z,r in [(gold,-5.71,.97),(lamp,-5.75,.81),(iron,-5.8,.56)]:
        loft(mat,[(z,r),(z+.12,r)],10,x=s*3.68,y=.7,front=True)
    plate(sail,[(s*.89,4.89),(s*5.52,7.26),(s*6,9.14),(s*1.04,7.69)],-7,.24,.14)
    rod(timber,(s*1.04,7.69,-6.94),(s*6,9.14,-6.94),.11)
loft(gold,[(-1.15,1.78),(-.62,1.83)],12)
loft(lamp,[(-1.19,1.47),(-1.15,1.47)],12)
asset('Skyship')

# Nest, bridge and skyline architecture
# Egg pedestal: a turned basalt drum with a bronze collar and a ring of ember glass.
loft(stone,[(0,.37),(.05,.375),(.09,.3),(.2,.275),(.245,.335),(.29,.345)],12,soft=False)
loft(tone(stone,1.25),[(.05,.38),(.09,.38)],12,soft=False,caps=False)
loft(bronze,[(.27,.352),(.3,.352)],12)
annulus(lamp,0,.303,0,.27,.02,24,True)
for i in range(6):
    x,z=sin(tau*i/6),cos(tau*i/6)
    rod(bronze,(.31*x,.2,.31*z),(.3*x,.36,.3*z),.03,.012,n=4)
asset('Plinth')

# Bridge brazier: a basalt pier carrying an iron fire basket on four legs.
loft(stone,[(-.06,.41),(.22,.4),(.3,.33),(1.5,.3),(1.56,.38),(1.72,.38)],8,soft=False)
loft(tone(stone,1.25),[(.22,.415),(.3,.415)],8,soft=False,caps=False)
loft(tone(stone,.8),[(.86,.325),(.94,.325)],8,soft=False,caps=False)
loft(iron,[(1.9,.13),(2.02,.17),(2.3,.37),(2.56,.41)],8,soft=False)
loft(iron,[(2.5,.425),(2.57,.425)],8,caps=False)
loft(lamp,[(2.5,.37),(2.57,.3)],8)
for a in range(4):
    x,z=sin(a*pi/2+pi/4),cos(a*pi/2+pi/4)
    rod(iron,(x*.3,1.72,z*.3),(x*.16,1.98,z*.16),.035,n=4)
    rod(iron,(x*.4,2.5,z*.4),(x*.47,2.86,z*.47),.03,.006,n=4)
asset('Beacon')

# Rings of worn bronze set into the altar floor, with a few lit markers.
for r,w,mat in [(4.43,.079,bronze),(4.24,.03,lamp),(3.73,.041,bronze),(1.3,.067,bronze),(1.15,.022,gold)]:
    annulus(mat,0,.009,0,r,w,72,True)
for i in range(48):
    a=tau*i/48
    u=.043 if i%3==0 else .024
    v=[(r*sin(t),.012,r*cos(t)) for r,t in [(3.76,a),(3.98,a-u),(4.18,a),(3.98,a+u)]]
    emit(v,[(0,1,2,3)], lamp if i%6==0 else gold if i%3==0 else bronze)
asset('Dial')

# Signal towers on the outer stacks: battered basalt masonry laid in courses,
# a corbelled gallery with merlons and an iron-capped fire lantern.
courses = [(-19,8.2),(-8,5.7),(-2,4.8),(4,4.25),(8,3.9),(12,3.65),(15,3.5)]
for i in range(len(courses)-1):
    loft(tone(stone,[1,.78,1.12,.86,1.06,.8][i]),[courses[i],courses[i+1]],8,soft=False,caps=False)
for h,r in [(-8,5.85),(4,4.4),(12,3.8)]:
    loft(tone(stone,1.28),[(h,r),(h+.5,r)],8,soft=False)
loft(tone(stone,.92),[(15,3.5),(15.9,4.5),(16.7,4.5)],8,soft=False)
for i in range(8):
    a=i*tau/8
    box_r=4.05
    x,z=sin(a)*box_r,cos(a)*box_r
    rod(tone(stone,1.1 if i%2 else .95),(x,16.7,z),(x,18,z),.82,n=4)
loft(tone(stone,.8),[(16.7,2.5),(18.7,2.3)],8,soft=False)
loft(lamp,[(18.7,1.85),(20,1.85)],8,caps=False)
for i in range(8):
    x,z=sin((i+.5)*tau/8)*2.15,cos((i+.5)*tau/8)*2.15
    rod(iron,(x,18.7,z),(x,20.05,z),.13,n=4)
loft(iron,[(20,2.6),(20.35,2.7),(22.9,.2),(24.6,.06)],8,soft=False)
for i in range(4):
    phi=i*pi/2
    panel(coal,phi,5.2,7.6,4.25*.924+.06,.34)
    panel(coal,phi+pi/4,9.4,11.2,3.82*.924+.06,.28)
    panel(coal,phi,12.9,14.4,3.6*.924+.06,.26)
    rod(tone(stone,.8),(sin(phi)*5.9,-8,cos(phi)*5.9),(sin(phi)*4.15,3.2,cos(phi)*4.15),1.05,.5,n=4)
panel(coal,0,-1.6,2.2,4.8*.924+.08,.75)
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
