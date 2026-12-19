# Prompt 2: movement and one Heist round

```text
Port the player movement and the Heist phase from the JavaScript game in ../steal-the-egg-desktop.
Read docs/handoff/maps/sim-core.md and match-bots-arena.md first, then src/shared/movement.js and match.js.
Movement: walk 4.5 m/s, sprint 7.5 m/s with stamina, jump apex 1.4 m in 0.35 s with coyote time and jump buffering,
dash 5 m in 0.18 s, mantle 0.6-1.3 m ledges. Take every number from the config data asset, never hard-code.
Match: nest altar with one egg per stealer, pickup hold 1.2 s, four vaults with delivery circles, protector tag at 2.2 m,
5 s respawn, 2:30 round timer, score 1 per stolen egg.
Write automation tests for the movement numbers (apex height, sprint distance, dash distance) and run them.
Report test results and anything that does not match the JavaScript behaviour.
```
