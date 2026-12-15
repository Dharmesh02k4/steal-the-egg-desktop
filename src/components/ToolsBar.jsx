import React from 'react';
import Icon from './Icon.jsx';

export default function ToolsBar() {
  return (
    <>
      <div className="layer" id="spin">
        <div id="rotate">
          <Icon name="spin" />
          Drag to rotate
        </div>
      </div>
      <div id="tools">
        <button id="sound" className="square" aria-label="Toggle sound">
          <Icon name="sound" />
        </button>
        <button id="full" className="square" aria-label="Fullscreen">
          <Icon name="full" />
        </button>
        <button id="gear" className="square" aria-label="Settings">
          <Icon name="gear" />
        </button>
      </div>
    </>
  );
}
