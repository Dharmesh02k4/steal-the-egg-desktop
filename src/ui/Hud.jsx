import React from 'react';
import { actions, useStore } from './store.js';

// Static HUD structure; the engine updates values imperatively every frame (no React churn).
const Ring = ({ id, r = 26, w = 4 }) => (
  <svg className="ring" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r={r} className="track" strokeWidth={w} />
    <circle id={id} cx="32" cy="32" r={r} className="fill" strokeWidth={w} strokeDasharray={(2 * Math.PI * r).toFixed(2)} strokeDashoffset="0" />
  </svg>
);
const G = {
  glue: <path d="M5 13h9l3-4h3v8h-3l-3-4M9 13v5M7 9a3 3 0 0 1 6 0v4H7Z" />,
  smoke: <path d="M6 15a4 4 0 0 1 1-7.9A5 5 0 0 1 16.6 8 3.5 3.5 0 1 1 17 15ZM8 19h8" />,
  gust: <path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h8" />,
  tag: <path d="M6 14l4-9 3 6 2-3 3 7-6 4Z" />,
  dash: <path d="M4 12h10m-4-5 5 5-5 5M17 6v12" />,
  slam: <path d="M12 3v10m-4-4 4 4 4-4M4 20h16M6 17l-2 3m14-3 2 3" />,
  claw: <path d="M6 4c2 4 2 9 0 16M12 4c2 4 2 9 0 16M18 4c2 4 2 9 0 16" />,
  egg: <path d="M19 14c0 9.8-14 9.8-14 0C5 10.4 8.2 3 12 3s7 7.4 7 11Z" />,
};
const Glyph = ({ n }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{G[n]}</svg>;
const Slot = ({ id, n, k, label }) => (<div className="kslot" id={id}><Ring id={id + 'Ring'} /><Glyph n={n} /><kbd>{k}</kbd><span>{label}</span></div>);

export function Hud() {
  const mode = useStore((s) => s.hudMode), touch = useStore((s) => s.touch), screen = useStore((s) => s.screen), cine = useStore((s) => s.cinematic);
  const eggCount = useStore((s) => s.eggCount);
  if (screen !== 'match') return null;
  return (
    <div id="hud" className={'layer hud ' + (cine ? 'cine' : '')} data-mode={mode}>
      <div className="letterbox top" /><div className="letterbox bottom" />
      <div id="hudTop">
        <div className="scoreChip teamA"><b id="scoreA">0</b><span>Obsidian</span></div>
        <div className="clockBox panel"><span id="phaseName">Heist</span><b id="timer">2:30</b>
          <div id="eggRow">{Array.from({ length: eggCount }, (_, i) => <i key={i} className="eggIco" id={'egg' + i} data-s="nest"><Glyph n="egg" /></i>)}</div></div>
        <div className="scoreChip teamB"><span>Jade</span><b id="scoreB">0</b></div>
      </div>
      <div id="mapBox" className="panel"><canvas id="minimap" width="220" height="220" /></div>
      <div id="killfeed" />
      <div id="netTag" />
      <div id="dmgDirs" />
      <div id="arrow"><svg viewBox="0 0 24 24"><path d="M12 2 20 20 12 15 4 20Z" /></svg><span id="arrowTxt" /></div>
      <div id="center">
        <svg id="crosshair" viewBox="0 0 40 40"><circle cx="20" cy="20" r="1.6" /><path d="M20 8v6M20 26v6M8 20h6M26 20h6" /></svg>
        <svg id="hitmark" viewBox="0 0 40 40"><path d="M10 10l7 7M30 10l-7 7M10 30l7-7M30 30l-7-7" /></svg>
        <div id="interact"><Ring id="interactRing" r={22} w={5} /><span id="interactTxt" /></div>
      </div>
      <div id="announce"><b id="announceTxt" /><small id="announceSub" /></div>
      <div id="statusBox">
        <div id="stuckBox"><Ring id="stuckRing" r={28} w={6} /><b>STUCK</b><span id="stuckNum">10</span></div>
        <div id="immuneTag">IMMUNE</div>
        <div id="safeTag">SAFE</div>
        <div id="downedBox"><b>DOWNED</b><span id="bleedNum">15</span><small>Crawl to a teammate</small></div>
        <div id="blindTag">BLINDED</div>
      </div>
      <div id="spectate" />
      <div id="bars">
        <div className="bar hp"><i id="hpFill" /><span id="hpNum">100</span></div>
        <div className="bar stamina"><i id="stFill" /></div>
      </div>
      <div id="kit">
        <div className="kit stealer"><Slot id="wGlue" n="glue" k="1" label="Glue" /><Slot id="wSmoke" n="smoke" k="2" label="Smoke" /><Slot id="wGust" n="gust" k="3" label="Gust" /><Slot id="kDash" n="dash" k="Ctrl" label="Dash" /></div>
        <div className="kit protector"><Slot id="kTag" n="tag" k="LMB" label="Tag" /><Slot id="kDash2" n="dash" k="Ctrl" label="Dash" /></div>
        <div className="kit hunter"><div className="ammo"><b id="ammoNum">8</b><span>/8</span><small id="ammoState">Ember Blaster</small></div><Slot id="kSlam" n="slam" k="Q" label="Slam" /><Slot id="kClaw" n="claw" k="E" label="Claw" /><Slot id="kDash3" n="dash" k="Ctrl" label="Dash" /></div>
      </div>
      <div id="scoreboard" className="panel" />
      {touch && (
        <div id="touchUi">
          <div id="stick"><div /></div>
          <button className="tb fire" data-btn="FIRE">FIRE</button>
          <button className="tb jump" data-btn="JUMP">JUMP</button>
          <button className="tb dash" data-btn="DASH">DASH</button>
          <button className="tb act" data-btn="INTERACT">USE</button>
          <button className="tb toss" data-btn="TOSS">TOSS</button>
          <button className="tb sprint" data-btn="SPRINT">RUN</button>
          <button className="tb slam" data-btn="SLAM">SLAM</button>
          <button className="tb claw" data-btn="CLAW">CLAW</button>
          <div className="wheel"><button className="tb w" data-btn="AIM" data-weapon="0">1</button><button className="tb w" data-btn="AIM" data-weapon="1">2</button><button className="tb w" data-btn="AIM" data-weapon="2">3</button></div>
          <button className="tb matchMenu" aria-label="Match menu" onClick={() => actions.overlay('pause')}><svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M4 3h4v14H4zM12 3h4v14h-4z" /></svg></button>
          <button className="tb menuBtn" data-btn="PING" aria-label="Ping">◎</button>
        </div>
      )}
    </div>
  );
}
