# Blender asset pipeline

## Roles

- **Fab / Megascans / Poly Haven**: surfaces, rocks, plants, props. Import directly; no Blender step.
- **Blender**: anything specific to this game: the egg, the altar and vault pieces, the skyship, weapons, harbour architecture (quay walls, balustrades, lighthouse), kit-bashed hero props.
- **MetaHuman**: character bodies and faces. Blender only for clothing and gear.

## Rules for every asset

1. Real-world scale in metres, origin at the attachment point, +X forward in Unreal after export.
2. High-poly sculpt or boolean model, then a game mesh; with Nanite the high-poly can ship for static props.
3. PBR textures: base colour, normal (DirectX for Unreal), packed occlusion/roughness/metallic. 2K for props, 4K for hero pieces.
4. Export FBX or glTF per asset into `Content/Game/<Category>/`, named `SM_<Name>`, with collision meshes `UCX_<Name>`.
5. One Blender file per asset family, committed with Git LFS.

## Existing material in this repository

- `tools/forge.py` and `tools/grove.py` generate the current props and plants in Blender; they are a starting point for shapes and scale, not for final quality.
- `tools/harbor.py` and `tools/terrain.py` show how Poly Haven assets are fetched and packed.
- `tools/people/` builds the current characters from the CC0 MakeHuman mesh; MetaHuman replaces it in Unreal.

## Scripted work an agent does well in Blender

Blockouts from the arena layout JSON, modular kits (walls, arches, balusters) with correct pivots and UVs, batch export with naming and collision, LOD generation, texture baking, turntable renders for review.

## What needs a person

Judging silhouettes and proportions, sculpted detail, final materials and anything where taste decides.
