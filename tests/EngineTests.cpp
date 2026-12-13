#include <juce_dsp/juce_dsp.h>
#include "Synth/TB303Engine.h"

struct EngineTests : juce::UnitTest
{
    EngineTests() : juce::UnitTest ("Motore", "dsp") {}

    static std::vector<float> render (TB303Engine& e, int n)
    {
        std::vector<float> out (static_cast<size_t> (n));
        for (auto& x : out) x = e.processSample();
        return out;
    }

    static float peak (const std::vector<float>& v)
    {
        float p = 0;
        for (float x : v) p = juce::jmax (p, std::abs (x));
        return p;
    }

    // Frequenza dal picco dell'autocorrelazione, con interpolazione parabolica.
    static double pitch (const std::vector<float>& v, double sr)
    {
        const int n = static_cast<int> (v.size()) / 2;
        const auto corr = [&] (int lag) { double s = 0; for (int i = 0; i < n; ++i) s += v[(size_t) i] * v[(size_t) (i + lag)]; return s; };
        const int from = static_cast<int> (sr / 1000), to = juce::jmin (n - 1, static_cast<int> (sr / 50));
        std::vector<double> c;
        for (int lag = from; lag <= to; ++lag) c.push_back (corr (lag));
        const double best = *std::max_element (c.begin(), c.end());
        for (size_t i = 1; i + 1 < c.size(); ++i)
            if (c[i] > 0.95 * best && c[i] >= c[i - 1] && c[i] >= c[i + 1])
                return sr / (from + (double) i + 0.5 * (c[i - 1] - c[i + 1]) / (c[i - 1] - 2 * c[i] + c[i + 1]));
        return 0;
    }

    static TB303Engine make (double sr)
    {
        TB303Engine e;
        e.prepare (sr);
        e.setCutoff (2000); e.setResonance (.2f); e.setEnvMod (.2f); e.setDecay (2.0f);
        e.setAccentLevel (.7f); e.setVolume (.8f); e.setSubVolume (0);
        return e;
    }

    void runTest() override
    {
        const double sr = 48000;

        beginTest ("La nota suona, il note-off la chiude");
        {
            auto e = make (sr);
            e.noteOn (48, false, false);
            expectGreaterThan (peak (render (e, 4800)), 0.1f);
            e.noteOff();
            render (e, 4800);
            expectLessThan (peak (render (e, 4800)), 0.002f);
        }

        beginTest ("Intonazione, accordatura e slide");
        {
            auto e = make (sr);
            e.noteOn (57, false, false);
            render (e, 2400);
            expectWithinAbsoluteError (pitch (render (e, 8192), sr), 220.0, 1.0);

            e.setPitchOffset (12.0f);
            render (e, 2400);
            expectWithinAbsoluteError (pitch (render (e, 8192), sr), 440.0, 2.0);

            e.setPitchOffset (0.0f);
            e.noteOn (45, false, true);
            const double gliding = pitch (render (e, 1800), sr);
            expect (gliding > 112.0 && gliding < 219.0, "lo slide deve passare per le altezze intermedie");
            render (e, 14400);
            expectWithinAbsoluteError (pitch (render (e, 8192), sr), 110.0, 1.0);
        }

        beginTest ("Tone e Level agiscono");
        {
            auto loud = make (sr), quiet = make (sr);
            quiet.setLevel (0.0f);
            loud.noteOn (48, false, false); quiet.noteOn (48, false, false);
            const float ratio = peak (render (quiet, 9600)) / peak (render (loud, 9600));
            expectWithinAbsoluteError (juce::Decibels::gainToDecibels (ratio), -12.0f, 0.2f);

            const auto brightness = [&] (float tone)
            {
                auto e = make (sr);
                e.setCutoff (8000); e.setTone (tone);
                e.noteOn (48, false, false);
                const auto v = render (e, 9600);
                double d = 0, s = 0;
                for (size_t i = 1; i < v.size(); ++i) { d += std::pow (v[i] - v[i - 1], 2); s += v[i] * v[i]; }
                return d / s;
            };
            expectLessThan (brightness (0.0f), brightness (1.0f) * 0.5);
        }

        beginTest ("Stabile agli estremi, a ogni frequenza di campionamento");
        for (double rate : { 22050.0, 44100.0, 48000.0, 96000.0, 192000.0 })
        {
            auto e = make (rate);
            e.setResonance (1); e.setEnvMod (1); e.setDistortion (1); e.setSubVolume (1); e.setAccentLevel (1); e.setVolume (1);
            bool ok = true;
            juce::Random r (1);
            for (int n = 0; n < 60; ++n)
            {
                e.setCutoff (r.nextBool() ? 120.0f : 8000.0f);
                e.setSquare (r.nextBool());
                e.noteOn (r.nextInt (128), r.nextBool(), r.nextBool());
                for (float x : render (e, (int) (rate * 0.05)))
                    ok = ok && std::isfinite (x) && std::abs (x) < 8.0f;
            }
            expect (ok, "uscita non valida a " + juce::String (rate));
        }
    }
};
static EngineTests engineTests;
