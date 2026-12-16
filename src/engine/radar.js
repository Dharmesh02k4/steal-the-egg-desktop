import { EDGE, PADS } from './rush.js';

// Rotate with the camera so up on the radar always means forward.
export function drawRadar(canvas,players,me,yaw,available,arcade) {
  const ctx=canvas.getContext('2d'), half=canvas.width/2, scale=half*.64/EDGE;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save();
  ctx.translate(half,half);
  ctx.rotate(yaw);
  ctx.strokeStyle='#bbdafa99';ctx.lineWidth=2;
  ctx.strokeRect(-EDGE*scale,-EDGE*scale,2*EDGE*scale,2*EDGE*scale);
  function dot(x,z,r,fill,edge='#0b172b'){
    ctx.beginPath();ctx.arc(x*scale,z*scale,r,0,Math.PI*2);
    ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=edge;ctx.stroke();
  }
  for(const pad of PADS){
    const target=!me.crow && me.home===pad;
    dot(pad.x,pad.z,target?10:5,target?'#ffdd42':'#6a87b0',target?'white':'#193952');
  }
  if(arcade){
    for(const e of arcade.items)if(e.owner<0&&!e.wait&&(arcade.event!==2||me.s.vision))dot(e.x,e.z,5,'#ffce32');
    for(const f of arcade.fx)if(f.kind==='clone'||f.kind==='bait')dot(f.x,f.z,5,f.kind==='clone'?'#ff465e':'#ffce32');
  }else dot(0,0,10,available?'#ffce32':'#6a87b0','#fff0b3');
  for(const p of players){
    if(p===me)continue;
    dot(p.x,p.z,p.egg>=0?7:5,p.crow?'#ff465e':p.egg>=0?'#ffdd42':'#52e7ef');
  }
  dot(me.x,me.z,9,'white',me.crow?'#ff465e':'#52e7ef');
  ctx.restore();
}
