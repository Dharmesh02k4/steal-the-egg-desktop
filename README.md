# Steal the Egg 3D (React + Vite + Three.js + PeerJS)

Exact React conversion of **Steal the Egg Multiplayer**, preserving all 3D graphics, embedded fonts, courts (Sunset & Galaxy), character customization, procedural Web Audio, and PeerJS WebRTC multiplayer.

## Runner moves

- Press **Q** or tap Signal to wave and distract the Crow.
- Press **F** or tap **Push** to shove nearby runners, including bots. A cyan ring marks the 1.45 m range for 0.3 seconds before the push lands. Jump with **Space** to dodge.
- Push an egg carrier toward their home for a stronger boost. A shove never takes away their egg. The Crow cannot push or be pushed.
- Push recharges in four seconds. After getting pushed, you have one second of protection before you can push or be pushed again.

Keyboard controls can be changed in Settings. Solo and multiplayer use the same rules. Players on an older version should refresh before joining a new room.

## Run locally

```bash
npm install
npm run dev
```

Run the gameplay tests with `node --test` on Node.js 20 or newer.

## Build for production

```bash
npm run build
npm run preview
```

## Deploy to Vercel

```bash
npx vercel login
npx vercel --prod
```

Or push this folder to a GitHub repository and import it on [vercel.com/new](https://vercel.com/new) (Vercel auto-detects Vite).
