# Animation

- Use `AnimationPlayer` for timelines, `AnimationTree` for states and blending, and Tween for a one-shot transition.
- Write tracks on stable NodePaths; after a rename or reparent run `validate` so tracks keep resolving.
- Drive gameplay from method tracks, signals or explicit state, keeping frames as presentation.
- Give each Tween one owner and replace the running instance before retriggering, so a property has a single driver.
- Keep movement and animation decoupled: the controller owns velocity and state, the animation layer consumes them.
- Tools: `animation_create`/`animation_manage`; after a change `validate` + `list`/`get`; while running, `play` and prove start and end with a screenshot or a property read.
