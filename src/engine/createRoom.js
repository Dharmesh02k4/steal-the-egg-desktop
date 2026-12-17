import { packShots } from './bubbles.js';
import { validArcade, createArcade, stepArcade } from './arcade.js';
import { chooseGuardTarget, shouldDodge } from './classicAI.js';
import { resetPush, stepPush } from './push.js';

import { createRush, stepRush, NAMES, SEATS } from './rush.js';

export const ROOM_VERSION = 6;

// One authority per code, in the host's browser or a room server.
// A connection has control of just one seat. Only this simulation may award eggs or points.
export function createRoom(code,send,drop,now=()=>Date.now()){
 const {sin,cos,abs,atan2,hypot,min,max,floor,round,sqrt}=Math;
 const rand=Math.random,range=(a,b)=>a+rand()*(b-a),clamp=(x,a=0,b=1)=>min(b,max(a,x)),dist=(a,b)=>hypot(a.x-b.x,a.z-b.z),wrap=x=>atan2(sin(x),cos(x));
 const kits=[{top:0,cut:0,skin:0,glasses:1,hair:0,beard:0,gender:0},{top:2,cut:0,skin:1,glasses:2,hair:0,beard:1,gender:0},{top:1,cut:3,skin:2,glasses:0,hair:1,beard:0,gender:1},{top:4,cut:1,skin:3,glasses:0,hair:1,beard:0,gender:0},{top:5,cut:2,skin:4,glasses:0,hair:2,beard:0,gender:1}];
 const options={level:1},players=Array.from({length:5},(_,index)=>({index,score:0,person:false}));
 let arcade=null,blitz=false,rush=false, raid=null;
 let phase='empty',roster=Array(5).fill(null),handles=new Map(),events=[],rounds=5,night=0,first=-1,serial=0,epoch=0,nextTick=now(),phaseEnd=0,paused=0,lastState=0;
 const idle=()=>({dx:0,dz:0,wants:false,tag:false,jump:false,ping:false,push:false,fire:false,aim:0});
 function cleanName(v){return String(v||'').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu,'').trim().slice(0,16)}
 function cleanLook(obj){let out={};for(let [k,hi] of Object.entries({top:5,cut:3,skin:4,hair:4,glasses:2,gender:1,beard:1})){let v=obj?.[k];out[k]=Number.isInteger(v)?clamp(v,0,hi):0}return out}
 function eventFX(type,p){if(type!=='step'||events.length<7)events.push([type,p.index])}
 function finish(){phase='result';phaseEnd=now()+5900}
 function controls(p){
  let s=roster[p.index],u=s.move;
  if(now()-s.inputTime>430)return idle();
  let cap=p.crow?4.8:p.egg>=0?3.6:4.2,d=max(1,hypot(u.dx,u.dz)/cap);
  let ret={...u,dx:u.dx/d,dz:u.dz/d};
  u.power=0;u.fire=u.pass=u.jump=u.tag=u.ping=u.push=false;s.ack=s.seq;return ret
 }
 const homes=[[-3,-3],[3,-3],[-3,3],[3,3]].map(([x,z],i)=>({x,z,i,name:'ABCD'[i]})),origin={x:0,z:0},names=['You','Kabir','Mira','Dev','Anya'];
let defender,runners,human,tick=0,secured=0,eggs=[-1,-1,-1,-1],crowLines=[0,0,0,0],crowLineEnd=[0,0,0,0],crowLineProg=[0,0,0,0],matchRound=0,order=[],limit=4500,result=null,startAt=0,age=0;
const fixed=1/60;
function resetRound(){
 if(rush){
  raid=arcade?createArcade(players,order,arcade):createRush(players,order,Math.random,blitz);
  tick=secured=0; eggs=raid.eggs; result=null;
  return;
 }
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
 let reaction=(possible?.person?[31,11,5]:[43,32,24])[off];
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
  if(p.axis==='z'){if(p.person&&abs(dz)>.1)dz=Math.sign(dz)*hypot(dx,dz);dx=0}
  else{if(p.person&&abs(dx)>.1)dx=Math.sign(dx)*hypot(dx,dz);dz=0}
  if(next!==p.axis&&p.person){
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
  if(!p.edge&&p.person)eventFX('boundary',p);p.edge=36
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
  result=(arcade?stepArcade:stepRush)(raid,controls,eventFX);
  tick=raid.tick; secured=raid.secured;
  if(result)finish();
  return;
 }
 if(result||tick>=limit)return;
 tick++;
 human=runners.find(p=>p.person&&p.ping>35)||players.find(p=>p.person)||players[0];let inputs=players.map(p=>p.person?controls(p):p.crow?guardAI(p):runAI(p));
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
   if(v){c.angle=atan2(v.x-c.x,v.z-c.z);eventFX('tag',v);return endRound(true,v.name+' was tagged',v)}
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

 function greet(id){let seat=handles.get(id);send(id,{k:'welcome',v:ROOM_VERSION,code,seat,token:roster[seat].token})}
 function table(reason=''){
  let data={k:'lobby',code,rush,arcade,blitz,rounds,night,first,phase,reason,people:roster.map((s,i)=>s?{i,name:s.name,look:s.look,ready:s.ready,alive:!!s.id,bot:false}:{i,name:NAMES[i],look:i<kits.length?kits[i]:{...kits[i%kits.length],top:i%6,hair:i%5},bot:true,ready:true,alive:true})};
  all(data)
 }
 function all(data){for(let s of roster)if(s?.id)send(s.id,data)}
 function reject(id,why){send(id,{k:'reject',why});drop(id)}
 function scrub(){for(let s of roster)if(s){s.move=idle();s.seq=s.ack=0;s.inputTime=0}}
 function start(){
  let pool=roster.flatMap((s,i)=>s?[i]:[]),bot=players.find(a=>!roster[a.index]);
  if(phase!=='lobby'||pool.length<2||roster.some(s=>s&&(!s.ready||!s.id)))return;
  let crow=first===-2&&bot?bot.index:pool.includes(first)?first:pool[floor(rand()*pool.length)];
  order=[crow,...pool.filter(i=>i!==crow),...players.filter(p=>!roster[p.index]&&p.index!==crow).map(p=>p.index)];
  if(arcade?.mode==='heist'||arcade?.mode==='king'){
   order=[...pool,...players.filter(p=>!roster[p.index]).map(p=>p.index)];
  }else if(rush){
   const candidates=order.slice(1).filter(i=>pool.length>=4 ? !!roster[i] : !roster[i]);
   const partner=candidates[floor(rand()*candidates.length)];
   order=[crow,partner,...order.slice(1).filter(i=>i!==partner)];
  }
  for(let p of players){let s=roster[p.index];p.score=0;p.person=!!s;p.name=s?s.name:NAMES[p.index]}
  matchRound=0;begin()
 }
 function begin(){
  epoch++;resetRound();scrub();phase='count';phaseEnd=now()+3200;events=[];table();snapshot()
 }
 function lobby(reason=''){
  phase='lobby';paused=0;first=first>=0&&!roster[first]?-1:first;for(let [i,s] of roster.entries())if(s)s.ready=i===0;
  scrub();events=[];table(reason)
 }
 function enter(id,m){
  let name=typeof m.name==='string'?cleanName(m.name):'',slot=roster.findIndex(s=>s&&s.token===m.token);
  if(m.v!==ROOM_VERSION||m.code!==code)return reject(id,'Check your code and game version.');
  if(slot>=0){
   let seat=roster[slot];
   // Only the connected client holds this random, per-seat resume token.
   if(seat.deadline&&now()>=seat.deadline)return reject(id,'This seat expired. Rejoin from the lobby.');
   if(seat.id){handles.delete(seat.id);drop(seat.id)}
   seat.id=id;seat.last=now();seat.deadline=0;seat.seq=0;seat.ack=0;seat.move=idle();handles.set(id,slot);
   greet(id);if(paused&&!roster.some(s=>s&&!s.id)){
    phaseEnd+=now()-paused;paused=0;nextTick=now();scrub()
   }
   table();if(phase!=='lobby')snapshot();return
  }
  if(m.token)return reject(id,'This seat expired. Join again with the room code.');
  if(phase==='empty'&&!m.create)return reject(id,'Room not found. Check the code with the host.');
  if(phase!=='empty'&&m.create)return reject(id,'This code is in use. Please create a new room.');
  if(phase!=='lobby'&&phase!=='empty')return reject(id,'This match has started. Join when the players are back in the room.');
  if(!name)return reject(id,'Enter a player name.');
  slot=roster.indexOf(null);if(slot<0)return reject(id,'All '+roster.length+' seats are taken.');
  const base=name.slice(0,12);let suffix=2;
  while(roster.some(s=>s&&s.name.toLowerCase()===name.toLowerCase()))name=base+' '+suffix++;
  let token=Array.from(crypto.getRandomValues(new Uint8Array(18)),a=>a.toString(16).padStart(2,'0')).join('');
  roster[slot]={id,name,look:cleanLook(m.look),token,ready:slot===0,last:now(),seq:0,ack:0,move:idle(),inputTime:0,rate:0,at:now()};
  if(slot===0){
   night=m.night===1?1:0;phase='lobby';
   rush=m.rush===true;arcade=rush?validArcade(m.arcade,true):null;
   blitz=rush&&!arcade&&m.blitz===true;
   if(rush){
    rounds=1;
    while(roster.length<SEATS){
     players.push({index:roster.length,score:0,person:false});
     roster.push(null);
    }
   }
  }
  if(first===-2&&!roster.includes(null))first=-1;
  handles.set(id,slot);greet(id);table()
 }
 function input(id,m){
  if(phase==='closed'||!m||typeof m!=='object')return;
  let i=handles.get(id),s=roster[i];
  if(!s){if(m.k==='hello')enter(id,m);else reject(id,'Join the room first.');return}
  let stamp=now();s.last=stamp;
  if(stamp-s.at>=1000){s.at=stamp;s.rate=0}
  if(++s.rate>95)return;
  if(m.k==='leave'){disconnect(id,true);return}
  if(m.k==='ping'){send(id,{k:'pong',t:Number.isFinite(m.t)?m.t:0});return}
  if(phase==='lobby'){
   if(m.k==='ready'&&i!==0){s.ready=!!m.on;table()}
   if(i===0&&m.k==='settings'){
    night=m.night===1?1:0;rounds=rush||m.rounds===1?1:5;
    first=Number.isInteger(m.first)&&((m.first===-2&&roster.includes(null))||m.first===-1||(m.first>=0&&m.first<roster.length&&roster[m.first]))?m.first:-1;
    for(let j=1;j<roster.length;j++)if(roster[j])roster[j].ready=false;table()
   }
   if(i===0&&m.k==='start')start();
   return
  }
  if(m.k==='lobby'&&i===0&&phase==='final'){lobby();return}
  if(m.k!=='move'||paused||phase!=='play'||m.epoch!==epoch||!Number.isSafeInteger(m.seq)||m.seq<=s.seq)return;
  if(!Number.isFinite(m.dx)||!Number.isFinite(m.dz))return;
  let u=s.move;s.seq=m.seq;s.inputTime=stamp;
  u.dx=clamp(m.dx,-5,5);u.dz=clamp(m.dz,-5,5);u.wants=!!m.wants;
  if(blitz && m.fire && Number.isFinite(m.aim)){
   u.fire=true;u.aim=wrap(m.aim);
  }
  u.pass||=!!m.pass;if(Number.isInteger(m.power)&&m.power>=1&&m.power<=5)u.power=m.power;
  u.jump||=!!m.jump;u.tag||=!!m.tag;u.ping||=!!m.ping;u.push||=!!m.push
 }
 function close(why){
  phase='closed';all({k:'closed',why});for(let id of Array.from(handles.keys())){handles.delete(id);drop(id)}
  roster.fill(null)
 }
 function disconnect(id,voluntary=false){
  let i=handles.get(id),s=roster[i];if(!s)return;
  handles.delete(id);s.id=null;s.move=idle();
  if(voluntary){
   if(i===0){close('The host closed the room.');return}
   roster[i]=null;
   if(phase==='lobby'){if(first===i)first=-1;table(s.name+' left.')}
   else if(phase==='final')table();
   else lobby(s.name+' left. This match was cancelled.');
  }else{
   s.deadline=now()+15000;
   if(!['lobby','final'].includes(phase)&&!paused)paused=now();
   table();if(phase!=='lobby')snapshot()
  }
 }
 function snapshot(){
  if(phase==='lobby'||phase==='closed'||phase==='empty')return;
  lastState=now();let wait=roster.find(s=>s&&!s.id);
  let st={k:'state',n:++serial,epoch,phase,tick,matchRound,order,secured,eggs:eggs.slice(),lines:crowLines.slice(),lineEnd:crowLineEnd.slice(),lineProg:crowLineProg.map(v=>round(v*100)),until:max(0,phaseEnd-(paused||lastState)),events,
   lost:paused&&wait?[wait.name,max(0,wait.deadline-lastState)]:null,
   result:result?[result.crowWins,result.reason,result.victim?.index??-1]:null,
   frames:players.map(p=>[round(p.x*1000),round(p.z*1000),round(p.y*1000),round(p.vx*1000),round(p.vz*1000),round(p.vy*1000),round(wrap(p.angle)*1000),p.egg,+p.secured,p.grab,p.hold,p.center,p.recover,p.wind,p.reach,p.land,p.ping,p.jumpCD,p.score,p.axis==='x'?1:0,+p.won,roster[p.index]?.ack||0,p.pushCD,p.charge,p.shield,...(rush?[+p.crow,p.grace]:[]),...(blitz?[p.trapped,p.safe,p.reload,max(0,p.returnAt-tick)]:[])])};
  events=[];
  if(blitz){st.shots=packShots(raid.shots);st.captures=raid.captures}
  if(!arcade)return all(st);
  // Only the traitor gets the secret until scores are final.
  st.arcade=raid.a;
  for(const [i,s] of roster.entries())if(s?.id)send(s.id,{...st,spy:result||i===raid.spy?raid.spy:-1});
 }
 function update(){
  let t=now();if(phase==='closed'||phase==='empty')return;
  for(let [i,s] of roster.entries())if(s){
   if(s.id&&t-s.last>6400){let id=s.id;disconnect(id);drop(id)}
   if(!s.id&&s.deadline&&t>=s.deadline){
    if(i===0){close('The host disconnected.');return}
    roster[i]=null;
    if(phase==='lobby'||phase==='final'){if(first===i)first=-1;table(s.name+' disconnected.')}
    else lobby(s.name+' could not reconnect. This match was cancelled.')
   }
  }
  if(phase==='lobby'||phase==='final')return;
  if(paused){if(t-lastState>220)snapshot();return}
  if(phase==='count'){
   if(t<phaseEnd){if(t-lastState>=85)snapshot();return}
   phase='play';nextTick=t;phaseEnd=0;snapshot()
  }
  if(phase==='result'){
   if(t>=phaseEnd){
    if(matchRound+1===rounds){phase='final';snapshot()}
    else{matchRound++;begin()}
   }else if(t-lastState>210)snapshot();
   return
  }
  if(phase==='play'){
   let steps=0;
   while(nextTick<=t&&steps++<30&&!result){simulate();nextTick+=1000/60;if(tick%3===0||result)snapshot()}
   if(t-nextTick>500)nextTick=t
  }
 }
 return {input,disconnect,update,close,get phase(){return phase}}
}
