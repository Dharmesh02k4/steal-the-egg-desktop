// Character model: the v1 procedural 3D humanoid (same build, same customisation), moved here
// unchanged and then baked into ONE skinned mesh per character (the v1 groups become bones), so
// each player is a single draw call with PBR shading, a team rim light, role gear and Hunter embers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const T = THREE, V = T.Vector3, C = T.Color, PI = Math.PI, TAU = PI * 2;
const { sin, cos, abs, sqrt, hypot, min, max, atan2, floor, round, pow } = Math;
const clamp = (a, l = 0, h = 1) => max(l, min(h, a)), mix = (a, b, k) => a + (b - a) * k;
const lin = (a, b, t) => new C(a).lerp(new C(b), t), tint = (a, d) => new C(a).multiplyScalar(d).getHex();
let detail = 1;
const renderer = { software: false };
// Build-time materials only carry colour + PBR hints; baking turns them into vertex attributes.
const matcache = new Map(), geoCache = {};
function phong(color, properties = {}) { const m = new T.MeshLambertMaterial({ color }); m.userData.pbr = properties.pbr || [0.62, 0, 0]; return m; }
function material(c) {
  if (c.isMaterial) return c;
  if (!matcache.has(c)) matcache.set(c, phong(c));
  return matcache.get(c);
}
const skinMat = phong(0xffffff, { pbr: [0.55, 0, 0] });
skinMat.vertexColors = true;
function put(parent, o, x = 0, y = 0, z = 0) { parent.add(o); o.position.set(x, y, z); return o; }
function group(p, ...xyz) { return put(p, new T.Group(), ...xyz); }
function mesh(p, g, m, x = 0, y = 0, z = 0) { return put(p, new T.Mesh(g, material(m)), x, y, z); }
function ball(p, c, x, y, z, w, h = w, d = w, n = detail ? 24 : 10) {
  let g = geoCache['s' + n] ??= new T.SphereGeometry(1, n, max(5, round(n * .67)));
  let a = mesh(p, g, c, x, y, z); a.scale.set(w, h, d); return a;
}
function box(p, c, x, y, z, w, h, d, r = 0) {
  let g = r ? new RoundedBoxGeometry(w, h, d, detail ? 3 : 1, r) : geoCache.box ??= new T.BoxGeometry();
  let a = mesh(p, g, c, x, y, z); if (!r) a.scale.set(w, h, d); return a;
}
function cyl(p, c, x, y, z, a, b, h, n = detail ? 32 : 10) { return mesh(p, new T.CylinderGeometry(a, b, h, n), c, x, y, z); }
function hoop(p, c, x, y, z, r, w, n = 40) { return mesh(p, new T.TorusGeometry(r, w, 8, n), c, x, y, z); }
function geom(positions, idx, colors, normals) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(positions, 3)); g.setIndex(idx);
  if (colors) g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  if (normals) g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3)); else g.computeVertexNormals();
  return g;
}
function strips(n, m, flip = false) {
  let id = []; for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { let a = j * n + i, b = j * n + (i + 1) % n; id.push(...(flip ? [a, a + n, b, b, a + n, b + n] : [a, b, a + n, b, b + n, a + n])); } return id;
}
// Sculpted cross sections ordered bottom to top, optionally softened toward a rounded square.
function form(p, c, rings, exp = 1, n = detail ? 40 : 16) {
  let pos = [], sg = (a) => Math.sign(a) * pow(abs(a), exp);
  for (let [y, w, d = w, z = 0, x = 0] of rings) for (let i = 0; i < n; i++) { let a = TAU * i / n; pos.push(x + w * sg(sin(a)), y, z + d * sg(cos(a))); }
  return mesh(p, geom(pos, strips(n, rings.length)), c);
}
function sweep(p, c, points, r, ratio = 1, n = detail ? 10 : 6, k = detail ? 22 : 9) {
  let path = new T.CatmullRomCurve3(points.map((a) => new V(...a))), pos = [], f = path.computeFrenetFrames(k, false), rs = Array.isArray(r) ? r : [r, r];
  for (let j = 0; j <= k; j++) {
    let v = path.getPointAt(j / k), i = j / k * (rs.length - 1), a = floor(i), rad = mix(rs[a], rs[min(a + 1, rs.length - 1)], i - a);
    for (let l = 0; l < n; l++) { let ang = l * TAU / n; pos.push(...v.clone().addScaledVector(f.normals[j], rad * cos(ang)).addScaledVector(f.binormals[j], rad * sin(ang) * ratio).toArray()); }
  }
  return mesh(p, geom(pos, strips(n, k + 1)), c);
}
// v1 merged each group's meshes; kept as-is (baking merges everything again).
function combine(parent) { void parent; }

const complexions=[0xffbd89,0xde8654,0xae5d3c,0x78402f,0xffcfab],hairs=[0x5a2c1a,0x1e1827,0x933c20,0xe59a42,0x623984],jerseys=[0xffae12,0x18a5a1,0xec4b47,0x5184f3,0xa568dd,0xf06899],shoes=[0x2255aa,0x1e8784,0xd43830,0x224db3,0x7540b1,0xcc375b];
function headShape(h,cfg){
 const sk=complexions[cfg.skin],hair=hairs[cfg.hair],girl=cfg.gender===1;
 const blush=lin(sk,0xed6759,.46).getHex(),lip=lin(sk,0x991d23,.67).getHex(),dark=tint(hair,.42);
 let face=form(h,sk,[[-.275,.018,.03,.037],[-.265,.093,.1,.05],[-.24,.156,.16,.041],[-.205,.202,.202,.027],[-.158,.236,.228,.014],[-.118,.249,.24,.006],[-.065,.255,.244,0],[.005,.257,.241,-.002],[.075,.26,.24,-.006],[.158,.25,.235,-.01],[.212,.219,.207,-.014],[.259,.15,.145,-.02],[.29,.01,.01]],.91,detail?64:24);
 const pos=face.geometry.attributes.position,cols=[];
 for(let i=0;i<pos.count;i++){
  let x=abs(pos.getX(i)),y=pos.getY(i),z=pos.getZ(i);
  let cheek=Math.exp(-(((x-.163)/.066)**2+((y+.093)/.045)**2))*clamp(z*6);
  let shade=1-.26*clamp((y-.1)/.075)-.23*clamp((-y-.17)/.1)-.18*clamp((-z-.06)*6);
  let k=new C(1,1,1).lerp(new C(1,.37,.35),cheek*.86).multiplyScalar(shade);
  cols.push(k.r,k.g,k.b)
 }
 face.geometry.setAttribute('color',new T.Float32BufferAttribute(cols,3));
 const eyes=[];
 for(let s of [-1,1]){
  let ear=ball(h,sk,s*.255,-.056,-.003,.057,.076,.047);ear.rotation.z=-s*.36;
  ball(h,blush,s*.272,-.055,.026,.031,.044,.019).rotation.z=-s*.36;
  ball(h,sk,s*.259,-.069,.039,.021,.025,.01);
  let e=group(h,s*.105,-.002,.221);e.rotation.y=s*.33;
  ball(e,0xfffaf2,0,0,0,.072,.078,.029);
  let iris=cfg.glasses?0x208291:girl?0x813824:0x62311e;
  ball(e,0x1c1a2a,-s*.007,.001,.022,.047,.055,.014);
  ball(e,iris,-s*.007,-.002,.025,.044,.05,.013);
  ball(e,0x151421,-s*.007,.004,.033,.031,.039,.009);
  ball(e,0xffffff,-s*.007-.014,.026,.042,.012,.013,.004,12);
  ball(e,0xe5ffff,-s*.007+.017,-.015,.042,.005,.005,.003,10);
  sweep(e,0x381d1b,[[-s*.062,.028,.006],[-s*.034,.067,.008],[s*.009,.076,.01],[s*.052,.054,.008],[s*(girl?.087:.071),girl?.047:.012,.001]],[.001,.005,.006,girl?.009:.005,.0001]);
  combine(e);eyes.push(e);
  sweep(h,dark,[[s*.037,.112,.233],[s*.07,.135,.223],[s*.129,.137,.197],[s*.18,.109,.159]],[.005,.014,.014,.001]);
  if(detail)for(let [x,y,z] of [[.138,-.091,.212],[.157,-.081,.202],[.176,-.094,.188]])ball(h,tint(blush,.89),s*x,y,z,.0045,.004,.003,8);
  if(cfg.glasses){
   const frame=cfg.glasses===2?0x241a25:0x172d58;
   let u=s*.122;
   const pts=[[-.093,.065],[-.064,.081],[.054,.079],[.097,.064],[.096,.012],[.082,-.057],[.049,-.078],[-.046,-.078],[-.086,-.061],[-.095,.017],[-.093,.065]].map(([x,y])=>[u+s*x,y-.006,.285-x*.226]);
   sweep(h,frame,pts,.0105,1,10,42);
   sweep(h,frame,[[s*.211,.049,.262],[s*.24,.051,.227],[s*.25,.046,.126],[s*.267,.019,-.01]],.0095,1.22);
   ball(h,0xffcf76,s*.219,.048,.271,.006,.006,.004,10)
  }
 }
 if(cfg.glasses)sweep(h,cfg.glasses===2?0x241a25:0x172d58,[[-.029,-.009,.302],[0,-.001,.307],[.029,-.009,.302]],.009);
 ball(h,sk,0,-.062,.241,.042,.027,.037);ball(h,lin(sk,0xff9985,.41).getHex(),0,-.065,.262,.035,.021,.021);
 for(let s of [-1,1])ball(h,tint(lip,.67),.021*s,-.079,.265,.006,.003,.005,10);
 // Curved smile, inset lip and teeth
 sweep(h,lip,[[-.094,-.138,.231],[-.055,-.154,.237],[0,-.158,.239],[.052,-.149,.238],[.097,-.122,.229]],[.001,.015,.019,.012,.001],.7);
 sweep(h,0xfff9eb,[[-.079,-.142,.237],[-.04,-.146,.245],[0,-.148,.251],[.057,-.14,.245],[.09,-.126,.233]],[.001,.006,.006,.005,.001],.68);
 // The hairline is shorter at the forehead and wraps behind the ears.
 let scalpPos=[],n=detail?64:24,steps=detail?18:10;
 for(let j=0;j<=steps;j++)for(let i=0;i<n;i++){
  let t=TAU*i/n,b=(1.81-.88*cos(t)+.04*sin(3*t))*(1-j/steps);
  scalpPos.push(.291*sin(t)*sin(b),.021+.312*cos(b),-.019+.282*cos(t)*sin(b))
 }
 mesh(h,geom(scalpPos,strips(n,steps+1)),hair);
 for(let s of [-1,1]){
  ball(h,hair,.242*s,.099,-.014,.033,.108,.117).rotation.z=.12*s;
  if(detail)for(let j=0;j<4;j++)sweep(h,tint(hair,1.32),[[s*.229,.16,.077],[s*.268,.065+j*.013,.004],[s*.207,.012+j*.019,-.172]],[.001,.005,.0001]);
 }
 function lock(pts,r,t=1){
  sweep(h,tint(hair,t),pts,r,1,detail?16:8,detail?24:10);
  if(detail)for(let j of [-1,1]){
   let line=pts.map(([x,y,z],i)=>[x+j*r[i]*.28,y+r[i]*.34,z+r[i]*.887]);
   sweep(h,tint(hair,t*(j>0?1.94:1.32)),line,[.0001,.003,.004,.002,.0001],1,6,18)
  }
 }
 if(cfg.cut===0){
  // Swept pompadour with overlapping, tapered locks.
  for(let i=0;i<7;i++){
   let k=i/6,x=-.20+k*.40;
   lock([[x*.84,.175,.066],[x,.224+.024*sin(k*PI),.158-.077*pow(abs(2*k-1),2)],[x*.92-.027,.295+.041*(1-k),.163-.055*k],[x*.75-.081,.347+.051*(1-k),.088],[x*.64-.005,.422+.063*(1-k)-.08*k,-.006]], [.033,.07,.079,.047,.001],1+.13*sin(i*2.2));
  }
  lock([[.196,.133,.046],[.244,.196,.031],[.253,.248,-.019],[.242,.272,-.088],[.194,.29,-.166]],[.018,.052,.05,.033,.0001],.92);
 }else if(cfg.cut===1){
  for(let i=0;i<17;i++){
   let a=i*2.4,b=sqrt((i+.2)/17)*1.2;
   ball(h,tint(hair,.88+.23*(i%3)),.245*sin(a)*sin(b),.11+.212*cos(b),-.005+.223*cos(a)*sin(b),.089,.085,.092,detail?16:9)
  }
 }else {
  let bob=cfg.cut===2;
  for(let s of [-1,1]){
   for(let i=0;i<4;i++)lock([[s*.06,.242,.088],[s*(.003+.034*i),.26+.021*i,.196-.024*i],[s*(.157+.015*i),.199+.029*i,.168-.035*i],[s*.249,.107+.028*i,.077-.06*i],[s*.266,-.071,.05-.075*i]],[.041,.063,.063,.044,.001],1+.128*i);
   if(bob){
    ball(h,hair,s*.197,-.073,-.115,.116,.224,.167);
    lock([[s*.236,.119,.052],[s*.26,.01,.084],[s*.264,-.1,.074],[s*.243,-.199,.061],[s*.21,-.24,.085]],[.021,.046,.041,.028,.0001])
   }
  }
  if(bob)ball(h,hair,0,-.064,-.179,.252,.232,.143);
  else{
   ball(h,hair,0,.25,-.249,.149,.155,.167);
   hoop(h,jerseys[cfg.top],0,.204,-.225,.135,.022).rotation.x=-.77;
   for(let i=-2;i<=2;i++)lock([[.025*i,.253,-.285],[.037*i,.19,-.401],[.053*i,.057,-.436],[.046*i,-.13,-.391],[.039*i,-.226,-.445]],[.02,.074,.076,.059,.001],1+.09*i)
  }
 }
 if(cfg.beard){
  form(h,hair,[[-.308,.002,.024,.04],[-.283,.137,.142,.043],[-.241,.192,.2,.038],[-.204,.22,.224,.027],[-.181,.223,.222,.022]],.9);
  for(let s of [-1,1]){
   sweep(h,hair,[[s*.252,.032,.018],[s*.238,-.099,.07],[s*.19,-.175,.153],[s*.107,-.219,.201],[0,-.235,.218]],[.007,.026,.05,.054,.046]);
   sweep(h,hair,[[0,-.107,.242],[s*.036,-.104,.248],[s*.078,-.116,.234],[s*.124,-.145,.206]],[.009,.018,.014,.001])
  }
 }
 combine(h);return eyes
}

function buildBody(cfg,high=false){
 detail=high?1:0;
 let root=new T.Group(),base=group(root,0,.82),body=group(base),head=group(body,0,.742,0);
 const sk=complexions[cfg.skin],j=jerseys[cfg.top],a=shoes[cfg.top],navy=0x192743,white=0xfffae7,jean=0x305484,trim=tint(j,.69);
 let eyes=headShape(head,cfg);
 cyl(body,sk,0,.5,0,.075,.079,.2);
 ball(body,jean,0,.008,0,.172,.112,.128);
 form(body,j,[[-.025,.136,.115],[.012,.188,.146],[.053,.19,.147],[.14,.167,.13],[.27,.181,.143],[.372,.203,.134],[.42,.19,.113],[.457,.135,.09],[.47,.066,.062]],.88);
 form(body,trim,[[-.021,.172,.135],[-.014,.187,.143],[.022,.19,.148],[.031,.181,.141]],.87);
 ball(body,trim,0,.385,-.106,.204,.129,.132);
 sweep(body,j,[[-.025,.402,.141],[-.136,.454,.085],[-.135,.478,-.067],[0,.484,-.146],[.144,.475,-.079],[.143,.451,.085],[.009,.401,.144]],.047);
 box(body,trim,0,.119,.121,.244,.115,.031,.014);
 for(let s of [-1,1]){
  sweep(body,j,[[s*.075,.166,.134],[s*.092,.13,.142],[s*.123,.101,.124]],.008);
  ball(body,navy,.05*s,.402,.174,.015,.015,.009,12);
  sweep(body,white,[[s*.05,.402,.18],[s*.044,.329,.164],[s*.059,.238+s*.022,.159]],.006);
  cyl(body,navy,s*.059,.236+s*.022,.159,.008,.008,.032)
 }
 // Indigo crossbody bag, leather piping and clasp
 const bag=0x243455;
 sweep(body,bag,[[.15,.43,-.062],[.151,.442,.085],[.103,.349,.152],[-.04,.201,.165],[-.19,.09,.077],[-.194,.097,-.083],[-.02,.221,-.144],[.149,.422,-.119]],[.029,.028,.03,.03,.03,.031,.03,.03],.54);
 box(body,bag,-.185,.059,-.01,.104,.186,.214,.04);
 box(body,0x37517a,-.232,.083,-.012,.034,.108,.213,.016);
 box(body,0xe59b34,-.252,.043,-.01,.018,.049,.05,.008);
 box(body,0x344564,.075,.32,.177,.057,.059,.018,.006).rotation.z=-.7;
 combine(body);
 let scarf=group(body);
 let red=0xf13543;
 for(let i=0;i<2;i++)ball(scarf,i?0xf53046:0x9f1533,0,.451+i*.045,0,.22,.069,.195);
 sweep(scarf,red,[[.064,.479,-.113],[.112,.45,-.271],[.238,.335,-.386],[.227,.311,-.5]],[.063,.073,.059,.048],.41);
 ball(scarf,navy,0,.337,.161,.07,.073,.018);for(let s of [-1,1])sweep(scarf,white,[[0,.309,.185],[s*.019,.34,.185],[s*.052,.353,.181]], [.007,.014,.001]);
 combine(scarf);scarf.visible=false;
 let arms=[],legs=[];
 for(let s of [-1,1]){
  let u=group(body,.187*s,.378,0),l=group(u,0,-.229,0),palm=group(l,0,-.203,0);
  ball(u,j,0,-.032,0,.081,.096,.087);
  form(u,j,[[-.244,.06],[-.219,.072],[-.105,.079],[-.028,.08],[.031,.051]]);
  cyl(u,navy,0,-.14,0,.081,.081,.046);cyl(u,white,0,-.182,0,.08,.079,.016);
  ball(l,trim,0,0,0,.068,.071,.068);
  form(l,j,[[-.182,.057],[-.159,.066],[-.117,.07],[-.04,.068],[.011,.068]]);
  cyl(l,trim,0,-.18,0,.061,.054,.049);
  cyl(l,sk,0,-.208,0,.043,.042,.026);
  if(s>0){cyl(l,navy,0,-.194,0,.059,.057,.035);box(l,navy,.051,-.192,.02,.027,.051,.052,.009);box(l,0x63edeb,.065,-.191,.02,.004,.032,.033)}
  ball(palm,sk,0,-.038,.002,.047,.066,.033);
  for(let i=0;i<4;i++){
   let x=(i-1.5)*.021*s,y=-.114+.011*abs(i-1.32);
   sweep(palm,sk,[[x,-.068,.002],[x*1.1,y,.006],[x*1.07,y-.015,.015]],[.013,.012,.01],1,8,7);
   ball(palm,sk,x*1.07,y-.015,.015,.0105,.011,.011,9)
  }
  ball(palm,sk,-.043*s,-.049,.026,.021,.04,.019,13).rotation.z=s*-.48;
  let thigh=group(base,s*.092,0,0),knee=group(thigh,0,-.36,0),foot=group(knee,0,-.349,0);
  form(thigh,jean,[[-.371,.063,.07],[-.311,.067,.073],[-.177,.078,.092],[-.025,.087,.116],[.031,.075,.093]],.92);
  sweep(thigh,0x4770a0,[[s*.084,-.041,0],[s*.077,-.197,0],[s*.065,-.344,.004]],.004);
  ball(knee,jean,0,0,0,.067,.072,.075);
  form(knee,jean,[[-.318,.053,.057],[-.247,.054,.054],[-.128,.068,.078,-.009],[-.05,.066,.07],[.012,.064,.071]]);
  cyl(knee,0x5075a1,0,-.278,0,.064,.062,.052);
  // High-top sneaker with toe cap, laces and contrasting outsole
  box(foot,0x192b43,0,-.09,.043,.16,.04,.285,.019);
  box(foot,white,0,-.068,.043,.17,.053,.298,.025);
  box(foot,a,0,-.019,.034,.159,.114,.268,.049);
  ball(foot,white,0,-.031,.121,.079,.048,.069);
  box(foot,a,0,.03,-.017,.145,.111,.159,.035);
  box(foot,j,0,.054,.059,.085,.093,.047,.02).rotation.x=-.32;
  for(let i=0;i<3;i++)sweep(foot,white,[[-.053,.045-i*.013,.068+i*.019],[0,.06-i*.014,.078+i*.018],[.053,.045-i*.013,.068+i*.019]],.0085,1,6,8);
  sweep(foot,j,[[s*.078,.012,-.052],[s*.081,-.013,-.001],[s*.078,.009,.064]],.011);
  for(let b of [u,l,palm,thigh,knee,foot])combine(b);
  arms.push({u,l,palm,s});legs.push({thigh,knee,foot,s})
 }
 detail=0;
 return {root,base,body,head,eyes,arms,legs,scarf}
}

// ======================= v2: team gear, baking, materials, animation =======================
export const TEAM_COLORS = { A: 0x8a5cff, B: 0x16c9b6 };
export const GOLD = 0xc9973e, EMBER = 0xff5a1f;
export { complexions, hairs, jerseys };
const metal = (c, rough = 0.32) => phong(c, { pbr: [rough, 1, 0] });
const cloth = (c, rough = 0.85) => phong(c, { pbr: [rough, 0, 0] });
const leather = (c) => phong(c, { pbr: [0.55, 0, 0] });
const glow = (c) => phong(c, { pbr: [0.4, 0, 1] });

// Partial sphere shell (hood/helmet).
function shell(p, m, x, y, z, r, phiStart, phiLen, thetaLen, sx = 1, sy = 1, sz = 1) {
  const g = new T.SphereGeometry(r, detail ? 28 : 14, detail ? 16 : 8, phiStart, phiLen, 0, thetaLen);
  const o = mesh(p, g, m, x, y, z); o.scale.set(sx, sy, sz); return o;
}

function stealerGear(r, team) {
  const tc = TEAM_COLORS[team], dark = tint(tc, 0.35), strap = 0x2b1f18, glove = 0x1d1d22;
  // Bandana mask over nose and mouth, knotted at the back.
  form(r.head, cloth(dark), [[-.3, .05, .06, .045], [-.26, .17, .18, .05], [-.19, .238, .25, .03], [-.11, .264, .27, .012], [-.05, .27, .284, .006], [-.025, .262, .27, .004]], .92);
  form(r.head, cloth(tc), [[-.06, .272, .287, .006], [-.03, .266, .28, .004]], .92);
  sweep(r.head, cloth(dark), [[0, -.06, -.27], [.03, -.13, -.36], [.01, -.22, -.4]], [.03, .025, .004], .4);
  // Hood down, rolled around the shoulders.
  sweep(r.body, cloth(dark), [[-.2, .43, .06], [-.19, .5, -.08], [0, .53, -.16], [.19, .5, -.08], [.2, .43, .06]], .07, .7);
  // Harness, utility belt with pouches, gloves.
  sweep(r.body, leather(strap), [[.15, .44, -.06], [.14, .43, .1], [0, .25, .17], [-.16, .07, .13]], .018, .5);
  hoop(r.body, leather(strap), 0, .03, 0, .18, .022).rotation.x = PI / 2;
  for (const [x, z, w] of [[.14, .1, .07], [-.15, .08, .06], [0, .17, .08], [.06, -.16, .07]]) box(r.body, leather(0x3a2a20), x, -.01, z, w, .07, .05, .012);
  for (const a of r.arms) { ball(a.palm, cloth(glove), 0, -.045, .002, .053, .074, .039); cyl(a.l, cloth(glove), 0, -.17, 0, .066, .06, .07); }
  // Team armband for readability.
  cyl(r.arms[1].u, glow(tc), 0, -.12, 0, .084, .084, .03);
}

function protectorGear(r, team) {
  const tc = TEAM_COLORS[team], gold = metal(GOLD), steel = metal(0x8d8a86, 0.38), capeC = cloth(tint(tc, 0.75));
  // Helmet with nose guard and crest.
  shell(r.head, gold, 0, .06, -.01, .345, 0, TAU, PI * .56, 1, 1.02, 1.05);
  box(r.head, gold, 0, .02, .33, .035, .19, .03, .01);
  for (const s of [-1, 1]) { const c = ball(r.head, gold, s * .25, -.08, .08, .07, .13, .1); c.rotation.z = s * .2; }
  sweep(r.head, cloth(tc), [[0, .36, .18], [0, .46, .02], [0, .42, -.2], [0, .3, -.34]], [.03, .06, .05, .01], .4);
  hoop(r.head, steel, 0, .1, 0, .335, .014).rotation.x = PI / 2 - .12;
  // Cuirass over the torso, pauldrons, gauntlets, tassets.
  form(r.body, gold, [[.12, .184, .14], [.2, .19, .15], [.28, .198, .153], [.372, .214, .145], [.43, .2, .125], [.462, .15, .1]], .88);
  form(r.body, steel, [[.02, .18, .13], [.13, .186, .142]], .88);
  for (const a of r.arms) {
    const pd = ball(a.u, gold, a.s * .01, -.01, 0, .118, .09, .118); pd.scale.y = .08 / .09;
    ball(a.u, steel, a.s * .015, -.07, 0, .1, .05, .1);
    cyl(a.l, gold, 0, -.12, 0, .074, .066, .13);
  }
  for (const s of [-1, 1]) { const t = box(r.body, steel, s * .1, -.07, .06, .12, .14, .03, .01); t.rotation.x = -.15; }
  // Team cape from the shoulders.
  sweep(r.body, capeC, [[0, .46, -.15], [0, .2, -.21], [0, -.12, -.25], [0, -.42, -.3]], [.17, .2, .22, .24], .12);
}

// Bake every mesh of the v1 group hierarchy into one skinned mesh; groups become bones.
function bake(parts, mat) {
  const root = parts.root;
  root.updateMatrixWorld(true);
  const bones = [], boneOf = new Map(), eyeGroups = new Set(parts.eyes);
  const make = (g, parent) => {
    const b = new T.Bone();
    b.position.copy(g.position); b.quaternion.copy(g.quaternion); b.scale.copy(g.scale);
    boneOf.set(g, bones.length); bones.push(b);
    if (parent) parent.add(b);
    for (const c of g.children) if (c.isGroup) make(c, b);
    return b;
  };
  const rootBone = make(root, null);
  const P = [], N = [], K = [], Q = [], SI = [], SW = [], I = [];
  const v = new V(), n = new V(), nm = new T.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    // v1 showed the scarf only on the Crow; it is not part of the v2 characters.
    for (let a = o.parent; a; a = a.parent) if (a === parts.scarf) return;
    let g = o.parent; while (g && !boneOf.has(g)) g = g.parent;
    const bi = boneOf.get(g), geo = o.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, col = geo.attributes.color;
    if (!nor) geo.computeVertexNormals();
    const m4 = o.matrixWorld; nm.getNormalMatrix(m4);
    const c = o.material.color, pbr = o.material.userData.pbr || [0.62, 0, 0];
    let eye = false; for (let a = o.parent; a; a = a.parent) if (eyeGroups.has(a)) eye = true;
    const off = P.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m4); n.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(nm).normalize();
      P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z);
      K.push(c.r * (col ? col.getX(i) : 1), c.g * (col ? col.getY(i) : 1), c.b * (col ? col.getZ(i) : 1));
      Q.push(pbr[0], pbr[1], eye && c.r > .9 && c.g > .9 ? 0.5 : pbr[2]);
      SI.push(bi, 0, 0, 0); SW.push(1, 0, 0, 0);
    }
    const idx = geo.index;
    if (idx) for (let i = 0; i < idx.count; i++) I.push(off + idx.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(off + i);
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(K, 3));
  geo.setAttribute('pbr', new T.Float32BufferAttribute(Q, 3));
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(SW, 4));
  geo.setIndex(I);
  const skinned = new T.SkinnedMesh(geo, mat);
  skinned.add(rootBone);
  skinned.updateMatrixWorld(true);
  skinned.bind(new T.Skeleton(bones));
  skinned.castShadow = true; skinned.receiveShadow = true;
  // Geometry from the v1 builder is in local space at rest; dispose the temporary build meshes.
  root.traverse((o) => { if (o.isMesh && !Object.values(geoCache).includes(o.geometry)) o.geometry.dispose(); });
  const map = (g) => bones[boneOf.get(g)];
  return {
    mesh: skinned, rootBone, triangles: I.length / 3,
    base: map(parts.base), body: map(parts.body), head: map(parts.head), eyes: parts.eyes.map(map),
    arms: parts.arms.map((a) => ({ u: map(a.u), l: map(a.l), palm: map(a.palm), s: a.s })),
    legs: parts.legs.map((a) => ({ thigh: map(a.thigh), knee: map(a.knee), foot: map(a.foot), s: a.s })),
    scarf: map(parts.scarf),
  };
}

// PBR from vertex attributes + team rim light + Hunter ember cracks and glowing eyes.
export function characterMaterial(team) {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, envMapIntensity: 0.9 });
  m.userData.uniforms = { uRim: { value: new C(TEAM_COLORS[team]).multiplyScalar(0.55) }, uEmber: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pbr;\nvarying vec3 vPbr;\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPbr; varying vec3 vObj; uniform vec3 uRim; uniform float uEmber; uniform float uTime; uniform float uFlash;
float h3(vec3 p){ p = fract(p * 0.3183 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vPbr.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vPbr.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * step(0.9, vPbr.z) * 1.6;
  vec3 vdir = normalize(vViewPosition);
  float fres = pow(1.0 - saturate(dot(normal, vdir)), 3.0);
  totalEmissiveRadiance += uRim * fres;
  totalEmissiveRadiance += vec3(1.0, 0.25, 0.15) * uFlash;
  if (uEmber > 0.0) {
    // Ridged noise → a network of thin glowing veins across the armour.
    float n1 = n3(vObj * 7.0 + vec3(0.0, uTime * 0.15, 0.0)), n2 = n3(vObj * 15.0 + 3.1);
    float crack = smoothstep(0.86, 0.97, 1.0 - abs(n1 * 2.0 - 1.0)) + 0.6 * smoothstep(0.9, 0.98, 1.0 - abs(n2 * 2.0 - 1.0));
    float pulse = 0.75 + 0.25 * sin(uTime * 6.0 + vObj.y * 10.0);
    totalEmissiveRadiance += vec3(4.0, 1.1, 0.25) * crack * vPbr.y * uEmber * pulse;
    totalEmissiveRadiance += vec3(1.6, 0.35, 0.08) * fres * uEmber;
    totalEmissiveRadiance += vec3(6.0, 1.6, 0.3) * step(0.4, vPbr.z) * step(vPbr.z, 0.6) * uEmber;
    diffuseColor.rgb *= mix(1.0, 0.55, uEmber * vPbr.y);
  }`);
  };
  m.customProgramCacheKey = () => 'egg-character';
  return m;
}

// See-through silhouette for revealed carriers (Nest Alarm) and downed teammates.
export function xrayMaterial(color) {
  return new T.ShaderMaterial({
    uniforms: { uColor: { value: new C(color) }, uAlpha: { value: 0.6 } },
    // Shown only while the character is hidden behind something (the caller checks line of sight).
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV;
void main(){
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vN = normalize(normalMatrix * objectNormal); vV = -mvPosition.xyz;
}`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(uColor * (0.6 + f), (0.15 + f) * uAlpha); }`,
  });
}

const looksCache = new Map();
// role: 0 stealer, 1 protector/hunter. Returns a rig ready to pose.
export function buildCharacter(look, team, role, high = true) {
  jerseys[6] = TEAM_COLORS[team]; shoes[6] = tint(TEAM_COLORS[team], 0.45);
  const cfg = { ...look, top: 6 };
  if (role !== 0 && cfg.cut !== 1) cfg.cut = 1; // compact hair under the helmet
  const parts = buildBody(cfg, high);
  detail = high ? 1 : 0;
  if (role === 0) stealerGear(parts, team); else protectorGear(parts, team);
  detail = 0;
  const mat = characterMaterial(team);
  const rig = bake(parts, mat);
  rig.material = mat;
  rig.xray = new T.SkinnedMesh(rig.mesh.geometry, xrayMaterial(TEAM_COLORS[team]));
  rig.xray.bind(rig.mesh.skeleton, rig.mesh.bindMatrix);
  rig.xray.visible = false; rig.xray.renderOrder = 20; rig.xray.frustumCulled = false;
  rig.mesh.add(rig.xray);
  rig.mesh.frustumCulled = false;
  rig.team = team; rig.role = role;
  Object.assign(rig, { phase: 0, strong: 0, bend: 0, lean: 0, bank: 0, holding: 0, aim: 0, kick: 0, crawl: 0, stuck: 0, blind: 0, swing: 0, land: 0, turn: 0 });
  return rig;
}
export function disposeRig(rig) {
  rig.mesh.removeFromParent();
  rig.mesh.geometry.dispose(); rig.material.dispose(); rig.xray.material.dispose();
}
void looksCache;

// ---------------- animation (v1 gait + v2 actions) ----------------
const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt)), wrap = (x) => atan2(sin(x), cos(x));
const ease = (x) => x * x * (3 - 2 * x);
/**
 * s: { speed, vy, air (0..1), sprint, dash, mantle, stagger, carry, aiming, aimPitch, aimYaw (relative to facing),
 *      act (1 tag, 2 shoot, 3 slam, 4 claw), actAge, stuck, blind, crawl, interact, kneel, landT, emote, menu, gun }
 */
export function pose(r, s, t, dt) {
  const { base, body, head, arms, legs, eyes } = r;
  const speed = s.crawl ? 0 : s.speed, move = clamp(speed / 1.75), fast = clamp((speed - 1.7) / 2.4), air = s.air || 0;
  r.strong = damp(r.strong, s.stuck ? 0 : move, 18, dt);
  r.bend = damp(r.bend, s.interact ? 1 : 0, 14, dt);
  r.lean = damp(r.lean, s.dash ? 1.6 : fast * move * (s.sprint ? 1.15 : 1), 9, dt);
  r.holding = damp(r.holding, s.carry ? 1 : 0, 12, dt);
  r.aim = damp(r.aim, s.aiming ? 1 : 0, 16, dt);
  r.kick = max(0, r.kick - dt * 7);
  r.crawl = damp(r.crawl, s.crawl ? 1 : 0, 6, dt);
  r.stuck = damp(r.stuck, s.stuck ? 1 : 0, 10, dt);
  r.blind = damp(r.blind, s.blind ? 1 : 0, 8, dt);
  r.land = max(0, r.land - dt * 5);
  const A = r.strong, B = r.bend, breathe = sin(t * 2.4 + (s.seed || 0)), stride = mix(1.37, 2.15, fast);
  r.phase = (r.phase + (s.crawl ? (s.crawlSpeed || 0) * 1.4 : speed) * dt / stride) % 1;
  const phase = r.phase * TAU, turn = cos(phase - .29) * A;
  const win = s.emote === 'win' ? 1 : 0, lose = s.emote === 'lose' ? 1 : 0, transform = s.emote === 'transform' ? 1 : 0;
  const land = r.land, act = s.act || 0, k = clamp(s.actAge / (act === 4 ? .3 : act === 1 ? .42 : .3));
  const swing = act === 1 || act === 4 ? Math.sin(k * PI) : 0;
  const stuckWiggle = r.stuck * sin(t * 9.5), crawl = r.crawl;

  const limp = s.limp ? 1 : 0;
  let hip = .808 - .044 * A - limp * .05 * Math.max(0, Math.sin(phase)) * A - .04 * fast * A - .029 * cos(phase * 2 - 1.6) * A - .269 * B - .11 * land - .07 * air + .003 * breathe + .042 * win * sin(t * 9) - .06 * r.stuck - .05 * lose;
  hip = mix(hip, .2, crawl);
  base.position.y = hip; base.position.x = .015 * sin(phase) * A;
  const turnBank = clamp((s.turnRate || 0) * speed * .02, -.16, .16);
  r.bank = damp(r.bank, turnBank, 12, dt);
  body.rotation.order = 'YXZ';
  const twist = (s.aimYaw || 0) * .5 * r.aim + stuckWiggle * .3 + swing * (act === 1 ? .55 : .4);
  body.rotation.set(
    mix(.016 + r.lean * .24 + B * .95 + .11 * air + .005 * breathe + .18 * lose - .22 * transform + .12 * r.blind - r.kick * .05, 1.38, crawl),
    -.21 * turn - .13 * B + twist + (s.menu ? -.1 : 0),
    -.036 * breathe * (1 - A) * .28 + .026 * turn - r.bank + (s.menu ? .04 : 0) + .05 * stuckWiggle);
  const look = clamp((s.aimYaw || 0) - twist, -1, 1);
  head.rotation.set(
    mix(-r.lean * .148 - .24 * B + .021 * breathe - (s.aimPitch || 0) * .55 + .4 * lose - .4 * transform + .15 * r.blind * sin(t * 3), -1.15, crawl),
    .147 * turn + look * .7 + (s.menu ? .19 + .04 * sin(t * 1.1) : 0) + .3 * r.blind * sin(t * 2.2),
    .024 * turn + (s.menu ? -.07 + .014 * breathe : 0));
  const blink = (t + (s.seed || 0) * .82) % 3.81;
  for (const e of eyes) e.scale.y = transform ? 1.2 : 1 - .95 * max(0, 1 - abs(blink - 1.92) / .105);

  for (let i = 0; i < 2; i++) {
    const { thigh, knee, foot, s: side } = legs[i], { u, l, palm } = arms[i];
    // Legs: v1 two-bone gait (planted feet, stride from speed).
    const cycle = (r.phase + i * .5) % 1, contact = mix(.41, .265, fast), sw = clamp((cycle - contact) / (1 - contact)), lift = sin(sw * PI);
    const forward = cycle < contact ? 1 - 2 * cycle / contact : -cos(sw * PI);
    let dz = forward * A * stride * contact * .5 * (limp && i === 0 ? .55 : 1) + (1 - A) * (side * (s.menu ? .1 : .035)) - .033 * B;
    let rise = A * (.107 + .163 * fast) * lift * (1 + .36 * cos(PI * sw));
    dz = mix(dz, side * .225, air); rise = mix(rise, side > 0 ? .213 : .115, air);
    if (r.stuck > .01) { dz = mix(dz, side * .12, r.stuck); rise = mix(rise, max(0, sin(t * 9.5 + i * PI)) * .05, r.stuck); }
    const down = max(.14, hip - .11 - rise), ext = clamp(hypot(dz, down), .14, .709);
    let kneeAngle = PI - Math.acos(clamp((.36 ** 2 + .349 ** 2 - ext ** 2) / (2 * .36 * .349), -1, 1));
    let top = -atan2(dz, down) - atan2(.349 * sin(kneeAngle), .36 + .349 * cos(kneeAngle));
    let spread = side * (.089 + .049 * (s.menu ? 1 : 0) + .135 * B + .038 * air + .1 * r.stuck) * (1 - .58 * A);
    if (crawl > .01) {
      const kick = sin(phase + i * PI) * .25 * clamp(s.crawlSpeed || 0);
      top = mix(top, -1.35 + kick, crawl); kneeAngle = mix(kneeAngle, .35 + max(0, kick), crawl); spread = mix(spread, side * .12, crawl);
    }
    thigh.rotation.order = 'ZXY'; thigh.rotation.set(top, 0, spread); knee.rotation.x = kneeAngle;
    foot.rotation.order = 'XZY'; foot.rotation.set(-top - kneeAngle + .65 * lift * A * (1 - sw) + air * .35, side * (.16 - .12 * A), -spread);

    // Arms: swing, then layered actions. i = 0 right (gun hand), i = 1 left (egg arm).
    const swingArm = (i ? 1 : -1) * turn;
    let upper = .22 - swingArm * (.48 + .41 * fast) + .018 * breathe, elbow = -.39 - .57 * A - .27 * fast * A, roll = side * (.165 + .055 * A + .018 * breathe), yaw = 0, wrist = .07;
    let elbowSide = 0, wristSide = 0, tw = 0;
    if (s.menu && i) { upper = .39; elbow = -.96; roll = .25; wrist = .08; }
    if (s.gun && i === 0) { upper = mix(upper, .25, .6); elbow = mix(elbow, -.75, .7); roll = mix(roll, -.12, .5); }
    // Aim: gun arm points along the aim pitch, off hand supports it.
    if (r.aim > .01) {
      const ap = -1.45 - (s.aimPitch || 0);
      if (i === 0) { upper = mix(upper, ap - r.kick * .35, r.aim); elbow = mix(elbow, -.18 + r.kick * .2, r.aim); roll = mix(roll, -.05, r.aim); yaw = mix(yaw, .12, r.aim); }
      else if (r.holding < .5) { upper = mix(upper, ap + .25, r.aim); elbow = mix(elbow, -1.05, r.aim); roll = mix(roll, .55, r.aim); yaw = mix(yaw, -.3, r.aim); }
    }
    // Carry: the egg rides in the left arm against the chest.
    if (i === 1 && r.holding > .01) { const h = r.holding; upper = mix(upper, -.35 + .05 * turn, h); elbow = mix(elbow, -1.95, h); roll = mix(roll, -.32, h); yaw = mix(yaw, .35, h); wrist = mix(wrist, -.2, h); }
    if (air > .1 && !(i === 1 && r.holding > .5) && !(i === 0 && r.aim > .5)) { roll += side * air * .61; upper += air * side * .3 - air * .25; }
    // Pick-up / revive bend.
    if (B > .01) { if (i === 0) { upper = mix(upper, -.6, B); elbow = mix(elbow, -.5, B); } else if (r.holding < .5) { upper = mix(upper, -.5, B); elbow = mix(elbow, -.4, B); } }
    // Tag swipe / claw: right arm sweeps across.
    if (i === 0 && swing > 0) { upper = mix(upper, -1.55, swing); yaw = mix(yaw, mix(-1.1, 1.0, ease(k)), swing); elbow = mix(elbow, -.15, swing); roll = mix(roll, .1, swing); }
    // Ground slam: both arms overhead in the leap.
    if (s.slam) { upper = -2.7; elbow = -.3; roll = side * .3; }
    // Dash: arms swept back.
    if (s.dash) { upper = mix(upper, .95, .8); elbow = mix(elbow, -.25, .8); roll += side * .2; }
    // Mantle: reach up, then push down.
    if (s.mantle) { upper = -2.4 + 1.8 * s.mantle; elbow = -.4 - .8 * s.mantle; roll = side * .25; }
    // Stuck: tugging at the goo.
    if (r.stuck > .01 && !(i === 1 && r.holding > .5)) { upper = mix(upper, .35 + sin(t * 9.5 + i * PI) * .5, r.stuck); elbow = mix(elbow, -1.1, r.stuck); roll = mix(roll, side * .55, r.stuck); }
    // Blinded: shielding the eyes.
    if (r.blind > .01 && !(i === 0 && r.aim > .5)) { upper = mix(upper, -1.85, r.blind); elbow = mix(elbow, -1.75 + .1 * sin(t * 4 + i), r.blind); roll = mix(roll, -side * .1, r.blind); yaw = mix(yaw, -side * .35, r.blind); }
    // Downed: dragging forward with alternating arms.
    if (crawl > .01) { const c = sin(phase + i * PI); upper = mix(upper, -2.4 + c * .45, crawl); elbow = mix(elbow, -.4 - max(0, c) * .6, crawl); roll = mix(roll, side * .35, crawl); }
    if (lose) { upper = mix(upper, .15, .8); elbow = mix(elbow, -.2, .8); roll = side * .08; }
    if (transform) { upper = -.3 + .1 * sin(t * 20); roll = side * 1.25; elbow = -.35; yaw = -.3; }
    if (win) {
      const clap = .5 + .5 * cos(t * 17);
      upper = -1.47; yaw = side * .08; roll = 0; elbow = 0;
      elbowSide = -side * (.25 + .84 * clap); wristSide = -elbowSide; wrist = -.96; tw = side * PI / 2;
    }
    u.rotation.set(upper, yaw, roll, 'YZX');
    l.rotation.set(elbow, 0, elbowSide, 'ZXY');
    palm.rotation.set(wrist, tw, wristSide, 'ZXY');
  }
}
export function kick(r) { r.kick = 1; }
export function landed(r, impact) { r.land = clamp(impact / 12, .3, 1); }
