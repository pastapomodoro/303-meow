#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_dsp/juce_dsp.h>
#include "FX/Delay.h"
#include "HeldNotes.h"
#include "Parameters.h"
#include "Sequencer/StepSequencer.h"
#include "Synth/TB303Engine.h"

class TB303Processor : public juce::AudioProcessor
{
public:
    TB303Processor();

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    void reset() override;
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return JucePlugin_Name; }
    bool   acceptsMidi()  const override { return true; }
    bool   producesMidi() const override { return false; }
    bool   isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 10.0; }

    int  getNumPrograms() override    { return 1; }
    int  getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

    juce::AudioProcessorValueTreeState& getAPVTS() { return apvts; }
    StepSequencer& getSequencer()                  { return sequencer; }

    // Un preset factory carica linea, tempo e la voce con lo stesso nome; un
    // preset synth cambia solo la voce. -1 = nessuno.
    void loadPreset (int index);
    void loadSynthPreset (int index);
    int  getPresetIndex()      const { return presetIndex.load(); }
    int  getSynthPresetIndex() const { return synthPresetIndex.load(); }

    // ── Lettura dalla UI ─────────────────────────────────────────────────
    bool   followsHostTransport() const { return wrapperType != wrapperType_Standalone && wrapperType != wrapperType_Undefined; }
    bool   hasHostTempo()         const { return hostTempo.load (std::memory_order_relaxed); }
    double getEffectiveTempo()    const;
    float  takeOutputPeak()             { return outputPeak.exchange (0.0f, std::memory_order_relaxed); }

    // Ultimi campioni in uscita, uno ogni quattro, dal piu' vecchio: per l'oscilloscopio.
    static constexpr int SCOPE_SIZE = 512;
    std::array<float, SCOPE_SIZE> getScope() const;

    std::atomic<int> editorWidth { 0 };   // 0 = misura predefinita

private:
    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();

    float value (Float::Index i) const { return floatValues[i]->load (std::memory_order_relaxed); }
    bool  isOn (Toggle::Index i) const { return toggleValues[i]->load (std::memory_order_relaxed) > 0.5f; }
    void  applyValue (const char* id, float value);

    void updateTransport();
    void updateEffects();
    void updateMeters (const juce::AudioBuffer<float>&);
    void handleMidi (const juce::MidiMessage&, bool patternMode);

    juce::AudioProcessorValueTreeState apvts;
    std::array<std::atomic<float>*, Float::count>  floatValues {};
    std::array<std::atomic<float>*, Toggle::count> toggleValues {};

    StepSequencer sequencer;
    TB303Engine   engine;
    Delay         delay;
    juce::dsp::Chorus<float>  chorus;
    juce::dsp::Reverb         reverb;
    juce::dsp::Limiter<float> limiter;

    juce::SmoothedValue<float, juce::ValueSmoothingTypes::Multiplicative> cutoff;
    juce::SmoothedValue<float> resonance, envMod, accent, volume, distortion, tuning, subOsc, tone, level;

    HeldNotes heldNotes;
    bool      wasPatternMode = false;
    float     pitchBend      = 0.0f;   // semitoni

    std::atomic<int>    presetIndex { -1 }, synthPresetIndex { -1 };
    std::atomic<bool>   hostTempo   { false };
    std::atomic<double> hostBpm     { 120.0 };
    std::atomic<float>  outputPeak  { 0.0f };

    std::array<std::atomic<float>, SCOPE_SIZE> scope {};
    std::atomic<int> scopePosition { 0 };
    int scopePhase = 0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (TB303Processor)
};
