#include "VCF.h"
#include <algorithm>
#include <cmath>

namespace
{
    constexpr double kPi = 3.14159265358979323846;
    constexpr double kOversampling = 4.0;
    constexpr double kCutoffTrim   = 1.9;          // porta il punto a -3 dB sul valore del knob
    constexpr double kTrackingRef  = 130.81278265; // Do3
}

void VCF::prepare (double newSampleRate)
{
    sampleRate = newSampleRate;
    reset();
}

void VCF::reset()
{
    std::fill (std::begin (stage),     std::end (stage),     0.0);
    std::fill (std::begin (stageTanh), std::end (stageTanh), 0.0);
    previousInput = dcX = dcY = 0.0;
}

double VCF::ladderStep (double input, double g, double feedback)
{
    double source = std::tanh ((input - feedback * stage[3]) * 0.5);

    for (int i = 0; i < 4; ++i)
    {
        stage[i]    += 2.0 * g * (source - stageTanh[i]);
        stageTanh[i] = std::tanh (stage[i] * 0.5);
        source       = stageTanh[i];
    }
    return stageTanh[2];
}

double VCF::process (double input, double envelope, double accentEnvelope, double noteHz)
{
    const double octaves = std::log2 (std::clamp (cutoff, 20.0, 18000.0))
                         + (0.35 + 4.2 * envMod) * envMod * std::pow (std::clamp (envelope, 0.0, 1.0), 0.72)
                         + accent * 1.1 * accentEnvelope
                         + 0.32 * std::log2 (noteHz / kTrackingRef);

    const double hz  = std::clamp (std::exp2 (octaves), 20.0, sampleRate * 0.45);
    const double res = std::clamp (resonance + accentEnvelope * accent * 0.10, 0.0, 0.985);

    const double rate = sampleRate * kOversampling;
    const double t    = std::tan (kPi * std::clamp (hz * kCutoffTrim, 20.0, rate * 0.45) / rate);
    const double g    = t / (1.0 + t);

    // La risonanza toglie livello alla fondamentale: si compensa in ingresso.
    const double x = input * (1.0 + res * 0.5);
    double out = 0.0;
    for (int k = 1; k <= 4; ++k)
        out = ladderStep (previousInput + (x - previousInput) * k * 0.25, g, 4.0 * res);
    previousInput = x;

    const double xn = out * (1.65 + 0.35 * res);
    dcY = xn - dcX + 0.9995 * dcY;
    dcX = xn;
    return dcY;
}
