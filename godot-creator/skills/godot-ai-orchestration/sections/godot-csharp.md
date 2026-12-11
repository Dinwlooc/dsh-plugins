# C# and .NET

- Use C# with the .NET build and an existing `.csproj`; check the target framework against the Godot version first.
- Lifecycle: `_Ready`/`_Process`/`_PhysicsProcess`; `[Export]` gives strongly typed editor fields; signal-to-event delegates keep a stable reference and unsubscribe on disposal.
- `GodotObject` lifetime differs from CLR: account for `QueueFree`, `IsInstanceValid`, supported Variant types and threading limits.
- Keep the interop boundary on stable Godot types, signals and method names, exposing simple types to GDScript.
- godot-ai `script_*` tools target GDScript; for C# edit files with the workspace tools, build with `dotnet build`, then use godot-ai to bind nodes and run.
