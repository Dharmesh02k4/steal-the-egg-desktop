import React, { useEffect } from 'react';
import { loadCollection } from './client/collection.js';
import { store } from './ui/store.js';
import { mountGame } from './client/game.js';
import { Boot, MainMenu, JoinDialog, Lobby, PreRound, RoundResults, MatchResults, Settings, HowTo, Customize, Pause } from './ui/Screens.jsx';
import { Hud } from './ui/Hud.jsx';

export default function App() {
  useEffect(() => {
    let cancelled = false, cleanup;
    loadCollection().then(() => {
      if (!cancelled) cleanup = mountGame();
    }).catch((error) => {
      console.error(error);
      store.set({ loading: 'Could not start the game. Check your connection and reload.' });
    });
    return () => { cancelled = true; cleanup?.(); };
  }, []);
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
