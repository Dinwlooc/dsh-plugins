# UI and Control

- Lay out with Containers and express relative stretch with anchors; give each size decision one owner (Container or script) instead of both.
- Put HUDs on a `CanvasLayer` and keep world-space UI separate from screen UI.
- Centralise styling in a Theme, use type variations for shareable visual semantics, and keep per-node overrides for genuine exceptions.
- Define focus neighbours, the initial focus and a return path for keyboard and gamepad; give touch targets enough size.
- Let text adapt to translation, fallback fonts, long copy and scaling; enable autowrap on long Labels and align with layout, not spaces.
- Give a full-rect root zero offsets; `set_anchor_preset` may reset offsets, so apply the preset first, then margins, then read back.
- Flow: `ui_manage(build_layout)` + `theme_manage` → after a run, `game_manage(op="get_ui_elements")` for size, visibility, text and focus. Focus depends on InputEvents (`input_key`/`input_gamepad`; `input_action` sets state only).
- Decide overlap from the top edge's `position`; a Control grows downward, so no scaled height moves that edge.
- When a Container refuses to shrink, read `custom_minimum_size` first: it floors `size` and wins over anchors and offsets.
