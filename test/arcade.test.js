import test from 'node:test';
import assert from 'node:assert/strict';
import { createArcade,stepArcade,modes,maps,events,validArcade } from '../src/engine/arcade.js';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';
import { initial,reward } from '../src/engine/rewards.js';

function make(mode='chaos',map='space',event=-1,person=true){
 const players=Array.from({length:12},(_,index)=>({index,person}));
 let seed=35;
 return createArcade(players,players.map(p=>p.index),{mode,map,event},()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32));
}
const step=(g,commands={})=>stepArcade(g,p=>({dx:0,dz:0,...commands[p.index]}));

test('every mode and arena simulates with consistent ownership',()=>{
 for(const mode of Object.keys(modes))for(const map of Object.keys(maps)){
  const g=make(mode,map,-1,false);
  for(let i=0;i<720&&!g.result;i++){
   step(g);
   if(i%12)continue;
   for(const p of g.players){
    assert.ok(Math.abs(p.x)<=7&&Math.abs(p.z)<=7);
    if(p.egg>=0)assert.equal(g.a.items[p.egg].owner,p.index);
   }
   for(const e of g.a.items)if(e.owner>=0)assert.equal(g.players[e.owner].egg,e.id);
  }
 }
});
test('all events start and expire, including temporary role swaps',()=>{
 for(const id of events.keys()){
  const g=make('chaos','space',id);
  g.tick=g.next-1;step(g);
  assert.equal(g.a.event,id);
  assert.equal(g.players[0].crow,id!==6);
  g.tick=g.a.until-1;step(g);
  assert.equal(g.a.event,-1);
  assert.ok(g.players.every(p=>p.crow===p.baseCrow));
 }
});
test('passing, automatic catch and Crow interception',()=>{
 for(const intercept of [false,true]){
  const g=make(),p=g.players[2],q=g.players[3],c=g.players[0];
  const e=g.a.items.find(e=>e.type===0);
  for(const other of g.players)Object.assign(other,{x:-6,z:-6});
  Object.assign(p,{x:e.x,z:e.z});
  Object.assign(q,{x:5,z:p.z});
  if(intercept)Object.assign(c,{x:p.x+.85,z:p.z});
  step(g,{2:{wants:true}});
  assert.equal(p.egg,e.id);
  step(g,{2:{pass:true}});
  for(let i=0;i<48;i++)step(g);
  assert.equal(p.egg,-1);
  if(intercept){assert.equal(c.s.tags,1);assert.ok(e.wait)}
  else{assert.equal(p.s.passes,1);assert.equal(q.egg,e.id)}
 }
});
test('king follows the holder and rivals steal after protection',()=>{
 const g=make('king'),[p,q]=g.players;
 p.x=p.z=q.x=q.z=0;
 step(g,{0:{wants:true}});
 step(g,{1:{wants:true}});
 assert.equal(p.egg,0);
 p.grace=0;step(g,{1:{wants:true}});
 assert.equal(q.egg,0);
 q.x=2;step(g);assert.equal(g.a.items[0].x,q.x);
});
test('the host keeps the spy private and rejects solo-only room modes',()=>{
 assert.equal(validArcade({mode:'escape',map:'space'},true),null);
 const frames=new Map();
 const room=createRoom('ABCDEF',(id,m)=>{if(m.k==='state')frames.set(id,m)},()=>{},()=>0);
 for(let i=0;i<4;i++)room.input('p'+i,{k:'hello',name:'p'+i,v:ROOM_VERSION,code:'ABCDEF',create:i===0,rush:true,arcade:{mode:'traitor',map:'space'}});
 for(let i=1;i<4;i++)room.input('p'+i,{k:'ready',on:true});
 room.input('p0',{k:'start'});
 assert.equal(frames.size,4);
 const spies=[...frames].filter(([,s])=>s.spy>=0);
 assert.equal(spies.length,1);
 assert.equal(spies[0][0],'p'+spies[0][1].spy);
 assert.equal(spies[0][1].arcade.spy,undefined);
});
test('daily rewards apply once and losses reset the streak',()=>{
 const profile=structuredClone(initial),day=new Date('2026-01-01T00:00:00Z');
 const p={score:11,won:true};
 for(let i=0;i<3;i++)reward(profile,'heist',p,day);
 assert.equal(profile.coins,50);
 assert.ok(profile.badges.includes('Hat trick'));
 reward(profile,'heist',{...p,won:false},day);
 assert.equal(profile.streak,0);assert.equal(profile.bestStreak,3);
});
test('escape adds one hunter per wave even with shuffled seats',()=>{
 const players=Array.from({length:12},(_,index)=>({index,person:true}));
 const order=[10,8,0,1,2,3,4,5,6,7,9,11];
 const g=createArcade(players,order,{mode:'escape',map:'space'});
 const hunters=()=>players.filter(p=>p.crow&&!p.s.hidden).length;
 step(g);assert.equal(hunters(),1);
 g.tick=899;step(g);assert.equal(hunters(),2);
});
