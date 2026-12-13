#include <juce_dsp/juce_dsp.h>
#include "Sequencer/StepSequencer.h"
#include "Synth/TB303Engine.h"

struct SequencerTests : juce::UnitTest
{
    SequencerTests() : juce::UnitTest ("Sequencer", "dsp") {}

    static constexpr double sr = 48000;

    struct Rig
    {
        StepSequencer seq;
        TB303Engine   engine;
        std::vector<std::pair<juce::int64, int>> changes;   // campione, step
        juce::int64 now = 0;
        int last = -1;

        Rig() { engine.prepare (sr); seq.prepare (sr); }

        void run (const StepSequencer::Clock& clock, int n)
        {
            seq.beginBlock (clock);
            for (int i = 0; i < n; ++i, ++now)
            {
                seq.advanceSample (engine);
                if (seq.getCurrentStep() != last)
                {
                    last = seq.getCurrentStep();
                    changes.push_back ({ now, last });
                }
            }
        }

        void runInternal (double bpm, int total, int block = 512)
        {
            for (int done = 0; done < total; done += block) run ({ bpm, {}, {} }, juce::jmin (block, total - done));
        }
    };

    void runTest() override
    {
        beginTest ("Clock interno: sedicesimi esatti, nessuna deriva");
        {
            Rig r;
            r.seq.play();
            r.runInternal (120, 6000 * 64);
            expectEquals ((int) r.changes.size(), 64);
            for (size_t i = 0; i < r.changes.size(); ++i)
            {
                expectEquals ((int) r.changes[i].first, (int) i * 6000);
                expectEquals (r.changes[i].second, (int) i % 16);
            }
        }

        beginTest ("Shuffle: allunga i pari, la coppia resta uguale");
        {
            Rig r;
            r.seq.setSwing (0.25);
            r.seq.play();
            r.runInternal (120, 6000 * 8);
            expectEquals ((int) r.changes[1].first, 7500);
            expectEquals ((int) r.changes[2].first, 12000);
            expectEquals ((int) r.changes[3].first, 19500);
        }

        beginTest ("Host: resta sulla griglia con qualsiasi blocco e tempo");
        for (double bpm : { 97.3, 128.0, 174.0 })
            for (int block : { 32, 441, 2048 })
            {
                Rig r;
                r.seq.play();
                const double ppqPerSample = bpm / 60 / sr;
                for (int b = 0; b * block < 48000 * 20; ++b)
                    r.run ({ bpm, 2.0 + b * block * ppqPerSample, {} }, block);

                expectEquals (r.changes.front().second, 8);
                bool onGrid = true;
                for (size_t i = 0; i < r.changes.size(); ++i)
                    onGrid = onGrid && std::abs ((double) r.changes[i].first - (double) i * 0.25 / ppqPerSample) <= 1.0
                                    && r.changes[i].second == (int) (i + 8) % 16;
                expect (onGrid, "fuori griglia a " + juce::String (bpm) + " BPM, blocco " + juce::String (block));
            }

        beginTest ("Host: avvio a meta' step, lo step dopo cade comunque a tempo");
        {
            Rig r;
            r.seq.play();
            r.run ({ 120, 0.25 * 0.75, {} }, 4000);
            expectEquals ((int) r.changes.back().first, 1500);
            expectEquals (r.changes.back().second, 1);
        }

        beginTest ("Host: loop dentro al blocco");
        {
            // Loop di una battuta a 120 BPM = 96000 campioni, blocco di 1000.
            Rig r;
            r.seq.play();
            double ppq = 0;
            for (int b = 0; b < 300; ++b)
            {
                r.run ({ 120, ppq, std::pair { 0.0, 4.0 } }, 1000);
                ppq = std::fmod (ppq + 1000 * 2 / sr, 4.0);
            }
            expectEquals ((int) r.changes.size(), 50);
            for (size_t i = 0; i < r.changes.size(); ++i)
                expectWithinAbsoluteError ((double) r.changes[i].first, (double) i * 6000, 1.0);
        }

        beginTest ("Cambio pattern a fine giro, coda annullabile, catena");
        {
            Rig r;
            r.seq.selectPattern (3);
            expectEquals (r.seq.getCurrentPatternIndex(), 3);
            r.seq.selectPattern (0);

            r.seq.play();
            r.runInternal (120, 6000 * 4);
            r.seq.selectPattern (8);
            expectEquals (r.seq.getPendingPattern(), 8);
            r.runInternal (120, 6000 * 11);
            expectEquals (r.seq.getCurrentPatternIndex(), 0);
            r.runInternal (120, 6000 * 2);
            expectEquals (r.seq.getCurrentPatternIndex(), 8);

            r.seq.selectPattern (2);
            r.seq.selectPattern (8);
            expectEquals (r.seq.getPendingPattern(), -1);

            r.seq.setChain ({ 1, 4, 8 });
            expect (r.seq.getChain() == std::vector<int> { 1, 4, 8 });
            std::vector<int> played;
            for (int bar = 0; bar < 4; ++bar)
            {
                r.runInternal (120, 6000 * 16);
                played.push_back (r.seq.getCurrentPatternIndex());
            }
            expect (played == std::vector<int> { 1, 4, 8, 1 });
            r.seq.selectPattern (0);
            expect (r.seq.getChain().empty());
        }
    }
};
static SequencerTests sequencerTests;
