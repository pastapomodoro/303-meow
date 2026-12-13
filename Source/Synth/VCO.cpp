#include "VCO.h"
#include <algorithm>
#include <cmath>

namespace
{
    double polyBlep (double t, double dt)
    {
        if (t < dt)       { t /= dt;             return t + t - t * t - 1.0; }
        if (t > 1.0 - dt) { t = (t - 1.0) / dt;  return t * t + t + t + 1.0; }
        return 0.0;
    }

    double squareWave (double phase, double dt)
    {
        const double half = phase + 0.5 >= 1.0 ? phase - 0.5 : phase + 0.5;
        return (phase < 0.5 ? 1.0 : -1.0) + polyBlep (phase, dt) - polyBlep (half, dt);
    }

    void advance (double& phase, double dt)
    {
        phase += dt;
        if (phase >= 1.0) phase -= 1.0;
    }
}

void VCO::prepare (double newSampleRate)
{
    sampleRate = newSampleRate;
    slideCoeff = 1.0 - std::exp (-1.0 / (0.025 * sampleRate));
    reset();
}

void VCO::reset()
{
    phase = subPhase = 0.0;
    currentHz = targetHz;
    sliding = false;
}

void VCO::setNote (int midiNote, bool slide)
{
    targetHz = 440.0 * std::pow (2.0, (midiNote - 69) / 12.0);
    sliding  = slide;
    if (! slide)
        currentHz = targetHz;
}

void VCO::setPitchOffset (double semitones)
{
    if (std::abs (semitones - pitchOffset) < 1.0e-9)
        return;

    pitchOffset = semitones;
    pitchRatio  = std::pow (2.0, semitones / 12.0);
}

double VCO::process()
{
    if (sliding)
    {
        if (std::abs (targetHz - currentHz) < 0.01)
        {
            currentHz = targetHz;
            sliding   = false;
        }
        else
        {
            currentHz += (targetHz - currentHz) * slideCoeff;
        }
    }

    const double dt = std::min (0.45, currentHz * pitchRatio / sampleRate);
    double out = square ? squareWave (phase, dt)
                        : 2.0 * phase - 1.0 - polyBlep (phase, dt);

    // Il sub gira anche a volume zero, cosi' riaprendolo non fa scalini.
    const double sub = squareWave (subPhase, dt * 0.5);
    if (subVolume > 1.0e-4)
        out = (out + subVolume * 0.8 * sub) / (1.0 + subVolume * 0.7);

    advance (phase, dt);
    advance (subPhase, dt * 0.5);
    return out;
}
