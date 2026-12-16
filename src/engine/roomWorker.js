import { createRoom } from './createRoom.js';

let engine;
self.onmessage = ({ data: { command, id, m } }) => {
  if (command === 'init') {
    engine = createRoom(id,
      (to, data) => self.postMessage({ to, data }),
      to => self.postMessage({ to, drop: true }));
    setInterval(() => engine.update(), 1000 / 60);
  } else if (command === 'gone') {
    engine.disconnect(id);
  } else {
    engine.input(id, m);
  }
};
