#include "TB303Engine.h"
#include <algorithm>
#include <cmath>

TB303Engine::TB303Engine() { prepare (44100.0); }

void TB303Engine::prepare (double sampleRate)
{
    vco.prepare (sampleRate);
    vcf.prepare (sampleRate);
    filterEnv.prepare (sampleRate);
    ampEnv.prepare (sampleRate);
    accentEnv.prepare (sampleRate);
    bassShelf.prepare (sampleRate, 180.0);
    toneFilter.prepare (sampleRate, 13000.0);
    tone = -1.0;
    setTone (1.0f);
    reset();
}

void TB303Engine::reset()
{
    vco.reset();
    vcf.reset();
    filterEnv.reset();
    ampEnv.reset();
    accentEnv.reset();
    vcaSaturation.reset();
    distSaturation.reset();
    bassShelf.reset();
    toneFilter.reset();
    dcX = dcY = 0.0;
}

void TB303Engine::setTone (float amount)
{
    if (std::abs (amount - tone) < 1.0e-7)
        return;

    tone = amount;
    toneFilter.setCutoff (800.0 * std::pow (13000.0 / 800.0, tone));
}

void TB303Engine::setLevel (float amount)
{
    if (std::abs (amount - level) < 1.0e-7)
        return;

    level     = amount;
    levelGain = std::pow (10.0, (level - 0.5) * 24.0 / 20.0);
}

void TB303Engine::noteOn (int midiNote, bool accented, bool slide)
{
    // Se la nota precedente si e' gia' spenta non c'e' nulla da legare.
    const bool legato = slide && ampEnv.getValue() > 0.01;
    vco.setNote (midiNote, legato);

    if (legato)
        return;

    filterEnv.trigger();
    ampEnv.trigger();
    if (accented)
        accentEnv.trigger();
}

void TB303Engine::noteOff()
{
    // Il filtro continua la sua corsa: chiuderlo di scatto si sentirebbe.
    ampEnv.release();
    accentEnv.release();
}

float TB303Engine::processSample()
{
    const double env = filterEnv.process();
    const double amp = ampEnv.process();
    const double acc = accentEnv.process();

    const double filtered = vcf.process (vco.process() * (1.08 + distortion * 1.65), env, acc, vco.getNoteHz());

    // Il ladder svuota il basso salendo di risonanza: uno shelf lo restituisce.
    const double voice = filtered + 0.5 * bassShelf.process (filtered);

    const double v = vcaSaturation.process (voice * std::min (amp + acc * accent, 2.0) * volume);

    const double shaped = distSaturation.process (v * (1.0 + distortion * 6.0)) / (1.0 + distortion * 0.65);
    const double mixed  = v + (shaped - v) * (distortion * 0.82);

    dcY = mixed - dcX + 0.9995 * dcY;
    dcX = mixed;

    return static_cast<float> (toneFilter.process (dcY) * levelGain);
}
