# Desktop app and dedicated server

The browser build still works on its own. These two pieces are optional and independent of each other.

## Dedicated server

`server/index.js` hosts the same room code the browser host runs (`src/engine/createRoom.js` with `src/shared`), one WebSocket per player at `/rooms/<CODE>`. It also serves `dist/` when that folder exists, so one process can host the whole game.

```bash
npm run build
npm run server
```

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | HTTP and WebSocket port |
| `ORIGINS` | empty (any) | Comma-separated list of allowed `Origin` headers |
| `MAX_ROOMS` | `200` | New rooms are refused above this count |
| `STATIC_DIR` | `dist` | Web build to serve; a missing folder disables static files |

`GET /health` returns `{ ok, rooms, players, uptime }`. The server refuses room codes that do not match the client's format, more than 11 sockets per room, frames over 24,000 characters, and sockets that say nothing for 9 seconds. It strips `debug` and `solo` from `hello`, so debug staging and local-only rooms never run on it. Put it behind a TLS proxy for `wss://`.

```bash
docker build -t steal-the-egg .
docker run -p 8787:8787 steal-the-egg
```

### Pointing a client at it

Create Room and Join use the server when one is configured; otherwise they stay peer-to-peer. Solo Quick Play always runs locally.

- Any build: open the game with `?server=wss://play.example.com`.
- Web build: set `VITE_SERVER_URL=wss://play.example.com` when running `npm run build`.
- Desktop: set `EGG_SERVER_URL`, or put `{ "serverUrl": "wss://play.example.com" }` in `desktop.json` next to `package.json`.

`npm test` covers the server (`test/server.test.js`): two sockets join one room, start a match and both receive state; a debug request from a client is ignored.

## Desktop app

`desktop/main.js` is an Electron shell. It serves the built game from `app://game`, keeps Node out of the page (context isolation, sandbox, navigation locked to the app), asks for the high-performance GPU and keeps a hosted room running while the window is covered. F11 or Alt+Enter toggles fullscreen.

```bash
npm run desktop        # build, then run
npm run dist:win       # release/win-unpacked/ and an NSIS installer
npm run dist:linux     # release/linux-unpacked/ and an AppImage
```

The unpacked Windows folder builds on Linux without Wine; the NSIS installer was not tried there. `npm run test:desktop` launches the shell and checks that the game boots and a Quick Play match starts (on a machine without a display: `ELECTRON_ARGS=--no-sandbox xvfb-run -a npm run test:desktop`). There is no application icon or code signing yet.

### Steam

Not set up in this repository; these are the remaining steps.

1. `npm install steamworks.js`. The shell loads it only when it is installed and `STEAM_APP_ID` (or `steamAppId` in `desktop.json`) is set, then enables the overlay. Use app id `480` for testing with the Steam client running.
2. Upload `release/win-unpacked` as the Windows depot with SteamPipe (`steamcmd +run_app_build app_build.vdf`), launch option `Steal the Egg.exe`.
3. Steam Deck: gameplay works on a controller (see the README), but the menus do not take controller input yet. Add menu navigation or ship a Steam Input layout that maps the right trackpad to the mouse.
