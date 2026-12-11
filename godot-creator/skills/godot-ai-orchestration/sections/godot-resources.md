# Resources

- Resource holds data and configuration; Node holds behavior and tree relations. Item, skill and enemy definitions are custom Resources with typed `@export` fields.
- Persist data only: live Nodes, Callables and transient state stay out of saved resources.
- A shared `.tres` affects every reference; when one owner needs independent state, duplicate it and verify the subresources.
- Keep `res://` paths, UIDs and sub_resource references intact; read them instead of guessing a UID.
- Save games carry rebuildable plain data plus a schema version.
- Flow: `resource_manage(op=search|get_info|load|create|assign)` → read the assigned properties back → save or run.
- A `.tres` that embeds GDScript keeps the source as one quoted string: escape every inner quote. Run the static check immediately after editing one — a broken escape is a parse error that can park the editor in the debugger.
