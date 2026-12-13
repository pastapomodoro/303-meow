#pragma once
#include "../DSP/Saturation.h"
#include "Envelope.h"
#include "VCF.h"
#include "VCO.h"

// La voce: oscillatore -> filtro -> VCA -> distorsione -> tono. Deve suonare
// come web/js/tb303-dsp.js; il test "parity" confronta i due motori.
class TB303Engine
{
public:
    TB303Engine();

    void prepare (double sampleRate);
    void reset();

    void setCutoff (float hz)             { vcf.setCutoff (hz); }
    void setResonance (float amount)      { vcf.setResonance (amount); }
    void setEnvMod (float amount)         { vcf.setEnvMod (amount); }
    void setDecay (float seconds)         { filterEnv.setDecay (seconds); }
    void setAccentLevel (float amount)    { accent = amount; vcf.setAccent (amount); }
    void setVolume (float amount)         { volume = amount; }
    void setSquare (bool square)          { vco.setSquare (square); }
    void setPitchOffset (float semitones) { vco.setPitchOffset (semitones); }
    void setDistortion (float amount)     { distortion = amount; }
    void setSubVolume (float amount)      { vco.setSubVolume (amount); }
    void setTone (float amount);          // 0..1, 1 = aperto
    void setLevel (float amount);         // 0..1, 0.5 = 0 dB, corsa +-12 dB

    // Con slide la nota glissa dalla precedente senza riattaccare gli inviluppi.
    void noteOn (int midiNote, bool accented, bool slide);
    void noteOff();

    float processSample();

private:
    VCO vco;
    VCF vcf;
    Envelope filterEnv { 0.003, 0.300 };
    Envelope ampEnv    { 0.003, 0.180 };
    Envelope accentEnv { 0.001, 0.200 };

    AdaaTanh  vcaSaturation, distSaturation;
    OnePoleLP bassShelf, toneFilter;

    double accent = 0.7, volume = 0.8, distortion = 0.0;
    double tone = -1.0, level = 0.5, levelGain = 1.0;
    double dcX = 0.0, dcY = 0.0;
};
