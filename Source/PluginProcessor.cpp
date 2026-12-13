#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "Presets.h"

namespace
{
    constexpr int   kStateVersion     = 2;
    constexpr float kPitchBendRange   = 2.0f;
    constexpr int   kAccentVelocity   = 100;
}

juce::AudioProcessorValueTreeState::ParameterLayout TB303Processor::createLayout()
{
    juce::AudioProcessorValueTreeState::ParameterLayout layout;

    for (const auto& p : FLOAT_PARAMS)
        layout.add (std::make_unique<juce::AudioParameterFloat> (
            juce::ParameterID { p.id, 1 }, p.name,
            juce::NormalisableRange<float> (p.min, p.max, p.step, p.skew), p.def,
            juce::AudioParameterFloatAttributes().withLabel (p.unit)));

    for (const auto& p : TOGGLE_PARAMS)
        layout.add (std::make_unique<juce::AudioParameterBool> (
            juce::ParameterID { p.id, 1 }, p.name, p.def));

    return layout;
}

TB303Processor::TB303Processor()
    : AudioProcessor (BusesProperties().withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "PARAMETERS", createLayout())
{
    for (size_t i = 0; i < FLOAT_PARAMS.size(); ++i)
        floatValues[i] = apvts.getRawParameterValue (FLOAT_PARAMS[i].id);
    for (size_t i = 0; i < TOGGLE_PARAMS.size(); ++i)
        toggleValues[i] = apvts.getRawParameterValue (TOGGLE_PARAMS[i].id);

    loadPreset (INITIAL_PRESET);
}

bool TB303Processor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo();
}

void TB303Processor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    engine.prepare (sampleRate);
    sequencer.stop (engine);
    sequencer.prepare (sampleRate);
    delay.prepare (sampleRate);

    const juce::dsp::ProcessSpec spec { sampleRate, static_cast<juce::uint32> (samplesPerBlock), 2 };
    chorus.prepare (spec);
    chorus.setCentreDelay (22.0f);
    chorus.setFeedback (0.0f);
    reverb.prepare (spec);
    limiter.prepare (spec);
    limiter.setThreshold (-1.0f);
    limiter.setRelease (60.0f);   // piu' corto di un sedicesimo a 160 BPM: non pompa

    const auto start = [&] (auto& smoothed, Float::Index i, double seconds)
    {
        smoothed.reset (sampleRate, seconds);
        smoothed.setCurrentAndTargetValue (value (i));
    };
    start (cutoff,     Float::cutoff,     0.030);
    start (resonance,  Float::resonance,  0.020);
    start (envMod,     Float::envMod,     0.020);
    start (accent,     Float::accent,     0.020);
    start (volume,     Float::volume,     0.020);
    start (distortion, Float::distortion, 0.020);
    start (tuning,     Float::tuning,     0.020);
    start (subOsc,     Float::subOsc,     0.020);
    start (tone,       Float::distTone,   0.020);
    start (level,      Float::distLevel,  0.020);

    heldNotes.clear();
    pitchBend = 0.0f;
    updateEffects();
    reset();
}

void TB303Processor::reset()
{
    engine.reset();
    delay.reset();
    chorus.reset();
    reverb.reset();
    limiter.reset();
}

double TB303Processor::getEffectiveTempo() const
{
    return hasHostTempo() ? hostBpm.load (std::memory_order_relaxed)
                          : static_cast<double> (value (Float::tempo));
}

void TB303Processor::updateTransport()
{
    StepSequencer::Clock clock;
    bool hostPlaying = false;
    bool gotTempo    = false;

    // Lo Standalone ha un playhead, ma senza trasporto ne' tempo.
    if (followsHostTransport())
    {
        if (auto* playHead = getPlayHead())
        {
            if (const auto pos = playHead->getPosition())
            {
                hostPlaying = pos->getIsPlaying();

                if (const auto bpm = pos->getBpm(); bpm && *bpm > 0.0)
                {
                    hostBpm.store (*bpm, std::memory_order_relaxed);
                    gotTempo = true;
                }
                if (hostPlaying)
                    if (const auto ppq = pos->getPpqPosition())
                        clock.ppq = *ppq;
                if (pos->getIsLooping())
                    if (const auto loop = pos->getLoopPoints())
                        clock.loop = { loop->ppqStart, loop->ppqEnd };
            }
        }
    }

    hostTempo.store (gotTempo, std::memory_order_relaxed);
    clock.bpm = getEffectiveTempo();

    const bool patternMode = isOn (Toggle::midiMode);
    if (patternMode != wasPatternMode)
    {
        wasPatternMode = patternMode;
        heldNotes.clear();
        engine.noteOff();
        sequencer.stop (engine);
        sequencer.setTranspose (0);
    }

    if (patternMode)
    {
        // Il giro parte dalla nota premuta, quindi non segue la griglia dell'host.
        clock.ppq.reset();
        clock.loop.reset();
    }
    else
    {
        const bool shouldRun = isOn (Toggle::play) && (hostPlaying || ! followsHostTransport());
        if (shouldRun && ! sequencer.isPlaying())
            sequencer.play();
        else if (! shouldRun)
            sequencer.stop (engine);
    }

    sequencer.setSwing (value (Float::swing) / 200.0);
    sequencer.beginBlock (clock);
}

void TB303Processor::updateEffects()
{
    delay.setTime     (value (Float::delayTime));
    delay.setFeedback (value (Float::delayFeedback));
    delay.setMix      (isOn (Toggle::delayOn) ? value (Float::delayMix) : 0.0f);

    chorus.setRate  (0.2f + value (Float::chorusRate) * 4.0f);
    chorus.setDepth (value (Float::chorusDepth) * 0.4f);
    chorus.setMix   (isOn (Toggle::chorusOn) ? value (Float::chorusMix) * 0.5f : 0.0f);

    // juce::Reverb raddoppia il dry: senza dimezzare, l'uscita guadagna 6 dB
    // anche a riverbero spento e finisce tagliata.
    const float mix = isOn (Toggle::reverbOn) ? value (Float::reverbMix) : 0.0f;
    juce::dsp::Reverb::Parameters p;
    p.roomSize   = value (Float::reverbSize);
    p.damping    = value (Float::reverbDamp);
    p.wetLevel   = mix * 0.5f;
    p.dryLevel   = (1.0f - mix) * 0.5f;
    p.width      = 0.85f;
    p.freezeMode = 0.0f;
    reverb.setParameters (p);
}

void TB303Processor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;

    const bool distOn = isOn (Toggle::distOn);
    cutoff    .setTargetValue (value (Float::cutoff));
    resonance .setTargetValue (value (Float::resonance));
    envMod    .setTargetValue (value (Float::envMod));
    accent    .setTargetValue (value (Float::accent));
    volume    .setTargetValue (value (Float::volume));
    distortion.setTargetValue (distOn ? value (Float::distortion) : 0.0f);
    tuning    .setTargetValue (value (Float::tuning));
    subOsc    .setTargetValue (value (Float::subOsc));
    tone      .setTargetValue (distOn ? value (Float::distTone)  : 1.0f);
    level     .setTargetValue (distOn ? value (Float::distLevel) : 0.5f);

    engine.setDecay    (value (Float::decay));
    engine.setSquare   (isOn (Toggle::waveform));

    updateEffects();
    updateTransport();

    auto* left  = buffer.getWritePointer (0);
    auto* right = buffer.getWritePointer (1);
    auto  event = midi.cbegin();

    for (int i = 0; i < buffer.getNumSamples(); ++i)
    {
        for (; event != midi.cend() && (*event).samplePosition <= i; ++event)
            handleMidi ((*event).getMessage(), wasPatternMode);

        sequencer.advanceSample (engine);

        engine.setCutoff      (cutoff.getNextValue());
        engine.setResonance   (resonance.getNextValue());
        engine.setEnvMod      (envMod.getNextValue());
        engine.setAccentLevel (accent.getNextValue());
        engine.setVolume      (volume.getNextValue());
        engine.setDistortion  (distortion.getNextValue());
        engine.setSubVolume   (subOsc.getNextValue());
        engine.setTone        (tone.getNextValue());
        engine.setLevel       (level.getNextValue());
        engine.setPitchOffset (tuning.getNextValue() + pitchBend);

        left[i] = right[i] = delay.processSample (engine.processSample());
    }

    juce::dsp::AudioBlock<float> block (buffer);
    juce::dsp::ProcessContextReplacing<float> context (block);
    chorus.process (context);
    reverb.process (context);
    limiter.process (context);

    // Il limiter ha un attacco finito: i transienti che lo superano si piegano
    // dolcemente invece di essere tagliati.
    for (int ch = 0; ch < buffer.getNumChannels(); ++ch)
    {
        auto* d = buffer.getWritePointer (ch);
        for (int i = 0; i < buffer.getNumSamples(); ++i)
            if (const float a = std::abs (d[i]); a > 0.9f)
                d[i] = std::copysign (0.9f + 0.1f * std::tanh ((a - 0.9f) * 10.0f), d[i]);
    }

    updateMeters (buffer);
}

void TB303Processor::updateMeters (const juce::AudioBuffer<float>& buffer)
{
    const int   n    = buffer.getNumSamples();
    const float peak = buffer.getMagnitude (0, n);
    if (peak > outputPeak.load (std::memory_order_relaxed))
        outputPeak.store (peak, std::memory_order_relaxed);

    int position = scopePosition.load (std::memory_order_relaxed);
    for (; scopePhase < n; scopePhase += 4)
    {
        scope[static_cast<size_t> (position)].store (buffer.getSample (0, scopePhase), std::memory_order_relaxed);
        position = (position + 1) % SCOPE_SIZE;
    }
    scopePhase -= n;
    scopePosition.store (position, std::memory_order_relaxed);
}

std::array<float, TB303Processor::SCOPE_SIZE> TB303Processor::getScope() const
{
    std::array<float, SCOPE_SIZE> result;
    const int start = scopePosition.load (std::memory_order_relaxed);
    for (int i = 0; i < SCOPE_SIZE; ++i)
        result[static_cast<size_t> (i)] = scope[static_cast<size_t> ((start + i) % SCOPE_SIZE)].load (std::memory_order_relaxed);
    return result;
}

void TB303Processor::handleMidi (const juce::MidiMessage& msg, bool patternMode)
{
    if (msg.isPitchWheel())
    {
        pitchBend = static_cast<float> (msg.getPitchWheelValue() - 8192) / 8192.0f * kPitchBendRange;
    }
    else if (msg.isAllNotesOff() || msg.isAllSoundOff())
    {
        heldNotes.clear();
        engine.noteOff();
        if (patternMode)
            sequencer.stop (engine);
    }
    else if (msg.isNoteOn())
    {
        const int  note   = msg.getNoteNumber();
        const bool legato = ! heldNotes.isEmpty();
        heldNotes.press (note);

        if (! patternMode)
        {
            engine.noteOn (note, msg.getVelocity() > kAccentVelocity, legato);
            return;
        }

        // Con una nota gia' giu' si traspone soltanto, senza ripartire da capo.
        sequencer.setTranspose (note - StepSequencer::PATTERN_ROOT);
        if (! legato)
            sequencer.play();
    }
    else if (msg.isNoteOff() && ! heldNotes.isEmpty())
    {
        const int previous = heldNotes.last();
        heldNotes.release (msg.getNoteNumber());

        if (heldNotes.isEmpty())
        {
            if (patternMode) sequencer.stop (engine);
            else             engine.noteOff();
        }
        else if (heldNotes.last() != previous)
        {
            if (patternMode) sequencer.setTranspose (heldNotes.last() - StepSequencer::PATTERN_ROOT);
            else             engine.noteOn (heldNotes.last(), false, true);
        }
    }
}

juce::AudioProcessorEditor* TB303Processor::createEditor()
{
    return new TB303Editor (*this);
}

// ── Preset ───────────────────────────────────────────────────────────────────
void TB303Processor::applyValue (const char* id, float newValue)
{
    if (auto* p = apvts.getParameter (id))
        p->setValueNotifyingHost (p->convertTo0to1 (newValue));
}

void TB303Processor::loadSynthPreset (int index)
{
    if (! juce::isPositiveAndBelow (index, static_cast<int> (SYNTH_PRESETS.size())))
        return;

    const auto& p = SYNTH_PRESETS[static_cast<size_t> (index)];
    applyValue ("cutoff",        p.cutoff);
    applyValue ("resonance",     p.resonance);
    applyValue ("envMod",        p.envMod);
    applyValue ("decay",         p.decay);
    applyValue ("accent",        p.accent);
    applyValue ("volume",        p.volume);
    applyValue ("distortion",    p.distortion);
    applyValue ("subOsc",        p.subOsc);
    applyValue ("delayTime",     p.delayTime);
    applyValue ("delayFeedback", p.delayFeedback);
    applyValue ("delayMix",      p.delayMix);
    applyValue ("reverbSize",    p.reverbSize);
    applyValue ("reverbMix",     p.reverbMix);
    applyValue ("waveform",      p.square ? 1.0f : 0.0f);
    applyValue ("distOn",        p.distortion > 0.0f ? 1.0f : 0.0f);
    applyValue ("delayOn",       p.delayMix   > 0.0f ? 1.0f : 0.0f);
    applyValue ("reverbOn",      p.reverbMix  > 0.0f ? 1.0f : 0.0f);
    synthPresetIndex = index;
}

void TB303Processor::loadPreset (int index)
{
    if (! juce::isPositiveAndBelow (index, static_cast<int> (FACTORY_PRESETS.size())))
        return;

    const auto& p = FACTORY_PRESETS[static_cast<size_t> (index)];
    loadSynthPreset (p.synthPreset);
    applyValue ("tempo", p.tempo);

    StepSequencer::Bank bank;
    for (size_t v = 0; v < bank.size(); ++v)
        for (int s = 0; s < Pattern::MAX_STEPS; ++s)
            bank[v].setStep (s, p.patterns[v][static_cast<size_t> (s)]);

    sequencer.loadBank (bank);
    presetIndex = index;
}

// ── Stato ────────────────────────────────────────────────────────────────────
void TB303Processor::getStateInformation (juce::MemoryBlock& dest)
{
    auto state = apvts.copyState();

    juce::ValueTree patterns ("Patterns");
    for (int i = 0; i < StepSequencer::NUM_PATTERNS; ++i)
    {
        auto tree = sequencer.getPatternToSave (i).toValueTree();
        tree.setProperty ("index", i, nullptr);
        patterns.appendChild (tree, nullptr);
    }
    state.appendChild (patterns, nullptr);

    state.setProperty ("stateVersion",       kStateVersion,                      nullptr);
    state.setProperty ("currentPattern",     sequencer.getCurrentPatternIndex(), nullptr);
    state.setProperty ("currentPreset",      getPresetIndex(),                   nullptr);
    state.setProperty ("currentSynthPreset", getSynthPresetIndex(),              nullptr);
    state.setProperty ("stepResolution",     sequencer.getStepResolution(),      nullptr);
    state.setProperty ("editorWidth",        editorWidth.load(),                 nullptr);

    if (const auto xml = state.createXml())
        copyXmlToBinary (*xml, dest);
}

void TB303Processor::setStateInformation (const void* data, int size)
{
    const auto xml = getXmlFromBinary (data, size);
    if (xml == nullptr || ! xml->hasTagName (apvts.state.getType()))
        return;

    auto state = juce::ValueTree::fromXml (*xml);

    // I pattern vanno tolti dall'albero prima di passarlo all'APVTS, o al
    // salvataggio dopo se ne accumulerebbe una copia. La versione 1 lo faceva:
    // fra piu' copie quella giusta e' l'ultima.
    juce::ValueTree patterns;
    for (int i = state.getNumChildren(); --i >= 0;)
    {
        if (! state.getChild (i).hasType ("Patterns"))
            continue;
        if (! patterns.isValid())
            patterns = state.getChild (i);
        state.removeChild (i, nullptr);
    }

    sequencer.cancelQueuedBank();
    for (const auto& child : patterns)
    {
        const int index = child.getProperty ("index", -1);
        if (juce::isPositiveAndBelow (index, StepSequencer::NUM_PATTERNS))
            sequencer.getPattern (index).fromValueTree (child);
    }

    sequencer.selectPattern     (state.getProperty ("currentPattern", 0));
    sequencer.setStepResolution (state.getProperty ("stepResolution", 4));
    editorWidth = static_cast<int> (state.getProperty ("editorWidth", 0));

    // Gli indici della versione 1 si riferiscono a un'altra lista di preset.
    const bool sameLists = static_cast<int> (state.getProperty ("stateVersion", 1)) >= kStateVersion;
    presetIndex      = sameLists ? static_cast<int> (state.getProperty ("currentPreset",      -1)) : -1;
    synthPresetIndex = sameLists ? static_cast<int> (state.getProperty ("currentSynthPreset", -1)) : -1;

    apvts.replaceState (state);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new TB303Processor();
}
