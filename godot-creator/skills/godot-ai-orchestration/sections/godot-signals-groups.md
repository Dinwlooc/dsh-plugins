# Signals and groups

- A signal states what happened while the emitter stays unaware of receivers. Connect within a scene, call parent→child directly, and introduce an EventBus autoload when several systems subscribe across the tree.
- Use typed signals with past-tense names carrying only the data receivers need.
- Connect dynamic nodes after they enter the tree and disconnect when they leave; `CONNECT_ONE_SHOT` fits one-off flows. Groups express tags and batch operations, while stable references and typed contracts carry the coupling.
- Flow: read with `signal_manage(op="list")`/`node_manage(op="get_groups")` → connect or disconnect → list again → prove at runtime that the signal fires exactly once on the intended target.
