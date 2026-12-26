# AcidLab (303 Meow)

A TB-303 style bass synth with a 16-step sequencer. It runs as a **VST3 / AU plugin**, as a **standalone app** and as a **web app**, with the same interface everywhere.

Web app: <https://acidlab.vercel.app>

## Features

- Saw/square oscillator with sub, 18 dB/octave ladder filter, accent and slide
- Distortion, delay, reverb and chorus, each with its own on/off switch
- 9 patterns of 16 steps, with pattern queueing and chaining at the end of the bar
- 6 factory presets (pattern + sound) and 18 synth sounds
- Sample-accurate sync to the DAW: tempo, position, loop and shuffle
- Sound, effects and transport are automatable parameters; patterns are saved with the session

## Using it in a DAW

| What you want | How |
|---|---|
| Play it like a normal synth | Send MIDI notes. Overlapping notes slide, velocity above 100 accents. |
| Run the internal sequencer | Press PLAY in the plugin, then start the DAW transport. |
| Transpose the pattern from MIDI | Switch on MIDI mode and hold a note: the pattern runs while it is held. C3 (MIDI note 48) plays it as written. |

In a DAW the tempo is always the host's. The standalone app uses its own.

## Building

Requires CMake 3.22+ and a C++17 compiler. JUCE 8.0.6 is downloaded automatically.

```bash
cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

The build copies the plugins to your user plugin folders; pass `-DACIDLAB_INSTALL=OFF` to prevent that. Binaries end up in `build/AcidLab_artefacts/`. On Windows the [WebView2 NuGet package](https://github.com/juce-framework/JUCE/blob/8.0.6/docs/CMake%20API.md) is also needed (see `.github/workflows/build.yml`).

### Web app

There is no build step:

```bash
node scripts/serve.js          # local server
scripts/deploy-web.sh          # publish to Vercel (--dry-run to check only)
```

## Tests

```bash
ctest --test-dir build --output-on-failure   # DSP, sequencer, state, real WebView editor
cd tests/ui && npm install && npm test       # the page, as web app and inside the plugin
```

## Layout

```
Source/       plugin: DSP, sequencer, parameters, bridge to the page
web/          the interface, shared by plugin and web app
tests/        C++ tests; tests/ui for the page
scripts/      local server, deploy, preset generator
docs/         technical guide (Italian)
```

Presets live in `web/js/presets.js`. After editing them run `node scripts/generate-presets.mjs` to update `Source/Presets.h`; a test fails if the two disagree.

## Credits

Eugenio Bellini, NABA UI/UX thesis, 2026. Built with [JUCE](https://juce.com). Not affiliated with Roland.
