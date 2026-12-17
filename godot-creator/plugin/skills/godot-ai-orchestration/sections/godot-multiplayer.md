# Multiplayer

- Decide the authority first; clients send intent, the authority validates and mutates state, and client-supplied damage, positions and results are inputs rather than facts.
- Set RPC mode, transfer mode, channel and `call_local` explicitly; use reliable channels for discrete critical events and unreliable-ordered for high-frequency state.
- `MultiplayerSpawner` owns spawn and despawn; `MultiplayerSynchronizer` owns replicated properties; NodePaths and scene structure match on every peer.
- Layer input, prediction, correction and interpolation, and make both ends deterministic before tuning feel.
- Verify with host, client, disconnect, reconnect and rejected-authority cases. godot-ai drives a single editor session, so treat one session as a protocol check and run real peers separately.
