# Export

- Fix the platform, architecture, renderer, resolution, permissions and signing requirements first.
- `export_presets.cfg` belongs in the repository; keys, passwords and store credentials come from the environment.
- Match export templates to the editor version, and verify custom extensions, dynamic paths and case sensitivity after packaging.
- Release builds disable debug backdoors and dev servers; walk first launch, logging, save location, pause/resume and quit.
- Each target (desktop, web, mobile, headless) has its own limits; a green editor run does not prove a packaged build.
- Export with the project's existing command; godot-ai covers pre-export acceptance; when an SDK or signing material is missing, list it as a to-do.
