#include "Envelope.h"
#include <algorithm>
#include <cmath>

static double coefficient (double seconds, double sampleRate)
{
    return std::exp (-1.0 / (seconds * sampleRate));
}

void Envelope::prepare (double newSampleRate)
{
    sampleRate   = newSampleRate;
    attackCoeff  = coefficient (attackTime, sampleRate);
    decayCoeff   = coefficient (decayTime,  sampleRate);
    releaseCoeff = coefficient (0.008,      sampleRate);
    reset();
}

void Envelope::setDecay (double seconds)
{
    decayTime  = std::max (0.005, seconds);
    decayCoeff = coefficient (decayTime, sampleRate);
}

void Envelope::trigger() { state = State::attack; }

void Envelope::release()
{
    if (state != State::idle)
        state = State::release;
}

void Envelope::reset()
{
    state = State::idle;
    value = 0.0;
}

double Envelope::process()
{
    switch (state)
    {
        case State::idle:
            break;

        case State::attack:
            value = 1.0 - (1.0 - value) * attackCoeff;
            if (value >= 0.999)
            {
                value = 1.0;
                state = State::decay;
            }
            break;

        case State::decay:
        case State::release:
            value *= state == State::decay ? decayCoeff : releaseCoeff;
            if (value < 1.0e-6)
                reset();
            break;
    }
    return value;
}
