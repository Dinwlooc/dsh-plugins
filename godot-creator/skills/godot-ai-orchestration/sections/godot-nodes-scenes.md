# Nodes and scenes

- A scene is a reusable component and its root type is the contract; compose nodes and scenes, and choose inheritance only for a genuine subtype.
- A parent calls its child directly; a child reports upward with a signal; an autoload broadcasts across the tree only when several subscribers need the event.
- Store frequently reused object trees as `PackedScene` and data as `Resource`; keep data models out of the node tree.
- Set `owner` and editable children explicitly and keep resource paths valid, so saves preserve child nodes, unique names and NodePaths.
- Flow: read with `scene_get_hierarchy`/`node_get_properties` → check for conflicts with `node_find` → create/move/attach/delete → save and re-read the hierarchy → run when the change involves a scene switch, pause, or deferred mutation.

## Reading the tree

- Read the editor's copy, not the file on disk: `editor_state` → `scene_get_hierarchy` → `node_get_properties`. A `.tscn` opened in the editor is a stale snapshot the moment anything is changed in the scene dock.
- Keep three numbers apart: `position` (where the node starts), `size` (layout extent) and `size * scale` (what is drawn). Say which one a claim uses; an overlap question needs `position` alone.
- A repeated key inside one node block is legal text and a silent defeat: the last occurrence wins and the earlier edits never apply. Count the key in the block before trusting a write.

## Writing the tree

- While the scene is open, write through node tools. A text write to disk does not enter the editor's copy, and the next save restores the old values; if text must change, force a reload first (`scene_open`), then re-read and compare.
- A floor beats an offset: `custom_minimum_size` holds `size` at or above its value, so shrinking offsets below the floor changes nothing. Read the floor before computing, and re-read `size` after the write instead of assuming the offsets took effect.
- `Control.scale` scales the drawn size, not the position: the top-left stays at `position` and the visible extent is `size * scale`. Edges come from `position`; extents come from `size * scale`.

## Failure modes

| Symptom | Cause | Check |
|---|---|---|
| An edit vanishes after the next save | The editor's in-memory copy overwrote the file | Compare the file mtime with the save, then re-read the node through the editor |
| A node sits elsewhere than intended | `scale` used as a position factor | Recompute with `position` only |
| `size` refuses to shrink | `custom_minimum_size` floor | Read the floor, then re-read `size` |
| A change reports success but does nothing | Duplicate key in the node block | Count the key in that block |
