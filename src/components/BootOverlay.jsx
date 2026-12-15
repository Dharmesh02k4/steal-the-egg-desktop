import React from 'react';

export default function BootOverlay() {
  return (
    <div id="boot" className="layer">
      <div>
        <span />
        <div id="loading">Warming up…</div>
      </div>
    </div>
  );
}
