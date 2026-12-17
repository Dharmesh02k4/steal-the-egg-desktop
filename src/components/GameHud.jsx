import React from 'react';
import Icon from './Icon.jsx';

export default function GameHud() {
  return (
    <div id="hud" className="layer" hidden>
      <div id="blackout" className="layer" hidden />
      <div id="arcNotice" hidden />
      <div id="powers" hidden>{Array.from({length:5},(_,i)=><button key={i} id={'power'+i} />)}</div>
      <canvas id="bubbleFx" className="layer" aria-hidden="true" hidden />
      <div id="blitzBanner" hidden />
      <div id="labels" className="layer" />
      <div id="danger" className="layer" />
      <canvas id="radar" width="240" height="240" aria-label="Court map" hidden />
      <div id="stacks">
        <div className="chip" id="role" />
        <div className="chip" id="eggs" />
        <div id="roomTag" hidden />
      </div>
      <div id="clock" className="chip">
        <span id="round" />
        <span id="timer" />
      </div>
      <div id="gameTools">
        <button id="score" className="square" aria-label="Standings">
          <Icon name="cup" />
        </button>
        <button id="resetView" className="square" aria-label="Face the objective">
          <Icon name="eye" />
        </button>
        <button id="pause" className="square" aria-label="Pause">
          <Icon name="pause" />
        </button>
      </div>
      <div id="syncNote" hidden role="status" />
      <div id="guide" />
      <div id="target" hidden />
      <div id="message" className="chip" hidden />
      <div id="cue" hidden />
      <div id="prompt">
        <span id="hint" />
        <b id="fill" />
      </div>
      <div id="legend" />
      <div id="touch">
        <div id="stick">
          <div />
        </div>
        <button id="jump" aria-label="Jump">
          <Icon name="jump" />
        </button>
        <button id="act" aria-label="Grab" />
        <button id="push" aria-label="Push nearby runners">PUSH</button>
        <button id="ping" aria-label="Signal">
          <Icon name="signal" />
        </button>
      </div>
    </div>
  );
}
