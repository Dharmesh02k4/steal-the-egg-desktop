// Multiplayer transport from v1, with a separate local-only Quick Play authority.
// PeerJS WebRTC data channels between browsers, BroadcastChannel for tabs in the same browser,
// and an optional WebSocket room server. The room authority runs in the host's tab (worker).
//
// `?lag=150` delays this tab's traffic by 150 ms round trip for netcode testing.
import { Peer } from 'peerjs';
import { createRoom, ROOM_VERSION, SEATS } from './createRoom.js';

const LAG = (() => { try { return Math.max(0, Math.min(1000, Number(new URLSearchParams(location.search).get('lag')) || 0)); } catch { return 0; } })();
const lagged = (fn) => (LAG ? (...a) => setTimeout(() => fn(...a), LAG / 2) : fn);

// A dedicated server replaces the peer-to-peer host when one is configured: ?server=wss://host, the
// desktop shell's setting, or VITE_SERVER_URL at build time. Solo Quick Play always stays local.
const SERVER_URL = (() => {
  try {
    const fromQuery = new URLSearchParams(location.search).get('server');
    const url = fromQuery ?? globalThis.eggDesktop?.serverUrl ?? import.meta.env?.VITE_SERVER_URL ?? '';
    return /^wss?:\/\/[^\s]+$/.test(url) ? url.replace(/\/+$/, '') : '';
  } catch { return ''; }
})();
const SERVER_MODE=!!SERVER_URL;
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',validCode=s=>/^[A-HJ-NP-Z2-9]{6}$/.test(s);
const randomID=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>alphabet[v%32]).join('');
function directAuthority(code,onMessage,onDrop,localOnly=false){
 // Run the clock independently of expensive rendering frames.
 let w,timer,local,started=false,disposed=false,pending=[];
 function fallback(){
  if(disposed||started||local)return;
  w?.terminate();
  local=createRoom(code,(i,m)=>queueMicrotask(()=>onMessage(i,m)),onDrop,undefined,{localOnly});
  timer=setInterval(()=>local.update(),1000/60);
  for(let [id,m] of pending)local.input(id,m);
  pending=[]
 }
 try{
  // Use a module worker so the host imports the same physics as solo play.
  w=new Worker(new URL('./roomWorker.js',import.meta.url),{type:'module'});
  w.onmessage=({data:d})=>{
   if(!started){started=true;pending=[]}
   if(d.drop)onDrop(d.to);else onMessage(d.to,d.data)
  };
  w.onerror=()=>{if(!started)fallback();else onMessage('self',{k:'closed',why:'The room stopped. Create a new room to play again.'})};
  w.postMessage({command:'init',id:code,localOnly})
 }catch{fallback()}
 return {input(id,m){if(local)local.input(id,m);else{if(!started)pending.push([id,m]);w.postMessage({command:'in',id,m})}},
  disconnect(id){if(local)local.disconnect(id);else w.postMessage({command:'gone',id})},
  close(){disposed=true;clearInterval(timer);w?.terminate()}}
}
function connectRoom(start,onmessage,status,fail){
 let stopped=false,welcomed=false,ready=false,wire=null,peer=null,authority=null,radio=null,channel=null,mode='',announced=false;
 const code=start.code,host=start.create&&!SERVER_MODE,remoteID='eggrun2-'+code,tabID=randomID(18),clients=new Map(),locals=new Set();
 let lastSeen=Date.now(),trying=0,retry,checking,find,announce,heartbeat,timed,stage=0;
 const hello=()=>({...start,k:'hello',v:ROOM_VERSION});
 function finish(why){
  if(stopped)return;
  stop(false);fail(why)
 }
 const delayed=new WeakSet();
 function receive(m){
  if(LAG&&m&&typeof m==='object'&&!delayed.has(m)){const c={...m};delayed.add(c);setTimeout(()=>receive(c),LAG/2);return}
  if(stopped||!m||typeof m!=='object')return;
  if(m.k==='closed'||m.k==='reject'){finish(String(m.why||'Room closed.'));return}
  lastSeen=Date.now();
  if(m.k==='welcome'){
   if(m.code!==code||m.v!==ROOM_VERSION||!Number.isInteger(m.seat)||m.seat<0||m.seat>=SEATS)return finish('Room version mismatch.');
   ready=welcomed=true;trying=0;start.token=m.token;start.create=false;
   clearTimeout(timed);clearTimeout(retry);
   if(!host)status('link',mode)
  }
  if(ready)onmessage(m)
 }
 function relay(id,m){
  if(stopped)return;
  if(id==='self')return receive(m);
  if(locals.has(id)){radio?.postMessage({to:id,data:m});return}
  let c=clients.get(id);
  if(c?.open){if(c.dataChannel?.bufferedAmount>64000&&m.k==='state'&&m.phase==='play')return;try{c.send(m)}catch{}}
 }
 function drop(id){
  locals.delete(id);let c=clients.get(id);clients.delete(id);if(c)setTimeout(()=>c.close(),100)
 }
 function send(m){
  if(LAG&&!delayed.has(m)){const c={...m};delayed.add(c);setTimeout(()=>send(c),LAG/2);return}
  if(stopped||!ready&&m.k!=='hello')return;
  try{
   if(host)authority.input('self',m);
   else if(mode==='local')radio?.postMessage({from:tabID,data:m});
   else if(SERVER_MODE){if(wire?.readyState===1)wire.send(JSON.stringify(m))}
   else if(channel?.open)channel.send(m)
  }catch{}
 }
 function closeTransport(){
  clearTimeout(find);clearTimeout(announce);
  if(wire){let w=wire;wire=null;w.onclose=w.onerror=w.onmessage=null;w.close()}
  const old=peer;peer=null;channel=null;try{old?.destroy()}catch{}
 }
 function stop(grace=true){
  if(stopped)return;
  if(grace&&ready){
   if(host){for(let id of [...locals,...clients.keys()])relay(id,{k:'closed',why:'The host closed the room.'})}
   else send({k:'leave'})
  }
  stopped=true;clearInterval(heartbeat);clearInterval(checking);clearTimeout(retry);clearTimeout(timed);
  radio?.close();authority?.close();
  if(grace)setTimeout(closeTransport,120);else closeTransport()
 }
 function lost(why){
  if(stopped||host||retry)return;
  if(!welcomed)return finish(why);
  if(!trying)trying=Date.now();
  ready=false;closeTransport();status('lost',why);
  if(Date.now()-trying>15000)return finish('Unable to reconnect. Ask your host for a new room.');
  retry=setTimeout(()=>{retry=null;attempt()},1150)
 }
 function useSocket(){
  mode='server';let ws=wire=new WebSocket(SERVER_URL+'/rooms/'+code);
  ws.onopen=()=>{if(wire===ws)send(hello())};
  ws.onmessage=e=>{if(wire!==ws||e.data.length>24000)return;try{receive(JSON.parse(e.data))}catch(err){console.error(err)}};
  ws.onclose=()=>{if(wire===ws)lost('Cannot reach the game server. Check your connection.')};
  ws.onerror=()=>{}
 }
 function startPeer(){
  if(stopped)return;
  if(!Peer||!window.RTCPeerConnection){
   if(host){status('link','local');return}
   lost('This browser cannot connect directly. Try Chrome or Edge.');return
  }
  if(!host)status('progress','Finding the room…');
  let current;
  try{current=peer=new Peer(host?remoteID:'eggrun2-guest-'+randomID(20),{secure:true,debug:0,pingInterval:5000})}
  catch{if(host)status('link','local');else lost('Could not start WebRTC. Try Chrome or Edge.');return}
  const isCurrent=()=>!stopped&&peer===current;
  function signalDown(){
   if(!isCurrent())return;
   if(host){
    announced=false;status('link','local');
    clearTimeout(announce);
    announce=setTimeout(()=>{
     if(!isCurrent())return;
     if(current.destroyed){if(!clients.size)startPeer();return}
     try{if(current.disconnected)current.reconnect()}catch{}
    },4300)
   }else if(!channel?.open)lost('Could not reach the room. Check your connection and code.')
  }
  current.on('error',err=>{
   if(!isCurrent())return;
   if(err.type==='unavailable-id'&&host){finish('Room code busy. Create a new one.');return}
   if(!host&&err.type==='peer-unavailable')return lost('Room not found. Check the code and ask the host to keep the game open.');
   if(['server-error','network','socket-error','socket-closed','browser-incompatible','ssl-unavailable','disconnected'].includes(err.type))signalDown();
   else if(!host&&!channel?.open)lost('Direct connection failed. Try another network or the server version.')
  });
  current.on('disconnected',signalDown);
  current.on('open',()=>{
   if(!isCurrent())return;
   if(host){announced=true;status('link','direct');return}
   if(channel?.open)return;
   stage=1;status('progress','Connecting to the host…');
   mode='direct';let c=channel=current.connect(remoteID,{reliable:true,serialization:'json'});
   if(!c)return lost('Cannot connect to the room. Check the code.');
   const pc=c.peerConnection;
   let candidates=0;
   if(pc){
    pc.addEventListener('icecandidate',e=>{if(e.candidate)candidates++});
    pc.addEventListener('signalingstatechange',()=>{
     if(channel!==c||ready||!pc.remoteDescription)return;
     stage=2;status('progress','Room found. Opening the game connection…')
    });
    pc.addEventListener('icegatheringstatechange',()=>{
     if(channel!==c||ready||pc.iceGatheringState!=='complete'||candidates)return;
     stage=3;status('progress','Waiting for a WebRTC route…')
    })
   }
   c.on('open',()=>{if(channel===c){stage=4;status('progress','Connected. Requesting a seat…');send(hello())}});
   c.on('data',m=>{if(channel===c)receive(m)});
   c.on('close',()=>{if(channel===c)lost('Connection interrupted.')});
   c.on('error',()=>{if(channel===c)lost('Could not reach the host.')})
  });
  current.on('call',c=>c.close());
  current.on('connection',c=>{
   if(!isCurrent()||!host||clients.size>=SEATS+3||c.serialization!=='json'){c.close();return}
   let id='rtc-'+randomID(18);clients.set(id,c);
   let first=true;
   const gone=()=>{if(clients.delete(id)&&!stopped)authority.disconnect(id)};
   c.on('data',m=>{
    if(!clients.has(id)||stopped)return;
    if(!m||typeof m!=='object'||JSON.stringify(m).length>1200||m.create){c.close();gone();return}
    first=false;authority.input(id,m)
   });
   c.on('close',gone);c.on('error',gone);setTimeout(()=>{if(first&&clients.has(id)){c.close();gone()}},9000)
  });
  if(host)setTimeout(()=>{if(isCurrent()&&!announced)status('link','local')},9000)
 }
 // A second tab on this origin can connect locally while offline. Other devices use WebRTC.
 if(!SERVER_MODE&&new URLSearchParams(location.search).get('direct')!=='1'&&typeof BroadcastChannel!=='undefined'){
  try{
   radio=new BroadcastChannel('egg-v2-'+code);
   radio.onmessage=e=>{
    let m=e.data;if(stopped||!m)return;
    if(host&&typeof m.from==='string'&&/^[A-Z2-9]{18}$/.test(m.from)){
     if(m.discover){radio.postMessage({to:m.from,here:true});return}
     if(m.data&&!m.data.create){
      if(m.data.k==='hello'&&locals.size<SEATS+3)locals.add(m.from);
      if(locals.has(m.from))authority.input(m.from,m.data)
     }
    }else if(!host&&m.to===tabID){
     if(m.here&&mode==='finding'){clearTimeout(find);mode='local';send(hello())}
     if(m.data&&mode==='local')receive(m.data)
    }
   }
  }catch{}
 }
 function attempt(){
  if(stopped)return;
  clearTimeout(timed);timed=setTimeout(()=>{if(!ready&&host)return finish('Room creation timed out. Please try again.');if(!ready)lost(stage===4?'The host did not respond. Ask them to reopen the room.':stage>=2?'Room found, but WebRTC could not connect. Try another network, or have everyone open the server version.':'Could not reach the room. Check the code and your connection.')},trying?3900:16500);
  if(SERVER_MODE){useSocket();return}
  if(host){
   authority=directAuthority(code,relay,drop);authority.input('self',hello());startPeer()
  }else if(radio){
   mode='finding';radio.postMessage({from:tabID,discover:true});find=setTimeout(()=>{mode='direct';startPeer()},380)
  }else startPeer()
 }
 heartbeat=setInterval(()=>{if(ready)send({k:'ping',t:Date.now()})},1600);
 checking=setInterval(()=>{
  if(stopped)return;
  if(!host&&ready&&Date.now()-lastSeen>4800)lost('Waiting for the room…');
  if(trying&&Date.now()-trying>16000)finish('Connection lost. Open the invite again to rejoin.');
 },900);
 queueMicrotask(attempt);
 return {send,stop}
}

// Quick Play: the same room authority (worker) with no network, used for solo matches.
export function localRoom(start, onmessage, fail) {
 let stopped = false, ready = false;
 const code = start.code;
 const receive = lagged((m) => {
  if (stopped || !m || typeof m !== 'object') return;
  if (m.k === 'closed' || m.k === 'reject') { stop(); fail(String(m.why || 'Room closed.')); return; }
  if (m.k === 'welcome') ready = true;
  if (ready) onmessage(m);
 });
 const authority = directAuthority(code, (id, m) => { if (id === 'self') receive(m); }, () => {}, true);
 const deliver = lagged((m) => { if (!stopped) authority.input('self', m); });
 function send(m) { if (!stopped && (ready || m.k === 'hello')) deliver(m); }
 function stop() { if (stopped) return; stopped = true; authority.close(); }
 queueMicrotask(() => send({ ...start, k: 'hello', v: ROOM_VERSION }));
 return { send, stop };
}

export { connectRoom, directAuthority, validCode, randomID, SERVER_MODE, SERVER_URL, LAG };
