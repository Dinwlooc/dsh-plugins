# Workflow templates

**Authoritative data: project root `dsh-plugins/godot-creator/workflows/catalog.json`** (single maintained copy). This file is an index: before a larger feature, read the catalog for that template's inputs, phases, acceptance and recovery strategy; each phase ends with readable-back evidence, and a failed phase follows the recovery strategy.

| Template id | Name | Required inputs |
|---|---|---|
| `create-2d-game-foundation` | Create a 2D game foundation | `gameplay`, `controls` (optional `resolution` default 1280×720, `art-direction`) |
| `add-game-ui-flow` | Add menus, HUD and pause flow | `screens`, `hud-data`, `input` (optional `theme`) |

Update templates in `catalog.json`; sync this index only when an id, name or input list changes.
