# Audio

- Global music plays on `AudioStreamPlayer`, positional sound uses the 2D/3D variant, and the player's lifetime follows the sound's owner or an audio manager.
- Split at least Music/SFX/UI buses, store volume in dB, and convert to and from linear in user settings.
- Fade music between tracks; pool players or raise polyphony for frequent SFX instead of creating a node per shot.
- Set distance, attenuation and max channels on 3D sources so inaudible sources stop consuming budget.
- Read import settings (loop, stream type) before changing them.
- Tools: `audio_manage` to create, set, play, stop and list; read player state back at runtime; when only listening can judge the result, mark it "needs human listening".
