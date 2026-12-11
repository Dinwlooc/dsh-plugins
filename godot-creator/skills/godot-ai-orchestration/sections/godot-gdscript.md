# GDScript

- Prefer static typing: annotate parameters and return types on public APIs and use `:=` for locals. Keep every `class_name` unique within the project.
- Child nodes are unavailable in `_init()`; hold references in `@onready` or `_ready()`. Run physics in `_physics_process` and presentation in `_process`.
- Annotations: `@export`, `@onready`, `@tool`, `@rpc`; write `await` where older code used `yield`; keep `@export` and `@onready` on separate declarations.
- Drive events with signals or `await`. Integer division truncates, so cast to float when a fraction is required.
- Flow: read with `script_manage(op="read")` → edit with `script_patch` on a stable anchor, or `script_create` + `script_attach` for a new file → read the returned `diagnostics` → read the file back → run and read the game log. `reimport` proves import state only; `diagnostics` or a run proves parseability.
