// All bubble motion is in court coordinates, stepped by the host at 60 Hz.
export const PHASE = 30 * 60;
export const TRAP = 66;
export const RELOAD = 33;
export const phases = ['Bubble Blitz', 'Bounce Blitz', 'Triple Blitz'];
export const phaseAt = tick => Math.min(2, Math.floor(tick / PHASE));
export const bubbleY = ticks => ticks ? .85 * Math.sin(Math.PI*ticks/TRAP) : 0;
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));

// Teammates in a bubble are rescue targets. Don't snap to players behind the camera.
export function aimAt(players, p, angle, bot=false) {
  let best=Infinity, target=null;
  for (const q of players) {
    if (q===p) continue;
    const rescue=q.crow===p.crow;
    if (rescue ? !q.trapped : q.trapped || q.safe) continue;
    const dx=q.x-p.x, dz=q.z-p.z, d=Math.hypot(dx,dz);
    const turn=Math.abs(wrap(Math.atan2(dx,dz)-angle));
    if (d>9 || (!bot && turn>.52)) continue;
    const cost=d+(bot?0:turn*9)-(rescue?2:0);
    if (cost<best) { best=cost; target=q; }
  }
  return target;
}

export function pop(p, emit) {
  p.trapped=0;
  p.safe=135;
  emit('pop',p);
}

export function stepBubbles(game,inputs,emit,edge) {
  const {players,shots,tick}=game;
  const phase=phaseAt(tick);
  for(const p of players){
    if(p.safe) p.safe--;
    if(p.trapped && --p.trapped===0) pop(p,emit);
    if(p.reload) p.reload--;
    if(p.trapped || p.reload) continue;
    const input=inputs[p.index];
    if(p.person ? !input.fire : (tick+p.index*17)%27!==0 || game.random()>.39) continue;
    let direction=p.person && Number.isFinite(input.aim) ? input.aim : p.angle;
    const target=aimAt(players,p,direction,!p.person);
    if(!p.person && !target) continue;
    if(target){
      const lag=Math.min(.23,Math.hypot(target.x-p.x,target.z-p.z)/12);
      direction=Math.atan2(target.x+target.vx*lag-p.x,target.z+target.vz*lag-p.z);
    }
    p.angle=wrap(direction);
    p.reload=p.person?RELOAD:90;
    for(const spread of phase===2?[-.26,0,.26]:[0]){
      const a=direction+spread;
      shots.push({id:++game.serial,owner:p.index,crow:p.crow,x:p.x,z:p.z,
        vx:12*Math.sin(a),vz:12*Math.cos(a),life:55,bounce:phase>0});
    }
    emit('fire',p);
  }
  for(let i=shots.length-1;i>=0;i--){
    const b=shots[i];
    b.x+=b.vx/60; b.z+=b.vz/60; b.life--;
    for(const k of ['x','z']){
      if(Math.abs(b[k])<=edge) continue;
      if(!b.bounce){b.life=0;break}
      b.bounce=false; b[k]=Math.sign(b[k])*edge; b['v'+k]*=-1;
    }
    for(const q of players){
      if(!b.life || q.index===b.owner || Math.hypot(q.x-b.x,q.z-b.z)>.49) continue;
      if(b.crow===q.crow){
        if(!q.trapped) continue;
        pop(q,emit);
        emit('save',players[b.owner]);
      }else{
        if(q.trapped || q.safe || q.y>.43) continue;
        q.trapped=TRAP; q.wind=q.grab=q.hold=q.charge=0;
        q.vx=b.vx*.24; q.vz=b.vz*.24;
        emit('bubble',q);
        if(players[b.owner].person)emit('hit',players[b.owner]);
      }
      b.life=0;
    }
    if(!b.life) shots.splice(i,1);
  }
}

// Compact snapshots keep a stable ID so the renderer can interpolate between packets.
export const packShots = shots => shots.map(b=>[b.id,b.owner,+b.crow,Math.round(b.x*1000),Math.round(b.z*1000)]);
export const unpackShots = rows => rows.map(([id,owner,crow,x,z])=>({id,owner,crow:!!crow,x:x/1000,z:z/1000}));
