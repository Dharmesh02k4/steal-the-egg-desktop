# Steal the Egg 3D (React + Vite + Three.js + PeerJS)

Exact React conversion of **Steal the Egg Multiplayer**, preserving all 3D graphics, embedded fonts, courts (Sunset & Galaxy), character customization, procedural Web Audio, and PeerJS WebRTC multiplayer.

## Bubble Blitz

Choose **Play Bubble Blitz** for a solo run, **Solo modes → Guard & fire** to protect the nest, or **Play with friends → Bubble Blitz** to host a room. Refresh all players’ tabs before joining after a game update.

- **Aim and fire.** Drag to look around. Hold the left mouse button, E (the Grab key), or FIRE on a touchscreen. The sight turns gold over a rival and green over a trapped teammate. Shots trap rivals for up to 1.1 seconds or free a teammate instantly. After popping, players are immune to another bubble for 2.25 seconds.
- **Run or guard.** Eight runners race four Crows. Run through the nest to pick up an egg automatically and take it to your letter for 2 team points. As a Crow, touch a runner or use Space or Tag within reach to score 1. Runners can jump over shots and tags. A tag shield protects against tags only.
- **Switch sides.** Tagged runners join the Crows for up to eight seconds. Every third delivery or a delivery by the last runner rescues up to two teammates. If all runners get caught, everyone returns to their starting team and play continues.
- **Beat the clock.** After 30 seconds shots bounce once. After 60 seconds each volley fires three bouncing shots. The higher team score at 90 seconds wins. Equal scores are a draw.

The room host simulates movement, firing, hits, team changes and scoring. Players send aim and fire inputs. Bots lead moving targets, shoot at carriers and rescue teammates. Classic, Crow Rush and Arcade keep their own controls and objectives.

## Arcade

Go to **Solo modes → Arcade** or **Play with friends → Host Arcade**. Choose a mode and arena, then start or share the room code. Refresh all tabs before joining a room after an update. Rooms support 2–12 people, with bots filling the other seats. Egg Escape is solo only.

| Mode | How to win |
| --- | --- |
| Chaos Rush | Bank 56 points in 90 seconds. Pick the first event or let the game surprise you. Events start after 8 seconds and repeat every 20 seconds for 9 seconds each. |
| Living Egg | Deliver 52 eggs. Happy and excited eggs speed you up, sleepy ones slow you down, scared eggs attract Crows and angry eggs can escape. Use Signal to calm an egg. A nearby push charge can hatch it. |
| Secret Traitor | Bank 44 eggs. The traitor wins with the Crows and uses Signal to discard an egg, plant bait and jam a nearby pad for five seconds. Solo players can choose their role. |
| King of the Egg | Hold the egg for the longest cumulative time. Hold Grab next to the carrier to steal after the shield expires. |
| Egg Heist | Raid the opposite team's nest and return to A or D. Hold Grab beside a rival carrier to recover a stolen egg. |
| Protect the Baby | Grab a chick, then escort it to your pad. Crows can intercept chicks. Deliver 40 together. |
| Egg Escape | Survive as long as possible. A new wave starts every 15 seconds. Deliver eggs for shields. Reach wave three for a streak win. |

**Controls** — Hold E or tap Grab for loose eggs. Press again to pass to a teammate where available. Jump for high catches. A long relay earns three personal points and an extra delivery point. Q or Signal fakes a pass. F pushes and Space jumps. C faces your objective. Crows tag with Space and use 1–5 or the power bar for Dash, Clone, Trap, Vision and Blast. Tags stun and force drops in Arcade.

**Mystery eggs** — Gold scores three points. Ice leaves a slippery trail. Bomb explodes on a fuse. Ghost hides the carrier briefly. Giant needs another runner nearby. Rainbow grants a temporary boost. Baby hatches into a chick.

**Arenas** — Pirate Island has moving bridges, Space Station alternates gravity, Haunted Mansion has disappearing walls and portals, Jungle Temple has moving logs and shortcuts, Candy World has bounce pads and syrup, and Rooftop City has gaps and zip lines. They share the 3D court and camera.

**Shell shop** — Open the level button in Arcade to equip cosmetic costumes, dances and trails. XP, shells, achievements, win streaks and records are saved in this browser's local storage. The daily challenge resets at midnight UTC. Equipped cosmetics appear locally in Arcade.

## Crow Rush

Pick **Solo modes** and choose **Run for eggs** or **Play as Crow**. For a group, choose **Play with friends → Crow Rush**. The host starts with 2–12 people and bots fill the rest. Everyone should refresh before joining a room after a version update.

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
