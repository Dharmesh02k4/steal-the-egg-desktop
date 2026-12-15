import React, { useEffect } from 'react';
import StartMenu from './components/StartMenu.jsx';
import ToolsBar from './components/ToolsBar.jsx';
import GameHud from './components/GameHud.jsx';
import BootOverlay from './components/BootOverlay.jsx';
import { mountStealTheEggGame } from './engine/mountGame.js';

export default function App() {
  useEffect(() => {
    const cleanup = mountStealTheEggGame();
    return cleanup;
  }, []);

  return (
    <>
      <canvas id="bg" />
      <canvas id="game" aria-label="Steal the Egg 3D game" />
      <div id="veil" className="layer" />
      <StartMenu />
      <ToolsBar />
      <section id="wardrobe" className="panel" hidden />
      <GameHud />
      <div id="modal" className="layer" hidden>
        <div
          className="panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dialogTitle"
          id="dialog"
        />
      </div>
      <BootOverlay />
    </>
  );
}
