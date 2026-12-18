import React, { useState, useEffect } from 'react';
import { useStore, actions, store } from './store.js';
import { ARENAS, SIZES, arenaSpec } from '../shared/arenas.js';

const TEAM_NAME = { A: 'Obsidian', B: 'Jade' };
const P = {
  play: 'M7 4.5v15l12-7.5z', users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0M17 3a4 4 0 0 1 0 8m5 9a6 6 0 0 0-4-5.6',
  key: 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3l2-1v-2h2l1.5-1.5A4 4 0 0 1 15 7Zm1 2h.01', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.4 7.4 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1c.6.5 1.3.9 2 1.2l.4 2.6h5l.4-2.6c.7-.3 1.4-.7 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2 1-1.2 1.9M12 17h.01', shirt: 'M8 3a4 4 0 0 0 8 0l6 3-2.4 5-2.6-1v11H7V10l-2.6 1L2 6Z',
  copy: 'M8 8h12v12H8zM4 16V4h12', x: 'M6 6l12 12M18 6 6 18', check: 'm4 13 5 5L20 6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', bot: 'M5 9h14v10H5zM12 5v4M9 13h.01M15 13h.01M9 16h6', egg: 'M19 14c0 9.8-14 9.8-14 0C5 10.4 8.2 3 12 3s7 7.4 7 11Z',
};
export const Icon = ({ n, s = 20 }) => (<svg className="ico" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={P[n]} /></svg>);
const click = (fn) => () => { actions.sound?.('ui'); fn(); };

export function Boot() {
  const loading = useStore((s) => s.loading), screen = useStore((s) => s.screen);
  if (screen !== 'boot') return null;
  return (<div className="boot layer"><div className="bootInner"><div className="bootEgg" /><div className="bootTitle">STEAL THE EGG</div><div className="bootText">{loading}</div></div></div>);
}

function MatchOptions({ arenaId, teamSize, onChange, minimum = 1 }) {
  return <div className="matchOptions">
    <label className="arenaPicker">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17" />
      </svg>
      <select aria-label="Arena" value={arenaId} onChange={(e) => onChange('arenaId', e.target.value)}>
        {ARENAS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </label>
    <div role="group" aria-label="Team size" className="teamSize">
      {SIZES.map((n) => <button key={n} disabled={n < minimum} aria-pressed={teamSize === n}
        onClick={click(() => onChange('teamSize', n))}>{n}v{n}</button>)}
    </div>
  </div>;
}

export function MainMenu() {
  const prefs = useStore((s) => s.prefs);
  const screen = useStore((s) => s.screen), error = useStore((s) => s.error);
  if (screen !== 'menu') return null;
  return (
    <div className="menuScreen layer">
      <div className="menuCol">
        <div className="logo"><div className="logoSmall">Caldera Heist</div><h1>Steal<span>the</span>Egg</h1><div className="logoRule" /></div>
        <p className="tagline">Raid the Nest. Survive the eruption. Escape with the eggs.</p>
        <MatchOptions {...prefs} onChange={actions.setPref} />
        <button className="btn primary big" onClick={click(() => actions.quickPlay())}><Icon n="play" />Quick Play<small>You + {prefs.teamSize * 2 - 1} {prefs.teamSize === 1 ? 'bot' : 'bots'}</small></button>
        <button className="btn big" onClick={click(() => actions.openJoin(true))}><Icon n="users" />Create Room<small>Invite friends with a code</small></button>
        <button className="btn big" onClick={click(() => actions.openJoin(false))}><Icon n="key" />Join with Code</button>
        <div className="menuMinor">
          <button className="link" onClick={click(() => actions.overlay('customize'))}><Icon n="shirt" s={18} />Customize</button>
          <button className="link" onClick={click(() => actions.overlay('settings'))}><Icon n="gear" s={18} />Settings</button>
          <button className="link" onClick={click(() => actions.overlay('how'))}><Icon n="help" s={18} />How to play</button>
        </div>
        {error && <div className="err" role="alert">{error}</div>}
      </div>

    </div>
  );
}

export function JoinDialog() {
  const c = useStore((s) => s.connecting), prefs = useStore((s) => s.prefs);
  const [name, setName] = useState(prefs?.name || ''), [code, setCode] = useState('');
  useEffect(() => { if (c?.code) setCode(c.code); }, [c?.code]);
  if (!c) return null;
  const submit = () => {
    const n = name.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 16);
    if (!n) return store.set({ connecting: { ...c, info: 'Enter your player name first.' } });
    if (!c.create && !/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return store.set({ connecting: { ...c, info: 'Use the six characters from the host’s room.' } });
    actions.connect(c.create, n, code);
  };
  return (
    <div className="layer dim"><div className="panel dialog">
      <button className="close" aria-label="Close" onClick={click(() => actions.cancelConnect())}><Icon n="x" /></button>
      <h2>{c.create ? 'Create a room' : 'Join a room'}</h2>
      {c.busy ? (<><p className="info" role="status">{c.info || 'Connecting…'}</p><button className="btn" onClick={click(() => actions.cancelConnect())}>Cancel</button></>) : (<>
        <label className="field"><span>Your name</span><input autoFocus maxLength={16} value={name} placeholder="Player name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></label>
        {!c.create && <label className="field"><span>Room code</span><input className="code" maxLength={6} value={code} placeholder="6 letters or digits" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[\s-]/g, '').slice(0, 6))} onKeyDown={(e) => e.key === 'Enter' && submit()} /></label>}
        <p className="info" role="status">{c.info}</p>
        <button className="btn primary" onClick={click(submit)}>{c.create ? 'Open room' : 'Join'}</button>
        <p className="fine">Rooms connect players directly (PeerJS). Keep the host’s tab open. Share codes only with friends.</p>
      </>)}
    </div></div>
  );
}

export function Lobby() {
  const screen = useStore((s) => s.screen), L = useStore((s) => s.lobby), net = useStore((s) => s.net);
  const [copied, setCopied] = useState('');
  if (screen !== 'lobby' || !L) return null;
  const host = net?.slot === 0, me = L.people[net?.slot];
  const everyone = L.people.filter(Boolean), allReady = everyone.every((p) => p.ready && p.alive);
  const copy = async (t, what) => { try { await navigator.clipboard.writeText(t); setCopied(what); setTimeout(() => setCopied(''), 1500); } catch { setCopied('Copy failed'); } };
  const team = (t) => {
    const rows = [...L.teams[t]];
    while (rows.length < L.teamSize) rows.push(null);
    return (
      <div className={'teamCol team' + t}>
        <div className="teamHead"><span className="swatch" />{TEAM_NAME[t]}<small>{L.teams[t].filter((r) => !r.bot).length} players</small>
          {me && me.team !== t && L.teams[t].filter((r) => !r.bot).length < L.teamSize && <button className="mini" onClick={click(() => actions.team(t))}>Join team</button>}</div>
        {rows.map((r, i) => (
          <div key={i} className={'slot' + (r ? '' : ' open') + (r && r.slot === net?.slot ? ' self' : '') + (r?.bot ? ' bot' : '')}>
            {r ? (<>
              <span className="avatar">{r.bot ? <Icon n="bot" s={18} /> : r.name.slice(0, 1).toUpperCase()}</span>
              <span className="who">{r.name}{r.slot === net?.slot ? ' (you)' : ''}</span>
              <span className="tags">{r.slot === 0 && <b>Host</b>}{r.bot && <b>Bot · {['Easy', 'Normal', 'Hard'][L.difficulty]}</b>}</span>
              {!r.bot && <span className={'rdy ' + (r.ready && r.alive ? 'on' : '')}>{!r.alive ? 'Rejoining…' : r.ready ? 'Ready' : 'Not ready'}</span>}
              {r.bot && host && <button className="mini" aria-label="Remove bot" onClick={click(() => actions.bot(t, false))}><Icon n="minus" s={14} /></button>}
            </>) : (<>
              <span className="avatar empty" />
              <span className="who dimText">Open · a bot joins at start</span>
              {host && <button className="mini" onClick={click(() => actions.bot(t, true))}><Icon n="plus" s={14} />Add bot</button>}
            </>)}
          </div>
        ))}
      </div>
    );
  };
  return (
    <div className="lobbyScreen layer">
      <div className="lobbyTop panel">
        <div><small>Room code</small><button className="roomCode" onClick={() => copy(net.code, 'Code copied')}>{net?.mode === 'solo' ? 'SOLO' : net?.code}</button></div>
        {net?.mode !== 'solo' && <button className="btn ghost" onClick={() => copy(location.origin + location.pathname + '#room=' + net.code, 'Invite link copied')}><Icon n="copy" s={18} />Copy invite</button>}
        <span className="wire">{net?.status}</span>
        <span className="copied" role="status">{copied}</span>
      </div>
      <div className="teams">{team('A')}<div className="vs">VS</div>{team('B')}</div>
      <div className="lobbyBar panel">
        {host ? (<>
          <MatchOptions {...L} minimum={Math.max(...Object.values(L.teams).map((rows) => rows.filter((r) => !r.bot).length))}
            onChange={(key, value) => actions.settings({ [key]: value })} />
          <label>Bots<select value={L.difficulty} onChange={(e) => actions.settings({ difficulty: +e.target.value })}><option value={0}>Easy</option><option value={1}>Normal</option><option value={2}>Hard</option></select></label>
          <label className="chk"><input type="checkbox" checked={L.suddenDeath} onChange={(e) => actions.settings({ suddenDeath: e.target.checked })} />Sudden death</label>
        </>) : <span className="fine">{arenaSpec(L.arenaId).name} · {L.teamSize}v{L.teamSize} · Bots {['Easy', 'Normal', 'Hard'][L.difficulty]} · Sudden death {L.suddenDeath ? 'on' : 'off'}</span>}
        <span className="hint">{L.reason || (!allReady ? (host ? 'Waiting for everyone to get ready.' : 'Ready up so the host can start.') : 'Everyone is ready!')}</span>
        <div className="grow" />
        <button className="btn ghost" onClick={click(() => actions.leave())}>{host ? 'Close room' : 'Leave'}</button>
        {host ? <button className="btn primary" disabled={!allReady} onClick={click(() => actions.start())}><Icon n="play" />Start match</button>
          : <button className={'btn ' + (me?.ready ? '' : 'primary')} onClick={click(() => actions.ready(!me?.ready))}>{me?.ready ? 'Cancel ready' : <><Icon n="check" />Ready up</>}</button>}
      </div>
    </div>
  );
}

export function PreRound() {
  const pr = useStore((s) => s.preround);
  if (!pr) return null;
  const stealer = pr.role === 0;
  return (
    <div className="preround layer">
      <div className={'roleBanner team' + pr.team}>
        <small>Round {pr.round + 1}{pr.suddenDeath ? ' · Sudden death' : ''}</small>
        <h2>{stealer ? 'Stealers' : 'Protectors'}</h2>
        <p>{stealer ? 'Raid the Nest. Carry eggs to any vault. Glue, smoke and gust the guards.' : 'Guard the Nest. Tag Stealers to bust them. Survive the Eruption as Hunters.'}</p>
        <div className="count">{Math.ceil(pr.left)}</div>
      </div>
      {stealer && (
        <div className="vaultPick panel">
          <h3>Choose your vault</h3>
          <div className="compass">
            {['N', 'E', 'S', 'W'].map((n, i) => (
              <button key={n} className={'vault v' + n + (pr.vault === i ? ' on' : '')} onClick={click(() => actions.pickVault(i))}>
                <b>{n}</b><span>{pr.counts[i] ? pr.counts[i] + ' here' : 'empty'}</span>
              </button>
            ))}
            <div className="nestDot"><Icon n="egg" s={22} /></div>
          </div>
          <p className="fine">You spawn and drop eggs at vaults. Any vault accepts deliveries.</p>
        </div>
      )}
    </div>
  );
}

export function RoundResults() {
  const r = useStore((s) => s.results);
  if (!r) return null;
  return (
    <div className="layer dim results"><div className="panel resultCard">
      <small>Round {r.round + 1}{r.suddenDeath ? ' · Sudden death' : ''} complete</small>
      <h2 className={'team' + r.stealerTeam}>{TEAM_NAME[r.stealerTeam]} stole {r.stolen} / {r.eggCount}</h2>
      <div className="stats3"><div><b>{r.stolen}</b><span>Stolen</span></div><div><b>{r.extracted}</b><span>Extracted</span></div><div><b>+{r.points}</b><span>Points</span></div></div>
      <p>{r.reason}</p>
      <div className="score"><span className="teamA">{TEAM_NAME.A} {r.score.A}</span><span>—</span><span className="teamB">{r.score.B} {TEAM_NAME.B}</span></div>
      <p className="fine">Next round in {Math.max(0, Math.ceil(r.left))} s · Sides swap</p>
    </div></div>
  );
}

export function MatchResults() {
  const f = useStore((s) => s.final), net = useStore((s) => s.net);
  const [all, setAll] = useState(false);
  if (!f) return null;
  const title = f.winner ? `${TEAM_NAME[f.winner]} win` : 'Draw';
  return (
    <div className="layer finalScreen">
      <div className="finalHead"><small>Match over</small><h1 className={'team' + (f.winner || '')}>{title}</h1>
        <div className="score big"><span className="teamA">{f.score.A}</span><span>:</span><span className="teamB">{f.score.B}</span></div></div>
      <div className="mvps">
        {f.mvps.map((m) => (
          <div key={m.seat} className={'mvp panel team' + m.team} style={{ left: m.x + 'px' }}>
            <small>MVP · {TEAM_NAME[m.team]}</small><h3>{m.name}</h3>
            <ul>{m.lines.map((l) => <li key={l[0]}><span>{l[0]}</span><b>{l[1]}</b></li>)}</ul>
          </div>
        ))}
      </div>
      <div className={'panel statTable' + (all ? ' open' : '')}>
        <button className="link statToggle" onClick={() => setAll(!all)}>{all ? 'Hide full stats' : 'Show full stats'}</button>
        <table><thead><tr><th>Player</th><th>Steals</th><th>Extracts</th><th>Busts</th><th>Downs</th><th>Revives</th><th>Hits</th></tr></thead>
          <tbody>{f.rows.map((r) => <tr key={r.seat} className={'team' + r.team + (r.me ? ' self' : '')}><td>{r.name}</td><td>{r.steal}</td><td>{r.extract}</td><td>{r.bust}</td><td>{r.down}</td><td>{r.revive}</td><td>{r.hit}</td></tr>)}</tbody></table>
        <div className="row">{net?.slot === 0 || net?.mode === 'solo' ? <button className="btn primary" onClick={click(() => actions.backToRoom())}>{net?.mode === 'solo' ? 'Play again' : 'Back to room'}</button> : <span className="fine">Waiting for the host…</span>}
          <button className="btn ghost" onClick={click(() => actions.leave())}>{net?.mode === 'solo' ? 'Main menu' : 'Leave'}</button></div>
      </div>
    </div>
  );
}

export function Settings() {
  const ov = useStore((s) => s.overlay), prefs = useStore((s) => s.prefs);
  if (ov !== 'settings' || !prefs) return null;
  const set = (k, v) => actions.setPref(k, v);
  const seg = (k, opts) => <div className="seg">{opts.map(([v, l]) => <button key={l} className={prefs[k] === v ? 'on' : ''} onClick={click(() => set(k, v))}>{l}</button>)}</div>;
  const slider = (k, label, min = 0, max = 100, step = 1) => <label className="field slider"><span>{label}<b>{prefs[k]}</b></span><input type="range" min={min} max={max} step={step} value={prefs[k]} onChange={(e) => set(k, +e.target.value)} /></label>;
  return (
    <div className="layer dim"><div className="panel dialog wide">
      <button className="close" aria-label="Close" onClick={click(() => actions.overlay(null))}><Icon n="x" /></button>
      <h2>Settings</h2>
      <div className="grid2">
        <div>
          <h4>Graphics</h4>
          {seg('quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']])}
          <label className="chk"><input type="checkbox" checked={prefs.adaptive} onChange={(e) => set('adaptive', e.target.checked)} />Adaptive 3D resolution</label>
          <label className="chk"><input type="checkbox" checked={prefs.colorblind} onChange={(e) => set('colorblind', e.target.checked)} />Colorblind patterns (zones)</label>
          <label className="chk"><input type="checkbox" checked={prefs.shake} onChange={(e) => set('shake', e.target.checked)} />Screen shake</label>
          <label className="chk"><input type="checkbox" checked={prefs.fps} onChange={(e) => set('fps', e.target.checked)} />Show FPS</label>
          <h4>Controls</h4>
          {slider('sens', 'Look sensitivity', 0.2, 3, 0.1)}
          <label className="chk"><input type="checkbox" checked={prefs.invert} onChange={(e) => set('invert', e.target.checked)} />Invert look Y</label>
        </div>
        <div>
          <h4>Audio</h4>
          <label className="chk"><input type="checkbox" checked={!!prefs.sound} onChange={(e) => set('sound', e.target.checked ? 1 : 0)} />Sound on</label>
          {slider('master', 'Master')}{slider('music', 'Music')}{slider('fx', 'Effects')}
          <label className="chk"><input type="checkbox" checked={prefs.voice} onChange={(e) => set('voice', e.target.checked)} />Announcer voice</label>
          {slider('voiceVol', 'Announcer')}
        </div>
      </div>
    </div></div>
  );
}

export function HowTo() {
  const ov = useStore((s) => s.overlay);
  if (ov !== 'how') return null;
  return (
    <div className="layer dim"><div className="panel dialog wide how">
      <button className="close" aria-label="Close" onClick={click(() => actions.overlay(null))}><Icon n="x" /></button>
      <h2>How to play</h2>
      <div className="grid2">
        <div>
          <h4>Phase 1 · Heist (2:30)</h4>
          <p><b>Stealers</b> hold <kbd>F</kbd> at the altar to lift an egg, then reach any vault circle. Glue (<kbd>1</kbd>) sticks guards for 10 s, Smoke (<kbd>2</kbd>) blinds, Gust (<kbd>3</kbd>) blasts them back, even into lava.</p>
          <p><b>Protectors</b> tag Stealers with <kbd>LMB</kbd> to bust them. Lifting an egg sounds the Nest Alarm and outlines the carrier.</p>
          <h4>Eruption → Phase 2 · Escape (3:00)</h4>
          <p>Protectors become <b>Hunters</b> with Ember Blasters (<kbd>LMB</kbd>), Ground Slam (<kbd>Q</kbd>) and Claw (<kbd>E</kbd>). Stealers carry stolen eggs between green zones (safe, heal) to the skyship at 1:30. Stand in the beam for 3 s to extract. Hold <kbd>F</kbd> to revive, pick up, execute or secure.</p>
          <p>2 rounds, sides swap. Steals score 1, extractions score 2.</p>
        </div>
        <div>
          <h4>Controls</h4>
          <ul className="keys">
            <li><kbd>WASD</kbd>Move</li><li><kbd>Mouse</kbd>Look (click to lock)</li><li><kbd>Space</kbd>Jump · hold for height</li>
            <li><kbd>Shift</kbd>Sprint</li><li><kbd>Ctrl</kbd>/<kbd>Alt</kbd>Dash (air dash once)</li><li><kbd>LMB</kbd>Fire / tag</li><li><kbd>RMB</kbd>Aim</li>
            <li><kbd>1 2 3</kbd>Guns</li><li><kbd>F</kbd>Interact</li><li><kbd>G</kbd>Toss egg</li><li><kbd>Z</kbd>Ping</li><li><kbd>C</kbd>Swap shoulder</li><li><kbd>Tab</kbd>Scores</li><li><kbd>Esc</kbd>Menu</li>
          </ul>
          <p className="fine">Touch: left stick, drag right side to look, on-screen buttons. Jump forward into ledges to mantle.</p>
        </div>
      </div>
    </div></div>
  );
}

export function Customize() {
  const ov = useStore((s) => s.overlay), look = useStore((s) => s.look);
  if (ov !== 'customize' || !look) return null;
  const set = (k, v) => actions.setLook(k, v);
  const seg = (k, opts) => <div className="seg">{opts.map((l, i) => <button key={l} className={look[k] === i ? 'on' : ''} onClick={click(() => set(k, i))}>{l}</button>)}</div>;
  const sw = (k, colors, names) => <div className="swatches">{colors.map((c, i) => <button key={i} title={names[i]} aria-label={names[i]} className={look[k] === i ? 'on' : ''} style={{ background: c }} onClick={click(() => set(k, i))} />)}</div>;
  return (
    <div className="layer customize"><div className="panel side">
      <button className="close" aria-label="Close" onClick={click(() => actions.overlay(null))}><Icon n="x" /></button>
      <h2>Customize</h2>
      <h4>Body</h4>{seg('gender', ['A', 'B'])}
      <h4>Skin tone</h4>{sw('skin', ['#d9a57f', '#b97f58', '#94603f', '#5c3a28', '#e9c2a6'], ['Honey', 'Caramel', 'Cinnamon', 'Cocoa', 'Peach'])}
      <h4>Hair style</h4>{seg('cut', ['Quiff', 'Curls', 'Bob', 'Ponytail'])}
      <h4>Hair color</h4>{sw('hair', ['#3b2314', '#0f0d0c', '#6b2f1a', '#b8925c', '#46294f'], ['Brown', 'Black', 'Auburn', 'Blond', 'Plum'])}
      <h4>Glasses</h4>{seg('glasses', ['None', 'Round', 'Square'])}
      <h4>Facial hair</h4>{seg('beard', ['None', 'Beard'])}
      <p className="fine">Team colors and role gear are added in matches.</p>
      <button className="btn primary" onClick={click(() => actions.overlay(null))}><Icon n="check" />Done</button>
    </div></div>
  );
}

export function Pause() {
  const ov = useStore((s) => s.overlay), net = useStore((s) => s.net);
  if (ov !== 'pause') return null;
  return (
    <div className="layer dim"><div className="panel dialog">
      <h2>Match menu</h2><p className="fine">The match keeps running.</p>
      <button className="btn primary" onClick={click(() => actions.overlay(null))}>Resume</button>
      <button className="btn" onClick={click(() => actions.overlay('settings'))}>Settings</button>
      <button className="btn" onClick={click(() => actions.overlay('how'))}>How to play</button>
      <button className="btn ghost" onClick={click(() => actions.leave())}>{net?.mode === 'solo' ? 'Quit to menu' : net?.slot === 0 ? 'Close room' : 'Leave match'}</button>
    </div></div>
  );
}
export { TEAM_NAME };
