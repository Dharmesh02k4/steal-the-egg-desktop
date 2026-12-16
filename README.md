# Steal the Egg 3D (React + Vite + Three.js + PeerJS)

Exact React conversion of **Steal the Egg Multiplayer**, preserving all 3D graphics, embedded fonts, courts (Sunset & Galaxy), character customization, procedural Web Audio, and PeerJS WebRTC multiplayer.

## Crow Rush

Pick **Play solo** and choose **Run for eggs** or **Play as Crow**. For a group, choose **Play with friends → Crow Rush**. The host starts with 2–12 people and bots fill the rest. Everyone should refresh before joining a room after a version update.

- **Two captains and ten runners** start on a larger court. The host can choose the first captain. The second is another person when at least four people play, otherwise a bot.
- **Runners** have 90 seconds to deliver 16 eggs as a team. Hold E or tap Grab at the nest, then stand on your letter. Eggs return to the nest on staggered timers. Jump over tags or signal with Q to draw a bot away.
- **Crows** roam freely. Touch a runner or use Space or Tag to reach farther. A tag sends a carried egg back and puts that runner on your team. Crows win when all runners turn or time expires.
- **Rescues** happen every third delivery and whenever the last runner scores. Up to two players return to the runners in the order they were tagged. The two starting captains stay Crows.
- **Protection** covers the nest, the opening three seconds and brief windows after a pickup, delivery or rescue. Gray rings mean a Crow is recovering. A Crow that stays inside the nest too long must leave before tagging again.
- **Scoring** awards 2 points per delivery, 1 per tag and 3 for a win. Recruited Crows need at least one tag to earn the Crow win bonus.
- **Radar** rotates with the camera. White marks you, red marks Crows, cyan marks runners and gold marks carriers, available eggs and your home. Press C or tap the eye to face your objective.

The same 60 Hz simulation runs in solo play and on the host. The host handles tags, rescues and egg ownership. Keep the host tab open for the full match.

## Classic

Five-player Runner, Crow and Five rounds are still available. The Crow predicts crossings and completes patrols on the red lines. Runners can jump over pushes and tags.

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
