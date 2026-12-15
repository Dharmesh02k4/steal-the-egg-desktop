import React from 'react';

const ICON_PATHS = {
  team: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 6 0 0 1 14 0v2Zm14-18a4 4 0 0 1 0 8m2 3q4 1 4 6v1h-3"/>',
  play: '<path fill="currentColor" d="M5 4.5q0-3 3-1.6l13 7.5q2.4 1.6 0 3.2L8 21.1Q5 22.5 5 19.5Z" stroke="none"/>',
  shirt: '<path d="M8 3a4 4 0 0 0 8 0l6.6 3.4-2.4 5-2.7-1v10.5h-11V10.4l-2.7 1-2.4-5Z"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3.1 3.1 0 1 1 4.4 2.7q-1.5.7-1.5 2M12 17h.02"/>',
  gear: '<path d="M9.5 2h5l.6 2.5 2 .98 2.4-.82 2.3 4-1.9 1.82v3.04l1.9 1.82-2.3 4-2.4-.82-2 .98-.6 2.5h-5l-.6-2.5-2-.98-2.4.82-2.3-4 1.9-1.82v-3.04L2.2 8.66l2.3-4 2.4.82 2-.98Z"/><circle cx="12" cy="12" r="3.5"/>',
  sound: '<path d="M3 9h4l5-5v16l-5-5H3Z" fill="currentColor"/><path d="M16 8q3 4 0 8m3-11q6 7 0 14"/>',
  full: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  spin: '<path d="M15 6C9 5 2 7 2 12c0 3 4 5 8 5m-3-3 3 3-3 3m8-3c8-1 9-8 3-10m1.4 3.5L18 7l3.5-1"/>',
  pause: '<path stroke-width="5" d="M8 5v14m8-14v14"/>',
  cup: '<path d="M6 3h12v6a6 6 0 0 1-12 0ZM12 16v4m-5 1h10M6 5H2q0 7 4 7m12-7h4q0 7-4 7"/>',
  eye: '<path d="M2 12q10-16 20 0-10 16-20 0Z"/><circle cx="12" cy="12" r="3"/>',
  jump: '<path d="M12 19V4m-6 6 6-6 6 6M5 21h14"/>',
  signal: '<path d="M5 9v6H2V9Zm0 0 13-5v16L5 15m16-5v4M6 16l2 5h3l-2-4"/>',
};

export default function Icon({ name }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      viewBox="0 0 24 24"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] || '' }}
    />
  );
}
