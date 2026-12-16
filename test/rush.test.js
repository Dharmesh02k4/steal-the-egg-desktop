import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom, ROOM_VERSION} from '../src/engine/createRoom.js';
import {chooseGuardTarget, shouldDodge} from '../src/engine/classicAI.js';
import {createRush, stepRush, EDGE, GOAL, LIMIT, SEATS} from '../src/engine/rush.js';

const idle=()=>({dx:0,dz:0});
const step=(game,read=idle)=>stepRush(game,read,()=>{});
function setup() {
  const players=Array.from({length:SEATS},(_,index)=>({index,person:true}));
  const game=createRush(players,players.map(p=>p.index),()=>.5);
  for (const p of players) p.grace=0;
  return game;
}

test('contact recruits a carrier, returns their egg and prevents chain tags',()=>{
  const game=setup(), [crow,,p,next]=game.players;
  assert.equal(game.players.filter(p=>p.crow).length,2);
  Object.assign(p,{x:crow.x,z:crow.z,egg:2,charge:1});
  Object.assign(next,{x:crow.x+.12,z:crow.z});
  game.eggs[2]=p.index;
  step(game);
  assert.ok(p.crow && p.recover>0);
  assert.equal(p.charge,0);
  assert.equal(game.eggs[2],-1);
  assert.equal(crow.score,1);
  step(game);
  assert.equal(next.crow,false);
});

test('jump, nest and shield each block a tag, manual reach works outside contact',()=>{
  for (const option of ['jump','nest','grace','tag']) {
    const game=setup(),[crow,,p]=game.players;
    p.x=crow.x+.7;p.z=crow.z;
    if (option==='nest') p.z=crow.z=0;
    if (option==='grace') p.grace=40;
    for (let i=0;i<8;i++) step(game,q=>({...idle(),tag:q===crow&&i===0,jump:option==='jump'&&q===p}));
    assert.equal(p.crow,option==='tag',option);
  }
});

function bank(game,p) {
  Object.assign(p,{x:p.home.x,z:p.home.z,egg:0,hold:7});
  game.eggs[0]=p.index;
  step(game);
}

test('third bank saves the oldest two recruits, resets their actions and respawns the egg',()=>{
  const game=setup(),[a,b,p,q,carrier]=game.players;
  p.x=a.x;p.z=a.z;q.x=b.x;q.z=b.z;
  step(game);
  assert.equal(game.converted.length,2);
  game.secured=2;
  bank(game,carrier);
  assert.ok(!p.crow && !q.crow && p.grace && q.grace);
  assert.equal(game.converted.length,0);
  assert.equal(carrier.score,2);
  assert.ok(game.eggs[0]<-1);
  for (let i=0;i<210;i++) step(game);
  assert.equal(game.eggs[0],-1);
});

test('last runner can trigger a rescue before the next milestone',()=>{
  const game=setup();
  for (const p of game.players.slice(3)) {
    p.crow=true;game.converted.push(p);
  }
  bank(game,game.players[2]);
  assert.equal(game.secured,1);
  assert.equal(game.players.filter(p=>!p.crow).length,3);
});

test('victory paths, no free win from being caught and no duplicate scoring',()=>{
  const game=setup(),[a,,p]=game.players;
  for (const q of game.players.slice(3)) q.crow=true;
  p.x=a.x;p.z=a.z;
  assert.equal(step(game).crowWins,true);
  assert.equal(p.won,false);
  assert.equal(a.score,4);
  step(game);
  assert.equal(a.score,4);
  const deadline=setup();deadline.tick=LIMIT-1;
  assert.equal(step(deadline).crowWins,true);
  const delivery=setup();delivery.secured=GOAL-1;
  bank(delivery,delivery.players[2]);
  assert.equal(delivery.result.crowWins,false);
  assert.equal(delivery.players[2].score,5);
});

test('12 human seats, host settings, overflow, pause, resume and rematch',()=>{
  let now=500;
  const messages=[];
  const room=createRoom('ABCDEF',(id,m)=>messages.push({id,...m}),()=>{},()=>now);
  const last=(id,k)=>messages.findLast(m=>m.id===id && m.k===k);
  const join=(id,data={})=>room.input(id,{k:'hello',name:id,v:ROOM_VERSION,code:'ABCDEF',...data});
  for (let i=0;i<12;i++) join('p'+i,{create:i===0,rush:i===0});
  join('extra');assert.match(last('extra','reject').why,/12/);
  const lobby=last('p0','lobby');
  assert.equal(lobby.people.length,12);
  assert.equal(lobby.rounds,1);
  const token=last('p11','welcome').token;
  room.input('p0',{k:'settings',first:11,rounds:5});
  for(let i=1;i<12;i++) room.input('p'+i,{k:'ready',on:true});
  room.input('p0',{k:'start'});
  now+=3200;room.update();
  const frame=last('p11','state');
  assert.equal(frame.frames.length,12);
  assert.ok(frame.frames.every(row=>row.length===27 && row.every(Number.isFinite)));
  assert.equal(frame.frames[11][25],1);
  assert.equal(frame.frames.filter(row=>row[25]).length,2);
  room.disconnect('p11');
  assert.ok(last('p0','state').lost);
  join('back',{token});
  assert.equal(last('back','welcome').seat,11);
  assert.equal(last('back','state').lost,null);
  for(let i=0;i<200 && room.phase!=='final';i++){
    for(let j=0;j<12;j++)room.input(j===11?'back':'p'+j,{k:'ping'});
    now+=500;room.update();
  }
  assert.equal(room.phase,'final');
  room.input('p0',{k:'lobby'});
  assert.equal(room.phase,'lobby');
  assert.equal(last('back','lobby').people.length,12);
});

test('seeded bot matches finish in bounds with a valid owner for each carried egg',()=>{
  for(let seed=1;seed<=5;seed++){
    let s=seed;
    const game=setup();
    for(const p of game.players) p.person=false;
    game.random=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
    while (!game.result && game.tick<LIMIT) {
      step(game);
      for(const p of game.players){
        assert.ok(Math.abs(p.x)<=EDGE && Math.abs(p.z)<=EDGE);
        if(p.egg>=0) assert.equal(game.eggs[p.egg],p.index);
      }
    }
    assert.ok(game.result);
  }
});

test('Classic guard predicts a crossing and completes a patrol, runners jump to dodge',()=>{
  const c={x:0,z:1.7,axis:'z',center:0,recover:0};
  const r={x:1,z:.8,vx:-4,vz:0,egg:-1};
  const target=chooseGuardTarget(c,[r],null,[],[],1,200);
  assert.equal(target.axis,'z');
  assert.ok(target.near);
  assert.ok(chooseGuardTarget(c,[],null,[],[],1,200).value>3.65);
  assert.equal(chooseGuardTarget(c,[],null,[],[1],1,200).value,0);
  assert.ok(shouldDodge(r,c,[r,{x:1.1,z:.9,charge:9}]));
});
