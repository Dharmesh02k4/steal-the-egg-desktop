import { resetPush, stepPush } from './push.js';
import { stepBubbles, RELOAD } from './bubbles.js';

export const SEATS = 12;
export const EDGE = 7;
export const GOAL = 16;
export const LIMIT = 90 * 60;
export const RESCUE = 3;
export const TAG_RANGE = 0.96;
export const PADS = [[-5.25,-5.25],[5.25,-5.25],[-5.25,5.25],[5.25,5.25]]
  .map(([x,z],i) => ({ x, z, i, name:'ABCD'[i] }));
export const NAMES = ['You','Kabir','Mira','Dev','Anya','Leo','Noor','Sam','Kai','Pia','Avi','Tara'];

const nest = { x:0, z:0 };
const distance = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
const clamp = (v,lo,hi) => Math.max(lo, Math.min(hi, v));
const timers = ['land','jumpCD','ping','reach','recover','grace','edge'];

// Seat order stays fixed through conversions. The starting Crows cannot be rescued.
export function createRush(players, order, random = Math.random, blitz = false) {
  order.forEach((seat, slot) => {
    const p = players[seat], crow = slot < 2 || (blitz && slot >= SEATS-2);
    const home = crow ? null : PADS[(slot-2)%4];
    const lane = Math.floor((slot-2)/4);
    const x = crow ? (slot<2 ? 0 : slot===SEATS-1 ? 2.5 : -2.5) : home.x * (lane === 1 ? .65 : 1);
    const z = crow ? (slot>=2?0:slot?2.5:-2.5) : home.z * (lane === 2 ? .65 : 1);
    Object.assign(p, {
      x,z,home,crow,captain:crow,angle:Math.atan2(-x,-z),y:0,vy:0,vx:0,vz:0,
      grab:0,hold:0,secured:false,egg:-1,wind:0,center:0,won:false,score:0,tags:0,
      trapped:0,safe:0,reload:0,returnAt:0,
      target:null,side:random()<.5 ? -1 : 1,commit:0,
      launch:crow ? 0 : 25 + lane*125 + Math.floor(random()*105),
    });
    for (const k of timers) p[k]=0;
    resetPush(p);
    if (!crow) p.grace=180;
    if (p.rig) Object.assign(p.rig,{phase:0,strong:0,bend:0,lean:0});
  });
  return { players, random, blitz, level:1, tick:0, shots:[], serial:0, captures:0, secured:0, eggs:[-1,-1,-1,-1], converted:[], result:null };
}

// Negative egg states are either ready (-1) or counting up to a respawn.
// Only this simulation changes teams or owns eggs, in solo and on the room host.
export function stepRush(game, read, emit) {
  if (game.result) return game.result;
  const {players, eggs} = game;
  game.tick++;
  for (let i=0;i<eggs.length;i++) if (eggs[i]<-1) eggs[i]++;
  // Return recruits after eight seconds so everyone keeps playing.
  while(game.blitz && game.converted.length && game.converted[0].returnAt<=game.tick) rescue(game,emit);
  const runners = players.filter(p=>!p.crow), crows = players.filter(p=>p.crow);
  const inputs = players.map(p => p.person ? read(p) : p.crow
    ? hunt(p,game,runners,crows) : raid(p,game,crows,runners));
  for (const p of players) move(p,inputs[p.index],emit);
  if(game.blitz) stepBubbles(game,inputs,emit,EDGE);
  stepPush(runners.filter(p=>!p.trapped),inputs,game.tick,emit);

  // Resolve tags before banking. A new Crow never gets to tag on the same tick.
  for (const c of crows) {
    c.center = distance(c,nest)<1.3 ? Math.min(60,c.center+1) : 0;
    if (c.trapped || c.recover || c.center>=60) { c.wind=0; continue; }
    const swing = c.wind>0 && --c.wind===0;
    let victim = null, reach = swing ? TAG_RANGE : .49;
    for (const p of runners) {
      if (p.crow || p.grace || p.y>.39 || distance(p,nest)<1.4) continue;
      const d = distance(c,p);
      if (d<=reach) { victim=p; reach=d; }
    }
    if (victim) {
      c.angle=Math.atan2(victim.x-c.x,victim.z-c.z);
      c.recover=game.blitz?156:240; c.reach=10; c.wind=0; c.score++; c.tags++; game.captures++;
      if (victim.egg>=0) eggs[victim.egg]=-1;
      switchSide(victim,true,game.blitz);
      victim.returnAt=game.tick+480;
      game.converted.push(victim);
      if(game.blitz) emit('caught',c);
      emit('convert',victim);
    } else if (swing) {
      c.reach=10; c.recover=48; emit('miss',c);
    } else if (inputs[c.index].tag && !c.wind) {
      c.wind=6;
    }
  }
  for (const p of runners) {
    if (p.crow || p.trapped) continue;
    if (p.egg<0) {
      const slot=eggs.indexOf(-1);
      p.grab=slot!==-1 && ((game.blitz && p.person) || inputs[p.index].wants) && !p.y && distance(p,nest)<=1 ? p.grab+1 : 0;
      if (p.grab>=5) {
        p.grace=Math.max(game.blitz?88:74,p.grace); p.egg=slot; eggs[slot]=p.index; p.grab=0; emit('grab',p);
      }
    } else {
      p.hold=!p.y && distance(p,p.home)<=.82 ? p.hold+1 : 0;
      if (p.hold<8) continue;
      eggs[p.egg]=game.blitz ? -155-p.egg*68 : -211-p.egg*90;
      p.egg=-1; p.hold=0; p.grace=125; p.score+=2; p.launch=game.tick+50;
      game.secured++; emit('home',p);
      // One runner left? Their next delivery always triggers a rescue.
      if (game.secured%RESCUE===0 || game.converted.length===SEATS-(game.blitz?5:3)){
        for(let i=0;i<2 && game.converted.length;i++) rescue(game,emit);
      }
      if(!game.blitz && game.secured===GOAL) break;
    }
  }
  if(!game.blitz){
    if (game.secured>=GOAL) return finish(game,false,'All '+GOAL+' eggs delivered!');
    if (players.every(p=>p.crow)) return finish(game,true,'Every runner joined the Crows!');
    if (game.tick>=LIMIT) return finish(game,true,'The Crows held the nest until time ran out.');
    return;
  }
  // A clean sweep restarts the chase, never the clock.
  if(players.every(p=>p.crow)){
    while(game.converted.length) rescue(game,emit);
    emit('sweep',players[0]);
  }
  if(game.tick>=LIMIT) return finishBlitz(game);
}

function rescue(game,emit){
  const saved=game.converted.shift();
  switchSide(saved,false,game.blitz);
  saved.launch=game.tick;
  emit('rescue',saved);
}

function switchSide(p,crow,blitz) {
  Object.assign(p,{crow,egg:-1,grab:0,hold:0,wind:0,reach:0,ping:0,center:0,
    trapped:0,safe:100,returnAt:0,recover:crow?(blitz?75:180):0,grace:crow?0:(blitz?155:240),jumpCD:0,commit:0,target:null});
  resetPush(p);
}

function finish(game,crowWins,reason) {
  for (const p of game.players) {
    // Switching on the final tag cannot award a free win.
    p.won=crowWins ? p.crow && (p.captain || p.tags>0) : !p.crow;
    p.vx=p.vz=p.wind=p.grab=p.hold=p.ping=0;
    if (p.won) p.score+=3;
  }
  return game.result={crowWins,reason};
}

function finishBlitz(game) {
  const crowWins=game.captures>2*game.secured, tie=game.captures===2*game.secured;
  for(const p of game.players){
    p.won=!tie && p.crow===crowWins;
    p.vx=p.vz=p.wind=p.grab=p.hold=p.ping=p.trapped=0;
  }
  game.shots.length=0;
  const reason='Runners '+(game.secured*2)+' · Crows '+game.captures;
  return game.result={crowWins,reason};
}

function move(p,u,emit) {
  for (const k of timers) if (p[k]) p[k]--;
  if(p.trapped){
    p.x=clamp(p.x+p.vx/60,-EDGE,EDGE); p.z=clamp(p.z+p.vz/60,-EDGE,EDGE);
    p.vx*=.91; p.vz*=.91;
    return;
  }
  if (!p.crow && u.ping && !p.ping) { p.ping=120; emit('ping',p); }
  if (!p.crow && u.jump && !p.y && !p.jumpCD) {
    p.vy=5.76; p.jumpCD=65; emit('jump',p);
  }
  if (p.vy || p.y) {
    p.vy-=19.8/60;
    p.y+=p.vy/60;
    if (p.y<=0) { p.vy=p.y=0; p.land=8; emit('land',p); }
  }
  let speed=p.crow ? (p.captain?3.1:2.6) : p.egg>=0 ? 3.6 : 4.2;
  if (p.crow && p.recover) speed*=.68;
  if (p.egg>=0 && distance(p,p.home)<.74) speed=0;
  if (u.wants && p.egg<0 && !p.crow && distance(p,nest)<.91) speed=0;
  const scale=Math.min(1,speed/(Math.hypot(u.dx,u.dz)||1));
  const ax=u.dx*scale-p.vx, az=u.dz*scale-p.vz;
  const accel=Math.min(1,(p.y?.18:.33)/(Math.hypot(ax,az)||1));
  p.vx+=ax*accel; p.vz+=az*accel;
  for (const k of ['x','z']) {
    p[k]+=p['v'+k]/60;
    if (Math.abs(p[k])>EDGE) {
      p[k]=clamp(p[k],-EDGE,EDGE); p['v'+k]=0;
      if (!p.edge && p.person) emit('boundary',p);
      p.edge=36;
    }
  }
  if (Math.hypot(p.vx,p.vz)>.17 && (!p.person || p.reload<RELOAD-11)) {
    const turn=Math.atan2(p.vx,p.vz)-p.angle;
    p.angle+=Math.atan2(Math.sin(turn),Math.cos(turn))*.31;
  }
}

// Give each hunter a different interception point. Retarget periodically so a
// runner can fake a turn or draw the patrol away by signalling.
function hunt(p,game,runners,crows) {
  if (!p.target || p.target.crow || game.tick>=p.commit) {
    let best=Infinity;
    for (const r of runners) {
      const pursuit=crows.filter(c=>c!==p && c.target===r).length;
      const cost=distance(p,r)+pursuit*4-(r.trapped?2.6:0)+(r.grace?8:0)-(r.egg>=0?3:0)-(r.ping>60?3.5:0);
      if (cost<best) { p.target=r; best=cost; }
    }
    p.commit=game.tick+24+Math.floor(game.random()*20);
  }
  const r=p.target, d=distance(p,r), lead=Math.min(.55,d*.11)*[.45,1,1.28][game.level];
  let x=r.x+lead*r.vx, z=r.z+lead*r.vz;
  if (p.center>38) {
    const angle=Math.atan2(r.x,r.z)+p.side*.65;
    x=2.3*Math.sin(angle); z=2.3*Math.cos(angle);
  }
  const u=steer(p,x,z,4.6,crows);
  u.tag=d<[.65,.82,.94][game.level] && r.y<.2 && !r.grace && distance(r,nest)>=1.4;
  return u;
}

function raid(p,game,crows,runners) {
  const d=distance(p,nest), carrying=p.egg>=0;
  const ready=game.tick>=p.launch && game.eggs.includes(-1);
  const angle=Math.atan2(p.home.x,p.home.z) + p.side*(.42+.46*Math.sin(game.tick*.027+p.index));
  // Wait on the flanks when the nest is empty, then converge from several angles.
  const goal=carrying ? p.home : ready ? nest : {x:Math.sin(angle)*4,z:Math.cos(angle)*4};
  let threat=null, gap=Infinity;
  for (const c of crows) {
    if (c.recover>18 || c.center>=60) continue;
    const near=distance(c,p);
    if (near<gap) { threat=c; gap=near; }
  }
  const u=steer(p,goal.x,goal.z,carrying?3.6:3.95,runners);
  if (threat && gap<2.3 && (carrying || d>1.1)) {
    const dx=p.x-threat.x, dz=p.z-threat.z;
    const side=dx*u.dz-dz*u.dx>0?1:-1;
    const dodge=(2.3-gap)/(gap+.1);
    u.dx+=(dx*.55-side*dz)*dodge*1.65;
    u.dz+=(dz*.55+side*dx)*dodge*1.65;
    u.jump=gap<1.23 && !p.jumpCD && !p.grace && (carrying || d>1.6);
  }
  u.wants=ready && !carrying && d<=1;
  return u;
}

function steer(p,x,z,speed,team) {
  const k=speed/Math.max(.4,Math.hypot(x-p.x,z-p.z));
  let dx=(x-p.x)*k, dz=(z-p.z)*k;
  for (const other of team) {
    if (p===other) continue;
    const d=distance(p,other);
    if (d<.93) {
      const repel=3*(.93-d)/(d+.05);
      dx+=(p.x-other.x)*repel; dz+=(p.z-other.z)*repel;
    }
  }
  return {dx,dz};
}
