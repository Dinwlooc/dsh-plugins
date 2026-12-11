# Shaders

- Choose the shader type from the dimension (2D `canvas_item`, 3D `spatial`) and settle the visual target and render stage before choosing `render_mode`.
- Expose uniforms as the tuning interface: clear names, defaults and sensible ranges.
- Start from the minimal effect (UV/COLOR, one or two samples) and add noise, screen textures or extra passes layer by layer.
- Account for transparency, depth, culling and blending where draw order or overdraw matters; on mobile keep samples, branches and overdraw low.
- Share a `ShaderMaterial` where possible; copy it or use instance uniforms where parameters must differ per instance.
- Tools: `material_manage` to create, set, assign and read back; `resource_manage` for textures, noise and gradients; compare the target region by screenshot and read monitors.
