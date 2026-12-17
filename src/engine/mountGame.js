import { makeBubbleArt } from './bubbleArt.js';
import { bubbleY, unpackShots, phases, phaseAt, PHASE, RELOAD } from './bubbles.js';
import {createArcade, stepArcade, validArcade, modes, maps, powers, events, kinds, colors as eggColors, objective} from './arcade.js';
import {arcadeView, concealed} from './arcadeView.js';
import {initial, shop, daily, reward, awards} from './rewards.js';
import { createRush, stepRush, SEATS, GOAL, LIMIT, EDGE, RESCUE, PADS, NAMES, TAG_RANGE } from './rush.js';
import { drawRadar } from './radar.js';
import * as THREE from 'three';
import { Peer } from 'peerjs';
import { RoundedBoxGeometry } from './roundedBox.js';
import { createRoom, ROOM_VERSION } from './createRoom.js';
import { chooseGuardTarget, shouldDodge } from './classicAI.js';
import { resetPush, stepPush, PUSH_RADIUS, WINDUP, COOLDOWN } from './push.js';

export function mountStealTheEggGame() {
  let disposed = false;
  let rafId = 0;
  const winCleanups = [];
  const onWin = (ev, fn, opts) => {
    window.addEventListener(ev, fn, opts);
    winCleanups.push(() => window.removeEventListener(ev, fn, opts));
  };

  const onError = (e) => {
    const boot = document.getElementById('boot');
    const loading = document.getElementById('loading');
    if (boot && boot.style.display !== 'none' && loading) {
      loading.textContent = e.message && e.message.includes('WebGL')
        ? 'Enable hardware acceleration in Chrome or Edge to play in 3D.'
        : `${e.message} @${e.lineno}`;
    }
  };
  onWin('error', onError);

// CPU triangle rasterizer for browsers with disabled GPU contexts. Same meshes, rigs, camera and controls.
function cpuRenderer(canvas){
 const ctx=canvas.getContext('2d',{alpha:true}),normal=new T.Matrix3(),mv=new T.Matrix4(),proj=new T.Matrix4();
 let w,h,buf,rgba,zbuf,dpr,work=new Float32Array(65536),cameraX,cameraY,cameraZ,day,L=new V(),R=new V(),fog,gamma=new Uint8Array(4097);
 for(let i=0;i<=4096;i++)gamma[i]=round(255*(i<13?i/4096*12.92:1.055*pow(i/4096,1/2.4)-.055));
 function setSize(a,b){
  w=canvas.width=round(a*dpr);h=canvas.height=round(b*dpr);
  buf=ctx.createImageData(w,h);rgba=new Uint32Array(buf.data.buffer);zbuf=new Float32Array(w*h)
 }
 const cache=new WeakMap(),frustum=new T.Frustum();
 let oldView='',bg,zbg;
 function texImage(map){
  let c=map.image;if(cache.has(c)&&!map.userData.dynamic)return cache.get(c);
  let pixels=new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer);
  cache.set(c,pixels);return pixels
 }
 // Horizontal planes use a perspective-correct scanline sampler.
 function plane(o,cam){
  const map=o.material.map,tex=texImage(map),tw=map.image.width,th=map.image.height;
  const m=o.matrixWorld.elements,a=cam.matrixWorld.elements,p=cam.projectionMatrix.elements;
  let sz=o.geometry.parameters,dx=(cameraX-m[12]),dz=(cameraZ-m[14]),dy=m[13]-cameraY;
  let A=m[0]/((m[0]*m[0]+m[2]*m[2])*sz.width),B=m[2]/((m[0]*m[0]+m[2]*m[2])*sz.width);
  let D=-m[4]/((m[4]*m[4]+m[6]*m[6])*sz.height),E=-m[6]/((m[4]*m[4]+m[6]*m[6])*sz.height);
  let r=(abs(m[0])+abs(m[2]))*sz.width*.5+(abs(m[4])+abs(m[6]))*sz.height*.5;
  let ground=sz.width>15,opacity=o.material.opacity;
  for(let y=0;y<h;y++){
   let yn=(1-(y+.5)*2/h+p[9])/p[5],z=dy/(a[5]*yn-a[9]);if(z<.05||z>80)continue;
   let forward=((m[12]-cameraX)*-a[8]+(m[14]-cameraZ)*-a[10])/max(.001,hypot(a[8],a[10])),flat=z*hypot(yn*a[4]-a[8],yn*a[6]-a[10]);
   if(abs(flat-forward)>r)continue;
   let off=(.5*2/w-1+p[8])/p[0],du=z*(a[0]*off+a[4]*yn-a[8])+dx,dv=z*(a[2]*off+a[6]*yn-a[10])+dz;
   let u=(.5+A*du+B*dv)*tw,v=(.5+D*du+E*dv)*th,pu=2*z*(a[0]*A+a[2]*B)*tw/(w*p[0]),pv=2*z*(a[0]*D+a[2]*E)*th/(w*p[0]);
   let edge=((-dx*a[0]-dz*a[2])/z*p[0]+1-p[8])*w/2,rx=.51*r*p[0]*w/z;
   let start=max(0,floor(edge-rx)),end=min(w,Math.ceil(edge+rx));
   u+=pu*start;v+=pv*start;let inv=1/z;
   for(let x=start,i=y*w+x;x<end;x++,i++,u+=pu,v+=pv){
    if(inv<zbuf[i]||u<0||u>=tw||v<0||v>=th)continue;
    let color=tex[(v|0)*tw+(u|0)];
    if(ground){
     if(!day&&!o.material.isMeshBasicMaterial)color=0xff000000|((color&255)*.385|0)|(((color>>>8&255)*.48|0)<<8)|((42+(color>>>16&255)*.84|0)<<16);
     rgba[i]=color;zbuf[i]=inv
    }else{
     let k=(color>>>24)*opacity/255;if(k<.01)continue;let old=rgba[i],b=1-k;
     if(old>>>24<255)rgba[i]=((255*k+(old>>>24)*(1-k))<<24)|(color&16777215);
     else rgba[i]=0xff000000|((color&255)*k+(old&255)*b)|(((color>>>8&255)*k+(old>>>8&255)*b)<<8)|(((color>>>16&255)*k+(old>>>16&255)*b)<<16)
    }
   }
  }
 }
 function triangles(o,cam){
  const g=o.geometry,mat=o.material,m=o.matrixWorld;
  if(g.type==='PlaneGeometry'&&mat.map){plane(o,cam);return}
  const P=g.attributes.position.array,K=g.attributes.color?.array,N=g.attributes.normal?.array,I=g.index?.array;
  if(!N||!mat.color)return;
  if(work.length<P.length*2)work=new Float32Array(P.length*2);
  let f=work,n=normal.getNormalMatrix(m).elements,b=mv.multiplyMatrices(proj,m).elements;
  let ca=mat.color.r,cb=mat.color.g,cc=mat.color.b,raw=mat.isMeshBasicMaterial,env=mat===cityMat,shine=mat.shininess>40;
  let X=L.x,Y=L.y,Z=L.z,S=R.x,U=R.y,W=R.z;
  let fc=fog?.color,dens=fog?fog.density**2:0;
  for(let i=0,j=0;i<P.length;i+=3,j+=6){
   let x=P[i],y=P[i+1],z=P[i+2],d=b[3]*x+b[7]*y+b[11]*z+b[15];
   if(d<.055){f[j+2]=-1;continue}
   let iz=1/d,sx=(b[0]*x+b[4]*y+b[8]*z+b[12])*iz,sy=(b[1]*x+b[5]*y+b[9]*z+b[13])*iz;
   f[j]=(sx+1)*w*.5;f[j+1]=(1-sy)*h*.5;f[j+2]=iz;
   let r=K?K[i]:ca,gc=K?K[i+1]:cb,bl=K?K[i+2]:cc;
   if(!raw){
    x=N[i];y=N[i+1];z=N[i+2];
    let nx=n[0]*x+n[3]*y+n[6]*z,ny=n[1]*x+n[4]*y+n[7]*z,nz=n[2]*x+n[5]*y+n[8]*z;
    let ln=1/(sqrt(nx*nx+ny*ny+nz*nz)||1);nx*=ln;ny*=ln;nz*=ln;
    let sun=max(0,nx*X+ny*Y+nz*Z),rim=max(0,nx*S+ny*U+nz*W),hl=max(0,-nx*.23+ny*.33+nz*.914);
    let sp=env||hl<.67?0:(shine?pow(hl,40)*1.44:pow(hl,18)*.021);
    if(day){
     r=r*(.48+.15*ny+.76*sun+.84*rim)+sp;gc=gc*(.37+.16*ny+.635*sun+.49*rim)+sp;bl=bl*(.34+.19*ny+.58*sun+.29*rim)+sp;
    }else{
     r=r*(.205+.059*ny+.45*sun+.14*rim)+sp;gc=gc*(.185+.065*ny+.29*sun+.68*rim)+sp;bl=bl*(.39+.11*ny+.32*sun+rim)+sp;
    }
    if(shine){r+=.29;gc+=.05}
   }
   if(dens){let fogged=1/(1+dens*d*d);r=fc.r+(r-fc.r)*fogged;gc=fc.g+(gc-fc.g)*fogged;bl=fc.b+(bl-fc.b)*fogged}
   f[j+3]=gamma[min(4096,max(0,r*4096|0))];f[j+4]=gamma[min(4096,max(0,gc*4096|0))];f[j+5]=gamma[min(4096,max(0,bl*4096|0))]
  }
  let count=I?I.length:P.length/3;
  for(let i=0;i<count;i+=3){
   let a=(I?I[i]:i)*6,b=(I?I[i+1]:i+1)*6,c=(I?I[i+2]:i+2)*6,az=f[a+2],bz=f[b+2],cz=f[c+2];
   if(az<0||bz<0||cz<0)continue;
   let ax=f[a],ay=f[a+1],bx=f[b],by=f[b+1],cx=f[c],cy=f[c+1];
   let dx=bx-ax,dy=by-ay,ex=cx-ax,ey=cy-ay,area=dx*ey-dy*ex;
   if((area>=0&&mat.side===0)||abs(area)<.014)continue;
   let x0=max(0,Math.ceil(min(ax,bx,cx)-.5)),x1=min(w-1,floor(max(ax,bx,cx)-.5)),y0=max(0,Math.ceil(min(ay,by,cy)-.5)),y1=min(h-1,floor(max(ay,by,cy)-.5));
   if(x0>x1||y0>y1)continue;
   let iA=1/area,ux=ey*iA,uy=-ex*iA,vx=-dy*iA,vy=dx*iA;
   let red=f[a+3],green=f[a+4],blue=f[a+5],r1=f[b+3]-red,r2=f[c+3]-red,g1=f[b+4]-green,g2=f[c+4]-green,b1=f[b+5]-blue,b2=f[c+5]-blue;
   for(let y=y0;y<=y1;y++){
    let u=(x0+.5-ax)*ux+(y+.5-ay)*uy,v=(x0+.5-ax)*vx+(y+.5-ay)*vy;
    for(let x=x0,j=y*w+x;x<=x1;x++,j++,u+=ux,v+=vx){
     if(u<-.000001||v<-.000001||u+v>1.000001)continue;
     let z=az+u*(bz-az)+v*(cz-az);if(z<=zbuf[j])continue;zbuf[j]=z;
     rgba[j]=0xff000000|(red+r1*u+r2*v)|((green+g1*u+g2*v)<<8)|((blue+b1*u+b2*v)<<16)
    }
   }
  }
 }
 function draw(scene,cam){
  scene.updateMatrixWorld();cam.updateMatrixWorld();proj.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
  cameraX=cam.position.x;cameraY=cam.position.y;cameraZ=cam.position.z;
  L.copy(light.position).sub(light.target.position).normalize();R.copy(edge.position).normalize();fog=scene.fog;day=!galaxy.visible;
  frustum.setFromProjectionMatrix(proj);
  let signature=world.visible?[w,h,day,arcade?.map,...proj.elements.map(a=>round(a*1000))].join(','):'';
  let hit=signature&&signature===oldView;
  if(hit){rgba.set(bg);zbuf.set(zbg)}
  else zbuf.fill(0);
  if(world.visible&&!hit){
   const e=cam.matrixWorld.elements,m=cam.projectionMatrix.elements;
   for(let y=0;y<h;y++){
    let f=clamp(((1-2*y/h+m[9])/m[5]*e[5]-e[9])/.45);
    let rgb=day?0xff000000|(255-155*f)|((224-22*f)<<8)|((171+82*f)<<16):0xff000000|(154-125*f)|((72-50*f)<<8)|((159-62*f)<<16);
    rgba.fill(rgb,y*w,(y+1)*w)
   }
   if(!day)for(let i=0;i<122;i++)rgba[(i*15773)%floor(w*h*.45)]=0xffddddff
  }else if(!hit)rgba.fill(0);
  let layers=[],meshes=[];
  if(world.visible&&!hit){
   let showCourt=court.visible;court.visible=false;
   world.traverseVisible(o=>{
    if(o.isMesh&&o!==sky&&o.material.visible&&frustum.intersectsObject(o))triangles(o,cam)
   });
   court.visible=showCourt;
   if(!bg||bg.length!==rgba.length){bg=new Uint32Array(rgba.length);zbg=new Float32Array(zbuf.length)}
   bg.set(rgba);zbg.set(zbuf);oldView=signature
  }
  let visit=o=>{
   if(!o.isMesh||o===sky||!o.material.visible||!frustum.intersectsObject(o))return;
   if(o.geometry.type==='PlaneGeometry'&&o.material.map)layers.push(o);else meshes.push(o)
  };
  scene.children.forEach(o=>{if(o!==world)o.traverseVisible(visit)});
  if(world.visible&&court.visible)court.traverseVisible(visit);
  layers.sort((a,b)=>a.position.y-b.position.y);
  for(let m of layers)triangles(m,cam);
  for(let m of meshes)triangles(m,cam);
  ctx.putImageData(buf,0,0);
 }
 return {software:true,domElement:canvas,capabilities:{getMaxAnisotropy:()=>1},shadowMap:{},setPixelRatio(v){dpr=v},setSize,render:draw}
}

const T=THREE, V=T.Vector3, C=T.Color, PI=Math.PI,TAU=PI*2, {sin,cos,abs,sqrt,hypot,min,max,atan2,floor,round,pow}=Math;
const $=s=>document.getElementById(s),clamp=(a,l=0,h=1)=>max(l,min(h,a)),mix=(a,b,k)=>a+(b-a)*k, damp=(a,b,k,dt)=>mix(a,b,1-Math.exp(-k*dt)),wrap=x=>atan2(sin(x),cos(x)),dist=(a,b)=>hypot(a.x-b.x,a.z-b.z);
let seed=216712,rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296),range=(a,b)=>mix(a,b,rand()),pick=a=>a[floor(rand()*a.length)];
const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,1,.033,115);
const renderer=($('game').getContext('webgl2',{antialias:true,alpha:true,powerPreference:'high-performance'})||$('game').getContext('webgl',{antialias:true,alpha:true}))?new T.WebGLRenderer({canvas:$('game'),antialias:true,alpha:true,powerPreference:'high-performance'}):cpuRenderer($('game'));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;if(!renderer.software){renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;if(T.SRGBColorSpace)renderer.outputColorSpace=T.SRGBColorSpace}
const light=new T.DirectionalLight(0xffebcd,2.05),ambient=new T.HemisphereLight(0xfffafb,0xffc7af,1.64),edge=new T.DirectionalLight(0xffd593,2.05);
light.position.set(-4.5,7,4);edge.position.set(3,4,-6);scene.add(light,light.target,ambient,edge);
light.castShadow=true;Object.assign(light.shadow.camera,{left:-6.8,right:6.8,top:6.8,bottom:-6.8,near:.1,far:32});light.shadow.mapSize.set(2048,2048);light.shadow.bias=-.0004;light.shadow.normalBias=.02;light.shadow.normalBias=.012;light.shadow.bias=-.00032;
const matcache=new Map(),geoCache={};
function phong(color,properties={}){return new T.MeshPhongMaterial({color,shininess:19,specular:0x171518,...properties})}
function material(c){
 if(c.isMaterial)return c;
 if(!matcache.has(c))matcache.set(c,phong(c));
 return matcache.get(c)
}
const basic=c=>new T.MeshBasicMaterial({color:c});
function put(parent,o,x=0,y=0,z=0){parent.add(o);o.position.set(x,y,z);return o}
function group(p,...xyz){return put(p,new T.Group(),...xyz)}
function mesh(p,g,m,x=0,y=0,z=0){const a=put(p,new T.Mesh(g,material(m)),x,y,z);return a}
const lin=(a,b,t)=>new C(a).lerp(new C(b),t),tint=(a,d)=>new C(a).multiplyScalar(d).getHex();
let detail=1;
function ball(p,c,x,y,z,w,h=w,d=w,n=detail?24:10){
 if(renderer.software)n=min(n,detail?19:8);let g=geoCache['s'+n]??=new T.SphereGeometry(1,n,max(5,round(n*.67)));
 let a=mesh(p,g,c,x,y,z);a.scale.set(w,h,d);return a
}
function box(p,c,x,y,z,w,h,d,r=0){
 let g=r?new RoundedBoxGeometry(w,h,d,detail?(renderer.software?2:3):1,r):geoCache.box??=new T.BoxGeometry();
 let a=mesh(p,g,c,x,y,z);if(!r)a.scale.set(w,h,d);return a
}
function cyl(p,c,x,y,z,a,b,h,n=detail?32:10){
 return mesh(p,new T.CylinderGeometry(a,b,h,n),c,x,y,z)
}
function hoop(p,c,x,y,z,r,w,n=40){return mesh(p,new T.TorusGeometry(r,w,8,n),c,x,y,z)}
function road(p,c,start,end,r,r2=r,n=8){
 let v=new V(...start),u=new V(...end),d=u.clone().sub(v),m=v.lerp(u,.5);
 let obj=cyl(p,c,m.x,m.y,m.z,r2,r,d.length(),n);obj.quaternion.setFromUnitVectors(new V(0,1,0),d.normalize());return obj
}
function geom(positions,idx,colors,normals) {
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(idx);
 if(colors)g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 if(normals)g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));else g.computeVertexNormals();
 return g
}
function strips(n,m,flip=false){
 let id=[];for(let j=0;j<m-1;j++)for(let i=0;i<n;i++){let a=j*n+i,b=j*n+(i+1)%n;id.push(...(flip?[a,a+n,b,b,a+n,b+n]:[a,b,a+n,b,b+n,a+n]))}return id
}
// Sculpted cross sections ordered bottom to top, optionally softened toward a rounded square.
function form(p,c,rings,exp=1,n=detail?40:16){
 let pos=[],sg=a=>Math.sign(a)*pow(abs(a),exp);
 for(let [y,w,d=w,z=0,x=0] of rings)for(let i=0;i<n;i++){let a=TAU*i/n;pos.push(x+w*sg(sin(a)),y,z+d*sg(cos(a)))}
 return mesh(p,geom(pos,strips(n,rings.length)),c)
}
function sweep(p,c,points,r,ratio=1,n=detail?10:6,k=detail?22:9){
 if(renderer.software){k=min(k,detail?18:8);n=min(n,detail?9:6)}
 let path=new T.CatmullRomCurve3(points.map(a=>new V(...a))), pos=[],f=path.computeFrenetFrames(k,false),rs=Array.isArray(r)?r:[r,r];
 for(let j=0;j<=k;j++){
  let v=path.getPointAt(j/k),i=j/k*(rs.length-1),a=floor(i),rad=mix(rs[a],rs[min(a+1,rs.length-1)],i-a);
  for(let l=0;l<n;l++){let ang=l*TAU/n;pos.push(...v.clone().addScaledVector(f.normals[j],rad*cos(ang)).addScaledVector(f.binormals[j],rad*sin(ang)*ratio).toArray())}
 }
 return mesh(p,geom(pos,strips(n,k+1)),c)
}
const skinMat=phong(0xffffff,{vertexColors:true,specular:0x161110,shininess:23});
const cityMat=phong(0xffffff,{vertexColors:true,specular:0x040402});
function combine(parent,mat=skinMat,shadow=true,recursive=false){
 let pos=[],nor=[],col=[],idx=[],v=new V(),n=new V(),normal=new T.Matrix3(),m4=new T.Matrix4();
 parent.updateWorldMatrix(true,true);const inv=parent.matrixWorld.clone().invert(),done=[];
 function add(o){
  if(!o.isMesh||o.material.isMeshBasicMaterial||o.material.map||o.material.transparent||o.userData.keep)return;
  let {position:P,normal:N,color:K}=o.geometry.attributes,ix=o.geometry.index,cc=o.material.color,offset=pos.length/3;
  m4.multiplyMatrices(inv,o.matrixWorld);normal.getNormalMatrix(m4);
  for(let i=0;i<P.count;i++){
   v.fromBufferAttribute(P,i).applyMatrix4(m4);n.fromBufferAttribute(N,i).applyNormalMatrix(normal);
   pos.push(v.x,v.y,v.z);nor.push(n.x,n.y,n.z);col.push(cc.r*(K?K.getX(i):1),cc.g*(K?K.getY(i):1),cc.b*(K?K.getZ(i):1));
  }
  for(let i=0;i<(ix?ix.count:P.count);i++)idx.push(offset+(ix?ix.getX(i):i));done.push(o)
 }
 if(recursive)parent.traverse(add);else parent.children.forEach(add);
 for(let o of done)o.removeFromParent();
 if(!pos.length)return;let b=mesh(parent,geom(pos,idx,col,nor),mat);b.castShadow=shadow;b.receiveShadow=true;b.userData.keep=true;b.userData.batched=true;return b;
}
function canvas(w,h=w){let c=document.createElement('canvas');c.width=w;c.height=h;return c}
function texture(c){let tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=min(renderer.capabilities.getMaxAnisotropy(),8);return tex}
function floorPlane(p,mat,x,y,z,w,d=w){let b=mesh(p,new T.PlaneGeometry(w,d),mat,x,y,z);b.rotation.x=-PI/2;return b}
function radial(stops){
 let c=canvas(128),ctx=c.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64);for(let [r,s] of stops)g.addColorStop(r,s);ctx.fillStyle=g;ctx.fillRect(0,0,128,128);return texture(c)
}
const shadeMap=radial([[0,'#190c2ffa'],[.4,'#1e0d28a9'],[.75,'#33193845'],[1,'#31123300']]),glowMap=radial([[0,'#fff'],[.2,'#ffffffa0'],[.52,'#ffffff32'],[1,'#ffffff00']]);
function shade(p,x,z,w,d,a=.5,y=.009){return floorPlane(p,new T.MeshBasicMaterial({map:shadeMap,transparent:true,opacity:a,depthWrite:false}),x,y,z,w,d)}
function halo(p,x,y,z,w,c=0xffb829,opacity=.5){
 let a=put(p,new T.Sprite(new T.SpriteMaterial({map:glowMap,color:c,depthWrite:false,transparent:true,blending:T.AdditiveBlending,opacity})),x,y,z);a.scale.setScalar(w);return a
}
function egg(p,x,y,z,s=1){
 let a=group(p,x,y,z),m=phong(0xffae12,{emissive:0x763000,shininess:51,specular:0xffebb4});
 let rings=[],res=detail?32:16;for(let i=0;i<=res;i++){let b=i*PI/res;rings.push([-.165*cos(b),.125*sin(b)*(1+.19*cos(b))])}
 let o=form(a,m,rings,1,res);o.castShadow=true;o.userData.keep=true;
 let band=basic(0xffeb7d);
 for(let j of [-1,1])hoop(a,band,0,.009*j-.015,0,.127,.0025,detail?40:16).rotation.x=PI/2;
 for(let i=0;i<10;i++){let t=i*TAU/10,b=box(a,band,.127*sin(t),-.015,.127*cos(t),.023,.023,.003);b.rotation.order='YXZ';b.rotation.y=t;b.rotation.z=PI/4}
 ball(a,basic(0xfffadb),-.052,.076,.084,.012,.028,.011,16).rotation.z=-.44;
 a.scale.setScalar(s);return a
}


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
function character(cfg,high=false){
 detail=high?1:0;
 let root=group(scene),base=group(root,0,.82),body=group(base),head=group(body,0,.742,0);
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
 let token=egg(arms[0].palm,0,-.061,.173,1.03);halo(token,0,0,0,.68,0xffac29,.24);
 let shadow=shade(scene,0,0,1.08,.67,.56),feet=legs.map(()=>shade(scene,0,0,.31,.47,.76,.011));
 detail=0;
 return {root,base,body,head,eyes,arms,legs,token,scarf,shadow,feet,phase:0,strong:0,blink:0,lean:0,bend:0}
}
function showCharacter(r,on){
 if(on&&!r.shadowed){r.shadowed=true;r.root.traverse(o=>{if(o.isMesh)o.castShadow=true})}
 r.root.visible=on;r.shadow.visible=on;for(let a of r.feet)a.visible=on
}
function disposeRig(r){
 for(let a of [r.root,r.shadow,...r.feet]){
  a.traverse(o=>{if(o.geometry&&(o.userData.batched||o.userData.keep||o.geometry.type==='PlaneGeometry'))o.geometry.dispose();if(o.material&&!matcache.has(o.material.color?.getHex())&&o.material!==skinMat)o.material.dispose()});a.removeFromParent()
 }
}


function pose(r,p,t,dt,menu=false){
 const {root,base,body,head,arms,legs,token,eyes,shadow,feet}=r;
 let speed=hypot(p.vx,p.vz),move=clamp(speed/1.75),fast=clamp((speed-1.7)/2.4),air=clamp(p.y*5),carry=menu||p.egg>=0;
 let grab=clamp(max(p.grab/5,p.hold/8)),wave=p.ping>60?1:0,tag=clamp((p.wind>0?(7-p.wind)/6:p.reach/10)),win=p.won?1:0;
 r.strong=damp(r.strong,move,18,dt);r.bend=damp(r.bend,grab,30,dt);r.lean=damp(r.lean,fast*move,9,dt);
 r.holding=menu?1:damp(r.holding||0,carry?1:0,19,dt);let A=r.strong,B=r.bend,breathe=sin(t*2.4+p.index),stride=mix(1.37,2.15,fast);
 r.phase=(r.phase+speed*dt/stride)%1;
 let phase=r.phase*TAU,turn=cos(phase-.29)*A;
 root.position.set(p.x,p.y+(blitz?bubbleY(p.trapped):0),p.z);root.rotation.y=p.angle;
 if(win){
  // Face the viewer so the hands remain visible from the chase camera.
  const face=atan2(camera.position.x-p.x,camera.position.z-p.z);
  root.rotation.y+=wrap(face-p.angle)*clamp(age*4);
 }
 let land=clamp(p.land/8);
 const hip=.808-.044*A-.04*fast*A-.029*cos(phase*2-1.6)*A-.269*B-.091*land-.07*air-.02*Number(menu)+.003*breathe+.042*win*sin(t*9);
 base.position.y=hip;base.position.x=.015*sin(phase)*A+(menu?.012:0);
 let turnBank=clamp(wrap(atan2(p.vx,p.vz)-p.angle)*speed*.09,-.16,.16)*(speed>.4?1:0);r.bank=damp(r.bank||0,turnBank,12,dt);body.rotation.order='YXZ';body.rotation.set(.016+r.lean*.24+B*.95+.11*air+.29*tag+.005*breathe,-.21*turn-.13*B+.34*tag+(menu?-.10:0),-.036*breathe*(1-A)*.28+.026*turn+(menu?.04:0)-r.bank);
 head.rotation.set(-r.lean*.148-.24*B+.021*breathe+(menu?.018:0),.147*turn+(menu?.19+.04*sin(t*1.1):0),.024*turn+(menu?-.07+.014*breathe:0));
 const blink=(t+p.index*.82)%3.81;for(let e of eyes)e.scale.y=1-.95*max(0,1-abs(blink-1.92)/.105);
 if(menu||!arcade){token.children[0].material.color.setHex(0xffae12);token.children[0].material.emissive.setHex(0x763000)}
 token.visible=carry;token.scale.setScalar(menu?1.25:.98);
 token.position.z=menu?.216:.18;
 r.scarf.visible=!!p.crow;

 for(let i=0;i<2;i++){
  let {thigh,knee,foot,s}=legs[i],{u,l,palm}=arms[i];
  let cycle=(r.phase+i*.5)%1,contact=mix(.41,.265,fast),swing=clamp((cycle-contact)/(1-contact)),lift=sin(swing*PI);
  let forward=cycle<contact?1-2*cycle/contact:-cos(swing*PI);
  let dz=forward*A*stride*contact*.5+(1-A)*(s*(menu?.1:.035))-.033*B;
  let rise=A*(.107+.163*fast)*lift*(1+.36*cos(PI*swing));
  dz=mix(dz,s*.225,air);rise=mix(rise,s>0?.213:.115,air);
  let down=max(.14,hip-.11-rise),ext=clamp(hypot(dz,down),.14,.709);
  let kneeAngle=PI-Math.acos(clamp((.36**2+.349**2-ext**2)/(2*.36*.349),-1,1));
  let top=-atan2(dz,down)-atan2(.349*sin(kneeAngle),.36+.349*cos(kneeAngle));
  let spread=s*(.089+.049*(menu?1:0)+.135*B+.038*air)*(1-.58*A);
  thigh.rotation.order='ZXY';thigh.rotation.set(top,0,spread);knee.rotation.x=kneeAngle;
  foot.rotation.order='XZY';foot.rotation.set(-top-kneeAngle+.65*lift*A*(1-swing)+air*.35,s*(.16-.12*A),-spread);
  let sw=(i?1:-1)*turn;
  let upper=.22-sw*(.48+.41*fast)+.018*breathe,elbow=-.39-.57*A-.27*fast*A,roll=s*(.165+.055*A+.018*breathe),yaw=0,wrist=.07;
  if(menu&&i){upper=.39;elbow=-.96;roll=.25;wrist=.08}
  if(!i&&r.holding>.001){let k=r.holding;upper=mix(upper,.09+.056*turn,k);elbow=mix(elbow,-1.81-.09*breathe,k);roll=mix(roll,menu?-.58:-.42,k);yaw=mix(yaw,menu?-.18:.12,k);wrist=.02}
  if(!carry||i){roll+=s*air*.61;upper+=air*s*.57}
  if(i===0){upper=mix(upper,.37,B);elbow=mix(elbow,-.52,B);roll=mix(roll,-.04,B);yaw=mix(yaw,.18,B)}
  else{upper+=B*.71;roll+=B*.41}
  if(i&&tag){upper=mix(upper,-1.79,tag);elbow=mix(elbow,-.09,tag);roll=mix(roll,.02,tag)}
  if(p.recover>0&&!tag){upper+=.51*clamp(p.recover/27);roll+=s*.24*clamp(p.recover/27)}
  let elbowSide=0,wristSide=0,twist=0;
  if((!carry||i)&&p.pushCD>COOLDOWN-WINDUP-12&&!win){
   const burst=p.charge?0:clamp((p.pushCD-COOLDOWN+WINDUP+12)/12);
   upper=.22-.7*burst;yaw=0;roll=s*(.55+burst);elbow=-1.8+1.58*burst;
  }
  if(i&&blitz&&!menu&&!wave&&!tag&&p.pushCD<=COOLDOWN-WINDUP-12){
   upper=-.48;roll=1.13;elbow=-.91;yaw=.27;wrist=.04;
  }
  if(blitz&&p.trapped&&(!carry||i)){
   upper=-.55;roll=s*(1.14+.21*sin(t*9));elbow=-.44;
  }
  if(i&&wave&&!tag){
   // Raise the elbow out to the side and wave the forearm away from the hair.
   upper=0;yaw=0;roll=1.78;elbow=0;elbowSide=.98+.25*sin(t*17);
   wrist=0;wristSide=.12*sin(t*17-.4);
  }
  if(win){
   // Bend both forearms inward in front of the chest, palms facing each other.
   const clap=.5+.5*cos(t*17);
   upper=-1.47;yaw=s*.08;roll=0;elbow=0;
   elbowSide=-s*(.25+.84*clap);wristSide=-elbowSide;
   wrist=-.96;twist=s*PI/2;
  }
  u.rotation.set(upper,yaw,roll,'YZX');
  l.rotation.set(elbow,0,elbowSide,'ZXY');
  palm.rotation.set(wrist,twist,wristSide,'ZXY');
  feet[i].position.set(p.x+cos(p.angle)*s*.163+sin(p.angle)*(dz+.04),.011,p.z-sin(p.angle)*s*.163+cos(p.angle)*(dz+.04));
  feet[i].rotation.z=p.angle;feet[i].material.opacity=.74*(1-air*.87)*clamp(1-rise*4)
 }
 if(carry){token.quaternion.copy(arms[0].palm.getWorldQuaternion(new T.Quaternion())).invert();token.rotateY(p.angle);token.rotateZ(-.105)}
 shadow.position.x=p.x;shadow.position.z=p.z;shadow.material.opacity=.54-air*.27;
}


const world=group(scene),props=group(world),court=group(world),trees=group(world);
const sky=new T.Mesh(new T.SphereGeometry(86,40,32),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{night:{value:0}},vertexShader:`
 varying vec3 dir;
 void main(){ dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
`,fragmentShader:`
 uniform float night;varying vec3 dir;
 void main(){
 vec3 v=normalize(dir);float y=max(0.,v.y);
 vec3 c=mix(vec3(1.,.805,.52),vec3(.102,.60,.99),smoothstep(.015,.47,y));
 vec3 g=mix(vec3(.51,.15,.39),vec3(.039,.017,.22),smoothstep(0.,.38,y));
 g=mix(g,vec3(.005,.007,.06),smoothstep(.31,.72,y));
 c=mix(c,g,night);
 float lit=max(0.,dot(v,normalize(vec3(-.27,.23,-1.))));
 c+=mix(vec3(1.,.65,.17),vec3(.14,.08,.32),night)*pow(lit,19.);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`}));
world.add(sky);sky.renderOrder=-50;
const moon=group(world),clouds=group(world),stars=group(world);
function buildSky(){
 let pts=[];for(let i=0;i<1900;i++){let a=rand()*TAU,b=rand()*1.53;pts.push(55*cos(a)*cos(b),55*sin(b),55*sin(a)*cos(b))}
 let g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pts,3));stars.add(new T.Points(g,new T.PointsMaterial({color:0xfff9ec,size:.119,fog:false})));
 for(let [x,y,z,sz] of [[9,13,-37,5],[-29,18,22,6],[31,17,21,4]]){
  let sat=group(moon,x,y,z);sat.rotation.z=.34;sat.rotation.x=.15;
  let planet=ball(sat,phong(0xf092bb,{emissive:0x8b386b,fog:false}),0,0,0,sz,sz,sz,44);
  for(let i of [1.42,1.55,1.64,1.87]){
   let ring=mesh(sat,new T.RingGeometry(sz*i,sz*(i+(i===1.64?.18:.05)),90),new T.MeshBasicMaterial({color:i>1.6?0xffca99:0xbfa2fe,side:T.DoubleSide,fog:false}));ring.rotation.x=PI*.5
  }
 }
 for(let i=0;i<25;i++){
  let ang=rand()*TAU,r=range(26,36),x=r*cos(ang),z=r*sin(ang),y=range(6.3,14);
  for(let j=0;j<6;j++)ball(clouds,0xfff5ec,x+range(-3,3),y+range(0,1),z,range(1,3),range(.5,1.65),1.3,10)
 }
 combine(clouds,new T.MeshBasicMaterial({vertexColors:true}),false)
}
function courtyard(){
 detail=0;buildSky();
 const white=0xffecd1,wood=0x874d38,metal=0x26465a,base=0xc0744d,glass=0x38617b;
 const grounds=group(props);
 function planter(p,x,y,z,s=1){
  cyl(p,0xba512f,x,y+.16*s,z,.21*s,.125*s,.32*s);cyl(p,0xe8854a,x,y+.305*s,z,.227*s,.223*s,.079*s);
  for(let j=0;j<6;j++){
   let a=j*2.4,l=range(.23,.4)*s;
   ball(p,pick([0x387646,0x699f38,0xa0bd3b]),x+sin(a)*.167*s,y+.42*s,z+cos(a)*.167*s,.098*s,l,.08*s,7).rotation.set(.85*cos(a),0,-.85*sin(a))
  }
  for(let j=0;j<4;j++)ball(p,pick([0xff5687,0xffbb0b,0xffeee1]),x+range(-.17,.17)*s,y+range(.58,.83)*s,z+range(-.15,.15)*s,.067*s,.062*s,.071*s,6)
 }
 function bike(p,x,z){
  let bike=group(p,x,0,z);bike.rotation.y=-.19;bike.rotation.x=.09;
  for(let i of [-1,1]){
   hoop(bike,0x282334,i*.555,.36,0,.34,.032,30);
   hoop(bike,0xa2b1a9,i*.555,.36,0,.307,.011,30);
   for(let k=0;k<8;k++)road(bike,0xc8c4b4,[i*.555+.31*cos(k*PI/8),.36+.31*sin(k*PI/8),0],[i*.555-.31*cos(k*PI/8),.36-.31*sin(k*PI/8),0],.005,.005,4)
  }
  let path=[[-.555,.36],[-.24,.79],[-.078,.345],[-.555,.36],[-.078,.345],[.389,.767],[-.24,.79],[-.26,.89]];
  for(let j=0;j<path.length-1;j++)road(bike,0xf94c29,[...path[j],.044],[...path[j+1],.044],.025);
  road(bike,0xf94c29,[.554,.36,.045],[.328,1.002,.045],.029);
  road(bike,metal,[.328,1.01,-.21],[.328,1.01,.25],.022);box(bike,metal,-.265,.902,.042,.27,.064,.15,.026);
  hoop(bike,metal,-.077,.348,.071,.092,.016);
 }
 function building(p,x,z,w,floors,col){
  let b=group(p,x,0,z),win=pick([0x284764,0x2e5170,0x457284]);
  box(b,col,0,floors*1.45,-2.5,w,2.9*floors,5);
  let off=tint(col,.76);
  box(b,off,0,1.37,.017,w-.23,2.72,.065);
  for(let j=0;j<floors;j++){
   let y=j*2.9,k=round(w/3.2),gap=w/k;
   box(b,white,0,y+2.812,.05,w+.12,.16,.42);
   box(b,off,0,y+2.61,.025,w,.25,.08);
   for(let i=0;i<k;i++){
    let x=(i-(k-1)*.5)*gap;
    let deck=rand()>.23&&j>0;
    let h=deck||!j?2.15:1.5,u=y+2.44-h*.5;
    box(b,white,x,u,.063,1.85,h+.18,.12);
    box(b,metal,x,u,.139,1.696,h,.05);
    for(let s of [-1,1]){
     box(b,win,x+s*.41,u,.179,.77,h-.07,.046);
     box(b,glass,x+s*.41,u+.23*h,.204,.68,.39*h,.01);
     if(rand()<.5)box(b,pick([0xf4c793,0x9fbbb9,0xcf7350]),x+s*.627,u,.214,.25,h-.08,.023);
     if(!deck&&j>0)box(b,0x217d83,x+s*1.128,u,.1,.39,h+.07,.16)
    }
    if(deck){
     box(b,off,x,y+.224,.112,2.8,.277,.16);
     box(b,white,x,y+.37,.546,2.72,.16,1.26);
     box(b,base,x,y+.33,1.17,2.71,.075,.03);
     for(let v of [-1,1]){box(b,metal,x+v*1.31,y+.878,.682,.043,.922,.04);box(b,metal,x+v*1.31,y+1.32,.63,.05,.061,1.16)}
     box(b,metal,x,y+1.32,1.18,2.665,.067,.061);
     box(b,metal,x,y+.61,1.18,2.6,.043,.046);
     for(let k=-6;k<=6;k++)box(b,metal,x+k*.214,y+.873,1.18,.028,.91,.029);
     if(rand()<.74)planter(b,x+pick([1,-1])*.92,y+.455,.83,.85);
     if(rand()<.39)box(b,pick([0xe7953a,0x0b928f,0xe45641,0xfcafa2]),x,y+1.02,1.224,.723,.71,.052);
    }else if(rand()<.72){
     let c=pick([0xe85835,0x178982,0xe8ad47]);
     for(let l=-3;l<4;l++)box(b,l%2?c:white,x+l*.342,y+2.563,.486,.343,.075,.91).rotation.x=.32
    }
   }
  }
  let y=floors*2.9;box(b,white,0,y+.193,.015,w+.14,.45,.24);box(b,col,0,y+.381,.013,w+.25,.146,.346);
  cyl(b,0x46435a,w*.271,y+.621,-1.3,.793,.76,1.24,14);
  cyl(b,0x34354a,w*.271,y+1.25,-1.3,.47,.814,.16,14);
  box(b,metal,-w*.335,y+.874,-.3,.035,2.4,.035);
  for(let i=0;i<3;i++)box(b,metal,-w*.335,y+2-.18*i,-.3,.71,.023,.024)
 }
 function tree(p,x,z,sz){
  let a=group(p,x,0,z);a.scale.setScalar(sz);
  cyl(a,0x744329,0,1.42,0,.169,.28,2.85,9);
  for(let i=0;i<9;i++){
   let f=i*2.39,b=i===8?.26:range(.75,1.65),h=i===8?5.5:range(3.1,4.81),dx=cos(f)*b,dz=sin(f)*b;
   road(a,0x754229,[0,range(1.4,2.65),0],[dx,h,dz],.131,.059);
   let cc=pick([0x5c8d22,0x7f9e2c,0x508033,0x427235,0x849e2b]);
   ball(a,cc,dx,h,dz,1.25,1.11,1.214,9);
   for(let j=0;j<(renderer.software?14:34);j++){
    let r=rand()*TAU,k=range(-1,1),m=sqrt(1-k*k),w=range(.12,.49);
    ball(a,tint(cc,range(.69,1.43)+k*.36),dx+1.15*cos(r)*m,h+k,dz+1.19*sin(r)*m,w,w*.826,w,6)
   }
  }
  combine(a,cityMat,false,true)
 }
 const dusk=[0xffb174,0xffda9b,0xec8460,0x82bbb8,0xf2aa78,0xf49370];
 for(let side=0;side<4;side++){
  let wall=group(props);wall.rotation.y=side*PI/2;
  let t=group(trees);t.rotation.y=side*PI/2;
  for(let i of [-1,1])building(wall,i*9,-range(12,16),10,pick([2,3,3,4]),pick(dusk));
  building(wall,0,-range(21,24),8,pick([2,3]),pick(dusk));
  for(let j=-3;j<=3;j++){
   let h=range(8,19);box(wall,pick([0xdfac99,0xc3bcca,0xe5b59a]),j*6,h*.5,-range(28,34),5.89,h,5)
  }
  for(let s of [-1,1]){
   box(wall,0xe6a167,s*5.75,.63,-9,8.49,1.26,.33);box(wall,white,s*5.75,1.29,-9,8.5,.138,.43);
   box(wall,0xab5d46,s*5.75,.17,-8.82,8.48,.34,.076);
   for(let j of [1.59,5.63,9.6]){
    box(wall,0xf7c383,s*j,.829,-9,.52,1.68,.52);box(wall,white,s*j,1.69,-9,.6,.129,.64);
    if(j===1.59){box(wall,metal,s*j,1.85,-9,.34,.18,.34);ball(wall,0xffe79b,s*j,2.006,-9,.18)}
   }
   for(let j=0;j<14;j++)box(wall,metal,s*(.086+.101*j),.883,-9,.038,1.78,.044);
   for(let j of [.2,1.42,1.68])box(wall,metal,s*.73,j,-9,1.5,.051,.064);
   for(let i=0;i<16;i++)ball(wall,pick([0x517639,0x668838,0x859539]),s*range(2,9),range(1.12,1.65),-9.7,.75,.75,.8,7);
   for(let j of [2.1,2.57,8.2])planter(wall,s*j,0,-8.29,range(.85,1.27));
  }
  tree(t,side%2?5.3:-6.8,-8.02,range(1.02,1.26));
  if(side%2===0)bike(wall,4.02,-8.03);
  let bench=group(wall,-3.77,.045,-7.893);
  for(let i=0;i<5;i++)box(bench,wood,0,i<3?.424:.63+(i-3)*.19,i<3?i*.155:-.038,2.055,i<3?.067:.153,i<3?.14:.074,.016);
  for(let s of [-1,1]){box(bench,metal,s*.81,.45,-.067,.071,.9,.07);box(bench,metal,s*.81,.235,.27,.079,.464,.071)}
  box(wall,white,0,.003,-8.953,20,.028,2.94);
  box(wall,0xc78865,0,.035,-7.48,20,.077,.134);
  // Sagging strings of cloth pennants
  for(let j=0;j<2;j++){
   let last,points=[],z=j?-10.74:-6.92;
   for(let i=0;i<=38;i++){
    let x=i*.6-11.4,y=(j?5.64:3.68)+.018*x*x+.074*x*(j?-1:1),zz=z+.247*x*(j?-1:1);
    let pt=[x,y,zz];if(last)road(wall,0x473635,last,pt,.011,.011,4);
    last=pt;
    let b=mesh(wall,geom([x-.243,y,zz-.067,x+range(-.19,.19),y-range(.45,.6),zz+.078,x+.243,y+.018*x,zz+.067],[0,1,2,2,1,0]),[0xee5738,0xffbc20,0x27b4ba,0xfff1d0,0xe94759,0x159084][(i+side)%6]);
   }
  }
  combine(wall,cityMat,false,true)
 }
}
function groundMap(){
 let c=canvas(2048),ctx=c.getContext('2d');ctx.fillStyle='#be8b69';ctx.fillRect(0,0,2048,2048);
 for(let y=0;y<=32;y++)for(let x=-1;x<=32;x++){
  let u=(x+(y%2)/2)*64,v=y*64;ctx.fillStyle='hsl('+range(21,28)+',55%,'+range(66,73)+'%)';ctx.fillRect(u+1,v+1,63,63);
  ctx.fillStyle='#ffe9be80';ctx.fillRect(u+1,v+1,62,1.3);ctx.fillRect(u+1,v+1,1,61)
 }
 ctx.translate(1024,1024);ctx.scale(102.4,102.4);
 ctx.fillStyle='#d3976caa';ctx.fillRect(-4.05,-4.05,8.1,8.1);
 ctx.strokeStyle='#fff7dc';ctx.lineJoin='round';ctx.lineWidth=.067;ctx.strokeRect(-4,-4,8,8);
 ctx.lineWidth=.018;ctx.strokeRect(-4.112,-4.112,8.224,8.224);
 for(let i=0;i<4;i++){
  ctx.rotate(PI*.5);ctx.fillStyle='#faeed13d';ctx.fillRect(-.145,.78,.29,3.21);ctx.fillStyle='#fff8df';ctx.fillRect(-.039,.78,.078,3.2);
  for(let j=0;j<11;j++){ctx.fillRect(.146,.89+j*.28,.02,.12);ctx.fillRect(-.166,.89+j*.28,.02,.12)}
  ctx.beginPath();ctx.arc(4,4,.5,PI,1.5*PI);ctx.stroke();
 }
 ctx.lineWidth=.049;ctx.beginPath();ctx.arc(0,0,.75,0,TAU);ctx.stroke();ctx.lineWidth=.018;ctx.beginPath();ctx.arc(0,0,.89,0,TAU);ctx.stroke();
 for(let i=0;i<8;i++){
  const x=range(-9.4,9.4),z=pick([-1,1])*range(5.1,9.1);
  for(let j=0;j<120;j++) {
   let r=range(0,2.6),a=rand()*TAU,u=x+cos(a)*r,w=z+sin(a)*r;
   let g=ctx.createRadialGradient(u,w,0,u,w,.37);g.addColorStop(0,'#462e5544');g.addColorStop(1,'#462e5500');ctx.fillStyle=g;ctx.fillRect(u-.38,w-.38,.76,.76);
  }
 }
 ctx.resetTransform();let im=ctx.getImageData(0,0,2048,2048),d=im.data;
 for(let i=0;i<d.length;i+=4){let u=(rand()+rand()-1)*17-(rand()<.005?30:0);d[i]+=u;d[i+1]+=u;d[i+2]+=u}
 ctx.putImageData(im,0,0);let m=phong(0xffffff,{map:texture(c),specular:0x030303});
 let ground=dayCourt=floorPlane(world,m,0,0,0,20);ground.receiveShadow=true;
 floorPlane(world,material(0xc98f6b),0,-.045,0,85)
}


// Floodlit rooftop with an office skyline and a second court surface.
const galaxy=group(world);let dayCourt,nightCourt;
function buildGalaxy(){
 let roof=group(galaxy),neon=group(galaxy);
 const mint=basic(0x67faff),purple=basic(0xd685ff),warm=basic(0xffce65),lit=basic(0xbeeaff);
 for(let i=0;i<4;i++){
  let side=group(roof),lights=group(neon);side.rotation.y=lights.rotation.y=i*PI*.5;
  box(side,0x282552,0,.36,-8.32,16.82,.68,.27);
  for(let j of [.25,.65,1.12])box(lights,j===1.12?mint:purple,0,j,-8.16,16.72,.037,.035);
  for(let k=-8;k<=8;k+=2){box(side,0x374472,k,.61,-8.25,.16,1.24,.19);box(lights,mint,k,1.24,-8.24,.14,.055,.136)}
  for(let j=-6;j<=6;j++){
   let x=j*4.05,z=-range(14.1,25),h=range(-1.7,4.3);
   let c=pick([0x262c59,0x2d386d,0x1c294f,0x223268,0x563067]);
   box(side,c,x,h-6,z,3.68,12,4);
   box(side,0x435174,x,h+.235,z,2.26,.45,2.6);
   box(lights,pick([mint,purple]),x,h-.124,z+2.03,3.63,.093,.084);
   if(rand()<.45){
    box(side,0x424a63,x+.51,h+1,z,.07,2.23,.066);
    ball(lights,warm,x+.51,h+2.14,z,.064,.064,.064,8)
   }
   for(let k=0;k<10;k++)for(let l=-2;l<=2;l++)if(rand()<.52){
    box(lights,pick([warm,mint,purple,lit]),x+l*.64,h-.52-k*.535,z+2.02,.42,.218,.024)
   }
  }
  for(let j of [-5.28,5.28]){
   box(side,0x1d204d,j,1.43,-7.74,.33,2.86,.39);
   box(lights,mint,j,1.721,-7.54,.137,2.3,.056);
   box(side,0x45537b,j,2.93,-7.6,1.29,.44,.44,.085).rotation.x=.2;
   for(let k=-2;k<3;k++)ball(lights,lit,j+k*.222,2.871,-7.38,.088,.134,.057,8);
   halo(lights,j,2.87,-7.28,2.2,0x55cfff,.7)
  }
 }
 combine(roof,cityMat,false,true);
 // Luminous windows use unlit vertex colors.
 neon.traverse(o=>{if(o.isMesh)o.material=material(o.material.color.getHex())});
 combine(neon,new T.MeshBasicMaterial({vertexColors:true,fog:false}),false,true);
 let c=canvas(1536),ctx=c.getContext('2d');ctx.fillStyle='#202453';ctx.fillRect(0,0,1536,1536);
 ctx.translate(768,768);ctx.scale(76.8,76.8);
 for(let i=-14;i<=14;i++)for(let j=-14;j<=14;j++){
  let x=i*.6,z=(j+(i%2)*.5)*.693;
  ctx.strokeStyle='#485785';ctx.lineWidth=.014;ctx.beginPath();
  for(let k=0;k<=6;k++)ctx.lineTo(x+cos(k*PI/3)*.4,z+sin(k*PI/3)*.4);ctx.stroke()
 }
 ctx.shadowBlur=20;ctx.lineJoin='round';
 for(let j=0;j<3;j++){
  ctx.strokeStyle=ctx.shadowColor=j?'#69defd':'#ad79ff';ctx.lineWidth=.04;ctx.strokeRect(-4-j*.075,-4-j*.075,8+j*.15,8+j*.15);
  ctx.beginPath();ctx.arc(0,0,.75+j*.07,0,TAU);ctx.stroke()
 }
 for(let i=0;i<4;i++){
  ctx.rotate(PI/2);ctx.shadowColor='#79efff';ctx.fillStyle='#afeeff';ctx.fillRect(-.04,.84,.08,3.16);
  for(let k=0;k<12;k++){ctx.fillStyle='#fc7cff';ctx.fillRect(-.17,1+k*.235,.03,.124);ctx.fillRect(.14,1+k*.235,.03,.124)}
 }
 let m=new T.MeshBasicMaterial({map:texture(c)});nightCourt=floorPlane(galaxy,m,0,.001,0,20);
 moon.children[0].position.set(4.45,7.57,-38);moon.children[1].position.set(-18,8.8,26);
 let big=moon.children[0].clone();big.position.set(-27,7.65,-31);big.scale.setScalar(1.26);moon.add(big);
}


const icons={team:'<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 6 0 0 1 14 0v2Zm14-18a4 4 0 0 1 0 8m2 3q4 1 4 6v1h-3"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M4 16q-2 0-2-3V5q0-3 3-3h8q3 0 3 2"/>',play:'<path fill="currentColor" d="M5 4.5q0-3 3-1.6l13 7.5q2.4 1.6 0 3.2L8 21.1Q5 22.5 5 19.5Z" stroke="none"/>',shirt:'<path d="M8 3a4 4 0 0 0 8 0l6.6 3.4-2.4 5-2.7-1v10.5h-11V10.4l-2.7 1-2.4-5Z"/>',help:'<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3.1 3.1 0 1 1 4.4 2.7q-1.5.7-1.5 2M12 17h.02"/>',gear:'<path d="M9.5 2h5l.6 2.5 2 .98 2.4-.82 2.3 4-1.9 1.82v3.04l1.9 1.82-2.3 4-2.4-.82-2 .98-.6 2.5h-5l-.6-2.5-2-.98-2.4.82-2.3-4 1.9-1.82v-3.04L2.2 8.66l2.3-4 2.4.82 2-.98Z"/><circle cx="12" cy="12" r="3.5"/>',sound:'<path d="M3 9h4l5-5v16l-5-5H3Z" fill="currentColor"/><path d="M16 8q3 4 0 8m3-11q6 7 0 14"/>',muted:'<path d="M3 9h4l5-5v16l-5-5H3Z" fill="currentColor"/><path d="m16 9 6 6m-6 0 6-6"/>',full:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',spin:'<path d="M15 6C9 5 2 7 2 12c0 3 4 5 8 5m-3-3 3 3-3 3m8-3c8-1 9-8 3-10m1.4 3.5L18 7l3.5-1"/>',cross:'<path d="m6 6 12 12M18 6 6 18"/>',check:'<path d="m4 13 5 5L20 6"/>',egg:'<path d="M19.7 14c0 10.3-15.4 10.3-15.4 0C4.3 10.4 7.5 2 12 2s7.7 8.4 7.7 12Z"/><path d="M9 11c.1-.8.6-1.8 1.1-2.4"/>',hand:'<path d="M5 12V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6.4a1.5 1.5 0 0 1 3 0V11 6a1.5 1.5 0 0 1 3 0v8l2-3q2-2 3 .5l-4 7.5C14 25 5 22 5 15Z"/>',pause:'<path stroke-width="5" d="M8 5v14m8-14v14"/>',cup:'<path d="M6 3h12v6a6 6 0 0 1-12 0ZM12 16v4m-5 1h10M6 5H2q0 7 4 7m12-7h4q0 7-4 7"/>',eye:'<path d="M2 12q10-16 20 0-10 16-20 0Z"/><circle cx="12" cy="12" r="3"/>',jump:'<path d="M12 19V4m-6 6 6-6 6 6M5 21h14"/>',signal:'<path d="M5 9v6H2V9Zm0 0 13-5v16L5 15m16-5v4M6 16l2 5h3l-2-4"/>'};
const icon=s=>'<svg aria-hidden="true" class="icon" viewBox="0 0 24 24">'+icons[s]+'</svg>';
document.querySelectorAll('[data-i]').forEach(b=>b.outerHTML=icon(b.dataset.i));
const defaults={gender:0,cut:0,skin:0,hair:0,glasses:1,top:0,beard:0};
function read(k,def){try{return {...def,...JSON.parse(localStorage.getItem('egg3d.'+k))}}catch{return {...def}}}
function save(k,a){try{localStorage.setItem('egg3d.'+k,JSON.stringify(a))}catch{}}
let cfg=read('hero',defaults),options=read('prefs',{night:0,fx:72,music:22,sound:1,level:1,motion:1,detail:1}),hero,players=[],state='menu',mode='quick',clock=0,time=0,last=performance.now(),acc=0,dragAngle=-.36,menuScene=true,menuDirty=true;
const avatar={x:1.36,z:2.4,angle:-.36,y:0,vx:0,vz:0,index:0,land:0,ping:0,egg:0,wind:0,reach:0,grab:0,hold:0},kits=[
 {top:2,cut:0,skin:1,glasses:2,hair:0,beard:1,gender:0},
 {top:1,cut:3,skin:2,glasses:0,hair:1,gender:1},
 {top:4,cut:1,skin:3,glasses:0,hair:1,gender:0},
 {top:5,cut:2,skin:4,glasses:0,hair:2,gender:1}
];
function changeHero(){if(hero)disposeRig(hero);hero=character(cfg,true);if(players[0])players[0].rig=hero}
function lighting(night,menu){
 dayCourt.material.color.setHex(!menu&&arcade?({candy:0xffbfed,pirate:0xffdc92,jungle:0x8ac794}[arcade.map]||0xffffff):0xffffff);
 let d=night;galaxy.visible=!!night;props.visible=trees.visible=dayCourt.visible=!night;sky.material.uniforms.night.value=d;moon.visible=stars.visible=!!d;clouds.visible=!d;
 scene.fog=new T.FogExp2(d?0x3a2b73:0xffe4c4,d?.019:.014);
 ambient.color.set(d?0xb2beff:0xfffaff);ambient.groundColor.set(d?0x9675de:0xffc3a2);
 ambient.intensity=d?1.31:1.6;edge.color.set(d?0x56ceff:0xffcf87);edge.intensity=d?3.11:2.1;
 light.color.set(d?0xffc4cb:0xffebd7);light.intensity=d?1.41:2.06;
 if(menu){light.target.position.set(avatar.x,1,avatar.z);light.position.set(avatar.x-3,5,avatar.z+4);scene.fog=null}
 else{light.target.position.set(0,0,0);light.position.set(-5.1,9,4.6)}
 let r=menu?1.53:rush?11:6.6;Object.assign(light.shadow.camera,{left:-r,right:r,top:r,bottom:-r});light.shadow.camera.updateProjectionMatrix();light.shadow.normalBias=menu?.003:.013;
}
function aspect(){return innerWidth/innerHeight}
function resize(){
 if(blitz)bubbleArt?.resize();
 const dpr=min(devicePixelRatio,options.detail?2:1.15,Math.sqrt((options.detail?3400000:1300000)/(innerWidth*innerHeight)));
 renderer.setPixelRatio(renderer.software?min(dpr,(menuScene?1490:(options.detail?950:650))/innerWidth):dpr);renderer.setSize(innerWidth,innerHeight,false);camera.aspect=aspect();camera.updateProjectionMatrix();menuDirty=true;
 if(!menuScene&&['paused','result','scores'].includes(state)){gameCamera(.02);renderer.render(scene,camera)}
}
onWin('resize',resize);
function menuCamera(){
 let portrait=aspect()<.86,cus=state==='custom',center=portrait?.5:(cus?.728:.70),v=portrait?(cus?.255:.315):.49;
 let height=portrait?(cus?4.4:3.6):max(2.55,2.18/aspect());
 let yaw=.204;
 camera.clearViewOffset();camera.fov=31;
 let d=height/(2*Math.tan(camera.fov*PI/360)),x=avatar.x,z=avatar.z;
 camera.position.set(x+sin(yaw)*d,1.16,z+cos(yaw)*d);
 camera.lookAt(x,.972,z);
 camera.setViewOffset(innerWidth,innerHeight,(.5-center)*innerWidth,(.5-v)*innerHeight,innerWidth,innerHeight);camera.updateProjectionMatrix();
 if(menuDirty){
  lighting(options.night,false);
  world.visible=true;showCharacter(hero,false);
  renderer.render(scene,camera);
  let c=$('bg');c.width=renderer.domElement.width;c.height=renderer.domElement.height;c.getContext('2d').drawImage(renderer.domElement,0,0);
  world.visible=false;showCharacter(hero,true);
  lighting(options.night,true);menuDirty=false
 }
}
function drawMenu(dt){
 menuCamera();avatar.angle=dragAngle+.204+.018*sin(time*1.24);
 pose(hero,avatar,time,dt,true)
}


let yaw=0,pitch=.49,zoom=4,followX=0,followZ=0,spinCam=0,lookSide=1,camReady=false,badges=[],pads=[],nestEggs=[],banked=[],crowLineStrips=[],crowLineFills=[],crowBeacons=[],motes=null,glowRing,alertRing,homeRing,padTarget,fx=[],noticeUntil=0,st=0;
const colors=['#1f91ff','#ff7050','#9553ef','#03c6a2'];
function ringTex(c,letter,full){
 let cv=canvas(256),c2=cv.getContext('2d');
 c2.translate(128,128);
 for(let [r,w,color] of [[115,10,'#fffce1'],[104,12,c],[83,2,'#fffbdb']]){
  c2.beginPath();c2.arc(0,0,r,0,TAU);if(r===115){c2.fillStyle=c+'ac';c2.fill()}c2.strokeStyle=color;c2.lineWidth=w;c2.stroke()
 }
 c2.textAlign='center';c2.textBaseline='middle';c2.font='120px Lilita';c2.fillStyle='#ffffff';c2.fillText(letter,0,4);
 let tex=texture(cv);return new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false})
}
const pushRings=[],tagRings=[];
let bubbleArt,shotClock=0,blitz=false;
function configureCourt(large){
 glowRing.visible=true;
 const scale=large?EDGE/4:1;
 world.scale.setScalar(scale);
 court.scale.setScalar(1/scale);
 camera.far=115*scale;camera.updateProjectionMatrix();
 for(const [i,pad] of pads.entries()){
  const h=(large?PADS:homes)[i];
  pad.position.x=h.x;pad.position.z=h.z;
  pad.scale.setScalar(large?1.22:1);
 }
 for(const item of [...crowLineStrips,...crowBeacons])item.visible=!large;
 for(const item of [...crowLineFills,...tagRings,...pushRings])item.visible=false;
 for(const badge of badges)badge.hidden=true;
 $('hud').classList.toggle('rush',large);
 show('radar',large);
 show('blitzBanner',false);
 $('hud').classList.toggle('blitz',blitz);
 if(blitz)bubbleArt??=makeBubbleArt({court,group,ball,hoop,combine,camera,project,canvas:$('bubbleFx')});
 bubbleArt?.enable(blitz);
}
function circle(p,r,color,y,w=.017){
 let a=mesh(p,new T.RingGeometry(r-w,r+w,72),basic(color),0,y,0);a.rotation.x=-PI/2;return a
}
function buildCourt(){
 for(let h of homes){
  let b=floorPlane(court,ringTex(colors[h.i],h.name),h.x,.005,h.z,1.34);pads.push(b);
  let t=egg(court,h.x,.228,h.z,.93);banked.push(t);
  let a=h.i*PI/2+.785;
  let q=egg(court,cos(a)*.292,.28,sin(a)*.292,1.04);nestEggs.push(q);
  shade(court,q.position.x,q.position.z,.36,.33,.69)
 }
 circle(court,.75,0xffca21,.008,.04);
 for(let i=0;i<3;i++)hoop(court,[0xba6625,0x94491f,0xe4993d][i],0,.028+i*.037,0,.489+i*.018,.033,52).rotation.x=PI/2;
 for(let i=0;i<24;i++){
  let a=i*TAU/24;
  let b=ball(court,i%2?0xffc45c:0xb56226,.515*sin(a),.086+.011*sin(a*8),.515*cos(a),.042,.044,.133,8);
  b.rotation.y=a+PI*.49;b.rotation.x=.21;
 }
 glowRing=circle(court,.92,0xfff3a0,.012);
 homeRing=circle(court,.696,0xfff260,.017,.029);
 alertRing=circle(court,.85,0xff314b,.021,.024);
 for(let i=0;i<SEATS;i++){
  const tag=circle(court,TAG_RANGE,0xff314b,.023,.02);
  tag.visible=false;tagRings.push(tag);
  const ring=circle(court,PUSH_RADIUS,0x39fff0,.034,.031);
  ring.visible=false;pushRings.push(ring);
 }
 // 4 Crow Cross Lines: start RED, fill GREEN as Crow runs start-to-end
 const armSpecs=[[0,1,0],[0,-1,PI],[1,0,PI/2],[-1,0,-PI/2]];
 for(let i=0;i<4;i++){
  let [ax,az,rot]=armSpecs[i];
  let baseMat=new T.MeshBasicMaterial({color:0xff2b40,transparent:true,opacity:.88,depthWrite:false});
  let baseStrip=new T.Mesh(new T.PlaneGeometry(.24,3.16),baseMat);
  baseStrip.rotation.x=-PI/2;baseStrip.rotation.z=rot;
  baseStrip.position.set(ax*2.38,.012,az*2.38);court.add(baseStrip);crowLineStrips.push(baseStrip);
  let fillMat=new T.MeshBasicMaterial({color:0x1fe87a,transparent:true,opacity:.95,depthWrite:false});
  let fillStrip=new T.Mesh(new T.PlaneGeometry(.26,3.16),fillMat);
  fillStrip.rotation.x=-PI/2;fillStrip.rotation.z=rot;
  fillStrip.position.set(ax*.8,.015,az*.8);fillStrip.scale.set(1,.001,1);fillStrip.visible=false;court.add(fillStrip);crowLineFills.push(fillStrip);
  let bRing=circle(court,.24,0xff2b40,.016,.065);
  bRing.position.set(ax*3.84,.016,az*3.84);crowBeacons.push(bRing);
 }
 // Subtle floating 3D sunlight/starlight motes for immersive ground depth
 if(!renderer.software){
  let mc=72,mp=new Float32Array(mc*3);
  for(let i=0;i<mc;i++){mp[i*3]=range(-8,8);mp[i*3+1]=range(.35,4.2);mp[i*3+2]=range(-8,8)}
  let mg2=new T.BufferGeometry();mg2.setAttribute('position',new T.BufferAttribute(mp,3));
  motes=new T.Points(mg2,new T.PointsMaterial({color:0xfff1c4,size:.065,transparent:true,opacity:.52,depthWrite:false}));
  court.add(motes);
 }
 for(let i=0;i<SEATS;i++){
  let el=document.createElement('span');el.className='badge';$('labels').appendChild(el);badges.push(el)
 }
 court.visible=false;
}
function initCamera(){
 yaw=atan2(human.x,human.z);pitch=rush?.64:options.night?.315:.47;zoom=rush?5.6:4.08;followX=human.x;followZ=human.z;camReady=true;camera.clearViewOffset();camera.aspect=aspect();camera.fov=aspect()<.86?66:53
}
function gameCamera(dt){
 let m=human;
 if(keys.has('KeyZ'))yaw+=dt*2.3;if(keys.has('KeyX'))yaw-=dt*2.3;
 let sw=sin(yaw),cw=cos(yaw),k=options.motion?17:100;
 let lead=options.motion?.18:0;
 followX=damp(followX,m.x+m.vx*lead,k,dt);followZ=damp(followZ,m.z+m.vz*lead,k,dt);
 let d=min(zoom*(aspect()<.86?1.21:1), max(2.4,((rush?12:7)-max(abs(followX),abs(followZ)))/cos(pitch))),x=followX,z=followZ,sh=aspect()<.86?.58:1.07;
 let spd=hypot(m.vx,m.vz),bob=options.motion&&m.y===0?sin((m.rig?.phase||0)*TAU*2)*clamp(spd/4.2)*.026:0,dip=options.motion?-clamp(m.land/8)*.055:0;
 let aimY=.99+.37*m.y+bob+dip,pan=.92;
 camera.position.set(x+d*sw*cos(pitch)+cw*sh,aimY+d*sin(pitch),z+d*cw*cos(pitch)-sw*sh);
 camera.lookAt(x-sw*pan+.28*cw*sh,aimY-.08,z-cw*pan-.28*sw*sh);
 camera.fov=damp(camera.fov,(aspect()<.86?66:53)+((options.motion&&hypot(m.vx,m.vz)>3)?1.6:0),19,dt);camera.updateProjectionMatrix();camera.updateMatrixWorld()
}
const projector=new V();
function project(x,y,z){
 let v=projector.set(x,y,z).project(camera);return {x:(v.x*.5+.5)*innerWidth,y:(.5-v.y*.5)*innerHeight,behind:v.z>1||v.z< -1}
}
function label(el,j){
 el.style.left=j.x+'px';el.style.top=j.y+'px';el.hidden=j.behind
}
// Keep the closest threats and carriers readable when players crowd the nest.
function spreadBadges(){
 const placed=[];
 const priority=p=>(p.crow&&!p.recover?0:p.egg>=0?1:2);
 const visible=players.filter(p=>!badges[p.index].hidden);
 visible.sort((a,b)=>priority(a)-priority(b)||dist(a,human)-dist(b,human));
 for(const p of visible){
  const el=badges[p.index],x=parseFloat(el.style.left),w=12+el.textContent.length*3.6;
  let y=parseFloat(el.style.top);
  if(x<0||x>innerWidth||y>innerHeight){el.hidden=true;continue}
  let tries=0;
  while(tries<3 && placed.some(b=>abs(x-b.x)<w+b.w && abs(y-b.y)<24)){
   y-=25;tries++;
  }
  if(tries===3||y<38){el.hidden=true;continue}
  el.style.marginLeft='0';el.style.top=y+'px';placed.push({x,y,w});
 }
}
function visuals(dt){
 gameCamera(dt);let c=defender;
 for(let p of players){
  let r=p.rig;pose(r,p,time,dt);
  const tag=tagRings[p.index];
  if(arcade){
   const hidden=concealed(raid.a,p,human);
   showCharacter(r,!hidden);
   if(hidden){tag.visible=pushRings[p.index].visible=false;badges[p.index].hidden=true;continue}
   const e=raid.a.items[p.egg];
   if(e){
    r.token.visible=!e.baby;
    const mat=r.token.children[0].material;
    mat.color.setHex(eggColors[e.type]);mat.emissive.setHex(eggColors[e.type]).multiplyScalar(.18);
    if(e.type===4)r.token.scale.setScalar(2.2);
    if(e.type===5)mat.color.setHSL(time%1,1,.55);
    if(e.type===2&&e.fuse<70)mat.emissive.setHex(sin(time*30)>0?0xffffff:0xff0000);
    if(e.mood==='Scared')r.token.rotation.z+=.3*sin(time*40);
   }
   if(p===human&&p.won){
    if(profile.wear.dance==='spin')r.root.rotation.y+=age*9;
    if(profile.wear.dance==='hop')r.root.position.y+=.65*abs(sin(age*11));
   }
  }
  tag.visible=rush && p.crow && state!=='end';
  if(tag.visible){
   tag.position.set(p.x,.023,p.z);
   tag.material.color.setHex(p.recover||p.center>=60?0x9fadc3:p.wind?0xffbd26:0xff324e);
  }
  const ring=pushRings[p.index];
  ring.visible=state==='play'&&p.pushCD>COOLDOWN-WINDUP-9;
  if(ring.visible){
   ring.position.set(p.x,.034,p.z);
   ring.material.color.setHex(p.charge?0x39fff0:0xfffbea);
   ring.scale.setScalar(p.charge?1:(p.pushCD-COOLDOWN+WINDUP+9)/9);
  }
  let a=badges[p.index],pos=project(p.x,p.y+2.075+(blitz?bubbleY(p.trapped):0),p.z);
  if(p===human){a.hidden=true;continue}
  let status=p.charge?'Push!':p.ping>61?'Here!':p.crow?(p.center>=48?'Blocked':p.recover?'Recovering':'Crow'):p.home.name+(p.secured?' ✓':p.egg>=0?' •':'');
  if(rush && !p.charge && p.ping<=60){
   status=p.crow?(p.recover?'Rest':p.captain?'Captain':'Crow'):(p.grace&&human.crow?'Shield':p.home.name)+(p.egg>=0?' •':'');
  }
  if(blitz&&p.trapped)status=p.crow===human.crow?'Save!':'Bubbled!';
  if(arcade&&p.s.freeze){r.root.rotation.y+=sin(time*18)*.65;status='Stunned'}
  if(arcade&&p.egg>=0)status=arcade.mode==='king'?'King':human.s.vision?'Carrier':raid.a.items[p.egg].mood||status;
  if(net&&!net.table.people[p.index].bot)status+=' · '+p.name.slice(0,10);
  if(a.textContent!==status)a.textContent=status;
  a.style.background=p.crow?'#dc293f':colors[p.home.i];label(a,pos);
  if(rush){
   if(p.grace)a.style.background='#127978';
   if(p.crow && p.recover)a.style.background='#6c7593';
   if(dist(p,human)>8 && !p.crow && p.egg<0)a.hidden=true;
  }
  let near=dist(p,human)<.58;
  if(near){a.style.marginLeft=(p.crow?44:-37)+'px'}else a.style.marginLeft='0';
  // Fade an intervening runner when they would block the camera.
  let dz=(p.x-human.x)*sin(yaw)+(p.z-human.z)*cos(yaw),dx=(p.x-human.x)*cos(yaw)-(p.z-human.z)*sin(yaw);
  let hide=dz>1.19&&abs(dx-.26*dz)<.54&&dz<zoom;
  r.root.visible=!hide;if(hide&&p.crow&&!rush){a.hidden=false;a.style.left="50%";a.style.top="78%";a.textContent="Crow behind!"}else if(hide)a.hidden=true
 }
 for(let i=0;i<4;i++){
  let e=nestEggs[i];
  e.position.y=.274+.031*sin(time*3+i);e.rotation.y=time*.54+i;
  e.visible=eggs[i]===-1;banked[i].visible=!rush&&runners[i].secured;pads[i].rotation.z=yaw;
 }
 if(blitz)bubbleArt.draw(players,human,raid,yaw,time,dt,state==='play');
 if(blitz&&state==='end')show('blitzBanner',false);
 if(rush)spreadBadges();
 let pulse=sin(time*5);
 glowRing.scale.setScalar(rush?1.4/.92:.97+.038*pulse);homeRing.visible=!human.crow;
 if(!human.crow){homeRing.position.x=human.home.x;homeRing.position.z=human.home.z;homeRing.scale.setScalar((rush?1.2:1)+.036*pulse)}
 alertRing.position.set(c.x,.023,c.z);alertRing.material.color.set(c.center>=48?0xabb7d5:c.recover?0xffba62:0xff2b39);
 alertRing.visible=!rush&&(!c.recover||c.recover%10<7);
 const armDirs=[[0,1],[0,-1],[1,0],[-1,0]];
 if(!rush)for(let i=0;i<4;i++){
  let done=!!crowLines[i],ended=!!crowLineEnd[i],prog=done?1:clamp(crowLineProg[i]||0);
  let [ax,az]=armDirs[i];
  if(crowLineStrips[i]){
   crowLineStrips[i].material.color.setHex(done?0x1fe87a:ended?0xffb82e:0xff2b40);
   crowLineStrips[i].material.opacity=done?.92:ended?(.78+.18*sin(time*7+i)):(.68+.16*sin(time*4+i));
  }
  if(crowLineFills[i]){
   crowLineFills[i].visible=!done&&!ended&&prog>.01;
   if(crowLineFills[i].visible){
    let len=3.16*prog;
    crowLineFills[i].material.color.setHex(0xffb82e);
    crowLineFills[i].scale.set(1,prog,1);
    crowLineFills[i].position.set(ax*(.8+len*.5),.015,az*(.8+len*.5));
   }
  }
  if(crowBeacons[i]){
   crowBeacons[i].material.color.setHex(done?0x1fe87a:ended?0xffd237:0xff2b40);
   crowBeacons[i].scale.setScalar(done?1:(1+.18*sin(time*5+i)));
  }
 }
 if(motes){
  motes.material.color.setHex(options.night?0x8ce8ff:0xfff0be);
  let pa=motes.geometry.attributes.position.array;
  for(let i=0;i<pa.length;i+=3){
   pa[i+1]+=(.08+.04*sin(time+i))*dt;
   pa[i]+=sin(time*.6+i)*.05*dt;
   if(pa[i+1]>4.3)pa[i+1]=.35;
  }
  motes.geometry.attributes.position.needsUpdate=true;
 }
 if(arcade){
  drawArcade(raid.a,players,human,tick,time,profile.wear);
  if(arcade.mode==='king')homeRing.visible=false;
  glowRing.visible=!['heist','king'].includes(arcade.mode);
 }
 updateParticles(dt);drawHud()
}
function particles(p,c,num=14,force=1){
 if(!options.motion)return;
 for(let i=0;i<num;i++){
  let a=rand()*TAU,s=range(.35,1.9)*force;
  let a1=box(scene,c,p.x,p.y+.13,p.z,.05,.054,.028);
  fx.push({a:a1,vx:cos(a)*s,vz:sin(a)*s,vy:range(1,4)*force,age:0,life:range(.32,.67)*force})
 }
}
function updateParticles(dt){
 for(let i=fx.length-1;i>=0;i--){
  let f=fx[i],a=f.a;f.age+=dt;
  if(f.age>f.life){a.removeFromParent();fx.splice(i,1);continue}
  a.position.x+=f.vx*dt;a.position.z+=f.vz*dt;f.vy-=9.4*dt;a.position.y+=f.vy*dt;
  a.rotation.x+=6*dt;a.rotation.z+=8*dt;a.scale.set(.046,.054,.027).multiplyScalar(1-f.age/f.life)
 }
}


const homes=[[-3,-3],[3,-3],[-3,3],[3,3]].map(([x,z],i)=>({x,z,i,name:'ABCD'[i]})),origin={x:0,z:0},names=['You','Kabir','Mira','Dev','Anya'];
let defender,runners,human,tick=0,secured=0,eggs=[-1,-1,-1,-1],crowLines=[0,0,0,0],crowLineEnd=[0,0,0,0],crowLineProg=[0,0,0,0],matchRound=0,order=[],limit=4500,result=null,startAt=0,age=0;
const fixed=1/60;
let rush=false,raid=null;
function initPlayers(){
 const count=rush?SEATS:5;
 while(players.length>count)disposeRig(players.pop().rig);
 while(players.length<count){
  const i=players.length;
  const look=i<=4?kits[i-1]:{...kits[(i-1)%4],top:i%6,hair:i%5};
  players.push({rig:i?character(look):hero,person:i===0,index:i,name:NAMES[i],score:0});
 }
 human=players[0]
}
function newMatch(which){
 blitz=which==='blitz'||which==='blitzGuard';
 rush=blitz||which==='rush'||which==='hunt';
 initPlayers();mode=which;matchRound=0;
 if(rush){
  order=players.slice(1).map(p=>p.index);
  for(let i=order.length-1;i>0;i--){let j=floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
  order.splice(which==='hunt'||which==='blitzGuard'?0:2,0,0);
  nextRound();return;
 }
 order=[1,2,3,4];
 for(let i=3;i>0;i--){let j=floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 if(mode==='crow')order.unshift(0);
 else if(mode==='match')order.splice(1+floor(rand()*4),0,0);
 else order=[1,2,3,4,0];
 for(let p of players)p.score=0;
 nextRound()
}
function resetRound(){
 limit=rush?LIMIT:4500;
 if(rush){
  raid=arcade?createArcade(players,order,arcade):createRush(players,order,Math.random,blitz);
  tick=secured=0;eggs=raid.eggs;result=null;
  defender=players[order[0]];runners=players.filter(p=>!p.crow);
  return;
 }
 raid=null;
 defender=players[order[matchRound]];runners=Array.from({length:4},(_,i)=>players[order[(matchRound+1+i)%5]]);
 for(let p of players){
  let id=runners.indexOf(p),home=homes[id],x=home?.x??0,z=home?.z??-1.7;
  Object.assign(p,{x,z,home,crow:id<0,angle:atan2(-x,-z),y:0,vy:0,vx:0,vz:0,land:0,jumpCD:0,axis:'z',grab:0,hold:0,secured:false,egg:-1,wind:0,reach:0,center:0,recover:0,ping:0,won:false,walked:0,edge:0,stealAt:245+id*164+floor(range(0,65)),feint:range(0,6),target:null,commit:0,aiTurn:0,aiTag:0,route:0});
  resetPush(p);
  if(p.rig)Object.assign(p.rig,{phase:0,strong:0,bend:0,lean:0})
 }
 tick=0;secured=0;eggs.fill(-1);crowLines=[0,0,0,0];crowLineEnd=[0,0,0,0];crowLineProg=[0,0,0,0];result=null
}
function nearest(c,air=true){
 let best=null,r=.8500001;
 for(let p of runners){
  let d=dist(p,c);
  if(d<r&&(air||p.y<.43)){r=d;best=p}
 }
 return best
}
function runAI(p){
 let d=hypot(p.x,p.z),dx=0,dz=0,speed=0,wants=false;
 let target=p.home,jump=false,call=human.ping>60&&!human.crow;
 let rx=p.home.x/3,rz=p.home.z/3,t=tick/60+p.feint;
 if(p.egg<0){
  let wait=p.secured||tick<p.stealAt;
  if(call&&p.index===(runners.find(b=>b!==human&&!b.secured)||runners.find(b=>b!==human)).index){
   target={x:rx*.99,z:rz*1.75};speed=4.1
  }else if(wait){
   target={x:rx*(1.88+sin(t*1.74)*.73),z:rz*(1.91+cos(t*1.67)*.77)};
   if(p.secured&&tick-p.atHome<121)target=p.home;
   speed=2.65
  }else{
   target={x:rx*.397,z:rz*.404};speed=4.2;
   wants=d<=.9;
   if(!wants&&dist(p,defender)<1.36&&d<1.9&&defender.center<40&&defender.recover===0&&defender.crow&&tick-p.stealAt<42){
    target={x:rx*1.42,z:rz*1.43}
   }
  }
 }else speed=3.6;
 dx=target.x-p.x;dz=target.z-p.z;
 let l=hypot(dx,dz);
 if(wants||l<.08||p.hold>0)dx=dz=0;
 else{speed=min(speed,sqrt(max(0,l-.04)*29));dx*=speed/l;dz*=speed/l}
 jump=shouldDodge(p,defender,runners);
 return {dx,dz,wants,jump}
}
function guardAI(c){
 let off=options.level;
 if(tick>=c.commit || (c.center>34&&c.target?.near) || human.ping===120){
  c.target=chooseGuardTarget(c,runners,human,crowLines,crowLineEnd,off,tick);
  c.commit=tick+(c.target.lure?35:c.target.near?[37,20,12][off]:[45,30,22][off])
 }
 const {axis,value}=c.target;
 if(c.axis!==axis&&abs(c[c.axis])<.065){
  c[c.axis]=0;c.vx=c.vz=0;c.axis=axis;
 }
 const dir=c.axis===axis?value-c[axis]:-c[c.axis];
 let v=clamp(dir*6,-1,1)*(c.target.near?[2.8,3.72,4.8][off]:3.23);
 const possible=nearest(c);
 if(!possible)c.aiTag=0;else c.aiTag++;
 let reaction=(possible===human?[31,11,5]:[43,32,24])[off];
 return {dx:c.axis==='x'?v:0,dz:c.axis==='z'?v:0,tag:!!possible&&c.aiTag>=reaction&&tick>95}
}
function advance(p,input){
 let {dx,dz,jump}=input;
 let d=hypot(p.x,p.z);
 for(let k of ['land','jumpCD','ping','reach','recover','edge'])if(p[k])p[k]--;
 if(input.ping&&!p.ping){p.ping=120;eventFX('ping',p)}
 if(p.crow){
  let next=abs(dx)===abs(dz)?p.axis:abs(dx)>abs(dz)?'x':'z';
  if(next!==p.axis&&d<.075){
   p[p.axis]=0;p.vx=p.vz=0;p.axis=next
  }
  if(p.axis==='z'){if(p===human&&abs(dz)>.1)dz=Math.sign(dz)*hypot(dx,dz);dx=0}
  else{if(p===human&&abs(dx)>.1)dx=Math.sign(dx)*hypot(dx,dz);dz=0}
  if(next!==p.axis&&p===human){
   if(p.axis==='x')dx=-Math.sign(p.x)*4.8;
   else dz=-Math.sign(p.z)*4.8
  }
 }else{
  if(jump&&p.jumpCD<=0&&p.y===0){
   p.vy=5.76;p.jumpCD=52;eventFX('jump',p)
  }
  if(p.y>0||p.vy>0){
   p.vy-=19.8*fixed;p.y+=p.vy*fixed;
   if(p.y<=0){p.y=p.vy=0;p.land=8;eventFX('land',p)}
  }
  let catching=input.wants&&d<=.900001&&(p.egg===-1||dx*p.x+dz*p.z<=0)&&!p.secured;
  let depositing=p.egg>=0&&dist(p,p.home)<=.625;
  if(catching||depositing&&(dx*(p.x-p.home.x)+dz*(p.z-p.home.z)<=.001)){
   dx=dz=0;
   if(catching&&p.egg===-1){p.angle+=wrap(atan2(-p.x,-p.z)-p.angle)*.39}
  }
 }
 let vx=dx-p.vx,vz=dz-p.vz,dif=hypot(vx,vz),brake=(dx*p.vx+dz*p.vz<=0);
 let f=min(1,(brake?22:16)*fixed*(p.y>0?.53:1)/(dif||1));p.vx+=vx*f;p.vz+=vz*f;
 let ox=p.x,oz=p.z;p.x+=p.vx*fixed;p.z+=p.vz*fixed;
 if(p.crow&&((p.axis==='x'&&ox*p.x<0&&abs(dz)>0)||(p.axis==='z'&&oz*p.z<0&&abs(dx)>0)))p[p.axis]=0;
 for(let k of ['x','z'])if(abs(p[k])>4){
  p[k]=clamp(p[k],-4,4);p['v'+k]=0;
  if(!p.edge&&p===human)eventFX('boundary',p);p.edge=36
 }
 let speed=hypot(p.vx,p.vz);
 if(speed>.17&&p.grab===0)p.angle+=wrap(atan2(p.vx,p.vz)-p.angle)*.31;
 if(p.y===0){p.walked+=hypot(ox-p.x,oz-p.z);if(p.walked>.87){p.walked-=.87;eventFX('step',p)}}
}
function endRound(crowWins,reason,victim=null){
 if(result)return;
 result={crowWins,reason,victim};
 for(let p of players){
  p.won=p.crow===crowWins;
  if(p.won)p.score+=p.crow?4:1;
  p.vx=p.vz=0
 }
 finish(result)
}
function simulate(){
 if(rush){
  const wasCrow=human.crow;
  raid.level=options.level;
  result=(arcade?stepArcade:stepRush)(raid,controls,eventFX);
  tick=raid.tick;secured=raid.secured;
  if(human.crow!==wasCrow)refreshRole();
  if(result)finish(result);
  return;
 }
 if(result||tick>=limit)return;
 tick++;
 let inputs=players.map(p=>p===human?controls(p):p.crow?guardAI(p):runAI(p));
 players.forEach((p,i)=>advance(p,inputs[i]));
 stepPush(runners,inputs,tick,eventFX);
 let c=defender;
 c.center=hypot(c.x,c.z)<.9?min(48,c.center+1):0;
 if(c.center>=48)c.wind=0;
 else if(c.wind>0){
  c.wind--;
  if(c.wind===0){
   let v=nearest(c,false);
   c.reach=10;
   if(v){c.angle=atan2(v.x-c.x,v.z-c.z);eventFX('tag',v);return endRound(true,v===human?'The Crow tagged you':v.name+' was tagged',v)}
   c.recover=36;c.aiTag=0;eventFX('miss',c)
  }
 }else if(!c.recover&&inputs[c.index].tag){
  c.wind=6;let near=nearest(c);
  if(near)c.angle=atan2(near.x-c.x,near.z-c.z)
 }
 const arms=[[abs(c.x)<.28&&c.z>.55,c.z],[abs(c.x)<.28&&c.z<-.55,-c.z],[abs(c.z)<.28&&c.x>.55,c.x],[abs(c.z)<.28&&c.x<-.55,-c.x]];
 for(let i=0;i<4;i++){
  let [onArm,pos]=arms[i];
  if(onArm&&!crowLines[i]){
   if(!crowLineEnd[i]){
    crowLineProg[i]=max(crowLineProg[i],clamp((pos-.78)/2.87));
    if(pos>=3.65){crowLineEnd[i]=1;crowLineProg[i]=1;eventFX('lineEnd',c)}
   }
  }
 }
 if(hypot(c.x,c.z)<=1.05){
  for(let i=0;i<4;i++){
   if(crowLineEnd[i]&&!crowLines[i]){
    crowLines[i]=1;crowLineProg[i]=1;eventFX('line',c);
   }
  }
  if(crowLines[0]&&crowLines[1]&&crowLines[2]&&crowLines[3]&&eggs.includes(-1)){
   return endRound(true,'The Crow completed all 4 lines and returned to the nest');
  }
 }
 for(let p of players)if(!p.crow){
  if(inputs[p.index].wants&&!p.secured&&p.egg<0&&p.y===0&&hypot(p.x,p.z)<=.9000001){
   p.grab++;
   if(p.grab>=5){
    let id=eggs.indexOf(-1);
    if(id>=0){eggs[id]=p.index;p.egg=id;eventFX('grab',p)}
    p.grab=0
   }
  }else p.grab=0
 }
 for(let p of runners){
  if(p.egg>=0&&p.y===0&&dist(p,p.home)<=.65){
   p.hold++;
   if(p.hold>=8){p.secured=true;p.atHome=tick;p.egg=-1;p.hold=0;secured++;eventFX('home',p)}
  }else p.hold=0
 }
 if(secured===4)return endRound(false,'All four eggs are home');
 if(tick===limit)endRound(true,'Time’s up')
}

let audioCtx,trackAt=0,beat=0;
function unlock(){
 try{if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume()}catch{}
}
function tone(hz,to,dur=.1,vol=.12,wave='sine',delay=0,music=false){
 if(!audioCtx||!options.sound)return;
 let v=vol*(music?options.music:options.fx)/100;if(!v)return;
 let t=audioCtx.currentTime+delay,o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type=wave;o.frequency.setValueAtTime(hz,t);o.frequency.exponentialRampToValueAtTime(to,t+dur);
 g.gain.setValueAtTime(.00001,t);g.gain.exponentialRampToValueAtTime(v,t+.008);g.gain.exponentialRampToValueAtTime(.00001,t+dur);o.connect(g);g.connect(audioCtx.destination);o.start(t);o.stop(t+dur+.02)
}
function melody(seq,d=.1,vol=.18){seq.forEach((f,i)=>tone(f,f*1.004,.29,vol,'sine',i*d))}
function music(){
 if(!audioCtx||state!=='play'||!options.music||!options.sound||audioCtx.currentTime<trackAt)return;
 let notes=[0,7,12,7,0,4,7,9,-3,4,9,4,-3,4,7,9,-5,2,7,9,-5,2,7,2,-7,0,5,7,-7,0,4,7];
 let note=notes[beat%32],f=196*2**(note/12);
 tone(f,f,.245,.16,'triangle',0,true);
 if(beat%2===0)tone(115,55,.14,.27,'sine',0,true);
 if(beat%8===0)tone(f/2,f/2,.6,.24,'triangle',0,true);
 beat++;trackAt=audioCtx.currentTime+.18
}
function message(str,secs=1.2){$('message').textContent=str;noticeUntil=time+secs}
function eventFX(kind,p){
 if(kind==='fire'){
  if(p===human){tone(380,1040,.11,.13,'sine');tone(172,257,.08,.12,'triangle')}
  return;
 }
 if(kind==='bubble'||kind==='pop'){
  particles(p,kind==='bubble'?0x51e6ff:0xff92dc,12,1.1);
  if(p===human||dist(p,human)<2)tone(kind==='bubble'?220:820,kind==='bubble'?650:180,.11,.12);
  return;
 }
 if(kind==='hit'&&p===human){bubbleArt?.hit();tone(750,1060,.1,.12)}
 if(kind==='save'&&p===human){message('Teammate freed!',.85);melody([622,932],.09)}
 if(kind==='caught'&&p===human){message('Tag! +1',.8);melody([523,784],.08)}
 if(kind==='sweep')message('Everyone caught! Runners are back',1.3);
 if(kind==='convert'||kind==='rescue'){
  const saved=kind==='rescue';
  particles(p,saved?0x45ffe0:0xff3c57,22,1.35);
  if(p===human){
   melody(saved?[523,784,1047]:[660,440,294],.11,.22);
   message(saved?'Rescued! Run for eggs':blitz?'Crow for 8 seconds! Go tag!':'Crow! Tag to share the win',2);
  }else if(!blitz&&time>=noticeUntil)message(p.name+(saved?' is back!':' joined the Crows'),.9);
 }
 if(kind==='charge'){
  tone(320,780,.27,.075,'triangle');
  if(!human.crow&&p!==human&&dist(p,human)<PUSH_RADIUS+.55)message('Jump to dodge!',.4)
 }
 if(kind==='push'){particles(p,0x42ffe6,18,1.6);tone(255,65,.18,.2,'triangle')}
 if(kind==='boost'||kind==='bump'){
  particles(p,kind==='boost'?0xffdb54:0xa8ffff,12,1.2);
  if(kind==='boost'){melody([659,988,1318],.065);message(p===human?'Home boost!':p.name+' got a boost!',.85)}
  else if(p===human)message('Pushed!',.65)
 }
 if(arcade){
  const words={intercept:'Intercepted!',pass:'Pass!',fake:'Fake!',steal:'Stolen!',squeak:'Scared!',relay:'Long pass +3',jam:'Pad jammed!',trap:'Trapped!',angry:'Runaway!',hatch:'Hatched!',warp:'Shortcut!',power:'Power!',tag:'Tagged!'};
  if(words[kind]){
   tone(kind==='squeak'?1200:580,kind==='squeak'?1850:890,.13,.08);
   if(p===human||kind==='jam')message(words[kind],.85);
  }
 }
 if(kind==='grab'){particles(p,0xffc532,19);melody([587,880,1175],.062,p===human?.22:.064);if(p===human)message(arcade?'Got it!':'Got it! Back to '+p.home.name)}
 if(kind==='home'&&(!rush||p===human||(!blitz&&time>=noticeUntil))){particles(p,0x7bffb1,24);melody([784,988,1175,1568],.075);message((p===human?'You':p.name)+' secured an egg')}
 if(kind==='tag'){particles(p,0xff463b,22);tone(620,89,.23,.19,'triangle');tone(388,57,.32,.36,'sine',.07)}
 if(kind==='miss'&&(!rush||p===human)){tone(346,78,.22,.16,'triangle');if(p===human)message('Missed!',.55)}
 if(kind==='jump'||kind==='land'||kind==='step'){
  if(kind==='land'||kind==='step')particles(p,0xffe6b5,kind==='land'?6:2,.45);
  if(p!==human)return;
  if(kind==='jump')tone(265,710,.185,.12);
  else tone(kind==='land'?167:135,51,.12,kind==='land'?.29:.138,'triangle')
 }
 if(kind==='ping'){melody([784,1047],.095);message(p===human?'Signal sent!':p.name+' needs a distraction')}
 if(kind==='lineEnd'){particles(p,0xffd237,14,.9);tone(660,880,.14,.16);if(defender===human)message('Line end reached! Return to nest',1.3)}
 if(kind==='line'){let done=crowLines.filter(Boolean).length;particles(p,0x1fe87a,22,1.1);melody([587,784,1047],.06,.2);message(done>=4?'All 4 Crow lines GREEN!':'Crow line '+done+'/4 GREEN!',1.5)}
 if(kind==='boundary'&&p===human)message('Court boundary',.5)
}
function setText(id,t){let el=$(id);if(el.textContent!==t)el.textContent=t}
function drawHud(){
 let p=human,c=defender,distC=dist(p,c),d=hypot(p.x,p.z),left=Math.ceil((limit-tick)/60),hint='',amt=0;
 setText('timer',floor(left/60)+':'+String(left%60).padStart(2,'0'));$('timer').style.color=left<=10?'#ff7559':'white';
 const crowCount=rush?players.filter(v=>v.crow).length:1;
 const available=eggs.includes(-1);
 if(blitz){
  const phase=phaseAt(tick), elapsed=tick-phase*PHASE;
  setText('round',phases[phase]);
  const banner=state==='play'&&phase>0&&elapsed<125;
  show('blitzBanner',banner);
  if(banner)setText('blitzBanner',phase===1?'Wall bounce!':'Triple bubbles!');
  if(shotClock!==phase){shotClock=phase;if(phase)melody([523,659,784,1046],.1,.18)}
 }
 if(rush)drawRadar($('radar'),arcade?players.filter(q=>!concealed(raid.a,q,p)):players,p,yaw,available,raid?.a);
 let text=blitz?'<b class="runPoints">Eggs '+(secured*2)+'</b> · <b class="countCrows">Tags '+raid.captures+'</b>':rush?icon('egg')+' '+secured+'/'+GOAL+' <b class="countCrows">'+crowCount+' Crows</b>':icon('egg')+' '+eggs.filter(i=>i===-1).length+' left&nbsp; '+runners.map(r=>'<b class="'+(r.secured?'safe':r.egg>=0?'carry':'')+'">'+r.home.name+(r.secured?'✓':r.egg>=0?'•':'')+'</b>').join('');
 if(!arcade&&$('eggs').dataset.old!==text){$('eggs').innerHTML=text;$('eggs').dataset.old=text}
 let countdown=state==='count',runner=!p.crow;
 if(runner){
  const cooldown=Math.max(p.pushCD,p.shield);
  const label=p.charge?'GO!':cooldown?(cooldown/60).toFixed(1)+'s':'Push';
  setText('push',label.toUpperCase());setText('pushLabel',label);
  $('push').classList.toggle('charging',!!cooldown);
 }
 $('guide').hidden=!countdown;$('cue').hidden=!countdown&&!(state==='play'&&tick<30);setText('cue',countdown?Math.ceil(startAt):'GO!');
 $('message').hidden=state!=='play'||time>=noticeUntil||(blitz&&!$('blitzBanner').hidden);
 $('danger').style.opacity=p.crow||c.recover||c.center>=48?0:clamp(1.55-distC)*.89;
 let to=p.egg>=0?p.home:origin;
 if(rush){
  const gap=players.reduce((best,v)=>v.crow===p.crow||(!p.crow&&v.recover)?best:min(best,dist(p,v)),Infinity);
  $('danger').style.opacity=p.crow||p.grace||d<1.4?0:clamp(2.05-gap)*.66;
  if(p.crow){
   if(p.recover)hint='Tag ready in '+(p.recover/60).toFixed(1)+'s';
   else if(p.center>=60)hint='Leave the nest to tag';
   else if(p.wind)hint='Tagging!';
   else if(tick<180)hint='Runners shielded · '+Math.ceil((180-tick)/60)+'s';
   else if(gap<=TAG_RANGE&&!players.some(v=>!v.crow&&!v.grace&&v.y<=.39&&hypot(v.x,v.z)>=1.4&&dist(v,p)<=TAG_RANGE))hint='Find an unshielded runner';
   else hint=gap<=TAG_RANGE?'Tag now!':blitz?'Bubble a runner, then tag!':'Catch '+(SEATS-crowCount)+' runners';
  }else if(p.egg>=0){
   hint=p.hold?'Banking egg…':'Home '+p.home.name+' · '+dist(p,p.home).toFixed(1)+' m';
   amt=p.hold/8;
  }else if(d<=1 && available){
   hint=blitz?'Picking up egg…':p.grab?'Grabbing!':touchMode()?'Tap Grab':'Hold '+keyName(binds.grab)+' to grab';
   amt=p.grab/5;
  }else{
   const next=max(...eggs.filter(v=>v< -1));
   hint=available?'Nest · '+d.toFixed(1)+' m':Number.isFinite(next)?'Next egg in '+Math.ceil((-next-1)/60)+'s':'Cover the carriers';
  }
  if(!p.crow&&crowCount===SEATS-1&&p.egg<0)hint=available?'Last runner! Get an egg':'Last runner! Wait for an egg';
  if(!p.crow&&p.grace)hint+=(blitz?' · Tag safe ':' · Shield ')+Math.ceil(p.grace/60)+'s';
  if(!p.crow&&!p.grace&&p.egg>=0&&(secured%RESCUE===RESCUE-1||crowCount===SEATS-1)&&crowCount>(blitz?4:2))hint+=' · Rescue!';
  if(blitz){
   if(p.trapped){hint='Bubbled! Free in '+(p.trapped/60).toFixed(1)+'s';amt=0}
   else if(!p.hold&&!p.grab)amt=clamp(1-p.reload/RELOAD);
   if(p.crow&&!p.captain)setText('role','Crow · '+Math.ceil(Math.max(0,p.returnAt-tick)/60)+'s');
   $('act').classList.toggle('cooling',!!p.trapped||p.reload>RELOAD-8);
   if(!p.trapped&&!p.hold&&!p.grab&&players.some(q=>q.crow===p.crow&&q.trapped&&dist(q,p)<4))hint='Shoot to free a friend!';
  }
 }else if(p.crow){
  if(c.center>=48)hint='Leave the nest to tag again';
  else if(c.wind)hint='Tagging!';
  else if(c.recover){hint='Recovering';amt=1-c.recover/36}
  else if(nearest(c,false))hint='Tag now!';
  else if(c.center){hint='Keep moving';amt=1-c.center/48}
  else{let lc=crowLines.filter(Boolean).length,ret=crowLineEnd.some((v,i)=>v&&!crowLines[i]);hint=ret?'Return to nest to turn line GREEN! ('+lc+'/4)':lc<4?'Visit red line end & return to nest ('+lc+'/4 green)':'All 4 lines GREEN! Tag a runner';amt=lc/4}
 }else if(p.egg>=0){
  let home=dist(p,p.home);
  if(p.hold){hint='Securing egg…';amt=p.hold/8}
  else hint='Return to '+p.home.name+'  ·  '+home.toFixed(1)+' m';
 }else if(p.secured)hint='Egg safe! Help distract the Crow';
 else if(d<=.9){hint=p.grab?'Grabbing!':touchMode()?'Tap Grab':'Press '+keyName(binds.grab)+' to grab';amt=p.grab/5}
 else hint=(d<1.8?(touchMode()?'Tap Grab':'Press '+keyName(binds.grab)):'Reach the nest')+'  ·  '+d.toFixed(1)+' m';
 if(arcade){
  const info=arcadeHud(p);to=info.goal;hint=info.hint;amt=0;
 }
 $('prompt').hidden=countdown||state==='end';setText('hint',hint);$('fill').style.width=(100*amt)+'%';
 let target=$('target');target.hidden=arcade?(!runner||!to||dist(p,to)<1||countdown||raid.a.event===2&&!p.s.vision):!runner||p.secured||(rush&&p.egg<0&&!available)||dist(p,to)<1.29||countdown;
 if(!target.hidden){
  let j=project(to.x,.7,to.z);
  let off=j.behind||j.x<40||j.x>innerWidth-40||j.y>innerHeight*.78||j.y<92;
  let ang=atan2(to.x-p.x,to.z-p.z)-yaw;
  let side=sin(ang),front=-cos(ang);
  target.style.left=(off?innerWidth*(.5+.397*side):j.x)+'px';target.style.top=(off?innerHeight*(.47-.271*front):j.y)+'px';
  let a=off?['↑','↗','→','↘','↓','↙','←','↖'][(round(atan2(side,front)*4/PI)+8)%8]+' ':'';
  if(arcade&&Number.parseFloat(target.style.top)<130&&Math.abs(Number.parseFloat(target.style.left)-innerWidth/2)<110)target.style.top='142px';
  setText('target',a+(p.egg>=0?'Home '+p.home.name:arcade?to.s?'Help':to.baby?'Chick':arcade.mode==='chaos'?kinds[to.type]:'Egg':'Nest'))
 }
}


let previous='',closing=null,keys=new Set(),joy={x:0,z:0},finger={},pressed={},savedStyle=null,rebinding=null,tapGrabUntil=0;
const touchMode=()=>matchMedia('(pointer:coarse),(max-width:760px)').matches;
const defaultKeys={up:'KeyW',left:'KeyA',down:'KeyS',right:'KeyD',sprint:'ShiftLeft',jump:'Space',grab:'KeyE',signal:'KeyQ',push:'KeyF',view:'KeyC'};
let binds=read('keys',defaultKeys);
 // Preserve older layouts that already assigned F to another action.
 if(Object.keys(binds).some(k=>k!=='push'&&binds[k]===binds.push)){
  binds.push=[...'FRGTYUBVHNJKLM'].map(k=>'Key'+k).find(k=>!Object.values(binds).includes(k));
 }
function keyName(k){return k.replace('Key','').replace('Digit','').replace('ShiftLeft','Shift').replace('ShiftRight','R Shift').replace('Arrow','')}
function bind(id,fn){$(id).onclick=fn}
function show(id,on){$(id).hidden=!on}
function clearKeys(){keys.clear();pressed={};joy.x=joy.z=0;finger={};tapGrabUntil=0;$('stick').firstElementChild.style.transform='none'}
function controls(p){
 const down=k=>keys.has(binds[k])||keys.has(k);
 let x=Number(down('right')||keys.has('ArrowRight'))-Number(down('left')||keys.has('ArrowLeft'))+joy.x;
 let z=Number(down('down')||keys.has('ArrowDown'))-Number(down('up')||keys.has('ArrowUp'))+joy.z;
 let sprint=blitz||down('sprint')||keys.has('ShiftRight')||hypot(joy.x,joy.z)>.66;
 let len=max(1,hypot(x,z)),v=(p.crow?4.8:p.egg>=0?3.6:sprint?4.2:2.74)/len;
 if(pressed.jump||p.egg>=0||p.secured)tapGrabUntil=0;
 let autoGrab=!p.crow&&p.egg<0&&!p.secured&&performance.now()<tapGrabUntil;
 let out={pass:!!pressed.grab&&p.egg>=0,power:pressed.power,dx:(cos(yaw)*x+sin(yaw)*z)*v,dz:(-sin(yaw)*x+cos(yaw)*z)*v,wants:down('grab')||autoGrab,jump:pressed.jump,tag:pressed.jump||pressed.grab,push:!!pressed.push,ping:pressed.signal||false};
 if(blitz){
  out.fire=!!(down('grab')||pressed.grab||keys.has('mouseFire')||pressed.mouseFire);
  out.aim=wrap(yaw+PI);
  out.tag=pressed.jump;out.wants=out.pass=false;
 }
 pressed={};return out
}
function orient(){
 if(rush&&human.crow){
  const prey=players.filter(p=>!p.crow).sort((a,b)=>dist(human,a)-dist(human,b))[0];
  if(prey)yaw=atan2(human.x-prey.x,human.z-prey.z)
 }
 else if(human.crow)yaw=human.axis==='z'?(human.z<0?PI:0):(human.x<0?-PI/2:PI/2);
 else{let to=arcade?(objective(raid.a,human,players)||origin):human.egg>=0?human.home:origin;yaw=atan2(human.x-to.x,human.z-to.z)}
 pitch=rush?.64:options.night?.315:.47;zoom=rush?5.6:4.08
}
function closeDialog(){let cb=closing;closing=null;rebinding=null;show('modal',false);if(cb)cb()}
function dialog(title,content,close,style=''){
 $('dialog').className='panel';clearKeys();closing=close;
 $('dialog').innerHTML=(close?'<button class="square" id="close" aria-label="Close">'+icon('cross')+'</button>':'')+'<h1 id="dialogTitle" class="'+style+'">'+title+'</h1>'+content;
 show('modal',true);$('dialog').scrollTop=0;
 if(close)bind('close',closeDialog)
}
function dismiss(){show('modal',false);closing=null}
const btn=(id,t,b='')=>'<button class="action '+b+'" id="'+id+'">'+t+'</button>',ghost=(id,t)=>'<button class="ghost" id="'+id+'">'+t+'</button>';
function segmented(id,list,val){return '<div class="seg">'+list.map((s,i)=>'<button class="'+(i===val?'selected':'')+'" aria-pressed="'+(i===val)+'" data-group="'+id+'" data-val="'+i+'">'+s+'</button>').join('')+'</div>'}
function field(t,inner){return '<div class="field"><strong>'+t+'</strong>'+inner+'</div>'}
function choose(parent,fn){for(let b of $(parent).querySelectorAll('button[data-group]'))b.onclick=()=>fn(b.dataset.group,+b.dataset.val)}
function wardrobe(){
 state='custom';menuDirty=true;show('menu',false);show('tools',false);show('wardrobe',true);
 function swatches(id,list,titles){
  return '<div class="swatches">'+list.map((c,i)=>'<button title="'+titles[i]+'" aria-label="'+titles[i]+'" aria-pressed="'+(cfg[id]===i)+'" class="swatch '+(cfg[id]===i?'selected':'')+'" style="background:#'+c.toString(16).padStart(6,'0')+'" data-group="'+id+'" data-val="'+i+'">'+(cfg[id]===i?icon('check'):'')+'</button>').join('')+'</div>'
 }
 let top=$('wardrobe').scrollTop;
 $('wardrobe').innerHTML='<h1>Customize</h1><button class="square" id="cancelLook" aria-label="Cancel">'+icon('cross')+'</button>'+
 segmented('gender',['Boy','Girl'],cfg.gender)+
 field('Skin tone',swatches('skin',complexions,['Honey','Caramel','Cinnamon','Cocoa','Peach']))+
 field('Hair style',segmented('cut',['Quiff','Curls','Bob','Ponytail'],cfg.cut))+
 field('Hair color',swatches('hair',hairs,['Brown','Black','Auburn','Blond','Plum']))+
 field('Glasses',segmented('glasses',['None','Blue','Black'],cfg.glasses))+
 field('Facial hair',segmented('beard',['None','Beard'],cfg.beard))+
 field('Outfit',swatches('top',jerseys,['Gold','Teal','Red','Blue','Purple','Pink']))+btn('apply',icon('check')+'Save look');
 $('wardrobe').scrollTop=top;
 choose('wardrobe',(key,v)=>{
  if(key==='gender'&&cfg.gender!==v)Object.assign(cfg,v?{cut:3,top:1,beard:0,glasses:0}:{cut:0,top:0,beard:0,glasses:1});
  cfg[key]=v;changeHero();wardrobe()
 });
 bind('apply',()=>{save('hero',cfg);mainMenu()});bind('cancelLook',cancelLook)
}
function cancelLook(){cfg=savedStyle;changeHero();mainMenu()}
function mainMenu(){
 blitz=false;arcade=null;drawArcade(null);rush=false;raid=null;configureCourt(false);
 dismiss();state='menu';menuScene=true;menuDirty=true;dragAngle=-.36;clearKeys();
 for(let id of ['menu','spin','tools','bg'])show(id,true);
 for(let id of ['hud','wardrobe'])show(id,false);
 $('veil').classList.remove('play');for(let p of players)showCharacter(p.rig,false);showCharacter(hero,true);
 for(let e of fx)e.a.removeFromParent();fx=[];court.visible=false;resize()
}
const profile=read('arcade',initial);
let arcade=null,receipt='',selection={mode:'chaos',map:'candy',event:-1};
const drawArcade=arcadeView({court,group,ball,box,egg,circle,hoop,basic});
function arcadeMenu(online=false){
 const {mode:m,map,event}=selection;
 if(online&&m==='escape'){selection.mode='chaos';return arcadeMenu(true)}
 const choices=Object.entries(modes).filter(([id])=>!online||id!=='escape');
 const optionsFor=(list,selected)=>Object.entries(list).map(([id,title])=>'<option value="'+id+'" '+(id==selected?'selected':'')+'>'+title+'</option>').join('');
 dialog(online?'Host Arcade':'Arcade',
 '<div class="arcModes">'+choices.map(([id,[name]],i)=>'<button data-mode="'+id+'" aria-pressed="'+(id===m)+'"><i style="--egg:'+['#fb6b84','#7dfcd3','#b995ff','#ffda51','#71dfff','#ffb563','#ff849e'][i]+'"></i>'+name+'</button>').join('')+'</div>'+
 '<p id="mission">'+modes[m][1]+'</p><div class="arcSelect"><label>Arena<select id="arena">'+optionsFor(Object.fromEntries(Object.entries(maps).map(([id,v])=>[id,v[0]])),map)+'</select></label>'+
 (m==='chaos'?'<label>First event<select id="firstEvent"><option value="-1">Surprise me</option>'+optionsFor(events,event)+'</select></label>':'')+
 '</div><p id="terrainInfo">'+maps[map][1]+'</p>'+
 (online?'<input id="hostName" placeholder="Your name" aria-label="Your name" maxlength="16" value="'+escapeText(read('online',{name:''}).name)+'">':'')+
 '<div class="arcRow">'+btn('startArc',online?'Create room':m==='traitor'?'Play traitor':'Play '+modes[m][0])+
 (!online&&!['king','heist','escape'].includes(m)?btn('arcCrow','Crow','blue'):'')+'</div>'+
 (!online&&m==='traitor'?ghost('innocent','Play honest runner'):'')+
 '<div class="arcRow">'+ghost('arcHelp','Field guide')+ghost('arcShop','Lv '+(1+floor(profile.xp/100))+' · '+profile.coins+' shells')+'</div>',
 online?()=>friends():setup,'gold');
 $('dialog').classList.add('arcade');
 const back=()=>arcadeMenu(online);
 for(const b of $('dialog').querySelectorAll('[data-mode]'))b.onclick=()=>{
  if(online)save('online',{name:nickname($('hostName').value)});
  selection.mode=b.dataset.mode;back()
 };
 $('arena').onchange=e=>{selection.map=e.target.value;setText('terrainInfo',maps[selection.map][1])};
 if($('firstEvent'))$('firstEvent').onchange=e=>selection.event=+e.target.value;
 function start(crow=false,innocent=false){
  if(online){
   const name=nickname($('hostName').value);
   if(!name){$('hostName').placeholder='Enter your name first';$('hostName').focus();return}
   save('online',{name});openRoom(randomID(6),name,true,true,{...selection});return;
  }
  arcade={...selection,innocent};dismiss();newMatch(crow?'hunt':'rush');
 }
 bind('startArc',()=>start());
 if($('arcCrow'))bind('arcCrow',()=>start(true));
 if($('innocent'))bind('innocent',()=>start(false,true));
 bind('arcHelp',()=>arcHelp(back));bind('arcShop',()=>shopMenu(back));
}
function arcHelp(back){
 dialog('Field guide',
 '<p>Hold Grab near an egg. Tap Grab again to pass to a teammate. Catches are automatic. Jump for high passes. Long passes earn an extra point on delivery.</p>'+
 '<p>Signal fakes a throw and calms living eggs. A traitor uses Signal to destroy a carried egg, leave a decoy and jam a nearby pad for 5s.</p>'+
 '<p>Gold scores triple. Blue leaves ice. Red explodes. Purple hides you. Green needs a second runner nearby. Rainbow grants a random boost. Lead chicks home.</p>'+
 '<p>Crows tag to stun and force drops. Use 1–5 or tap a power to dash, send a decoy, set a trap, see hidden carriers or knock runners away.</p>'+
 '<p>In King and Heist, hold Grab near rivals to steal. In Escape, each wave lasts 15s. Reach wave 3 to win a streak.</p>',back);
}
function shopMenu(back){
 const task=daily();
 dialog('Shell shop','<p>Level '+(1+floor(profile.xp/100))+' · '+profile.xp+' XP · '+profile.coins+' shells<br>Win streak '+profile.streak+' · Best '+profile.bestStreak+'</p>'+
 '<small>Daily · '+task.goal+' · '+(profile.day===task.day?(profile.done?'Complete':profile.progress+' so far'):'0 so far')+'</small>'+
 shop.map(([label,price,id],i)=>'<button class="ghost" id="item'+i+'">'+label+' · '+(Object.values(profile.wear).includes(id)?'Remove':profile.owned.includes(id)?'Equip':price+' shells')+'</button>').join('')+
 '<p>'+profile.badges.join(' · ')+'</p><small>Best scores · '+Object.entries(profile.best).map(([k,v])=>escapeText(modes[k]?.[0]||k)+' '+v).join(' · ')+'</small>',back);
 shop.forEach(([label,price,id],i)=>{
  $('item'+i).disabled=!profile.owned.includes(id)&&price>profile.coins;
  bind('item'+i,()=>{
   if(!profile.owned.includes(id)){profile.coins-=price;profile.owned.push(id)}
   const key=label.split(' ')[1];
   profile.wear[key]=profile.wear[key]===id?'':id;
   save('arcade',profile);shopMenu(back);
  });
 });
}
function extras(){
 if(blitz)return '';
 let html='<p>'+receipt+'</p>';
 if(!arcade)return html;
 if(arcade.mode==='king')html+='<p>'+players.filter(q=>q.won).map(q=>escapeText(q.name)).join(' · ')+'</p>';
 if(raid.spy>=0)html+='<p>Traitor · '+escapeText(players[raid.spy].name)+'</p>';
 return html+awards(players).map(o=>'<small>'+o.title+' · '+escapeText(o.name)+'</small>').join('');
}
function arcadeHud(p){
 const a=raid.a,e=a.items[p.egg],goal=objective(a,p,players),spy=p.index===raid.spy;
 let text=a.mode==='king'?'Held '+(p.s.held/60).toFixed(1)+'s · Best '+(max(...a.stats.map(s=>s.held))/60).toFixed(1)+'s':
  a.mode==='heist'?'A '+a.team[0]+' · D '+a.team[1]:a.mode==='escape'?'Wave '+a.wave:secured+' / '+a.goal;
 setText('eggs',text);$('eggs').dataset.old='';
 setText('role',spy?'Traitor':p.crow?'Crow':a.mode==='king'?'Challenger':'Runner '+p.home.name);
 setText('act',p.crow?'TAG':e?['king','escape'].includes(a.mode)?'HOLD':e.type===4?'PAIR':'PASS':'GRAB');
 $('act').setAttribute('aria-label',$('act').textContent);
 let hint=spy?'Signal near a pad to jam it':p.crow?'Tag runners · Intercept passes':e?'Return to '+p.home.name:'Hold Grab near an egg';
 if(e&&a.mode==='chaos')hint=kinds[e.type]+' · '+(e.needs?'Wait for help':e.fuse?'Boom in '+Math.ceil(e.fuse/60)+'s':hint);
 if(e&&a.mode==='living')hint=e.mood+' · '+(e.mood==='Angry'?'Signal to calm':hint);
 if(a.mode==='heist'&&!e)hint='Raid '+(p.team?'A':'D')+' · Hold Grab to steal';
 if(a.mode==='king')hint=e?'Keep moving! Jump to dodge':'Hold Grab to steal';
 if(a.mode==='protect'&&!p.crow)hint=e?'Lead your chick to '+p.home.name:'Grab a chick';
 if(a.mode==='escape'&&!e)hint='Dodge the flock · Bank for shields';
 if(goal?.s&&!p.crow)hint='Stay close to lift the giant';
 if(!p.crow&&e&&a.jam[p.home.i])hint='Pad jammed · '+Math.ceil(a.jam[p.home.i]/60)+'s';
 if(p.recover)hint='Tag recharge · '+(p.recover/60).toFixed(1)+'s';
 if(p.s.freeze)hint='Stunned!';
 const effect=p.s.ghost?'Invisible':p.s.vision?'Vision':p.s.haste?'Speed':p.grace&&!p.crow?'Shield':'';
 if(effect)hint+=' · '+effect;
 setText('arcNotice',a.event>=0?events[a.event]+' · '+Math.ceil((a.until-tick)/60)+'s':
  a.map==='space'?(floor(tick/360)%2?'Normal gravity':'Low gravity'):maps[a.map][0]);
 $('blackout').hidden=a.event!==2||!!p.s.vision;
 if(a.mode==='escape'){setText('timer',floor(tick/60)+'s');$('timer').style.color='white'}
 if(p.crow)for(const [i,name] of powers.entries()){
  const b=$('power'+i);b.disabled=!!p.s.cd[i];
  b.textContent=(i+1)+' '+(b.disabled?Math.ceil(p.s.cd[i]/60)+'s':name);
 }
 return {hint,goal};
}

function setup(){
 let choice=(id,name,d,i)=>'<button class="modeBtn '+(id==='quick'?'first':'')+'" id="'+id+'">'+icon(i)+'<span><strong>'+name+'</strong><small>'+d+'</small></span></button>';
 dialog('Choose a mode','<section class="rushCard blitzCard"><strong>Bubble Blitz <em>90 seconds</em></strong><p>Trap rivals and shoot friends free. Eggs score 2, tags score 1.</p><div>'+btn('blitzRun','Run & fire')+btn('blitzGuard','Guard & fire','blue')+'</div></section>'+btn('arcSolo','Arcade · 7 new modes','blue')+'<section class="rushCard"><strong>Crow Rush <em>12 players</em></strong><p>Bank '+GOAL+' eggs in 90 seconds. Tags turn runners into Crows. Every third egg can rescue two teammates.</p><div>'+btn('rush','Run for eggs')+btn('hunt','Play as Crow','blue')+'</div></section><small>Classic · One player and four bots</small>'+choice('quick','Runner','Steal one egg and get back home.','egg')+choice('crow','Crow','Guard the nest and tag a runner.','hand')+choice('match','Five rounds','Play every role and compete for points.','cup')+field('Court',segmented('night',['Sunset Court','Galaxy Court'],options.night)),()=>{});
 $('dialog').classList.add('modes');bind('arcSolo',()=>arcadeMenu());
 choose('dialog',(k,v)=>{options[k]=v;save('prefs',options);menuDirty=true;setup()});
 bind('blitzRun',()=>{dismiss();newMatch('blitz')});
 for(let a of ['quick','crow','match','rush','hunt','blitzGuard'])bind(a,()=>{dismiss();newMatch(a)})
}
function how(cb=()=>{}){
 let h=(i,a)=>'<div class="rule">'+icon(i)+'<div>'+a+'</div></div>';
 dialog('How to play',h('hand','<strong>Bubble Blitz</strong> · Drag to aim. Hold '+(touchMode()?'FIRE':'click or <kbd>'+keyName(binds.grab)+'</kbd>')+' to shoot. Gold targets are rivals. Green targets are trapped friends you can free. Jump to dodge shots. Shots bounce after 30 seconds and fire in threes after 60.')+
 h('egg','<strong>90-second battle</strong> · Run through the nest and take an egg home for 2 points. Four Crows chase you. A tag scores 1 point and turns a runner into a Crow for 8 seconds. Every third egg frees two recruits. Highest team score wins.')+
 h('team','<strong>Crow Rush</strong> · Two Crows roam the court. Touch a runner or use Tag to recruit them. Jump to dodge. Bank '+GOAL+' eggs in 90 seconds. Every third egg or a delivery by the last runner rescues up to two players.')+
 h('cup','<strong>Rush scoring</strong> · Get 2 points per egg, 1 per tag and 3 for a win. If you switch to the Crows, tag someone to share their win.')+
 h('eye','<strong>Radar</strong> · White is you, red is a Crow and blue is another runner. Follow gold to the nest or your letter. The nest and a brief shield protect runners from tags.')+
 h('egg','<strong>Classic runner</strong> · Hold '+(touchMode()?'Grab':'<kbd>'+keyName(binds.grab)+'</kbd>')+' at the nest for 0.3 seconds. Stand on your letter for 0.4 seconds. All four runners must bring an egg home.')+
 h('hand','<strong>Crow</strong> · Stay on the cross. '+(touchMode()?'Tap Tag':'Press <kbd>'+keyName(binds.jump)+'</kbd>')+' within the red ring. A tag or timeout wins the round. Staying in the nest blocks your tag after 0.8 seconds.')+
 h('jump',touchMode()?'Push the stick to its edge to sprint. Tap jump to dodge, or signal to distract the Crow.':'Move with <b>WASD</b> or arrows. Hold <b>'+keyName(binds.sprint)+'</b> to sprint. <b>'+keyName(binds.jump)+'</b> jumps over tags and <b>'+keyName(binds.signal)+'</b> signals a distraction.')+
 h('hand','<strong>Push</strong> · '+(touchMode()?'Tap Push':'Press <kbd>'+keyName(binds.push)+'</kbd>')+' to shove nearby runners. Jump out of a cyan ring to dodge. Push a carrier toward home for a boost! Recharges in 4 seconds.')+
 h('eye','Drag to look around. '+(touchMode()?'Tap the eye to face your goal.':'Scroll to zoom. Press <b>'+keyName(binds.view)+'</b> to face your goal. Hold <b>Tab</b> for scores.'))+
 '<small>Five rounds give each player one turn as Crow. A win gives the Crow 4 points or each runner 1 point.</small>'+btn('understood','Got it'),cb);
 bind('understood',closeDialog)
}
function preferences(cb=()=>{}){
 let row=(name,t)=>'<label class="row">'+name+t+'</label>',range=(id)=>'<input type="range" min="0" max="100" id="'+id+'" value="'+options[id]+'">';
 dialog('Settings',field('Crow difficulty',segmented('level',['Easy','Normal','Hard'],options.level))+field('Graphics',segmented('detail',['Performance','High'],options.detail))+field('Camera motion',segmented('motion',['Reduced','Normal'],options.motion))+row('Sound effects',range('fx'))+row('Music',range('music'))+ghost('remap','Keyboard controls')+btn('donePrefs','Done'),cb);
 choose('dialog',(k,v)=>{options[k]=v;save('prefs',options);resize();preferences(cb)});
 for(let k of ['music','fx']){$(k).oninput=e=>{options[k]=+e.target.value;save('prefs',options)};$(k).onchange=()=>tone(554,660,.19,.2,'sine',0,k==='music')}
 bind('remap',()=>remap(cb));bind('donePrefs',closeDialog)
}
function remap(cb){
 dialog('Controls',Object.entries({up:'Forward',left:'Left',down:'Back',right:'Right',sprint:'Sprint',jump:'Jump / tag',grab:'Grab',signal:'Signal',push:'Push',view:'Face goal'}).map(([k,t])=>'<div class="row">'+t+'<button id="key'+k+'"><kbd>'+keyName(binds[k])+'</kbd></button></div>').join('')+ghost('resetKeys','Reset keys')+btn('saveKeys','Done'),()=>{preferences(cb);if(!menuScene)legend()});
 for(let k of Object.keys(binds))bind('key'+k,()=>{remap(cb);rebinding=k;setText('key'+k,'Press a key')});
 bind('resetKeys',()=>{binds={...defaultKeys};save('keys',binds);remap(cb)});bind('saveKeys',closeDialog)
}
function legend(){
 let e=(k,v)=>'<span><kbd>'+k+'</kbd>'+v+'</span>',p=human;
 if(blitz){
  $('legend').innerHTML=e(['up','left','down','right'].map(k=>keyName(binds[k])).join(''),'Move')+e('Drag','Aim')+e('Click / '+keyName(binds.grab),'Fire')+e(keyName(binds.jump),p.crow?'Tag':'Jump')+(p.crow?'':e(keyName(binds.push),'<b id="pushLabel">Push</b>'))+e(keyName(binds.view),'Face goal');
  return;
 }
 $('legend').innerHTML=e(['up','left','down','right'].map(k=>keyName(binds[k])).join(''),'Move')+(p.crow?'':e(keyName(binds.sprint),'Sprint'))+e(keyName(binds.jump),p.crow?'Tag':'Jump')+(p.crow?'':e(keyName(binds.grab),'Hold to grab')+e(keyName(binds.signal),'Signal')+e(keyName(binds.push),'<b id="pushLabel">Push</b>'))+e('Drag','Look')+e(keyName(binds.view),'Face goal')
}
function nextRound(){
 clearKeys();resetRound();configureCourt(rush);dismiss();noticeUntil=0;previous='';
 world.visible=true;court.visible=true;menuScene=false;$('veil').classList.add('play');
 for(let e of fx)e.a.removeFromParent();fx=[];
 for(let id of ['menu','tools','spin','bg'])show(id,false);
 show('hud',true);for(let p of players)showCharacter(p.rig,true);
 initCamera();resize();lighting(arcade?Number(['space','haunted','rooftop'].includes(arcade.map)):options.night,false);refreshRole();
 state='count';startAt=3;acc=0;last=performance.now();tone(520,520,.15);
 drawHud()
}
function refreshRole(){
 show('powers',!!arcade&&human.crow);show('arcNotice',!!arcade);show('blackout',false);
 legend();
 let guard=human.crow;
 $('role').innerHTML=icon(guard?'hand':'egg')+(guard?'Crow':'Runner '+human.home.name);
 setText('round',mode==='match'?'Round '+(matchRound+1)+'/5':'Time');
 setText('guide',guard?'Run all 4 red lines start-to-end to turn them green & tag runners!':'Snatch an egg fast and return to '+human.home.name);
 $('jump').classList.toggle('tagButton',blitz&&guard);
 $('jump').setAttribute('aria-label',blitz&&guard?'Tag':'Jump');
 $('act').classList.remove('cooling');
 setText('act',guard?'TAG':'GRAB');$('act').setAttribute('aria-label',guard?'Tag':'Grab');show('ping',!guard);show('jump',!guard);show('push',!guard);
 if(rush){
  setText('round','Crow Rush');
  setText('guide',guard?'Tag runners to grow your flock':'Bank '+GOAL+' eggs together · Avoid the Crows');
  if(guard)tapGrabUntil=0;
  if(blitz){
   setText('round',phases[phaseAt(tick)]);
   setText('act','FIRE');$('act').setAttribute('aria-label','Fire bubbles');
   setText('guide',(touchMode()?'Hold FIRE':'Hold click or '+keyName(binds.grab))+' · Trap rivals or free friends');
   show('jump',true);
  }
  if(arcade){
   setText('round',modes[arcade.mode][0]);
   setText('guide',modes[arcade.mode][1]);
   if(!guard&&!['king','escape'].includes(arcade.mode))$('legend').innerHTML=$('legend').innerHTML.replace('Hold to grab','Grab / pass').replace('Signal','Signal / fake');
  }
 }
}
function board(){
 return [...players].sort((a,b)=>b.score-a.score).map(p=>'<div class="row" style="color:'+(p===human?'#ffd237':'white')+'"><span>'+p.name+' · '+(p.crow?'Crow':p.home.name)+'</span><span>'+p.score+' pts</span></div>').join('')
}
function standings(){
 if(net){roomMenu(true);return}
 if(state!=='play')return;
 state='scores';dialog('Standings',board()+btn('return','Resume'),resume);bind('return',closeDialog)
}
function resume(){dismiss();state=previous==='count'?'count':'play';previous='';last=performance.now();clearKeys()}
function pause(){
 if(net){roomMenu(false);return}
 if(state!=='play'&&state!=='count'&&state!=='paused')return;
 if(state!=='paused')previous=state;state='paused';
 dialog('Paused',btn('go','Resume')+ghost('rules','How to play')+ghost('prefs','Settings')+ghost('retry','Restart round')+ghost('quit','Main menu'),resume);
 bind('go',resume);bind('rules',()=>arcade?arcHelp(pause):how(pause));bind('prefs',()=>preferences(pause));bind('retry',nextRound);bind('quit',mainMenu)
}
function finish(r){
 receipt=blitz?'':reward(profile,arcade?.mode||mode,arcade?human:{score:human.score,won:human.won});
 save('arcade',profile);
 state='end';age=0;
 melody(human.won?[523,659,784,1047]:[392,349,294,196],.125,.24);
 for(let p of players)if(p.won)particles(p,0xffda25,17,1.6);
 if(r.victim){r.victim.y=0;r.victim.vy=0}
}
function showResult(){
 state='result';let won=human.won,match=mode==='match',more=match&&matchRound<4;
 let best=max(...players.map(p=>p.score)),title=result.crowWins?(rush?'Crows win!':'Crow wins!'):'Runners win!';
 let winners=players.filter(p=>p.score===best);
 let summary=match&&!more?'<p>'+(winners.length>1?'Joint winners · ':'Winner · ')+winners.map(p=>p.name).join(', ')+'</p>':'';
 if(rush)summary='<p>'+result.reason+'<br>'+human.score+' points · '+(won?'You won!':human.crow&&result.crowWins?'Tag a runner to share the win':'Try again')+'</p>';
 if(blitz){
  if(raid.captures===2*secured)title='Tie game!';
  summary='<p>'+result.reason+'<br>Your score · '+human.score+'</p>';
 }
 if(arcade)title=arcade.mode==='escape'?'Run complete':won?'You won!':'Round over';
 if(arcade)summary='<p>'+result.reason+' · '+human.score+' pts</p>';
 summary+=extras()+(arcade?ghost('swapArc','Change mode or arena'):'');
 dialog(match&&!more?'Final scores':title,rush?summary+btn('next','Play again')+ghost('menuAgain','Main menu'):summary+'<p>'+result.reason+'<br>'+secured+' / 4 eggs secured · '+(won?'You earned '+(human.crow?4:1)+' pt'+(human.crow?'s':''):'No points this round')+'</p>'+(match?board():'')+btn('next',more?'Next round':match?'Rematch':'Play again')+ghost('menuAgain','Main menu'),null,'gold');
 if(arcade)bind('swapArc',()=>{mainMenu();arcadeMenu()});
 bind('next',()=>{if(more){matchRound++;nextRound()}else newMatch(mode)});bind('menuAgain',mainMenu)
}
function soundIcon(){$('sound').innerHTML=icon(options.sound?'sound':'muted')}
bind('sound',()=>{options.sound=1-options.sound;save('prefs',options);soundIcon()});
bind('full',()=>{if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>{$('full').hidden=true})});
if(!document.fullscreenEnabled)$('full').hidden=true;
bind('custom',()=>{savedStyle={...cfg};wardrobe()});bind('blitz',()=>newMatch('blitz'));bind('play',setup);bind('how',()=>how());bind('gear',()=>preferences());
for(let i=0;i<5;i++)bind('power'+i,()=>{pressed.power=i+1;if(net)sendControl()});
bind('pause',pause);bind('resetView',orient);bind('score',standings);
onWin('pointerdown',unlock,{passive:true});
onWin('click',e=>{if(e.target.closest('button'))tone(533,724,.08,.091)});
onWin('keydown',e=>{
 unlock();let k=e.code;
 if(k==='Escape'){
  if(state==='custom')cancelLook();else if(!$('modal').hidden){if(closing)closeDialog()}else pause();return
 }
 if(rebinding){
  e.preventDefault();
  if(!/^(Key[A-Y]|Digit[0-9]|Space|ShiftLeft|ShiftRight)$/.test(k)||k==='KeyX')return;
  let prev=Object.keys(binds).find(b=>binds[b]===k);
  if(prev)binds[prev]=binds[rebinding];
  binds[rebinding]=k;save('keys',binds);
  for(let a in binds)$('key'+a).innerHTML='<kbd>'+keyName(binds[a])+'</kbd>';rebinding=null;return
 }
 if(net&&!$('modal').hidden)return;
 if(state!=='play'&&state!=='count')return;
 if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Tab',...Object.values(binds)].includes(k))e.preventDefault();
 if(k==='Tab'){if(!e.repeat)standings();return}
 keys.add(k);if(e.repeat)return;
 if(arcade&&human.crow&&/^Digit[1-5]$/.test(k)&&!Object.values(binds).includes(k))pressed.power=+k.slice(-1);
 for(let a in binds)if(k===binds[a])pressed[a]=true;
 if(k===binds.view)orient()
});
onWin('keyup',e=>{keys.delete(e.code);if(e.code==='Tab'&&(state==='scores'||net?.overlay==='stats'))closeDialog()});
onWin('blur',()=>{clearKeys();if(net){sendControl(true)}else if(state==='play'||state==='count')pause()});
$('game').onpointerdown=e=>{
 if(!['menu','custom','play','count'].includes(state)||!$('modal').hidden)return;
 try{$('game').setPointerCapture(e.pointerId)}catch{}
 const shoot=blitz&&(state==='play'||state==='count')&&e.pointerType==='mouse'&&e.button===0;
 if(shoot){keys.add('mouseFire');pressed.mouseFire=true;if(net)sendControl()}
 finger[e.pointerId]={type:'look',shoot,x:e.clientX,y:e.clientY}
};
$('game').onwheel=e=>{if(!menuScene)zoom=clamp(zoom+e.deltaY*.0025,2.4,5.6)};
$('touch').oncontextmenu=e=>e.preventDefault();
function joystick(e){
 let a=$('stick').getBoundingClientRect(),x=(e.clientX-a.left-a.width/2)/(.39*a.width),z=(e.clientY-a.top-a.height/2)/(.39*a.height),d=max(1,hypot(x,z));joy={x:x/d,z:z/d};
 if(hypot(joy.x,joy.z)>.45)tapGrabUntil=0;
 $('stick').firstElementChild.style.transform='translate('+joy.x*a.width*.31+'px,'+joy.z*a.height*.31+'px)'
}
for(let id of ['stick','act','jump','ping','push']){
 $(id).oncontextmenu=e=>e.preventDefault();
 $(id).onpointerdown=e=>{
  e.preventDefault();
  try{$(id).setPointerCapture(e.pointerId)}catch{}
  finger[e.pointerId]={type:id};
  if(id==='stick'){joystick(e);return}
  let key=id==='act'?(!blitz&&human?.crow?'jump':'grab'):id==='ping'?'signal':id;
  keys.add(key);pressed[key]=true;
  if(!blitz&&id==='act'&&!human?.crow)tapGrabUntil=performance.now()+240;
  if(id==='jump')tapGrabUntil=0;
  if(net)sendControl()
 };
}
onWin('pointermove',e=>{
 let f=finger[e.pointerId];if(!f)return;
 if(f.type==='look'){
  let dx=e.clientX-f.x,dy=e.clientY-f.y;f.x=e.clientX;f.y=e.clientY;
  if(menuScene)dragAngle+=dx*.011;
  else{yaw-=dx*.006;pitch=clamp(pitch+dy*.004,.055,.78)}
 }else if(f.type==='stick')joystick(e)
});
function release(e){
 let f=finger[e.pointerId];if(!f)return;delete finger[e.pointerId];
 if(f.shoot)keys.delete('mouseFire');
 if(f.type==='stick'){joy={x:0,z:0};$('stick').firstElementChild.style.transform='none'}
 else if(f.type==='act'){keys.delete('grab');keys.delete('jump')}else keys.delete(f.type==='ping'?'signal':f.type)
}
onWin('pointerup',release);onWin('pointercancel',release);


const SERVER_MODE=false;
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',validCode=s=>/^[A-HJ-NP-Z2-9]{6}$/.test(s);
const randomID=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>alphabet[v%32]).join('');
function directAuthority(code,onMessage,onDrop){
 // Run the clock independently of expensive rendering frames.
 let w,timer,local,started=false,disposed=false,pending=[];
 function fallback(){
  if(disposed||started||local)return;
  w?.terminate();
  local=createRoom(code,(i,m)=>queueMicrotask(()=>onMessage(i,m)),onDrop);
  timer=setInterval(()=>local.update(),1000/60);
  for(let [id,m] of pending)local.input(id,m);
  pending=[]
 }
 try{
  // Use a module worker so the host imports the same physics as solo play.
  w=new Worker(new URL('./roomWorker.js',import.meta.url),{type:'module'});
  w.onmessage=({data:d})=>{
   if(!started){started=true;pending=[]}
   if(d.drop)onDrop(d.to);else onMessage(d.to,d.data)
  };
  w.onerror=()=>{if(!started)fallback();else onMessage('self',{k:'closed',why:'The room stopped. Create a new room to play again.'})};
  w.postMessage({command:'init',id:code})
 }catch{fallback()}
 return {input(id,m){if(local)local.input(id,m);else{if(!started)pending.push([id,m]);w.postMessage({command:'in',id,m})}},
  disconnect(id){if(local)local.disconnect(id);else w.postMessage({command:'gone',id})},
  close(){disposed=true;clearInterval(timer);w?.terminate()}}
}
function connectRoom(start,onmessage,status,fail){
 let stopped=false,welcomed=false,ready=false,wire=null,peer=null,authority=null,radio=null,channel=null,mode='',announced=false;
 const code=start.code,host=start.create&&!SERVER_MODE,remoteID='eggrun2-'+code,tabID=randomID(18),clients=new Map(),locals=new Set();
 let lastSeen=Date.now(),trying=0,retry,checking,find,announce,heartbeat,timed,stage=0;
 const hello=()=>({...start,k:'hello',v:ROOM_VERSION});
 function finish(why){
  if(stopped)return;
  stop(false);fail(why)
 }
 function receive(m){
  if(stopped||!m||typeof m!=='object')return;
  if(m.k==='closed'||m.k==='reject'){finish(String(m.why||'Room closed.'));return}
  lastSeen=Date.now();
  if(m.k==='welcome'){
   if(m.code!==code||m.v!==ROOM_VERSION||!Number.isInteger(m.seat)||m.seat<0||m.seat>=SEATS)return finish('Room version mismatch.');
   ready=welcomed=true;trying=0;start.token=m.token;start.create=false;
   clearTimeout(timed);clearTimeout(retry);
   if(!host)status('link',mode)
  }
  if(ready)onmessage(m)
 }
 function relay(id,m){
  if(stopped)return;
  if(id==='self')return receive(m);
  if(locals.has(id)){radio?.postMessage({to:id,data:m});return}
  let c=clients.get(id);
  if(c?.open){if(c.dataChannel?.bufferedAmount>64000&&m.k==='state'&&m.phase==='play')return;try{c.send(m)}catch{}}
 }
 function drop(id){
  locals.delete(id);let c=clients.get(id);clients.delete(id);if(c)setTimeout(()=>c.close(),100)
 }
 function send(m){
  if(stopped||!ready&&m.k!=='hello')return;
  try{
   if(host)authority.input('self',m);
   else if(mode==='local')radio?.postMessage({from:tabID,data:m});
   else if(SERVER_MODE){if(wire?.readyState===1)wire.send(JSON.stringify(m))}
   else if(channel?.open)channel.send(m)
  }catch{}
 }
 function closeTransport(){
  clearTimeout(find);clearTimeout(announce);
  if(wire){let w=wire;wire=null;w.onclose=w.onerror=w.onmessage=null;w.close()}
  const old=peer;peer=null;channel=null;try{old?.destroy()}catch{}
 }
 function stop(grace=true){
  if(stopped)return;
  if(grace&&ready){
   if(host){for(let id of [...locals,...clients.keys()])relay(id,{k:'closed',why:'The host closed the room.'})}
   else send({k:'leave'})
  }
  stopped=true;clearInterval(heartbeat);clearInterval(checking);clearTimeout(retry);clearTimeout(timed);
  radio?.close();authority?.close();
  if(grace)setTimeout(closeTransport,120);else closeTransport()
 }
 function lost(why){
  if(stopped||host||retry)return;
  if(!welcomed)return finish(why);
  if(!trying)trying=Date.now();
  ready=false;closeTransport();status('lost',why);
  if(Date.now()-trying>15000)return finish('Unable to reconnect. Ask your host for a new room.');
  retry=setTimeout(()=>{retry=null;attempt()},1150)
 }
 function useSocket(){
  mode='server';let ws=wire=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/rooms/'+code);
  ws.onopen=()=>{if(wire===ws)send(hello())};
  ws.onmessage=e=>{if(wire!==ws||e.data.length>24000)return;try{receive(JSON.parse(e.data))}catch(err){console.error(err)}};
  ws.onclose=()=>{if(wire===ws)lost('Cannot reach the game server. Check your connection.')};
  ws.onerror=()=>{}
 }
 function startPeer(){
  if(stopped)return;
  if(!Peer||!window.RTCPeerConnection){
   if(host){status('link','local');return}
   lost('This browser cannot connect directly. Try Chrome or Edge.');return
  }
  if(!host)status('progress','Finding the room…');
  let current;
  try{current=peer=new Peer(host?remoteID:'eggrun2-guest-'+randomID(20),{secure:true,debug:0,pingInterval:5000})}
  catch{if(host)status('link','local');else lost('Could not start WebRTC. Try Chrome or Edge.');return}
  const isCurrent=()=>!stopped&&peer===current;
  function signalDown(){
   if(!isCurrent())return;
   if(host){
    announced=false;status('link','local');
    clearTimeout(announce);
    announce=setTimeout(()=>{
     if(!isCurrent())return;
     if(current.destroyed){if(!clients.size)startPeer();return}
     try{if(current.disconnected)current.reconnect()}catch{}
    },4300)
   }else if(!channel?.open)lost('Could not reach the room. Check your connection and code.')
  }
  current.on('error',err=>{
   if(!isCurrent())return;
   if(err.type==='unavailable-id'&&host){finish('Room code busy. Create a new one.');return}
   if(!host&&err.type==='peer-unavailable')return lost('Room not found. Check the code and ask the host to keep the game open.');
   if(['server-error','network','socket-error','socket-closed','browser-incompatible','ssl-unavailable','disconnected'].includes(err.type))signalDown();
   else if(!host&&!channel?.open)lost('Direct connection failed. Try another network or the server version.')
  });
  current.on('disconnected',signalDown);
  current.on('open',()=>{
   if(!isCurrent())return;
   if(host){announced=true;status('link','direct');return}
   if(channel?.open)return;
   stage=1;status('progress','Connecting to the host…');
   mode='direct';let c=channel=current.connect(remoteID,{reliable:true,serialization:'json'});
   if(!c)return lost('Cannot connect to the room. Check the code.');
   const pc=c.peerConnection;
   let candidates=0;
   if(pc){
    pc.addEventListener('icecandidate',e=>{if(e.candidate)candidates++});
    pc.addEventListener('signalingstatechange',()=>{
     if(channel!==c||ready||!pc.remoteDescription)return;
     stage=2;status('progress','Room found. Opening the game connection…')
    });
    pc.addEventListener('icegatheringstatechange',()=>{
     if(channel!==c||ready||pc.iceGatheringState!=='complete'||candidates)return;
     stage=3;status('progress','Waiting for a WebRTC route…')
    })
   }
   c.on('open',()=>{if(channel===c){stage=4;status('progress','Connected. Requesting a seat…');send(hello())}});
   c.on('data',m=>{if(channel===c)receive(m)});
   c.on('close',()=>{if(channel===c)lost('Connection interrupted.')});
   c.on('error',()=>{if(channel===c)lost('Could not reach the host.')})
  });
  current.on('call',c=>c.close());
  current.on('connection',c=>{
   if(!isCurrent()||!host||clients.size>=SEATS+3||c.serialization!=='json'){c.close();return}
   let id='rtc-'+randomID(18);clients.set(id,c);
   let first=true;
   const gone=()=>{if(clients.delete(id)&&!stopped)authority.disconnect(id)};
   c.on('data',m=>{
    if(!clients.has(id)||stopped)return;
    if(!m||typeof m!=='object'||JSON.stringify(m).length>1200||m.create){c.close();gone();return}
    first=false;authority.input(id,m)
   });
   c.on('close',gone);c.on('error',gone);setTimeout(()=>{if(first&&clients.has(id)){c.close();gone()}},9000)
  });
  if(host)setTimeout(()=>{if(isCurrent()&&!announced)status('link','local')},9000)
 }
 // A second tab on this origin can connect locally while offline. Other devices use WebRTC.
 if(!SERVER_MODE&&new URLSearchParams(location.search).get('direct')!=='1'&&typeof BroadcastChannel!=='undefined'){
  try{
   radio=new BroadcastChannel('egg-v2-'+code);
   radio.onmessage=e=>{
    let m=e.data;if(stopped||!m)return;
    if(host&&typeof m.from==='string'&&/^[A-Z2-9]{18}$/.test(m.from)){
     if(m.discover){radio.postMessage({to:m.from,here:true});return}
     if(m.data&&!m.data.create){
      if(m.data.k==='hello'&&locals.size<SEATS+3)locals.add(m.from);
      if(locals.has(m.from))authority.input(m.from,m.data)
     }
    }else if(!host&&m.to===tabID){
     if(m.here&&mode==='finding'){clearTimeout(find);mode='local';send(hello())}
     if(m.data&&mode==='local')receive(m.data)
    }
   }
  }catch{}
 }
 function attempt(){
  if(stopped)return;
  clearTimeout(timed);timed=setTimeout(()=>{if(!ready&&host)return finish('Room creation timed out. Please try again.');if(!ready)lost(stage===4?'The host did not respond. Ask them to reopen the room.':stage>=2?'Room found, but WebRTC could not connect. Try another network, or have everyone open the server version.':'Could not reach the room. Check the code and your connection.')},trying?3900:16500);
  if(SERVER_MODE){useSocket();return}
  if(host){
   authority=directAuthority(code,relay,drop);authority.input('self',hello());startPeer()
  }else if(radio){
   mode='finding';radio.postMessage({from:tabID,discover:true});find=setTimeout(()=>{mode='direct';startPeer()},380)
  }else startPeer()
 }
 heartbeat=setInterval(()=>{if(ready)send({k:'ping',t:Date.now()})},1600);
 checking=setInterval(()=>{
  if(stopped)return;
  if(!host&&ready&&Date.now()-lastSeen>4800)lost('Waiting for the room…');
  if(trying&&Date.now()-trying>16000)finish('Connection lost. Open the invite again to rejoin.');
 },900);
 queueMicrotask(attempt);
 return {send,stop}
}

let net=null;
const escapeText=s=>String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
function nickname(s){return String(s||'').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu,'').trim().slice(0,16)}
function trimHash(){try{history.replaceState(null,'',location.pathname+location.search)}catch{}}
function inviteURL(code){return location.protocol==='file:'?code:location.origin+location.pathname+'#room='+code}
function openInvite(){
 let code=location.hash.slice(6).toUpperCase();
 if(location.hash.startsWith('#room=')&&validCode(code)&&state==='menu'&&!net)friends(code)
}
onWin('hashchange',openInvite);
function friends(code='',why=''){
 let nick=read('online',{name:''}).name;
 let text='<div class="field"><strong><label for="nickname">Your name</label></strong><input type="text" maxlength="16" autocomplete="off" id="nickname" placeholder="Player name" value="'+escapeText(nick)+'"></div>';
 let join=field('<label for="joinCode">'+(code?'Room code':'Or join with a code')+'</label>','<div id="joinRow"><input type="text" maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="characters" placeholder="6 letters or digits" id="joinCode" value="'+escapeText(code)+'">'+btn('joinRoom','Join','blue')+'</div>');
 dialog(code?'Join a room':'Play with friends',
  '<p>2–12 players · Bots fill open seats</p>'+text+(code?'':btn('hostBlitz','Bubble Blitz · 12 players')+btn('hostArc','Host Arcade','blue')+btn('createRush',icon('team')+'Crow Rush · 12 players')+btn('createRoom','Classic · 5 players','blue'))+join+'<span role="status" id="joinInfo">'+escapeText(why)+'</span>'+
  (code?ghost('allRooms','Create a different room'):'')+'<div class="fine">'+(SERVER_MODE?'Live rooms run on this game server.':'Keep the host’s tab open. Online rooms use PeerJS to connect players directly. Share codes only with friends.')+'</div>',()=>{trimHash()});
 $('dialog').classList.add('friends');
 let submit=(creating,large=false,shooting=false)=>{
  let name=nickname($('nickname').value);
  if(!name){setText('joinInfo','Enter your player name first.');$('nickname').focus();return}
  let id=creating?randomID(6):$('joinCode').value.toUpperCase().replace(/[\s-]/g,'');
  if(!validCode(id)){setText('joinInfo','Use the six characters from the host’s room.');$('joinCode').focus();return}
  save('online',{name});openRoom(id,name,creating,large,null,shooting)
 };
 if(!code){bind('hostBlitz',()=>submit(true,true,true));bind('hostArc',()=>{save('online',{name:nickname($('nickname').value)});arcadeMenu(true)});bind('createRoom',()=>submit(true));bind('createRush',()=>submit(true,true))}else bind('allRooms',()=>{trimHash();friends()});
 bind('joinRoom',()=>submit(false));
 $('nickname').onkeydown=e=>{if(e.key==='Enter')submit(!code&&!$('joinCode').value)};
 $('joinCode').onkeydown=e=>{if(e.key==='Enter')submit(false)};
 $('joinCode').oninput=e=>{e.target.value=e.target.value.replace(/[\s-]/g,'').toUpperCase().slice(0,6)};
 if(!nick)$('nickname').focus()
}
bind('friends',()=>friends());
function releaseTeam(){
 if(!net?.team)return;
 for(let p of players)if(p.rig!==hero)disposeRig(p.rig);
 players=[];net.team=false;human=null;net.epoch=null
}
function networkHome(){
 if(!net)return;releaseTeam();
 options.night=net.localNight;show('roomTag',false);show('syncNote',false);$('hud').classList.remove('multiplayer');mainMenu()
}
function exitRoom(why='',voluntary=true){
 if(!net)return;
 let room=net;room.link?.stop(voluntary);clearInterval(room.sender);
 networkHome();net=null;trimHash();
 if(why)friends(room.seat===0||room.creating?'':room.code,why)
}
function openRoom(code,name,creating,large,config=null,shooting=false){
 if(net)return;
 const n=net={code,name,creating,seat:-1,epoch:null,seq:0,serial:0,localNight:options.night,kind:'pending',phase:'joining',table:null,team:false,frames:null,latency:null,overlay:'',lost:false};
 dialog(creating?'Opening room':'Joining room','<p>Room '+code+'</p><p id="joinProgress" role="status">Connecting…</p>'+ghost('cancelConnect','Cancel'),()=>exitRoom());
 bind('cancelConnect',closeDialog);
 n.link=connectRoom({code,create:creating,rush:large,arcade:config,blitz:shooting,name,look:{...cfg},night:options.night},
  m=>{if(n===net)incoming(m)},
  (kind,value)=>{
   if(n!==net)return;
   if(kind==='progress'&&$('joinProgress'))setText('joinProgress',value);
   if(kind==='link'){n.kind=value;refreshStatus()}
   if(kind==='lost'){n.lost=true;clearKeys();if(menuScene){setText('roomHint','Connection interrupted. Reconnecting…')}else syncNotice('Reconnecting to your room…')}
  },
  why=>{if(net===n)exitRoom(why,false)}
 );
 n.sender=setInterval(()=>{if(net===n)sendControl()},1000/30)
}
function refreshStatus(){
 let el=$('wireState');if(!net||!el)return;
 let hostLocal=net.kind==='local'&&net.seat===0;
 el.textContent=({pending:'Connecting…',local:hostLocal?'This browser only':'Local tab',server:'Game server',direct:'Online'})[net.kind];
 el.classList.toggle('off',hostLocal||net.kind==='pending');
 if($('roomIssue'))$('roomIssue').textContent=hostLocal?'Internet connection unavailable. Only tabs in this browser can join. Reconnecting…':''
}
function incoming(m){
 const n=net;
 if(m.k==='pong'){
  n.latency=clamp(Date.now()-m.t,0,9999);
  if(!menuScene)renderTag();return
 }
 if(m.k==='welcome'){
  n.lost=false;n.seat=m.seat;n.seq=0;n.lastInput=null;syncNotice('');return
 }
 if(m.k==='lobby'){
  if(!Array.isArray(m.people)||m.people.length!==(m.rush?SEATS:5)||m.code!==n.code||n.seat<0||n.seat>=m.people.length)return;
  if(!m.people.every(p=>p&&typeof p.name==='string'&&p.name.length<=16&&p.look&&typeof p.look==='object'))return;
  for(const p of m.people)p.look={...p.look,top:clamp(p.look.top|0,0,5),cut:clamp(p.look.cut|0,0,3),skin:clamp(p.look.skin|0,0,4),hair:clamp(p.look.hair|0,0,4),glasses:clamp(p.look.glasses|0,0,2),gender:+(p.look.gender===1),beard:+(p.look.beard===1)};
  m.rounds=m.rounds===1?1:5;
  n.table=m;n.rounds=m.rounds;n.phase=m.phase;
  if(m.phase==='lobby'){
   if(n.team)networkHome();n.overlay='';options.night=m.night===1?1:0;menuDirty=true;
   lobbyUI(m)
  }
  return
 }
 if(m.k==='state'&&n.table&&m.n>n.serial&&m.frames?.length===n.table.people.length&&m.frames.every(a=>Array.isArray(a)&&a.length===(n.table.blitz?31:n.table.rush?27:25)&&a.every(Number.isFinite))){
  if(!Array.isArray(m.order)||m.order.length!==m.frames.length||new Set(m.order).size!==m.frames.length||!m.order.every(i=>Number.isInteger(i)&&i>=0&&i<m.frames.length))return;
  if(!Number.isInteger(m.matchRound)||m.matchRound<0||m.matchRound>=n.rounds||!Array.isArray(m.eggs)||m.eggs.length!==4||!Number.isInteger(m.secured)||!Number.isInteger(m.tick))return;
  if(n.table.blitz&&(!Array.isArray(m.shots)||m.shots.length>128||!Number.isInteger(m.captures)||
    !m.shots.every(b=>Array.isArray(b)&&b.length===5&&b.every(Number.isFinite))))return;
  if(n.table.arcade){
   const a=m.arcade;
   if(!a||a.mode!==n.table.arcade.mode||a.map!==n.table.arcade.map||!Array.isArray(a.stats)||a.stats.length!==SEATS||
      !a.stats.every(st=>Array.isArray(st?.cd)&&st.cd.length===5)||!Array.isArray(a.items)||a.items.length>8||
      !Array.isArray(a.fx)||!Array.isArray(a.jam)||!Array.isArray(a.team)||!Number.isInteger(m.spy)||m.spy>=SEATS)return;
  }
  if(!Array.isArray(m.events)||m.events.length>64||!m.events.every(e=>Array.isArray(e)&&Number.isInteger(e[1])))return;
  n.serial=m.n;syncState(m)
 }
}
function lobbyUI(room){
 const n=net,host=n.seat===0,me=room.people[n.seat],count=room.people.filter(p=>!p.bot).length;
 let ready=room.people.every(p=>p.ready&&p.alive),allow=count>=2&&ready;
 const seats=room.people.map((p,i)=>{
  let person=!p.bot,name=escapeText(p.name),label=p.bot?'Bot':i===0?'Host':'';
  let color=jerseys[p.look?.top]||jerseys[0];
  return '<div class="seat '+(i===n.seat?'self ':'')+(p.bot?'bot':'')+'"><span class="whoIcon" style="'+(person?'background:#'+color.toString(16).padStart(6,'0'):'')+'">'+(person?escapeText(p.name.slice(0,1).toUpperCase()):icon('egg'))+'</span><span class="who">'+name+(i===n.seat?' (you)':'')+'</span><span class="tag">'+label+'</span>'+
  (person?'<span class="rdy '+(!p.ready||!p.alive?'wait':'')+'">'+(!p.alive?'Rejoining…':p.ready?'Ready':'Waiting')+'</span>':'<span class="rdy" style="color:#adbfdd">Open seat</span>')+'</div>'
 }).join('');
 let opt=(value,name,chosen)=>'<option value="'+value+'" '+(chosen===value?'selected':'')+'>'+escapeText(name)+'</option>';
 let crows=opt(-1,'Random player',room.first)+room.people.map((p,i)=>p.bot?'':opt(i,p.name,room.first)).join('')+(count<room.people.length?opt(-2,'A bot',room.first):'');
 const config=validArcade(room.arcade,true);
 const soloRoles=['king','heist'].includes(config?.mode);
 let panel='<div id="gameSetup"><label>Court<select id="mapPick">'+opt(0,'Sunset Court',room.night)+opt(1,'Galaxy Court',room.night)+'</select></label><label>Match<select id="lenPick" '+(room.rush?'disabled':'')+'>'+(room.rush?opt(1,config?modes[config.mode][0]:room.blitz?'Bubble Blitz':'Crow Rush',1):opt(5,'5 rounds',room.rounds)+opt(1,'1 round',room.rounds))+'</select></label><label class="firstCrow" '+(soloRoles?'hidden':'')+'>First Crow<select id="crowPick">'+crows+'</select></label></div>';
 let starting=room.first===-2?'A bot':room.first===-1?'Random player':room.people[room.first]?.name;
 let info=room.reason||(count<2?'Invite a friend to start.':!ready?(host?'Waiting for everyone to get ready.':me.ready?'Waiting for the other players.':'Ready up to let the host start.'):'Everyone is ready!');
 const oldScroll=$('dialog').scrollTop;
 dialog(config?modes[config.mode][0]:room.blitz?'Bubble Blitz':room.rush?'Crow Rush':'Friends room',
  '<div class="invite"><div><small>Room code</small><button title="Copy room code" id="roomCode">'+n.code+'</button></div><button id="invite" class="ghost">'+icon('copy')+(location.protocol==='file:'?'Copy code':'Copy invite')+'</button></div>'+
  '<input hidden readonly id="inviteFail"><div id="roomStatus"><span>'+count+' / '+room.people.length+' players</span><em id="wireState"></em></div><div class="seats">'+seats+'</div>'+
  (config?'<div class="rushRules">'+maps[config.map][0]+' · '+modes[config.mode][1]+'</div>':room.blitz?'<div class="rushRules">90 seconds · Shoot rivals to trap them or friends to free them. Eggs score 2, tags score 1.</div>':room.rush?'<div class="rushRules">Two Crows start. Tags switch teams. Bank '+GOAL+' eggs to win. Every third egg rescues up to two runners.</div>':'')+
  (host?panel:'<div class="fine">'+(room.night?'Galaxy Court':'Sunset Court')+' · '+room.rounds+(room.rounds===1?' round':' rounds')+(soloRoles?'':' · First Crow · '+escapeText(starting))+'</div>')+
  '<div id="roomHint" role="status">'+escapeText(info)+'</div><small id="roomIssue"></small>'+
  (host?btn('beginOnline',icon('play')+'Start match'):btn('readyUp',me.ready?'Cancel ready':icon('check')+'Ready up',me.ready?'blue':'')),
  ()=>confirmLeave()
 );
 $('dialog').classList.add('room');$('dialog').classList.toggle('bigRoom',!!room.rush);$('dialog').scrollTop=oldScroll;
 refreshStatus();
 bind('roomCode',()=>copyInvite(n.code,true));bind('invite',()=>copyInvite(inviteURL(n.code),false));
 if(host){
  $('beginOnline').disabled=!allow;bind('beginOnline',()=>n.link.send({k:'start'}));
  for(let id of ['mapPick','lenPick','crowPick'])$(id).onchange=()=>n.link.send({k:'settings',night:+$('mapPick').value,rounds:+$('lenPick').value,first:+$('crowPick').value})
 }else bind('readyUp',()=>n.link.send({k:'ready',on:!me.ready}))
}
async function copyInvite(text,code){
 const room=net,el=$('inviteFail');
 try{await navigator.clipboard.writeText(text);if(net===room&&$('roomHint'))setText('roomHint',code||text===net.code?'Code copied!':'Invite link copied!')}
 catch{el.hidden=false;el.value=text;el.select();try{document.execCommand('copy')}catch{}}
}
function confirmLeave(){
 if(!net)return;
 let host=net.seat===0;
 const back=()=>{if(net?.phase==='lobby')lobbyUI(net.table);else if(net?.phase==='final')netResult(true);else{dismiss();net.overlay=''}};
 net.overlay='leave';
 dialog(host?'Close room?':'Leave room?', '<p>'+(host?'This ends the room for everyone.':menuScene||net.phase==='final'?'Your seat will open up.':'Leaving will cancel this match for everyone.')+'</p>'+btn('stay','Stay')+ghost('leave',host?'Close room':'Leave room'),back);
 bind('stay',closeDialog);bind('leave',()=>exitRoom())
}
function createTeam(){
 const n=net;
 for(let p of players)if(p.rig!==hero)disposeRig(p.rig);
 players=n.table.people.map((p,i)=>{
  let rig=i===n.seat?hero:character(p.look,false);
  return {rig,index:i,name:nickname(p.name)||'Player '+(i+1),score:0}
 });
 human=players[n.seat];n.team=true;options.night=n.table.night===1?1:0;menuDirty=true
}
function renderTag(){
 if(!net)return;
 $('roomTag').innerHTML='<b>'+net.code+'</b>'+(net.latency===null?'':net.latency+' ms')
}
function netBegin(s){
 if(!net.team)createTeam();
 let n=net;
 n.epoch=s.epoch;n.seq=0;n.overlay='';n.frames=null;n.previous=null;n.inputs=[];n.lastInput=null;n.lost=false;n.resultShown=false;n.samples=[];n.frozen=false;
 rush=!!n.table.rush;arcade=validArcade(n.table.arcade,true);blitz=rush&&!arcade&&!!n.table.blitz;
 mode=blitz?'blitz':rush?'rush':n.rounds===1?'quick':'match';matchRound=s.matchRound;order=s.order.slice();nextRound();
 $('hud').classList.add('multiplayer');show('roomTag',true);renderTag();syncNotice('');
 setText('round',arcade?modes[arcade.mode][0]:blitz?phases[0]:rush?'Crow Rush':n.rounds===5?'Round '+(matchRound+1)+'/5':'Time')
}
function sendControl(force=false){
 let n=net;if(!n?.team||n.lost||n.frozen||n.phase!=='play')return;
 let now=performance.now(),u=force||n.overlay||document.hidden?{dx:0,dz:0}:controls(human);
 let msg={k:'move',epoch:n.epoch,seq:++n.seq,dx:Math.round(u.dx*1000)/1000,dz:Math.round(u.dz*1000)/1000,pass:!!u.pass,power:u.power||0,wants:!!u.wants,jump:!!u.jump,tag:!!u.tag,push:!!u.push,ping:!!u.ping};
 if(blitz){msg.fire=!!u.fire;msg.aim=u.aim||0}
 let old=n.lastInput;
 if(!force&&old&&old.dx===msg.dx&&old.dz===msg.dz&&old.wants===msg.wants&&!msg.fire&&old.fire===msg.fire&&!msg.pass&&!msg.power&&!msg.jump&&!msg.tag&&!msg.push&&!msg.ping&&now-n.sent<110)return;
 n.lastInput=msg;n.sent=now;n.link.send(msg);
 n.inputs.push({at:now,...msg});if(n.inputs.length>15)n.inputs.shift()
}
function syncNotice(str){show('syncNote',!!str);setText('syncNote',str)}
function syncState(s){
 let n=net;if(s.epoch!==n.epoch)netBegin(s);
 const timeNow=performance.now(),oldPhase=n.phase,oldCount=Math.ceil(startAt),oldLock=n.frozen;
 if(arcade){
  raid.a=s.arcade;raid.spy=s.spy;
  for(const p of players)p.s=raid.a.stats[p.index];
 }
 if(blitz){raid.shots=unpackShots(s.shots);raid.captures=s.captures;raid.tick=s.tick}
 n.phase=s.phase;n.frozen=!!s.lost;tick=s.tick;eggs=s.eggs;secured=s.secured;if(s.lines)crowLines=s.lines;if(s.lineEnd)crowLineEnd=s.lineEnd;if(s.lineProg)crowLineProg=s.lineProg.map(v=>v/100);
 if(n.frozen){
  syncNotice('Waiting for '+s.lost[0]+' · '+Math.ceil(s.lost[1]/1000)+' s');clearKeys()
 }else if(oldLock){syncNotice('');clearKeys();n.lastInput=null;n.inputs=[]}
 if(s.phase==='count'){state='count';startAt=clamp(s.until/1000,.01,3);if(oldCount!==Math.ceil(startAt))tone(520,520,.16)}
 if(s.phase==='play'){state='play';if(oldPhase==='count'){tone(1090,1410,.32,.19);pressed={}}}
 n.lastArrival=timeNow;n.frames=s.frames;
 n.samples.push({at:timeNow,frames:s.frames});while(n.samples.length>5)n.samples.shift();
 for(let p of players){
  let f=n.frames[p.index];
  Object.assign(p,{vx:f[3]/1000,vz:f[4]/1000,vy:f[5]/1000,egg:f[7],secured:!!f[8],grab:f[9],hold:f[10],center:f[11],recover:f[12],wind:f[13],reach:f[14],land:f[15],ping:f[16],jumpCD:f[17],score:f[18],axis:f[19]?'x':'z',won:!!f[20]});
  p.pushCD=f[22]??0;p.charge=f[23]??0;p.shield=f[24]??0;
  if(rush){
   const changed=p.crow!==!!f[25];
   p.crow=!!f[25];p.grace=f[26];
   if(blitz){p.trapped=f[27];p.safe=f[28];p.reload=f[29];p.returnAt=tick+f[30]}
   if(changed&&p===human)refreshRole();
  }
  if(s.phase!=='play'||n.frozen||n.samples.length===1){p.x=f[0]/1000;p.z=f[1]/1000;p.y=f[2]/1000;p.angle=f[6]/1000}
  if(p===human)n.inputs=n.inputs.filter(v=>v.seq>f[21])
 }
 for(let [kind,i] of s.events||[])if(players[i])eventFX(kind,players[i]);
 if(s.result){
  if(!result){
   result={crowWins:s.result[0],reason:s.result[2]===n.seat?'The Crow tagged you':String(s.result[1]),victim:players[s.result[2]]};
   clearKeys();dismiss();n.overlay='';finish(result)
  }
  if(s.phase==='final'||s.until<4600){
   if(!n.resultShown||s.phase==='final'&&oldPhase!=='final'){netResult(s.phase==='final');n.resultShown=true}
   if($('nextIn'))setText('nextIn',Math.max(1,Math.ceil(s.until/1000))+' s')
  }
 }
}
function networkFrame(dt){
 let n=net;
 if(!n.frames)return;
 if(state==='play'&&!n.lost&&!n.frozen){
  const now=performance.now(),when=now-64;
  let b=n.samples.findIndex(row=>row.at>=when);if(b<0)b=n.samples.length-1;
  let end=n.samples[b],start=n.samples[max(0,b-1)],k=clamp((when-start.at)/max(1,end.at-start.at));
  for(let p of players){
   let a=start.frames[p.index],v=end.frames[p.index];
   if(p!==human){
    p.x=mix(a[0],v[0],k)/1000;p.z=mix(a[1],v[1],k)/1000;p.y=mix(a[2],v[2],k)/1000;p.angle=(a[6]/1000)+wrap((v[6]-a[6])/1000)*k;
    continue
   }
   // Predict only the local pose. Possession, tags, score and jumps are always confirmed by the room.
   const f=n.frames[p.index],ahead=clamp((now-n.lastArrival+(n.latency||0)/2)*.001,0,.12);
   let ux=f[3]/1000,uz=f[4]/1000,ix=0,iz=0,angle=f[6]/1000;
   if(n.inputs.length&&!p.trapped&&!p.crow&&!p.grab&&!p.hold){
    const input=n.inputs.at(-1),l=clamp((now-input.at)*.001,0,.07);
    ix=clamp(input.dx-ux,-16*l,16*l)*l*.5;iz=clamp(input.dz-uz,-16*l,16*l)*l*.5
   }
   const bound=rush?EDGE:4;
   let x=clamp(f[0]/1000+ux*ahead+ix,-bound,bound),z=clamp(f[1]/1000+uz*ahead+iz,-bound,bound);
   p.x=damp(p.x,x,44,dt);p.z=damp(p.z,z,44,dt);
   p.y=damp(p.y,max(0,f[2]/1000+p.vy*ahead-9.9*ahead*ahead),44,dt);p.angle+=wrap(angle-p.angle)*clamp(dt*18)
  }
  music()
 }
 if(state==='end'){age+=dt;for(let p of players){p.y=max(0,p.y-3*dt);p.reach=max(0,p.reach-dt*34)}}
 visuals(dt)
}
function scoreboard(){
 return '<div id="onlineStats" class="'+(rush?'bigScores':'')+'">'+[...players].sort((a,b)=>b.score-a.score).map(p=>'<div class="row '+(p===human?'self':'')+'"><span>'+escapeText(p.name)+(p===human?' (you)':'')+' <small> · '+(p.crow?'Crow':p.home.name)+'</small></span><span>'+p.score+(p.score===1?' pt':' pts')+'</span></div>').join('')+'</div>'
}
function netResult(final){
 if(!net)return;state='result';net.overlay='result';
 let best=max(...players.map(p=>p.score)),winners=players.filter(p=>p.score===best).map(p=>escapeText(p.name));
 let title=result.crowWins?(rush?'Crows win!':'Crow wins!'):'Runners win!';
 let sub=rush?'<p>'+escapeText(result.reason)+'<br>'+human.score+' points · '+(human.won?'You won!':human.crow&&result.crowWins?'Tag a runner to share the win':'Try again')+'</p>':'<p>'+escapeText(result.reason)+' · '+secured+' / 4 secured</p>';
 if(final&&net.rounds===5){title='Final scores';sub='<p>'+(winners.length>1?'Joint winners · ':'Winner · ')+winners.join(', ')+'</p>'}
 if(blitz){
  if(raid.captures===2*secured)title='Tie game!';
  sub='<p>'+escapeText(result.reason)+'</p>';
 }
 if(arcade)sub='<p>'+escapeText(result.reason)+'</p>';
 if(arcade)title=human.won?'You won!':'Round over';
 dialog(title,sub+extras()+scoreboard()+(final?((net.seat===0?btn('againRoom','Back to room'):'<p>Waiting for the host to return to the room.</p>')+ghost('endExit',net.seat===0?'Close room':'Leave room')):'<p>'+(matchRound+1===net.rounds?'Final scores':'Next round')+' in <strong id="nextIn"></strong></p>'),null,'gold');
 if(final){
  if(net.seat===0)bind('againRoom',()=>net.link.send({k:'lobby'}));
  bind('endExit',confirmLeave)
 }
}
function roomMenu(stats){
 if(!net?.team||!['play','count'].includes(state)||net.overlay)return;
 net.overlay=stats?'stats':'menu';clearKeys();sendControl(true);
 dialog(stats?'Standings':'Match menu','<small>Live match · The clock keeps running</small>'+scoreboard()+btn('returnGame','Return to game')+ghost('leaveGame',net.seat===0?'Close room':'Leave room'),()=>{net.overlay='';clearKeys()});
 bind('returnGame',closeDialog);bind('leaveGame',confirmLeave)
}
onWin('pagehide',()=>{if(net)net.link.stop(false)});
onWin('pageshow',e=>{if(e.persisted&&net)exitRoom('Reopen the room with its code.',false)});

function frame(now){
 if(disposed)return;
 let dt=clamp((now-last)*.001,0,.25);last=now;time+=dt;
 let draw=true;
 if(menuScene)drawMenu(dt);
 else if(net){networkFrame(dt)}
 else if(state==='count'||state==='play'||state==='end'){
  if(state==='count'){
   let n=Math.ceil(startAt);startAt-=dt;
   if(startAt<=0){state='play';tone(1090,1410,.35,.2);trackAt=0;pressed={}}
   else if(n!==Math.ceil(startAt))tone(540,540,.16)
  }else if(state==='play'){
   acc+=dt;
   while(acc>=fixed&&state==='play'){simulate();acc-=fixed}
   music()
  }else if(state==='end'){
   age+=dt;
   for(let p of players){p.y=max(0,p.y-3*dt);p.reach=max(0,p.reach-dt*34)}
   if(age>1.28)showResult()
  }
  visuals(dt)
 }else draw=false;
 if(draw)renderer.render(scene,camera);
 if($('boot')&&$('boot').style.display!=='none')$('boot').style.display='none';
 rafId=requestAnimationFrame(frame)
}
document.fonts.ready.then(()=>{if(disposed)return;courtyard();groundMap();buildGalaxy();buildCourt();changeHero();soundIcon();resize();openInvite();rafId=requestAnimationFrame(frame)});



  return function cleanup() {
    disposed = true;
    cancelAnimationFrame(rafId);
    for (const fn of winCleanups) fn();
    if (net) {
      clearInterval(net.sender);
      try { net.link.stop(false); } catch {}
      net = null;
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      try { audioCtx.close(); } catch {}
    }
    if (renderer && !renderer.software && typeof renderer.dispose === 'function') {
      try { renderer.dispose(); } catch {}
    }
    const labelsEl = $('labels');
    if (labelsEl) labelsEl.innerHTML = '';
  };
}
