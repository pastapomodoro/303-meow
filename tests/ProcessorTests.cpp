#include "PluginProcessor.h"
#include "Presets.h"
#include <thread>

struct FakeHost : juce::AudioPlayHead
{
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo info;
        info.setIsPlaying (playing);
        info.setBpm (bpm);
        info.setPpqPosition (ppq);
        return info;
    }
    bool playing = false;
    double bpm = 120, ppq = 0;
};

struct ProcessorTests : juce::UnitTest
{
    ProcessorTests() : juce::UnitTest ("Plugin", "dsp") {}

    using P = juce::AudioProcessor;

    static std::unique_ptr<TB303Processor> make (P::WrapperType type)
    {
        P::setTypeOfNextNewPlugin (type);
        auto p = std::make_unique<TB303Processor>();
        P::setTypeOfNextNewPlugin (P::wrapperType_Undefined);
        p->setRateAndBufferSizeDetails (48000, 512);
        p->prepareToPlay (48000, 512);
        return p;
    }

    static void set (TB303Processor& p, const char* id, float v)
    {
        auto* param = p.getAPVTS().getParameter (id);
        param->setValueNotifyingHost (param->convertTo0to1 (v));
    }

    static float get (TB303Processor& p, const char* id) { return p.getAPVTS().getRawParameterValue (id)->load(); }

    struct Level { float peak = 0, rms = 0; bool finite = true; int clipped = 0; };

    static Level render (TB303Processor& p, double seconds, juce::MidiBuffer first = {}, FakeHost* host = nullptr)
    {
        Level r;
        double sum = 0;
        const int blocks = juce::jmax (1, (int) (seconds * 48000 / 512));
        juce::AudioBuffer<float> buffer (2, 512);
        for (int b = 0; b < blocks; ++b)
        {
            buffer.clear();
            p.processBlock (buffer, first);
            first.clear();
            if (host != nullptr && host->playing) host->ppq += 512 * host->bpm / 60 / 48000;
            for (int i = 0; i < 512; ++i)
            {
                const float x = buffer.getSample (0, i);
                r.finite = r.finite && std::isfinite (x);
                r.peak = juce::jmax (r.peak, std::abs (x));
                r.clipped += std::abs (x) >= 0.9999f ? 1 : 0;
                sum += x * x;
            }
        }
        r.rms = (float) std::sqrt (sum / (blocks * 512));
        return r;
    }

    static juce::MidiBuffer midi (std::initializer_list<juce::MidiMessage> messages)
    {
        juce::MidiBuffer b;
        for (const auto& m : messages) b.addEvent (m, 0);
        return b;
    }

    static void dry (TB303Processor& p) { for (auto* id : { "delayOn", "reverbOn", "chorusOn" }) set (p, id, 0); }

    static juce::String patternText (TB303Processor& p)
    {
        juce::String s;
        for (int i = 0; i < StepSequencer::NUM_PATTERNS; ++i) s << p.getSequencer().getPattern (i).toValueTree().toXmlString();
        return s;
    }

    void runTest() override
    {
        using N = juce::MidiMessage;

        beginTest ("Standalone: Play fa partire il sequencer");
        {
            auto p = make (P::wrapperType_Standalone);
            // Lo Standalone di JUCE ha un playhead senza trasporto.
            FakeHost host;
            p->setPlayHead (&host);
            expectLessThan (render (*p, 0.2).peak, 1.0e-4f);
            set (*p, "play", 1);
            expectGreaterThan (render (*p, 1.0).peak, 0.05f);
            expect (p->getSequencer().isPlaying());
            set (*p, "play", 0);
            dry (*p);
            render (*p, 0.3);
            expectLessThan (render (*p, 0.2).peak, 0.002f);
        }

        beginTest ("DAW: segue trasporto e tempo dell'host");
        {
            auto p = make (P::wrapperType_VST3);
            FakeHost host;
            host.bpm = 140;
            p->setPlayHead (&host);
            set (*p, "play", 1);
            render (*p, 0.2, {}, &host);
            expect (! p->getSequencer().isPlaying());
            host.playing = true;
            host.ppq = 1.0;
            render (*p, 0.02, {}, &host);
            expect (p->getSequencer().isPlaying());
            expectEquals (p->getSequencer().getCurrentStep(), 4);
            expectWithinAbsoluteError (p->getEffectiveTempo(), 140.0, 0.001);
            host.playing = false;
            render (*p, 0.05, {}, &host);
            expect (! p->getSequencer().isPlaying());
        }

        beginTest ("MIDI: note, legato, note-off, all notes off");
        {
            auto p = make (P::wrapperType_VST3);
            dry (*p);
            set (*p, "decay", 2);
            expectGreaterThan (render (*p, 0.3, midi ({ N::noteOn (1, 48, (juce::uint8) 90) })).peak, 0.05f);
            expectGreaterThan (render (*p, 0.1, midi ({ N::noteOn (1, 55, (juce::uint8) 90) })).peak, 0.05f);
            expectGreaterThan (render (*p, 0.1, midi ({ N::noteOff (1, 55) })).peak, 0.05f);
            render (*p, 0.3, midi ({ N::noteOff (1, 48) }));
            expectLessThan (render (*p, 0.2).peak, 0.002f);
            render (*p, 0.1, midi ({ N::noteOn (1, 48, (juce::uint8) 90) }));
            render (*p, 0.3, midi ({ N::allNotesOff (1) }));
            expectLessThan (render (*p, 0.2).peak, 0.002f);
        }

        beginTest ("MIDI mode: la nota avvia il pattern e il rilascio lo ferma");
        {
            auto p = make (P::wrapperType_VST3);
            FakeHost host;
            host.playing = true;
            host.ppq = 7.3;
            p->setPlayHead (&host);
            set (*p, "midiMode", 1);
            render (*p, 0.1, {}, &host);
            expect (! p->getSequencer().isPlaying());
            render (*p, 0.1, midi ({ N::noteOn (1, 50, (juce::uint8) 90) }), &host);
            expect (p->getSequencer().isPlaying());
            expectEquals (p->getSequencer().getCurrentStep(), 0);   // dalla nota, non dalla griglia
            render (*p, 0.05, midi ({ N::noteOff (1, 50) }), &host);
            expect (! p->getSequencer().isPlaying());
        }

        beginTest ("Stato: salva, riapri, modifica, salva di nuovo");
        {
            auto a = make (P::wrapperType_VST3);
            a->loadPreset (4);
            juce::MemoryBlock first, second;
            a->getStateInformation (first);

            auto b = make (P::wrapperType_VST3);
            b->setStateInformation (first.getData(), (int) first.getSize());
            expectEquals (patternText (*b), patternText (*a));
            expectEquals (b->getPresetIndex(), 4);

            b->getSequencer().getPattern (8).setStep (5, { 61, true, true, false, -1 });
            b->getSequencer().selectPattern (8);
            b->getSequencer().setStepResolution (2);
            set (*b, "cutoff", 1234);
            set (*b, "midiMode", 1);
            b->editorWidth = 1400;
            b->getStateInformation (second);
            expectWithinAbsoluteError ((double) second.getSize(), (double) first.getSize(), 200.0);

            auto c = make (P::wrapperType_VST3);
            c->setStateInformation (second.getData(), (int) second.getSize());
            expectEquals (patternText (*c), patternText (*b));
            expectEquals (c->getSequencer().getCurrentPatternIndex(), 8);
            expectEquals (c->getSequencer().getStepResolution(), 2);
            expectWithinAbsoluteError (get (*c, "cutoff"), 1234.0f, 0.5f);
            expectEquals (get (*c, "midiMode"), 1.0f);
            expectEquals (c->editorWidth.load(), 1400);
        }

        beginTest ("Stato versione 1: pattern duplicati e parametri mancanti");
        {
            auto source = make (P::wrapperType_VST3);
            auto state = source->getAPVTS().copyState();
            for (int i = state.getNumChildren(); --i >= 0;)
                if (state.getChild (i)["id"] == "delayOn") state.removeChild (i, nullptr);
            for (int note : { 40, 52 })
            {
                juce::ValueTree patterns ("Patterns");
                Pattern pattern;
                pattern.setStep (0, { note, true, false, false, 0 });
                auto t = pattern.toValueTree();
                t.setProperty ("index", 0, nullptr);
                patterns.appendChild (t, nullptr);
                state.appendChild (patterns, nullptr);
            }
            state.setProperty ("currentPreset", 5, nullptr);
            juce::MemoryBlock data;
            P::copyXmlToBinary (*state.createXml(), data);

            auto p = make (P::wrapperType_VST3);
            p->setStateInformation (data.getData(), (int) data.getSize());
            expectEquals (p->getSequencer().getPattern (0).getStep (0).note, 52);
            expectEquals (p->getPresetIndex(), -1);
            expectEquals (get (*p, "delayOn"), 1.0f);

            const auto before = patternText (*p);
            p->setStateInformation ("spazzatura", 10);
            expectEquals (patternText (*p), before);
        }

        beginTest ("Preset in riproduzione: la linea entra a fine giro, il salvataggio la contiene");
        {
            auto p = make (P::wrapperType_Standalone);
            auto other = make (P::wrapperType_Standalone);
            other->loadPreset (5);
            set (*p, "play", 1);
            render (*p, 0.5);
            const auto before = patternText (*p);
            p->loadPreset (5);
            expectEquals (patternText (*p), before);

            juce::MemoryBlock data;
            p->getStateInformation (data);
            auto reopened = make (P::wrapperType_Standalone);
            reopened->setStateInformation (data.getData(), (int) data.getSize());
            expectEquals (patternText (*reopened), patternText (*other));

            render (*p, 2.5);
            expectEquals (patternText (*p), patternText (*other));
            expectEquals (p->getSequencer().getPendingPattern(), -1);
        }

        beginTest ("Preset: tutti suonano, nessuno satura");
        for (int i = 0; i < (int) FACTORY_PRESETS.size() + (int) SYNTH_PRESETS.size(); ++i)
        {
            const bool full = i < (int) FACTORY_PRESETS.size();
            const int  k    = full ? i : i - (int) FACTORY_PRESETS.size();
            auto p = make (P::wrapperType_Standalone);
            if (full) p->loadPreset (k); else p->loadSynthPreset (k);
            set (*p, "play", 1);
            const auto r = render (*p, 4.0);
            const juce::String name = full ? FACTORY_PRESETS[(size_t) k].name : SYNTH_PRESETS[(size_t) k].name;
            logMessage ("  " + name.paddedRight (' ', 18) + (full ? " linea " : " voce  ")
                        + juce::String (juce::Decibels::gainToDecibels (r.peak), 1) + " dBFS picco, "
                        + juce::String (juce::Decibels::gainToDecibels (r.rms), 1) + " RMS");
            expect (r.finite, name);
            expectEquals (r.clipped, 0, name);
            expectGreaterThan (r.rms, 0.02f, name);
        }

        beginTest ("Effetti: ogni interruttore cambia il suono");
        {
            const auto output = []  (const char* toggle, std::initializer_list<std::pair<const char*, float>> values, float on)
            {
                auto p = make (P::wrapperType_Standalone);
                dry (*p);
                for (auto& v : values) set (*p, v.first, v.second);
                set (*p, toggle, on);
                set (*p, "play", 1);
                render (*p, 1.5);
                juce::AudioBuffer<float> b (2, 512);
                juce::MidiBuffer m;
                p->processBlock (b, m);
                std::vector<float> v (b.getReadPointer (0), b.getReadPointer (0) + 512);
                return v;
            };
            const auto differs = [&] (const char* t, std::initializer_list<std::pair<const char*, float>> values)
            { expect (output (t, values, 0) != output (t, values, 1), t); };
            differs ("delayOn",  { { "delayMix", .5f } });
            differs ("reverbOn", { { "reverbMix", .5f } });
            differs ("chorusOn", { { "chorusMix", .5f } });
            differs ("distOn",   { { "distortion", .8f } });
        }

        beginTest ("Uso concorrente: UI che modifica mentre l'audio gira");
        {
            auto p = make (P::wrapperType_Standalone);
            set (*p, "play", 1);
            std::atomic<bool> done { false };
            bool finite = true;
            std::thread audio ([&] { for (int i = 0; i < 20; ++i) finite = render (*p, 0.5).finite && finite; done = true; });
            juce::Random r (3);
            juce::MemoryBlock state;
            while (! done)
            {
                p->getSequencer().getPattern (r.nextInt (9)).setStep (r.nextInt (16), { r.nextInt (128), r.nextBool(), r.nextBool(), r.nextBool(), r.nextInt (3) - 1 });
                p->getSequencer().selectPattern (r.nextInt (9));
                if (r.nextInt (50) == 0) p->loadPreset (r.nextInt (6));
                if (r.nextInt (50) == 0) { p->getStateInformation (state); p->setStateInformation (state.getData(), (int) state.getSize()); }
            }
            audio.join();
            expect (finite);
        }
    }
};
static ProcessorTests processorTests;
