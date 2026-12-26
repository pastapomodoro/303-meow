#pragma once
#include <array>

// Unico elenco dei parametri: da qui nascono il layout dell'host, la lettura
// dal thread audio e i relay verso la UI. Gli id non vanno cambiati, o le
// sessioni salvate perdono l'automazione.
struct FloatParam
{
    const char* id;
    const char* name;
    float min, max, step, skew, def;
    const char* unit;
};

struct ToggleParam
{
    const char* id;
    const char* name;
    bool def;
};

namespace Float
{
    enum Index
    {
        cutoff, resonance, envMod, decay, accent, volume, tuning, distortion, subOsc,
        tempo, swing,
        distTone, distLevel,
        delayTime, delayFeedback, delayMix,
        reverbSize, reverbDamp, reverbMix,
        chorusRate, chorusDepth, chorusMix,
        count
    };
}

namespace Toggle
{
    enum Index { play, waveform, midiMode, distOn, delayOn, reverbOn, chorusOn, count };
}

inline constexpr std::array<FloatParam, Float::count> FLOAT_PARAMS {{
    { "cutoff",        "Cutoff",         120.f, 8000.f, .01f,  .4f, 700.f,  "Hz"  },
    { "resonance",     "Resonance",      0.f,   1.f,    0.f,   1.f, .5f,    ""    },
    { "envMod",        "Env Mod",        0.f,   1.f,    0.f,   1.f, .5f,    ""    },
    { "decay",         "Decay",          .05f,  2.f,    .001f, .4f, .3f,    "s"   },
    { "accent",        "Accent",         0.f,   1.f,    0.f,   1.f, .7f,    ""    },
    { "volume",        "Volume",         0.f,   1.f,    0.f,   1.f, .8f,    ""    },
    { "tuning",        "Tuning",         -12.f, 12.f,   .01f,  1.f, 0.f,    "st"  },
    { "distortion",    "Distortion",     0.f,   1.f,    0.f,   1.f, 0.f,    ""    },
    { "subOsc",        "Sub Osc",        0.f,   1.f,    0.f,   1.f, .35f,   ""    },
    { "tempo",         "Tempo",          60.f,  200.f,  .1f,   1.f, 120.f,  "BPM" },
    { "swing",         "Shuffle",        0.f,   75.f,   .1f,   1.f, 0.f,    "%"   },
    { "distTone",      "Dist Tone",      0.f,   1.f,    0.f,   1.f, 1.f,    ""    },
    { "distLevel",     "Dist Level",     0.f,   1.f,    0.f,   1.f, .5f,    ""    },
    { "delayTime",     "Delay Time",     .02f,  .75f,   .001f, 1.f, .375f,  "s"   },
    { "delayFeedback", "Delay Feedback", 0.f,   .9f,    0.f,   1.f, .35f,   ""    },
    { "delayMix",      "Delay Mix",      0.f,   1.f,    0.f,   1.f, 0.f,    ""    },
    { "reverbSize",    "Reverb Size",    0.f,   1.f,    0.f,   1.f, .5f,    ""    },
    { "reverbDamp",    "Reverb Damp",    0.f,   1.f,    0.f,   1.f, .55f,   ""    },
    { "reverbMix",     "Reverb Mix",     0.f,   1.f,    0.f,   1.f, 0.f,    ""    },
    { "chorusRate",    "Chorus Rate",    0.f,   1.f,    0.f,   1.f, .3f,    ""    },
    { "chorusDepth",   "Chorus Depth",   0.f,   1.f,    0.f,   1.f, .4f,    ""    },
    { "chorusMix",     "Chorus Mix",     0.f,   1.f,    0.f,   1.f, 0.f,    ""    },
}};

inline constexpr std::array<ToggleParam, Toggle::count> TOGGLE_PARAMS {{
    { "play",     "Play",       false },
    { "waveform", "Waveform",   false },   // acceso = onda quadra
    { "midiMode", "MIDI Mode",  false },
    { "distOn",   "Distortion On", true  },
    { "delayOn",  "Delay On",   true  },
    { "reverbOn", "Reverb On",  true  },
    { "chorusOn", "Chorus On",  false },
}};
