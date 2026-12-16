import {colors, terrain} from './arcade.js';
import {PADS} from './rush.js';

const palette={water:0x278fe7,bridge:0xbe7842,wall:0x704cbb,door:0xc366ff,log:0x894625,gate:0x3fea84,
 bounce:0xff639f,sticky:0xaa5532,gap:0x132241,zip:0xffdf26,lava:0xff4922,ice:0x80faff,jam:0xec2844};
const {sin,cos}=Math;
export function concealed(a,p,me){
 return p.s.hidden||p!==me&&!me.s.vision&&(p.s.ghost||a.event===2&&Math.hypot(p.x-me.x,p.z-me.z)>3.6);
}

// Reuse meshes between rounds and across effects with different lifetimes.
export function arcadeView({court,group,ball,box,egg,circle,hoop,basic}){
 const root=group(court),pool=new Map(),counts=new Map();
 function take(kind,build,x,y,z){
  if(!pool.has(kind))pool.set(kind,[]);
  const list=pool.get(kind),i=counts.get(kind)||0;
  counts.set(kind,i+1);
  if(!list[i]){list[i]=group(root);build(list[i])}
  const m=list[i];m.visible=true;m.position.set(x,y,z);return m;
 }
 function chick(m){
  ball(m,0xffdb31,0,0,0,.29,.28,.27);
  ball(m,0xffec53,0,.22,.06,.235);
  ball(m,0xff8528,0,.18,.29,.075,.05,.08);
  for(const s of [-1,1]){
   ball(m,0x201635,s*.095,.27,.27,.028);
   ball(m,0xff9518,s*.12,-.24,.05,.074,.05,.115);
   ball(m,0xffb420,s*.26,.03,0,.08,.15,.18);
  }
 }
 function tile(kind,x,z,w,d){
  const m=take(kind,g=>{
   const c=palette[kind];
   box(g,c,0,0,0,1,1,1);
   if(kind!=='gap'&&kind!=='water'){
    for(const s of [-1,1])box(g,0xffefbe,0,.52,s*.44,.95,.05,.026);
    for(let i=-2;i<=2;i++)box(g,0xffe6b2,i*.18,.54,0,.015,.045,.53);
   }
  },x,.014,z);
  const h=kind==='wall'?1.28:kind==='log'?.53:kind==='bridge'||kind==='zip'?.07:.024;
  m.scale.set(w,h,d);m.position.y+=h/2;
  if(kind==='zip'){
   take('wire',g=>{
    for(const s of [-1,1])box(g,0x253952,s*1.4,1,0,.08,2,.08);
    box(g,0xffb61e,0,2,0,2.9,.054,.054);
   },x,0,z);
  }
  if(kind==='door'||kind==='gate'){
   take(kind+'-portal',g=>hoop(g,basic(palette[kind]),0,.92,0,.91,.086,24),x,0,z).rotation.y=Math.atan2(x,z);
  }
 }
 // Perimeter props sit beyond the playable edge so they never obstruct movement.
 function scenery(map){
  const m=take('scene-'+map,g=>{
   for(let i=0;i<16;i++){
    const t=i*Math.PI/8,x=10.8*sin(t),z=10.8*cos(t);
    const prop=group(g,x,0,z);
    prop.rotation.y=t;
    if(map==='candy'){
     const c=[0xff4773,0x58e5e5,0xaa70ff,0xffbf48][i%4];
     box(prop,0xfff4df,0,1,0,.13,2,.13);
     ball(prop,c,0,2.25,0,.81,.81,.24);
     for(const r of [.29,.6])hoop(prop,0xfffbf1,0,2.25,-.21,r,.067,20);
    }else if(map==='pirate'){
     box(prop,0x75412a,0,1.65,0,.17,3.3,.17);
     box(prop,0x2d2740,.74,2.8,0,1.48,.96,.07);
     ball(prop,0xfff0cd,.74,2.88,-.065,.29,.24,.07);
     for(const s of [-1,1]){
      ball(prop,0x291c30,.74+s*.106,2.9,-.13,.056);
      box(prop,0xfff0cd,.74,2.52,-.06,.64,.049,.05).rotation.z=s*.26;
     }
     box(prop,0x874822,0,.31,0,1.36,.62,.84);
     for(const s of [-1,1])box(prop,0xffb92f,s*.45,.31,0,.11,.65,.89);
    }else if(map==='jungle'){
     for(let j=0;j<4;j++)box(prop,0x637860,0,.26+j*.5,0,1.95-j*.3,.5,1.95-j*.3);
     for(let j=0;j<6;j++)ball(prop,j%2?0x2db067:0x208e48,.69*sin(j),2,.69*cos(j),.31,.39,.69).rotation.y=j;
    }else if(map==='haunted'){
     box(prop,0x412957,0,1.55,0,.86,3.1,.86);
     box(prop,0x28173c,0,3.12,0,1.1,.27,1.1);
     ball(prop,basic(0x81ffce),0,3.6,0,.23,.44,.23);
     for(const s of [-1,1])ball(prop,basic(0xfbae28),s*.16,1.8,-.44,.097,.05,.04).rotation.z=s*.4;
    }else if(map==='space'){
     ball(prop,i%2?0x785ceb:0xfd8f4c,0,2.4,0,.72);
     hoop(prop,basic(0x9fffff),0,2.4,0,1.09,.065,26).rotation.x=1.1;
    }else{
     box(prop,0x1c2640,0,1.28,0,1.6,2.56,1.5);
     for(let j=0;j<5;j++)box(prop,basic(j%2?0xffaf52:0x5cdfea),0,.38+j*.45,-.76,1.25,.15,.02);
     ball(prop,basic(0xff4262),0,2.65,0,.1);
    }
   }
  },0,0,0);
  m.visible=true;
 }
 function draw(a,players,me,tick,time,wear){
  root.visible=!!a;
  if(!a)return;
  counts.clear();
  for(const list of pool.values())for(const o of list)o.visible=false;
  scenery(a.map);
  const dark=a.event===2&&!me.s.vision;
  const far=o=>dark&&Math.hypot(o.x-me.x,o.z-me.z)>3.6;
  for(const o of [...terrain(a,tick),...a.fx]){
   const {x,z,kind}=o;
   if(kind==='twister'){
    const m=take(kind,g=>{for(let i=0;i<9;i++)hoop(g,basic(i%2?0xf5ffff:0x93bcff),sin(i)*.14,i*.24,cos(i)*.14,.25+i*.1,.045,16).rotation.x=1.5},x,.1,z);
    m.rotation.y=time*9;
   }else if(kind==='chicken')take(kind,chick,x,.32+Math.abs(.13*sin(time*12+x)),z).rotation.y=time+x;
   else if(kind==='clone'){
    const m=take(kind,g=>{
     ball(g,0x202448,0,.84,0,.41,.6,.4);ball(g,0x181539,0,1.47,0,.42);
     ball(g,0xffac21,0,1.4,.4,.12,.08,.21);
     for(const s of [-1,1]){ball(g,0xff4545,s*.15,1.55,.37,.056);ball(g,0x352760,s*.46,1,0,.27,.14,.42)}
     circle(g,.95,0xff2545,.035);
    },x,0,z);
    m.rotation.y=o.angle;
   }else if(['bait','trap','fake'].includes(kind)){
    take('bait',g=>egg(g,0,0,0,1.64),x,kind==='fake'?1.4:.31,z);
   }else tile(kind,x,z,o.w||.83,o.d||.83);
  }
  if(a.edge<7)for(const s of [-1,1]){
   tile('jam',s*a.edge,0,.1,14);tile('jam',0,s*a.edge,14,.1);
  }
  for(const h of PADS)if(a.jam[h.i])tile('jam',h.x,h.z,1.8,1.8);
  for(const e of a.items){
   if(e.wait||far(e)||e.owner>=0&&(!e.baby||concealed(a,players[e.owner],me)))continue;
   const {x,z}=e;
   if(e.baby){
    take('chick',chick,x,.32+.09*Math.abs(sin(time*11)),z).rotation.y=e.owner>=0?
     Math.atan2(players[e.owner].x-x,players[e.owner].z-z):Math.atan2(e.vx,e.vz);
    continue;
   }
   const m=take('egg',g=>{
    const body=egg(g,0,0,0,1.7);
    for(const s of [-1,1]){
     ball(body,0x251c40,s*.048,.018,.115,.016,.025,.016);
     ball(body,0xff9832,s*.057,-.16,0,.032,.03,.06);
    }
   },x,e.y+(e.type===4?.51:.34)+.05*sin(time*5+e.id),z);
   m.scale.setScalar(e.type===4?1.6:1);
   m.rotation.y=Math.atan2(me.x-x,me.z-z);m.rotation.z=sin(time*9)*.18;
   const mat=m.children[0].children[0].material;
   mat.color.setHex(colors[e.type]);mat.emissive.setHex(colors[e.type]).multiplyScalar(.18);
   if(e.type===5)mat.color.setHSL(time%1,1,.55);
  }
  if(wear.costume){
   const hat=take(wear.costume,g=>{
    if(wear.costume==='crown'){
     hoop(g,0xffbf20,0,0,0,.28,.059,12).rotation.x=1.57;
     for(let i=0;i<6;i++)ball(g,0xffce21,.27*sin(i*1.047),.085,.27*cos(i*1.047),.06,.14,.06);
    }else for(const s of [-1,1]){
     ball(g,0xfff7f0,s*.17,.17,0,.097,.32,.085);
     ball(g,0xff8dab,s*.17,.17,.045,.06,.26,.054);
    }
   },me.x,me.y+1.82+.03*sin(time*9),me.z);
   hat.rotation.y=me.rig.root.rotation.y;
  }
  if(wear.trail)for(let i=1;i<=9;i++){
   const m=take(wear.trail,g=>ball(g,basic(wear.trail==='comet'?0xffce38:0x67ffdf),0,0,0,.085),
    me.x-me.vx*i*.045,me.y+.12+.12*Math.abs(sin(time*6+i)),me.z-me.vz*i*.045);
   m.scale.setScalar(1-i/10);
  }
 }
 return draw;
}
