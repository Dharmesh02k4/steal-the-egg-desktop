import React, { useEffect } from 'react';
import { mountGame } from './client/game.js';
import { Boot, MainMenu, JoinDialog, Lobby, PreRound, RoundResults, MatchResults, Settings, HowTo, Customize, Pause } from './ui/Screens.jsx';
import { Hud } from './ui/Hud.jsx';

export default function App() {
  useEffect(() => mountGame(), []);
  return (
    <>
      <canvas id="game" aria-label="Steal the Egg 3D game" />
      <div id="labels" className="layer" />
      <Hud />
      <MainMenu />
      <Lobby />
      <PreRound />
      <RoundResults />
      <MatchResults />
      <Customize />
      <Settings />
      <HowTo />
      <Pause />
      <JoinDialog />
      <Boot />
    </>
  );
}
