#include <juce_gui_extra/juce_gui_extra.h>
#include "Presets.h"
#include "Synth/TB303Engine.h"
#include <iostream>
#include <thread>

#if JUCE_MAC
namespace juce { void initialiseNSApplication(); }
#endif

// Solo motore e sequencer, senza effetti: lo usa parity.mjs.
static int renderVoice (int presetIndex, int numSamples, const char* path)
{
    constexpr double sampleRate = 48000.0;
    const auto& preset = FACTORY_PRESETS[static_cast<size_t> (presetIndex)];
    const auto& voice  = SYNTH_PRESETS[static_cast<size_t> (preset.synthPreset)];

    TB303Engine engine;
    engine.prepare (sampleRate);
    engine.setCutoff (voice.cutoff);
    engine.setResonance (voice.resonance);
    engine.setEnvMod (voice.envMod);
    engine.setDecay (voice.decay);
    engine.setAccentLevel (voice.accent);
    engine.setVolume (voice.volume);
    engine.setDistortion (voice.distortion);
    engine.setSubVolume (voice.subOsc);
    engine.setSquare (voice.square);

    StepSequencer sequencer;
    sequencer.prepare (sampleRate);
    for (int i = 0; i < Pattern::MAX_STEPS; ++i)
        sequencer.getPattern (0).setStep (i, preset.patterns[0][static_cast<size_t> (i)]);
    sequencer.play();
    sequencer.beginBlock ({ preset.tempo, {}, {} });

    std::vector<float> out (static_cast<size_t> (numSamples));
    for (auto& x : out)
    {
        sequencer.advanceSample (engine);
        x = engine.processSample();
    }
    const juce::File file (juce::String::fromUTF8 (path));
    return file.replaceWithData (out.data(), out.size() * sizeof (float)) ? 0 : 1;
}

// Uso: AcidLabTests [dsp | editor]
//      AcidLabTests --render <preset> <campioni> <file>
int main (int argc, char** argv)
{
    if (argc == 5 && juce::String (argv[1]) == "--render")
        return renderVoice (juce::String (argv[2]).getIntValue(), juce::String (argv[3]).getIntValue(), argv[4]);

    juce::ScopedJuceInitialiser_GUI gui;
   #if JUCE_MAC
    juce::initialiseNSApplication();   // serve al message loop fuori da un'app JUCE
   #endif

    struct Runner : juce::UnitTestRunner
    {
        void logMessage (const juce::String& m) override { std::cout << m << std::endl; }
    } runner;
    runner.setAssertOnFailure (false);

    // I test girano su un thread a parte: il principale serve alla WebView.
    std::thread tests ([&]
    {
        if (argc > 1) runner.runTestsInCategory (argv[1]);
        else          runner.runAllTests();
        juce::MessageManager::callAsync ([] { juce::MessageManager::getInstance()->stopDispatchLoop(); });
    });
    juce::MessageManager::getInstance()->runDispatchLoop();
    tests.join();

    int failures = 0, passes = 0;
    for (int i = 0; i < runner.getNumResults(); ++i)
    {
        failures += runner.getResult (i)->failures;
        passes   += runner.getResult (i)->passes;
    }
    std::cout << passes << " ok, " << failures << " falliti" << std::endl;
    return failures == 0 && passes > 0 ? 0 : 1;
}
