import * as T from 'three';
import {aimAt, bubbleY, RELOAD} from './bubbles.js';

// A school of brightly coloured pufferfish. Each follows its player's hand.
export function makeBubbleArt({court,group,ball,hoop,combine,camera,project,canvas}) {
  const ctx=canvas.getContext('2d'), toys=[], shots=new Map(), pool=[];
  const orbGeometry=new T.SphereGeometry(1,12,8);
  const tints=[0x12c9ff,0xff528f,0xffffff];
  const materials=tints.map(color=>new T.MeshBasicMaterial({color}));
  const layer=group(court);
  const palm=new T.Vector3();
  let feedback=0;
  function fish(){
    const root=group(layer), blue=0x10bff9, yellow=0xffbd1c, navy=0x153066;
    ball(root,blue,0,.064,.08,.158,.164,.24,14);
    ball(root,0xfff7c6,0,.008,.105,.15,.108,.208,12);
    ball(root,navy,0,.062,.299,.098,.095,.031);
    hoop(root,0xff6b3b,0,.063,.319,.093,.03,18);
    ball(root,yellow,0,.212,.062,.036,.074,.112).rotation.x=-.48;
    for (const side of [-1,1]){
      ball(root,0xffffff,side*.115,.126,.167,.061,.069,.06);
      ball(root,navy,side*.151,.131,.189,.033,.043,.036);
      ball(root,0xffffff,side*.171,.146,.201,.011);
      ball(root,0xff8b8f,side*.142,.067,.157,.016,.021,.039);
      ball(root,yellow,side*.157,.053,.002,.04,.066,.104).rotation.x=-.5;
      ball(root,0xff733e,0,.061+side*.058,-.16,.05,.057,.103).rotation.x=side*.64;
    }
    combine(root);
    return root;
  }
  function projectile(){
    const g=group(layer);
    for(let i=0;i<3;i++){
      const o=new T.Mesh(orbGeometry,materials[i===1?2:0]);g.add(o);
      o.scale.setScalar([.155,.042,.064][i]);
    }
    g.children[1].position.set(-.066,.081,.113);
    g.children[2].position.set(.015,-.021,-.275);
    return g;
  }
  function resize(){
    const ratio=Math.min(devicePixelRatio,1.5);
    canvas.width=Math.round(innerWidth*ratio);canvas.height=Math.round(innerHeight*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
  }
  function glass(x,y,r,crow){
    const color=crow?'255,96,166':'48,215,255';
    const sheen=ctx.createRadialGradient(x,y,r*.35,x,y,r);
    sheen.addColorStop(0,'rgba('+color+',.06)');
    sheen.addColorStop(.78,'rgba('+color+',.22)');
    sheen.addColorStop(1,'rgba('+color+',.8)');
    ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=sheen;ctx.fill();
    ctx.lineWidth=2;ctx.strokeStyle='#ffffffde';ctx.stroke();
    ctx.lineCap='round';
    for(const [a,b,w,c] of [[3.7,4.22,.089,'white'],[4.4,4.48,.068,'white'],[.32,1.65,.04,'#fff693'],[1.8,2.55,.054,'#ffa8f7']]){
      ctx.beginPath();ctx.arc(x,y,r*.88,a,b);ctx.strokeStyle=c;ctx.lineWidth=r*w;ctx.stroke();
    }
  }
  function draw(players,me,raid,yaw,time,dt,playing){
    ctx.clearRect(0,0,innerWidth,innerHeight);
    const target=playing&&!me.trapped ? aimAt(players,me,yaw+Math.PI) : null;
    for(const p of players){
      const toy=toys[p.index]??=fish();
      toy.visible=p.rig.root.visible&&!p.won&&!p.trapped&&p.ping<=60;
      if(toy.visible){
        p.rig.arms[1].palm.getWorldPosition(palm);
        toy.position.copy(palm);
        toy.rotation.set(-.04-.18*Math.max(0,(p.reload-(p.person?RELOAD:90)+7)/7),p.angle,0,'YXZ');
        toy.translateZ(.072);
      }
      if(p.trapped && p.rig.root.visible){
        const mid=project(p.x,p.y+bubbleY(p.trapped)+.95,p.z);
        const r=innerHeight/(2*Math.tan(camera.fov*Math.PI/360)*Math.max(1,camera.position.distanceTo(p.rig.root.position)));
        if(!mid.behind)glass(mid.x,mid.y,r*1.12,!p.crow);
      }
    }
    const live=new Set();
    for(const b of raid.shots){
      let orb=shots.get(b.id);
      if(!orb){
        orb=pool.pop()||projectile();orb.visible=true;
        orb.position.set(b.x,1.1,b.z);
        orb.children[0].material=orb.children[2].material=materials[+b.crow];
        shots.set(b.id,orb);
      }
      live.add(b.id);
      const k=1-Math.exp(-dt*50);
      const dx=b.x-orb.position.x,dz=b.z-orb.position.z;
      if(Math.hypot(dx,dz)>.001)orb.rotation.y=Math.atan2(dx,dz);
      orb.position.x+=dx*k;orb.position.z+=dz*k;
      orb.position.y=1.08+.055*Math.sin(time*14+b.id);
    }
    for(const [id,orb] of shots)if(!live.has(id)){orb.visible=false;pool.push(orb);shots.delete(id)}
    // A small hit marker stays on the player's sight even when aim assist picks a new target.
    feedback=Math.max(0,feedback-dt);
    if(!playing||me.trapped)return;
    const aim=target?project(target.x,1.04+target.y+bubbleY(target.trapped),target.z):
      project(me.x-4*Math.sin(yaw),1.05,me.z-4*Math.cos(yaw));
    if(aim.behind)return;
    if(feedback>0){
      ctx.strokeStyle='#fff17f';ctx.lineWidth=4;ctx.lineCap='round';
      for(const dx of [-1,1])for(const dy of [-1,1]){
        const r=16+feedback*42;
        ctx.beginPath();ctx.moveTo(aim.x+dx*r,aim.y+dy*r);
        ctx.lineTo(aim.x+dx*(r+6),aim.y+dy*(r+6));ctx.stroke();
      }
    }
    const color=target?(target.crow===me.crow?'#62ffbc':'#ffe451'):'white';
    for(const [w,c] of [[6,'#17253eaa'],[2.6,color]]){
      ctx.lineWidth=w;ctx.strokeStyle=c;
      for(let i=0;i<4;i++){
        ctx.beginPath();ctx.arc(aim.x,aim.y,target?18:11,Math.PI*i/2+.19,Math.PI*(i+1)/2-.19);ctx.stroke();
      }
    }
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(aim.x,aim.y,2.5,0,Math.PI*2);ctx.fill();
  }
  function enable(on){
    layer.visible=on;canvas.hidden=!on;
    feedback=0;
    if(on)resize();
    for(const orb of shots.values()){orb.visible=false;pool.push(orb)}
    shots.clear();
  }
  enable(false);
  return {enable,draw,resize,hit(){feedback=.23}};
}
