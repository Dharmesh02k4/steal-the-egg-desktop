import { createRush, PADS, LIMIT } from './rush.js';
import { stepPush } from './push.js';

export const modes = {
 chaos: ['Chaos Rush','Bank 56 points in 90s. Catch special eggs and survive a new event every 20s.'],
 living: ['Living Egg','Calm angry eggs with Signal. Chase runaways and bring 52 home.'],
 traitor: ['Secret Traitor','Bank 44 eggs. One secret runner can jam pads with Signal and steal deliveries.'],
 king: ['King of the Egg','Hold the crown egg the longest. Grab near its owner to steal. Jump to dodge.'],
 heist: ['Egg Heist','Raid the opposite nest and bring eggs back. Grab nearby rivals to steal. Highest score wins.'],
 protect: ['Protect the Baby','Grab a chick to lead it home. Escort 40 before Crows catch them.'],
 escape: ['Egg Escape','Survive endless waves. Jump over Crows. Deliver eggs for extra shields.']
};
export const maps = {
 pirate:['Pirate Island','Cross the water on moving bridges or jump.'],
 space:['Space Station','Gravity alternates every six seconds.'],
 haunted:['Haunted Mansion','Walls fade in and out. Purple doors teleport you.'],
 jungle:['Jungle Temple','Dodge swinging logs. Green gates are shortcuts.'],
 candy:['Candy World','Pink pads bounce you. Syrup slows you down.'],
 rooftop:['Rooftop City','Leap the gaps or ride the yellow zip lines.']
};
export const powers=['Dash','Clone','Trap','Vision','Blast'];
export const events=['Low gravity','Floor is lava','Blackout','Tornado','Frozen court','Chicken invasion','Role reversal','Shrinking arena'];
export const kinds=['Gold','Ice','Bomb','Ghost','Giant','Rainbow','Baby'];
export const colors=[0xffb300,0x20dcff,0xff3333,0xbd71ff,0x5eef49,0xff5bbe,0xffed90];
const {sin,cos,hypot,min,max,abs,floor}=Math;
const center={x:0,z:0};
const dist=(p,q)=>hypot(p.x-q.x,p.z-q.z);
const clamp=(x,r=7)=>max(-r,min(r,x));
const pick=(g,list)=>list[floor(g.random()*list.length)];
const nearest=(p,list,cost=q=>dist(p,q))=>list.reduce((a,b)=>!a||cost(b)<cost(a)?b:a,null);
const goals={chaos:56,living:52,traitor:44,protect:40};
const noCrow=m=>m==='king'||m==='heist';
export function validArcade(config,online=false){
 if(!config||typeof config.mode!=='string'||typeof config.map!=='string'||!Object.hasOwn(modes,config.mode)||!Object.hasOwn(maps,config.map)||online&&config.mode==='escape')return null;
 return {mode:config.mode,map:config.map,event:Number.isInteger(config.event)&&events[config.event]?config.event:-1};
}

export function createArcade(players,order,config,random=Math.random){
 const g=createRush(players,order,random),{mode,map}=config;
 const a=g.a={mode,map,event:-1,until:0,goal:goals[mode],team:[0,0],wave:1,edge:7,
  items:[],fx:[],stats:[],jam:[0,0,0,0]};
 g.firstEvent=config.event;g.next=480;g.waveOrder=order.filter(id=>id!==order[2]);g.eggs.fill(-2);
 order.forEach((id,i)=>{
  const p=players[id],team=i%2;
  const crow=mode==='escape'?i!==2:!noCrow(mode)&&i<2;
  const home=PADS[mode==='heist'?team*3:i%4];
  const angle=i*Math.PI/6;
  const x=mode==='heist'?home.x+(team?-1:1)*(i%6)*.55:sin(angle)*5.9;
  const z=mode==='heist'?home.z+(team?-1:1)*floor(i/6)*1.5:cos(angle)*5.9;
  Object.assign(p,{home,crow,captain:crow,x,z,angle:Math.atan2(-x,-z),grace:100,team,baseCrow:crow});
  p.s=a.stats[id]={cd:[0,0,0,0,0],freeze:0,ghost:0,haste:0,vision:0,slide:0,warp:0,steal:0,
   deliveries:0,passes:0,tags:0,drops:0,held:0,hidden:mode==='escape'&&crow&&i!==0};
 });
 const candidates=players.filter(p=>!p.crow&&(!config.innocent||!p.person));
 const humans=candidates.filter(p=>p.person);
 // With a lone human runner in a room, keep the spy uncertain.
 const suspects=humans.length===1&&players.filter(p=>p.person).length>1?[...humans,pick(g,candidates.filter(p=>!p.person))]:humans;
 g.spy=mode==='traitor'?pick(g,suspects.length?suspects:candidates).index:-1;
 g.deck=[];
 for(let i=0;i<(mode==='king'?1:mode==='heist'?8:mode==='escape'?3:7);i++){
  const e={id:i};a.items.push(e);spawn(g,e);
 }
 return g;
}

function spawn(g,e){
 const {mode}=g.a;
 if(!g.deck.length)g.deck=kinds.map((_,i)=>i);
 const type=mode==='chaos'?g.deck.splice(floor(g.random()*g.deck.length),1)[0]:mode==='protect'?6:0;
 const nest=mode==='heist'?PADS[e.id%2*3]:center;
 const r=mode==='king'?0:mode==='heist'?.55:1.45,theta=e.id*2*Math.PI/(mode==='heist'?8:g.a.items.length>7?8:7);
 Object.assign(e,{type,x:nest.x+r*sin(theta),z:nest.z+r*cos(theta),y:0,vx:0,vz:0,owner:-1,
  wait:0,flight:0,last:-1,cool:0,mood:mode==='living'?'Happy':'',age:0,baby:type===6,home:e.id%2,
  fuse:0,used:false,needs:false,bonus:0,help:-1,run:0,calm:0});
}
function release(g,p,rolling=true){
 if(p.egg<0)return;
 const e=g.a.items[p.egg];
 Object.assign(e,{owner:-1,last:p.index,cool:32,needs:false,help:-1,vx:rolling?sin(p.angle)*4:0,vz:rolling?cos(p.angle)*4:0});
 if(rolling)p.s.drops++;
 p.egg=-1;
 return e;
}
function collect(g,p,e,emit){
 const {a}=g;
 if(e.flight&&e.last>=0&&e.last!==p.index){
  const from=g.players[e.last];
  if(a.mode!=='king'&&(a.mode!=='heist'||from.team===p.team)){
   from.s.passes++;
   if(dist(from,e)>4){from.score+=3;e.bonus=1;emit('relay',from)}
  }
 }
 Object.assign(e,{owner:p.index,flight:0,vx:0,vz:0,y:0,run:0});
 p.egg=e.id;p.grace=max(p.grace,42);
 if(e.type===3&&!e.used){p.s.ghost=180;e.used=true}
 if(e.type===2&&!e.fuse)e.fuse=156;
 if(e.type===5&&!e.used){e.used=true;const key=pick(g,['ghost','haste','vision']);p.s[key]=240}
 if(e.type===4){e.needs=true;e.age=0}
 if(a.mode==='living'){e.age=floor(g.random()*150);e.mood=e.baby?'Hatched':'Happy'}
 emit('grab',p);
}
function pass(g,p,emit){
 const e=release(g,p,false);
 const mate=nearest(p,g.players.filter(q=>!q.crow&&p!==q&&q.egg<0&&dist(q,p)>1.3&&dist(q,p)<9&&
  (g.a.mode!=='heist'||q.team===p.team)),q=>dist(p,q)*.25+dist(q,q.home)-Number(q.person)*2);
 const frames=mate?max(19,Math.ceil(dist(p,mate)*5)):35;
 const lead=frames/60;
 Object.assign(e,{x:p.x,z:p.z,y:1,flight:frames,total:frames,
  vx:mate?(mate.x-p.x)/lead+mate.vx*.75:sin(p.angle)*10,
  vz:mate?(mate.z-p.z)/lead+mate.vz*.75:cos(p.angle)*10});
 p.reach=10;emit('pass',p);
}

export function objective(a,p,players){
 if(p.crow)return nearest(p,players.filter(q=>!q.crow&&(!q.s.ghost||p.s.vision)),q=>
  dist(p,q)-(q.egg<0?0:a.mode==='chaos'&&a.items[q.egg].type===0||a.items[q.egg].mood==='Scared'?9:3)-(q.ping>60?3:0)+(q.grace?3:0))||center;
 if(p.egg>=0)return a.mode==='king'?null:p.home;
 if(a.mode==='heist'){
  const rival=nearest(p,players.filter(q=>q.team!==p.team&&q.egg>=0&&dist(p,q)<2));
  if(rival)return a.items[rival.egg];
 }
 const giant=a.items.find(e=>e.type===4&&e.owner>=0&&e.help===p.index);
 if(giant)return players[giant.owner];
 const items=a.items.filter(e=>!e.wait&&(e.owner<0||noCrow(a.mode))&&
   (a.mode!=='heist'||e.owner<0&&e.home!==p.team));
 return nearest(p,items)||null;
}

function bot(g,p){
 const a=g.a,t=g.tick;
 let goal=objective(a,p,g.players);
 if(!p.crow&&p.egg<0&&goal?.flight&&goal.last!==p.index){goal={x:goal.x+goal.vx*goal.flight/60,z:goal.z+goal.vz*goal.flight/60}}
 if(!p.crow&&p.egg<0&&t<50+p.index*6&&a.mode!=='escape')return {dx:0,dz:0};
 if(p.crow){
  const lure=a.fx.find(o=>o.kind==='fake'&&dist(p,o)<3);
  if(lure)goal=lure;
 }
 if(a.mode==='escape'&&p.crow)goal=g.players.find(q=>!q.crow);
 if(p.egg>=0&&a.mode==='king'){
  const rival=nearest(p,g.players.filter(q=>q!==p));
  goal={x:clamp(p.x+(p.x-rival.x)*3,6),z:clamp(p.z+(p.z-rival.z)*3,6)};
  if(dist(goal,p)<.4)goal=center;
 }
 if(p.index===g.spy&&p.egg>=0)goal=nearest(p,PADS.filter(h=>!a.jam[h.i]))||p.home;
 if(!p.crow&&p.egg<0){
  const decoy=a.fx.find(f=>['trap','bait'].includes(f.kind)&&dist(p,f)<2.3);
  if(decoy&&p.index!==g.spy)goal=decoy;
 }
 const aim=goal||PADS[p.index%4],d=dist(aim,p);
 let dx=aim.x-p.x,dz=aim.z-p.z;
 const threat=!p.crow&&nearest(p,[...g.players.filter(q=>q!==p&&!q.s.hidden&&(q.crow||noCrow(a.mode)&&q.team!==p.team)),...a.fx.filter(f=>f.kind==='clone')]);
 const danger=threat&&dist(p,threat)<1.55;
 if(danger&&d>1.5){dx+=(threat.z-p.z)*p.side;dz-=(threat.x-p.x)*p.side}
 const tick=t+17*p.index;
 return {dx,dz,wants:true,tag:d<1,pass:p.egg>=0&&danger&&tick%53===0&&p.index!==g.spy,
  jump:danger||tick%109===0,ping:p.index===g.spy?d<1.6:p.egg>=0&&a.items[p.egg].mood==='Angry',
  power:p.crow&&tick%145===0?floor(tick/145)%5+1:0};
}

// Geometry shared by collisions and the 3D view. All distances are court units.
export function terrain(a,t){
 const zones=[];
 const add=(kind,x,z,w,d)=>zones.push({kind,x,z,w,d});
 for(const s of [-1,1]){
  if(a.map==='pirate'){
   add('water',0,s*3,14,1.15);
   add('bridge',sin(t/90)*4*s,s*3,3,1.24);
  }
  if(a.map==='haunted'){
   if(floor(t/180)%2===Number(s>0))add('wall',s*3,0,.45,8);
   add('door',s*4,-s*4,1.5,1.5);
  }
  if(a.map==='jungle'){
   add('log',s*3,sin(t/42)*4,2.6,.6);
   add('gate',s*4,s*4,1.2,1.2);
  }
  if(a.map==='candy'){
   add('bounce',s*3,s*3,2,2);add('sticky',s*3,-s*3,3,3);
  }
  if(a.map==='rooftop'){
   add('gap',s*3,0,1.2,14);add('zip',s*3,s*3,2.8,1.2);
  }
  if(a.event===1)add('lava',s*3,sin(t/74)*3,3,3);
 }
 if(a.event===3)add('twister',sin(t/51)*5,cos(t/84)*5,2,2);
 if(a.event===5)for(let i=0;i<10;i++)add('chicken',sin(t/52+i)*6,cos(t/56+i*4)*6,.9,.9);
 return zones;
}
function blast(g,p,r,emit){
 for(const q of g.players)if(p!==q&&dist(p,q)<r){
  const k=10/max(.1,dist(p,q));q.vx=(q.x-p.x)*k;q.vz=(q.z-p.z)*k;q.vy=5;q.s.slide=20;
 }
 emit('push',p);
}
function ability(g,p,u,emit){
 const {a}=g,s=p.s;
 if(p.crow){
  const i=u.power-1;
  if(!powers[i]||s.cd[i])return;
  s.cd[i]=[270,600,480,540,420][i];
  if(i===0){p.vx=sin(p.angle)*12;p.vz=cos(p.angle)*12;s.slide=15}
  if(i===1||i===2)a.fx.push({kind:i===1?'clone':'trap',x:p.x,z:p.z,angle:p.angle,life:i===1?240:480});
  if(i===3)s.vision=240;
  if(i===4)blast(g,p,3,emit);
  emit('power',p);return;
 }
 if(u.ping&&!p.ping){
  p.ping=120;
  if(p.index===g.spy){
   const h=nearest(p,PADS);
   if(dist(p,h)<1.8){a.jam[h.i]=300;emit('jam',p)}
   if(p.egg>=0){release(g,p).wait=240;p.score+=2}
   a.fx.push({kind:'bait',x:p.x,z:p.z,life:240});
  }else if(p.egg>=0){
   const e=a.items[p.egg];e.calm=180;
   a.fx.push({kind:'fake',x:p.x,z:p.z,angle:p.angle,life:30});emit('fake',p);
  }else emit('ping',p);
 }
 if(u.pass&&p.egg>=0&&!['king','escape'].includes(a.mode)&&a.items[p.egg].type!==4)pass(g,p,emit);
}

function move(g,p,u,zones,emit){
 const {a,tick:t}=g,s=p.s;
 for(const k of ['land','jumpCD','ping','reach','recover','grace'])if(p[k])p[k]--;
 for(const k of ['freeze','ghost','haste','vision','slide','warp','steal'])if(s[k])s[k]--;
 s.cd=s.cd.map(n=>max(0,n-1));
 if(s.hidden)return;
 if(!s.freeze)ability(g,p,u,emit);
 let speed=p.crow?(a.mode==='escape'?2.35+min(2.6,a.wave*.16):3.55):p.egg>=0?3.65:4.35;
 if(!p.person)speed*=.78+.08*g.level;
 if(s.haste)speed*=1.48;
 const item=a.items[p.egg];
 if(item?.needs||s.freeze||item?.baby&&dist(p,item)>1.3)speed=0;
 if(item?.mood==='Sleepy')speed*=.68;
 if(item?.mood==='Happy')speed*=1.28;
 const low=a.event===0||a.map==='space'&&floor(t/360)%2===0;
 if(!p.crow&&u.jump&&!p.y&&!p.jumpCD&&!s.freeze){p.vy=5.9;p.jumpCD=62;emit('jump',p)}
 const inZone=o=>abs(o.x-p.x)<o.w/2&&abs(o.z-p.z)<o.d/2;
 const active=zones.filter(inZone);
 for(const o of active){
  if(o.kind==='bridge'||o.kind==='zip'||p.y>.25&&o.kind!=='twister')continue;
  if(o.kind==='water'&&!active.some(r=>r.kind==='bridge'))speed*=.25;
  if(o.kind==='sticky')speed*=.34;
  if(o.kind==='bounce'&&!p.y)p.vy=8;
  if((o.kind==='door'||o.kind==='gate')&&!s.warp){p.x=-o.x;p.z=-o.z;s.warp=100;emit('warp',p)}
  if(o.kind==='zip'&&!s.warp){p.vx=12*Math.sign(o.x-p.x||1);s.warp=60;s.slide=16}
  if(o.kind==='gap'&&!s.warp&&!active.some(r=>r.kind==='zip')&&!p.y){
   p.x=o.x-Math.sign(p.vx||1)*.85;s.freeze=16;s.warp=18;
  }
  if(['lava','log','twister','chicken'].includes(o.kind)&&!s.warp){
   s.warp=48;p.vy=6;p.vx=7*Math.sign(p.x-o.x||1);p.vz=4;s.slide=20;emit('bump',p);
   if(o.kind==='lava')release(g,p);
  }
 }
 for(const f of a.fx)if(dist(p,f)<.68){
  if(f.kind==='ice'&&p.egg!==f.source)s.slide=28;
  if(!p.crow&&(f.kind==='trap'||f.kind==='bait')&&f.life&&p.index!==g.spy){s.freeze=70;f.life=0;emit('trap',p)}
 }
 const scale=speed/max(p.person?(p.crow?4.8:p.egg>=0?3.6:4.2):.35,hypot(u.dx,u.dz));
 const accel=s.freeze?1:s.slide?.012:a.event===4?.026:p.y?.085:.2;
 const old=p.x;
 for(const k of ['x','z']){
  p['v'+k]+=(u['d'+k]*scale-p['v'+k])*accel;
  p[k]=clamp(p[k]+p['v'+k]/60,a.edge);
 }
 const wall=zones.find(o=>o.kind==='wall'&&inZone(o));
 if(wall)p.x=wall.x+Math.sign(old-wall.x||1)*(wall.w/2+.01);
 p.vy-=(low?10:20)/60;p.y=max(0,p.y+p.vy/60);
 if(!p.y){if(p.vy< -1)p.land=8;p.vy=0}
 if(hypot(p.vx,p.vz)>.2)p.angle=Math.atan2(p.vx,p.vz);
}

function loose(g,e,inputs,emit){
 const {a,players}=g;
 e.age++;
 if(e.cool)e.cool--;
 if(e.flight){
  e.flight--;e.y=e.flight?1+sin(Math.PI*e.flight/e.total)*1.05:0;
 }else{
  e.vx*=.97;e.vz*=.97;
  if((a.mode==='living'&&e.age>200)||e.baby||e.run){
   const r=nearest(e,players.filter(q=>!q.crow));
   const angle=dist(r,e)<2?Math.atan2(e.x-r.x,e.z-r.z):g.tick/50+e.id;
   e.vx=sin(angle)*1.75;e.vz=cos(angle)*1.75;
   if(!e.baby)e.mood='Running';
  }
 }
 for(const k of ['x','z']){
  e[k]+=e['v'+k]/60;
  if(abs(e[k])>a.edge){e[k]=clamp(e[k],a.edge);e['v'+k]*=-.65}
 }
 const eligible=players.filter(q=>!q.s.hidden&&!q.s.freeze&&!(e.last===q.index&&e.cool)&&
  dist(q,e)<(e.flight?1.05:.89)&&e.y<1.64+q.y&&
  (q.crow?e.flight||e.baby&&!q.recover:q.egg<0&&(inputs[q.index].wants||e.flight)&&
    (a.mode!=='heist'||e.home!==q.team)));
 const p=nearest(e,eligible,q=>dist(q,e)-(q.person?.21:0));
 if(!p)return;
 if(p.crow){e.wait=150;p.score+=2;p.s.tags++;p.recover=75;emit('intercept',p)}
 else collect(g,p,e,emit);
}
function carry(g,e,emit){
 const {players,a}=g,p=players[e.owner];
 e.age++;if(e.calm)e.calm--;
 if(a.mode==='king'){e.x=p.x;e.z=p.z;p.s.held++;p.score=floor(p.s.held/60);return}
 if(e.type===4){
  const mates=players.filter(q=>!q.crow&&q!==p&&q.egg<0);
  const helper=nearest(p,mates,q=>dist(p,q)+Number(q.person&&dist(p,q)>1.65)*1.5);
  e.help=helper?.index??-1;e.needs=!mates.some(q=>dist(p,q)<1.65);
  if(e.needs&&e.age>480){release(g,p).wait=60;return}
 }
 if(e.type===1&&g.tick%9===0)a.fx.push({kind:'ice',source:e.id,x:p.x,z:p.z,life:100});
 if(a.mode==='living'&&!e.baby){
  const threat=players.some(q=>q.crow&&dist(p,q)<2.4);
  e.mood=e.calm?'Happy':threat?'Scared':['Happy','Sleepy','Angry','Excited'][floor(e.age/85)%4];
  if(e.mood==='Scared'&&g.tick%38===0)emit('squeak',p);
  if(e.mood==='Excited')p.s.haste=30;
  if(e.mood==='Angry'&&e.age%85===84){
   release(g,p);e.run=1;emit('angry',p);return;
  }
  if(players.some(q=>q!==p&&!q.crow&&q.charge&&dist(p,q)<1.2)){
   e.baby=true;e.mood='Hatched';emit('hatch',p);
  }
 }
 if(e.baby){
  const k=min(.12,.055/max(.01,dist(e,p)));
  e.x+=(p.x-e.x)*k;e.z+=(p.z-e.z)*k;
  const hunter=players.find(q=>q.crow&&!q.recover&&dist(q,e)<.63);
  if(hunter&&!p.grace){release(g,p).wait=175;hunter.score+=2;hunter.s.tags++;hunter.recover=90;emit('intercept',hunter);return}
 }else{e.x=p.x;e.z=p.z}
 if(dist(e,p.home)>.99||p.y||a.jam[p.home.i]||e.needs||p.index===g.spy)return;
 const points=(a.mode==='chaos'&&e.type===0?3:1)+e.bonus;
 if(e.type===4&&e.help>=0)players[e.help].score+=2;
 p.s.deliveries++;p.score+=points*2;g.secured+=points;a.team[p.team]+=points;
 p.grace=a.mode==='escape'?180:60;
 release(g,p,false).wait=a.mode==='heist'?85:140+e.id*15;emit('home',p);
}
function contacts(g,inputs,emit){
 const {a,players}=g;
 for(const p of players){
  if(p.s.hidden||p.recover||p.s.freeze)continue;
  const u=inputs[p.index];
  if(noCrow(a.mode)){
   if(!u.wants||p.egg>=0||p.s.steal)continue;
   const q=players.find(q=>q.egg>=0&&!q.grace&&q.y<.38&&dist(q,p)<.95&&(a.mode==='king'||q.team!==p.team));
   if(!q)continue;
   const e=release(g,q);p.s.steal=60;p.s.tags++;
   if(a.mode==='king')collect(g,p,e,emit);
   else {e.wait=50;p.score++}
   emit('steal',p);
  }else if(p.crow){
   const victim=nearest(p,players.filter(q=>!q.crow&&q.index!==g.spy&&!q.grace&&q.y<.42&&(!q.s.ghost||p.s.vision)));
   if(u.tag&&!p.s.steal){p.reach=10;p.s.steal=34}
   if(!victim||dist(p,victim)>(p.reach?.98:.52))continue;
   p.recover=105;p.score++;p.s.tags++;
   release(g,victim);victim.grace=115;victim.s.freeze=46;emit('tag',victim);
   if(a.mode==='escape')g.caught=true;
  }
 }
}
function chaos(g){
 const {a,players,tick}=g;
 if(tick===g.next){
  a.event=g.firstEvent>=0?g.firstEvent:pick(g,events.map((_,i)=>i).filter(i=>i!==g.previous));
  g.previous=a.event;g.firstEvent=-1;a.until=tick+540;g.next=tick+1200;
  if(a.event===6){
   const newCrows=players.filter(q=>!q.crow).sort((p,q)=>q.score-p.score).slice(0,2);
   for(const p of players){
    if(newCrows.includes(p))release(g,p);
    p.crow=newCrows.includes(p);p.grace=55;
   }
  }
 }
 if(tick===a.until){
  if(a.event===6)for(const p of players){
   if(p.baseCrow)release(g,p);
   p.crow=p.baseCrow;p.grace=50;
  }
  a.event=-1;
 }
 a.edge=a.event===7?5.5+1.5*(a.until-tick)/540:7;
}
function outcome(g){
 const {a,players}=g;
 if(a.mode==='escape'){
  if(!g.caught)return;
  const p=players.find(q=>!q.crow);p.score+=floor(g.tick/60);p.won=a.wave>=3;
  return {crowWins:true,reason:'Survived '+floor(g.tick/60)+'s · Wave '+a.wave};
 }
 if(g.tick<LIMIT&&!(g.secured>=a.goal))return;
 if(a.mode==='king'){
  const high=max(...players.map(q=>q.s.held));
  for(const p of players)p.won=p.s.held===high&&high>0;
  return {reason:'Longest hold · '+(high/60).toFixed(1)+'s',crowWins:false};
 }
 if(a.mode==='heist'){
  for(const p of players)p.won=a.team[p.team]>a.team[1-p.team];
  return {reason:'A '+a.team[0]+'  ·  D '+a.team[1]+(a.team[0]===a.team[1]?' · Draw':''),crowWins:false};
 }
 const crowWins=g.secured<a.goal;
 for(const p of players)p.won=(p.baseCrow||p.index===g.spy)===crowWins;
 return {crowWins,reason:(crowWins?'Crows defend':'Runners win')+' · '+g.secured+'/'+a.goal};
}
export function stepArcade(g,read,emit=()=>{}){
 if(g.result)return g.result;
 const {a,players}=g;
 g.tick++;
 if(a.mode==='chaos')chaos(g);
 if(a.mode==='escape'){
  a.wave=1+floor(g.tick/900);
  for(const id of g.waveOrder.slice(0,a.wave))players[id].s.hidden=false;
 }
 a.jam=a.jam.map(n=>max(n-1,0));
 a.fx=a.fx.filter(f=>--f.life>0);
 for(const f of a.fx)if(f.kind==='clone'||f.kind==='fake'){
  const v=f.kind==='clone'?.06:.19;f.x=clamp(f.x+sin(f.angle)*v);f.z=clamp(f.z+cos(f.angle)*v);
 }
 const zones=terrain(a,g.tick);
 const inputs=players.map(p=>p.person?read(p):bot(g,p));
 for(const p of players)move(g,p,inputs[p.index],zones,emit);
 stepPush(players.filter(p=>!p.crow),inputs,g.tick,emit);
 contacts(g,inputs,emit);
 for(const e of a.items){
  if(e.wait){if(!--e.wait)spawn(g,e);continue}
  if(e.fuse&&!--e.fuse){
   if(e.owner>=0)release(g,players[e.owner]);
   blast(g,{...e,index:e.last},3,emit);e.wait=90;continue;
  }
  if(e.owner<0)loose(g,e,inputs,emit);
  else carry(g,e,emit);
 }
 return g.result=outcome(g);
}
