# Publishing on Steam and the Epic Games Store

Both stores take the same thing: the unpacked Windows folder from `npm run dist:win` (`release/win-unpacked/`, launch executable `Steal the Egg.exe`). Nothing here has been submitted to either store; the store rules below are from memory and must be checked against the current partner documentation before you rely on them.

## Before either store

1. Add an application icon (`build/icon.ico`, 256 px) and set `build.win.icon` in `package.json`.
2. Sign the executable with a code-signing certificate, or Windows SmartScreen will warn players.
3. Run a dedicated server (`npm run server`, see `docs/desktop-and-server.md`) and ship its address in `desktop.json` as `serverUrl`, so players do not depend on one player's machine hosting.
4. Test `release/win-unpacked` on a clean Windows PC with a real GPU on High and Ultra.

## Steam

1. Create the app in Steamworks (one-time app fee), note the App ID and create one Windows depot.
2. `npm install steamworks.js`, then set `steamAppId` in `desktop.json`. `desktop/main.js` already initialises Steam and enables the overlay when the module and the id are present. Test with the Steam client running; App ID 480 works for local experiments.
3. Upload with SteamPipe: point a depot build script at `release/win-unpacked` and run `steamcmd +login <account> +run_app_build app_build.vdf +quit`. Set the launch option to `Steal the Egg.exe`.
4. Steam Deck: gameplay works on a controller. Menus need mouse or touch, so ship a Steam Input layout that maps the right trackpad to the mouse, or add controller navigation to the menus.
5. Achievements, cloud saves and Steam lobbies are not wired up.

## Epic Games Store

1. Register in the Epic Developer Portal, create the product and pay the submission fee.
2. Upload `release/win-unpacked` as a build artifact with Epic's BuildPatchTool and set `Steal the Egg.exe` as the launch executable.
3. Epic's rules for multiplayer games have required crossplay between PC stores, and Epic achievements when the game has achievements elsewhere. Online rooms here are store-independent (room codes over WebRTC or the dedicated server), so players from both stores can already share a room.
4. The Epic Online Services SDK (accounts, friends, overlay) is not integrated. It is a native SDK; an Electron app reaches it through a Node native module.

## Linux

`npm run dist:linux` builds `release/linux-unpacked` and an AppImage. Upload the unpacked folder as a second Steam depot if you want a native Linux build; otherwise Proton runs the Windows build.
