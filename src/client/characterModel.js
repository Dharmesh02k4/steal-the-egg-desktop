// Blender equipment and customisable faces share one skeletal draw per character.
import { model } from './collection.js';
import * as THREE from 'three';

const T = THREE, V = T.Vector3, C = T.Color, PI = Math.PI, TAU = PI * 2;
const { sin, cos, abs, sqrt, hypot, min, max, atan2, floor, round, pow } = Math;
const clamp = (a, l = 0, h = 1) => max(l, min(h, a)), mix = (a, b, k) => a + (b - a) * k;
const lin = (a, b, t) => new C(a).lerp(new C(b), t), tint = (a, d) => new C(a).multiplyScalar(d).getHex();
let detail = 1;

// Build-time materials only carry colour + PBR hints; baking turns them into vertex attributes.
const matcache = new Map(), geoCache = {};
function phong(color, properties = {}) { const m = new T.MeshLambertMaterial({ color }); m.userData.pbr = properties.pbr || [0.62, 0, 0]; return m; }
function material(c) {
  if (c.isMaterial) return c;
  if (!matcache.has(c)) matcache.set(c, phong(c));
  return matcache.get(c);
}
function put(parent, o, x = 0, y = 0, z = 0) { parent.add(o); o.position.set(x, y, z); return o; }
function group(p, ...xyz) { return put(p, new T.Group(), ...xyz); }
function mesh(p, g, m, x = 0, y = 0, z = 0) { return put(p, new T.Mesh(g, material(m)), x, y, z); }
function ball(p, c, x, y, z, w, h = w, d = w, n = detail ? 24 : 10) {
  n = min(n, detail ? 14 : 7);
  let g = geoCache['s' + n] ??= new T.SphereGeometry(1, n, max(4, round(n * .62)));
  let a = mesh(p, g, c, x, y, z); a.scale.set(w, h, d); return a;
}
function hoop(p, c, x, y, z, r, w, n = 40) { return mesh(p, new T.TorusGeometry(r, w, 4, detail ? n : 16), c, x, y, z); }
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
  n = min(n, detail ? 8 : 4);
  k = min(k, detail ? 18 : max(5, points.length + 1));
  let path = new T.CatmullRomCurve3(points.map((a) => new V(...a))), pos = [], f = path.computeFrenetFrames(k, false), rs = Array.isArray(r) ? r : [r, r];
  for (let j = 0; j <= k; j++) {
    let v = path.getPointAt(j / k), i = j / k * (rs.length - 1), a = floor(i), rad = mix(rs[a], rs[min(a + 1, rs.length - 1)], i - a);
    for (let l = 0; l < n; l++) { let ang = l * TAU / n; pos.push(...v.clone().addScaledVector(f.normals[j], rad * cos(ang)).addScaledVector(f.binormals[j], rad * sin(ang) * ratio).toArray()); }
  }
  return mesh(p, geom(pos, strips(n, k + 1)), c);
}
const complexions=[0xffbd89,0xde8654,0xae5d3c,0x78402f,0xffcfab],hairs=[0x5a2c1a,0x1e1827,0x933c20,0xe59a42,0x623984],jerseys=[0xffae12,0x18a5a1,0xec4b47,0x5184f3,0xa568dd,0xf06899];
function headShape(h,cfg){
 const sk=complexions[cfg.skin],hair=hairs[cfg.hair],girl=cfg.gender===1;
 const blush=lin(sk,0xed6759,.46).getHex(),lip=lin(sk,0x991d23,.67).getHex(),dark=tint(hair,.42);
 let face=form(h,sk,[[-.275,.018,.03,.037],[-.265,.093,.1,.05],[-.24,.156,.16,.041],[-.205,.202,.202,.027],[-.158,.236,.228,.014],[-.118,.249,.24,.006],[-.065,.255,.244,0],[.005,.257,.241,-.002],[.075,.26,.24,-.006],[.158,.25,.235,-.01],[.212,.219,.207,-.014],[.259,.15,.145,-.02],[.29,.01,.01]],.91,detail?32:16);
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
  eyes.push(e);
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
 let scalpPos=[],n=detail?32:16,steps=detail?12:7;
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
 if(cfg.helmet) return eyes;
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
 return eyes
}

export const TEAM_COLORS = { A: 0x8a5cff, B: 0x16c9b6 };
export const GOLD = 0xc9973e, EMBER = 0xff5a1f;
export { complexions, hairs, jerseys };

function buildBody(cfg, team, guard) {
  const root = new T.Group(), base = group(root, 0, .82), body = group(base), head = group(body, 0, .742, 0);
  const eyes = headShape(head, cfg);
  const equip = (parent, name) => mesh(parent, model(name), 0xffffff);
  equip(head, guard ? 'Helm' : 'Mask');
  equip(body, 'Harness');
  const scarf = group(body, guard ? 0 : .056, .412, -.231);
  equip(scarf, guard ? 'Mantle' : 'Ribbon');
  const arms = [], legs = [];
  for (const s of [-1, 1]) {
    const u = group(body, .213*s, .38, 0), l = group(u, 0, -.229, 0), palm = group(l, 0, -.203, 0);
    equip(u, guard ? 'SentinelArm' : 'RaiderArm');
    equip(l, 'Bracer');
    equip(palm, 'Glove').scale.x = s;
    const thigh = group(base, s*.098, 0, 0), knee = group(thigh, 0, -.36, 0), foot = group(knee, 0, -.349, 0);
    equip(thigh, 'Thigh');
    equip(knee, 'Greave');
    equip(foot, 'Boot');
    arms.push({ u, l, palm, s });
    legs.push({ thigh, knee, foot, s });
  }
  return { root, base, body, head, eyes, arms, legs, scarf, dye: new C(TEAM_COLORS[team]) };
}

// Bake rigid parts into one skinned mesh. Keep the Blender buffers immutable.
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
    let g = o.parent; while (g && !boneOf.has(g)) g = g.parent;
    const bi = boneOf.get(g), geo = o.geometry, pos = geo.attributes.position, col = geo.attributes.color;
    const m4 = o.matrixWorld; nm.getNormalMatrix(m4);
    const finish = geo.attributes.pbr, c = o.material.color, pbr = o.material.userData.pbr || [0.62, 0, 0];
    let eye = false; for (let a = o.parent; a; a = a.parent) if (eyeGroups.has(a)) eye = true;
    const off = P.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m4); n.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(nm).normalize();
      P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z);
      const color = finish && finish.getX(i) < 0 ? parts.dye : c;
      K.push(color.r * (col ? col.getX(i) : 1), color.g * (col ? col.getY(i) : 1), color.b * (col ? col.getZ(i) : 1));
      if (finish) Q.push(abs(finish.getX(i)), finish.getY(i), finish.getZ(i));
      else Q.push(pbr[0], pbr[1], eye && c.r > .9 && c.g > .9 ? 0.5 : pbr[2]);
      SI.push(bi, 0, 0, 0); SW.push(1, 0, 0, 0);
    }
    const idx = geo.index;
    const mirror = m4.determinant() < 0;
    for (let i = 0; i < (idx?.count ?? pos.count); i++) {
      const j = mirror ? i + 2 - 2 * (i % 3) : i;
      I.push(off + (idx ? idx.getX(j) : j));
    }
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
  totalEmissiveRadiance += diffuseColor.rgb * step(0.9, vPbr.z) * vPbr.z;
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

export function buildCharacter(look, team, role, high = true) {
  detail = high ? 1 : 0;
  const parts = buildBody({ ...look, helmet: role !== 0 }, team, role !== 0);
  detail = 0;
  const mat = characterMaterial(team);
  const rig = bake(parts, mat);
  rig.material = mat;
  rig.xray = new T.SkinnedMesh(rig.mesh.geometry, xrayMaterial(TEAM_COLORS[team]));
  rig.xray.bind(rig.mesh.skeleton, rig.mesh.bindMatrix);
  rig.xray.visible = false; rig.xray.renderOrder = 20; rig.xray.frustumCulled = false;
  rig.mesh.add(rig.xray);
  // Stable bound encloses jumps, the downed pose, extended arms and cloth.
  // Avoid a CPU skinning pass for bounding-sphere updates.
  rig.mesh.boundingSphere = new T.Sphere(new V(0, .95, 0), 1.7);
  rig.team = team; rig.role = role;
  Object.assign(rig, { air: 0, burst: 0, phase: 0, strong: 0, bend: 0, lean: 0, bank: 0, holding: 0, aim: 0, kick: 0, crawl: 0, stuck: 0, blind: 0, swing: 0, land: 0, turn: 0 });
  return rig;
}
export function disposeRig(rig) {
  rig.mesh.removeFromParent();
  rig.mesh.skeleton.dispose(); rig.mesh.geometry.dispose(); rig.material.dispose(); rig.xray.material.dispose();
}


// ---------------- animation (v1 gait + v2 actions) ----------------
const damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt)), wrap = (x) => atan2(sin(x), cos(x));
const ease = (x) => x * x * (3 - 2 * x);
/**
 * s: { speed, vy, air (0..1), sprint, dash, mantle, stagger, carry, aiming, aimPitch, aimYaw (relative to facing),
 *      act (1 tag, 2 shoot, 3 slam, 4 claw), actAge, stuck, blind, crawl, interact, kneel, landT, emote, menu, gun }
 */
export function pose(r, s, t, dt) {
  const { base, body, head, arms, legs, eyes } = r;
  const speed = s.crawl ? 0 : min(s.speed, 8), move = clamp(speed / 1.75), fast = clamp((speed - 1.7) / 2.4);
  r.air = damp(r.air, s.air || 0, 19, dt);
  r.burst = damp(r.burst, s.dash ? 1 : 0, 22, dt);
  const air = r.air, fall = clamp(.5 - (s.vy || 0) / 12), dash = r.burst;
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
  const A = r.strong * (1 - .74 * air) * (1 - .88 * dash), B = r.bend, breathe = sin(t * 2.4 + (s.seed || 0)), stride = mix(1.37, 2.15, fast) + .85 * clamp((speed - 4.5) / 3);
  r.phase = (r.phase + (s.crawl ? (s.crawlSpeed || 0) * 1.4 : speed * (1 - air) * (1 - dash)) * dt / stride) % 1;
  const phase = r.phase * TAU, turn = cos(phase - .29) * A;
  const win = s.emote === 'win' ? 1 : 0, lose = s.emote === 'lose' ? 1 : 0, transform = s.emote === 'transform' ? 1 : 0;
  const land = r.land, act = s.act || 0, k = clamp(s.actAge / (act === 4 ? .3 : act === 1 ? .42 : .3));
  const swing = act === 1 || act === 4 ? Math.sin(k * PI) : 0;
  const stuckWiggle = r.stuck * sin(t * 9.5), crawl = r.crawl;

  const limp = s.limp ? 1 : 0;
  let hip = .808 - .044 * A - limp * .05 * Math.max(0, Math.sin(phase)) * A - .04 * fast * A - .029 * cos(phase * 2 - 1.6) * A - .269 * B - .16 * land - .07 * air - .118 * dash + .003 * breathe + .042 * win * sin(t * 9) - .06 * r.stuck - .05 * lose;
  hip = mix(hip, .2, crawl);
  base.position.y = hip; base.position.x = .015 * sin(phase) * A;
  const turnBank = clamp((s.turnRate || 0) * speed * .02, -.16, .16);
  r.bank = damp(r.bank, turnBank, 12, dt);
  // Delayed cloth response over the back. The clasp stays attached while
  // acceleration, turning and the fall out of a jump lift the loose end.
  const flutter = sin(t * 4 + (s.seed || 0)) * .05 + sin(phase * 2) * .055 * A;
  const drag = .1 + .39 * r.lean + .38 * dash + air * (.05 + .4 * fall);
  r.scarf.rotation.x = damp(r.scarf.rotation.x, drag + flutter - .11 * land, 8, dt);
  r.scarf.rotation.z = damp(r.scarf.rotation.z, .65 * r.bank + .16 * turn + flutter, 6, dt);
  body.rotation.order = 'YXZ';
  const twist = (s.aimYaw || 0) * .5 * r.aim + stuckWiggle * .3 + swing * (act === 1 ? .55 : .4);
  body.rotation.set(
    mix(.016 + r.lean * .24 + B * .95 + (.19 - .31 * fall) * air + .21 * land + .16 * dash + .005 * breathe + .18 * lose - .22 * transform + .12 * r.blind - r.kick * .05, 1.38, crawl),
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
    dz = mix(dz, side * mix(.31, .145, fall), air);
    rise = mix(rise, side > 0 ? mix(.29, .053, fall) : mix(.096, .16, fall), air);
    dz = mix(dz, side * .343, dash);
    rise = mix(rise, side > 0 ? .215 : .02, dash);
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
    if (s.menu && s.gun && !i) { upper = -.26; elbow = -.45; roll = -.32; wrist = -.12; }
    // Aim: gun arm points along the aim pitch, off hand supports it.
    if (r.aim > .01) {
      const ap = -1.45 - (s.aimPitch || 0);
      if (i === 0) { upper = mix(upper, ap - r.kick * .35, r.aim); elbow = mix(elbow, -.18 + r.kick * .2, r.aim); roll = mix(roll, -.05, r.aim); yaw = mix(yaw, .12, r.aim); }
      else if (r.holding < .5) { upper = mix(upper, ap + .25, r.aim); elbow = mix(elbow, -1.05, r.aim); roll = mix(roll, .55, r.aim); yaw = mix(yaw, -.3, r.aim); }
    }
    // Carry: the egg rides in the left arm against the chest.
    if (i === 1 && r.holding > .01) {
      const h = r.holding;
      upper = mix(upper, -.62 + .05 * turn, h); elbow = mix(elbow, -.73, h);
      roll = mix(roll, .43, h); yaw = mix(yaw, .05, h); wrist = mix(wrist, -.32, h);
    }
    if (air > .1 && !(i === 1 && r.holding > .5) && !(i === 0 && r.aim > .5)) { roll += side * air * (.28 + .53 * fall); upper += air * side * .3 - air * .25; }
    // Pick-up / revive bend.
    if (B > .01) { if (i === 0) { upper = mix(upper, -.6, B); elbow = mix(elbow, -.5, B); } else if (r.holding < .5) { upper = mix(upper, -.5, B); elbow = mix(elbow, -.4, B); } }
    // Tag swipe / claw: right arm sweeps across.
    if (i === 0 && swing > 0) { upper = mix(upper, -1.55, swing); yaw = mix(yaw, mix(-1.1, 1.0, ease(k)), swing); elbow = mix(elbow, -.15, swing); roll = mix(roll, .1, swing); }
    // Ground slam: both arms overhead in the leap.
    if (s.slam) { upper = -2.7; elbow = -.3; roll = side * .3; }
    // Dash: arms swept back.
    if (dash && !(i && r.holding > .5)) {
      upper = mix(upper, .95, .88 * dash); elbow = mix(elbow, -.25, .8 * dash); roll += side * .2 * dash;
    }
    // Mantle: reach up, then push down.
    if (s.mantle != null) {
      const climb = ease(s.mantle);
      upper = -2.4 + 2.3 * climb; elbow = -.4 - .8 * sin(PI * climb); roll = side * .25;
    }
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
