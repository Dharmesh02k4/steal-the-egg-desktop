import test from 'node:test';
import assert from 'node:assert/strict';
import { createRush, stepRush, EDGE, LIMIT, SEATS } from '../src/engine/rush.js';
import { aimAt, stepBubbles, packShots, unpackShots, TRAP, PHASE, RELOAD } from '../src/engine/bubbles.js';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';

function setup(blitz=true) {
  const players=Array.from({length:SEATS},(_,index)=>({index,person:true}));
  return createRush(players,players.map(p=>p.index),()=>.5,blitz);
}
const idle=()=>({dx:0,dz:0});
const step=(g,read=idle)=>stepRush(g,read,()=>{});

test('shooting traps opponents, a teammate can pop the bubble and prevent a chain of hits',()=>{
  const game=setup(), [enemy,friend,shooter]=game.players;
  Object.assign(shooter,{x:0,z:0});
  Object.assign(enemy,{x:0,z:1});
  Object.assign(friend,{x:0,z:2});
  assert.equal(aimAt(game.players,shooter,0),enemy);
  assert.equal(aimAt([enemy,shooter],shooter,Math.PI),null);
  const events=[];
  function volley(player,aim){
    const inputs=game.players.map(p=>({fire:p===player,aim}));
    for(let i=0;i<4;i++)stepBubbles(game,inputs,(k,p)=>events.push([k,p.index]),EDGE);
  }
  volley(shooter,0);
  assert.ok(enemy.trapped && shooter.reload);
  assert.equal(game.shots.length,0);
  assert.equal(aimAt(game.players,friend,Math.PI),enemy);
  volley(enemy,Math.PI);
  assert.equal(enemy.reload,0);
  volley(friend,Math.PI);
  assert.equal(enemy.trapped,0);
  assert.ok(enemy.safe);
  assert.ok(events.some(([k,i])=>k==='save'&&i===1));
  shooter.reload=0;
  volley(shooter,0);
  assert.equal(enemy.trapped,0);
});

test('a trapped player cannot tag or collect eggs, pops automatically and regains control',()=>{
  const g=setup(), [crow,,runner]=g.players;
  Object.assign(runner,{x:crow.x,z:crow.z,grace:0});
  crow.trapped=TRAP;
  for(let i=0;i<TRAP-1;i++)step(g);
  assert.ok(!runner.crow && crow.trapped);
  step(g);
  assert.ok(!crow.trapped && crow.safe && runner.crow);
  const next=g.players[3];
  Object.assign(next,{x:0,z:0,trapped:10});
  for(let i=0;i<9;i++)step(g);
  assert.equal(next.egg,-1);
  for(let i=0;i<5;i++)step(g);
  assert.ok(next.egg>=0);
});

test('bounce and spread start on schedule, reload is enforced and shot snapshots round trip',()=>{
  for(const [tick,count] of [[PHASE-1,0],[PHASE,1],[2*PHASE,3]]){
    const g=setup(), p=g.players[2];
    g.tick=tick;
    Object.assign(p,{x:0,z:EDGE-.01});
    const inputs=g.players.map(q=>({fire:q===p,aim:0}));
    stepBubbles(g,inputs,()=>{},EDGE);
    assert.equal(p.reload,RELOAD);
    assert.equal(g.shots.length,count);
    assert.ok(g.shots.every(b=>b.vz<0 && !b.bounce));
    const data=packShots(g.shots);
    assert.deepEqual(packShots(unpackShots(data)),data);
    stepBubbles(g,inputs,()=>{},EDGE);
    assert.equal(g.serial,count||1);
  }
  const rush=setup(false);
  step(rush,()=>({...idle(),fire:true,aim:0}));
  assert.equal(rush.serial,0);
});

test('Blitz continues after a sweep or 16 eggs and resolves points only at the buzzer',()=>{
  const g=setup(), [crow,,runner]=g.players;
  assert.equal(g.players.filter(p=>p.crow).length,4);
  for(const q of g.players.slice(3).filter(p=>!p.captain)){
    q.crow=true;q.returnAt=480;g.converted.push(q);
  }
  Object.assign(runner,{x:crow.x,z:crow.z,grace:0});
  g.secured=16;
  step(g);
  assert.equal(g.result,null);
  assert.equal(g.captures,1);
  assert.equal(g.players.filter(p=>!p.crow).length,8);
  g.tick=LIMIT-1;
  assert.equal(step(g).crowWins,false);
  assert.equal(step(g),g.result);
  assert.equal(g.tick,LIMIT);
  const tie=setup();tie.tick=LIMIT-1;
  step(tie);assert.ok(tie.players.every(q=>!q.won));
});

test('a tagged runner returns after eight seconds, even with no deliveries',()=>{
  const g=setup(), [crow,,runner]=g.players;
  Object.assign(runner,{x:crow.x,z:crow.z,grace:0});
  step(g);
  assert.ok(runner.crow);
  for(let i=0;i<479;i++)step(g);
  assert.ok(runner.crow);
  step(g);
  assert.ok(!runner.crow && runner.grace);
  g.tick=LIMIT-1;
  assert.ok(step(g).crowWins);
});

test('a complete bot match reaches the time limit with bounded shots and valid ownership',()=>{
  const g=setup();
  let seed=24, rescues=0, hits=0;
  g.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(const p of g.players)p.person=false;
  const emit=k=>{if(k==='save')rescues++;if(k==='bubble')hits++};
  for(let i=1;i<=LIMIT;i++){
    stepRush(g,idle,emit);
    assert.equal(g.tick,i);
    assert.equal(!!g.result,i===LIMIT);
    assert.ok(g.shots.length<=128);
    for(const b of g.shots)assert.ok(Math.abs(b.x)<=EDGE&&Math.abs(b.z)<=EDGE);
    for(const p of g.players)if(p.egg>=0)assert.equal(g.eggs[p.egg],p.index);
  }
  assert.ok(hits>0&&rescues>0&&g.captures>0&&g.secured>0);
  assert.equal(g.shots.length,0);
});

test('only the room host creates shots and verifies the input and cooldown',()=>{
  let now=500, state;
  const room=createRoom('ABCDEF',(id,m)=>{if(id==='p0'&&m.k==='state')state=m},()=>{},()=>now);
  for(let i=0;i<12;i++){
    room.input('p'+i,{k:'hello',name:'p'+i,v:ROOM_VERSION,code:'ABCDEF',create:i===0,rush:true,blitz:true});
    if(i)room.input('p'+i,{k:'ready',on:true});
  }
  room.input('p0',{k:'start'});
  now+=3200;room.update();
  assert.ok(state.frames.every(row=>row.length===31&&row.every(Number.isFinite)));
  assert.equal(state.captures,0);
  for(let seq=1;seq<=3;seq++){
    room.input('p0',{k:'move',seq,epoch:state.epoch,dx:0,dz:0,fire:true,aim:seq===1?NaN:0});
    now+=50;room.update();
    assert.equal(state.shots.length,seq===1?0:1);
  }
  assert.equal(state.shots[0][1],0);
});
