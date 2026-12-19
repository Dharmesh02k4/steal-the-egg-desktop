# Prompt 1: create the Unreal project

Run in an empty folder on the Windows PC, with Unreal Engine 5.7+ installed and the Unreal MCP server available.

```text
Create an Unreal Engine 5 C++ project named StealTheEgg from the Third Person template.
Enable Lumen (GI and reflections), Nanite, Virtual Shadow Maps, TSR, the Water plugin and Niagara.
Set up Git with Git LFS for .uasset, .umap, .fbx, .blend and textures, and a .gitignore for Unreal.
Add a GameMode, GameState, PlayerState and Character class with empty implementations and build the project.
Then read ../steal-the-egg-desktop/nextgen/unreal-port-plan.md and ../steal-the-egg-desktop/src/shared/game.config.ts,
and create a config data asset that holds every number from game.config.ts with the same names.
Finish by building, launching the editor, taking a viewport screenshot and telling me what works and what does not.
```
