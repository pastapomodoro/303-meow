#pragma once
#include "../DSP/Saturation.h"
#include <vector>
#include <cmath>
#include <algorithm>

// Delay mono a lettura interpolata: muovere Time fa scivolare l'intonazione
// invece di scattare. Nel feedback un passa-basso scurisce ogni ripetizione.
class Delay
{
public:
    void prepare(double sampleRate, int maxDelayMs = 1500)
    {
        sr = sampleRate;
        size_t bufSize = static_cast<size_t>(sr * maxDelayMs / 1000.0) + 4;
        buffer.assign(bufSize, 0.0f);
        writePos = 0;

        timeCoeff     = 1.0 - std::exp(-1.0 / (0.040 * sr));
        levelCoeff    = 1.0 - std::exp(-1.0 / (0.010 * sr));
        snapToTargets();

        damper.prepare(sr, 4500.0);
        fbSat.reset();
    }

    void reset()
    {
        std::fill(buffer.begin(), buffer.end(), 0.0f);
        writePos     = 0;
        snapToTargets();
        damper.reset();
        fbSat.reset();
    }

    void setTime(float seconds)    { timeSeconds = std::max(0.001f, seconds); }
    void setFeedback(float fb)     { feedback = std::min(0.95f, std::max(0.0f, fb)); }
    void setMix(float m)           { mix = std::max(0.0f, std::min(1.0f, m)); }

    float processSample(float input)
    {
        if (buffer.size() < 4) return input;

        smoothedTime += timeCoeff  * (timeSeconds - smoothedTime);
        smoothedFb   += levelCoeff * (feedback - smoothedFb);
        smoothedMix  += levelCoeff * (mix - smoothedMix);

        const double maxDelay = static_cast<double>(buffer.size() - 3);
        double delaySamples   = smoothedTime * sr;
        delaySamples = std::min(std::max(delaySamples, 1.0), maxDelay);

        const double readPosF = static_cast<double>(writePos)
                              + static_cast<double>(buffer.size())
                              - delaySamples;
        const size_t i0   = static_cast<size_t>(readPosF) % buffer.size();
        const size_t i1   = (i0 + 1) % buffer.size();
        const float  frac = static_cast<float>(readPosF - std::floor(readPosF));

        const float delayed = buffer[i0] + frac * (buffer[i1] - buffer[i0]);

        // La saturazione impedisce al loop di divergere a feedback alto.
        const double damped = damper.process(delayed);
        const float fbSig  = static_cast<float>(fbSat.process(
                                 damped * smoothedFb));

        buffer[writePos] = input + fbSig;
        writePos = (writePos + 1) % buffer.size();

        const float wet = static_cast<float>(smoothedMix);
        return input * (1.0f - wet) + delayed * wet;
    }

private:
    void snapToTargets()
    {
        smoothedTime = timeSeconds;
        smoothedFb   = feedback;
        smoothedMix  = mix;
    }

    std::vector<float> buffer;
    size_t   writePos     = 0;
    double   sr           = 44100.0;
    float    timeSeconds  = 0.375f;
    float    feedback     = 0.4f;
    float    mix          = 0.0f;

    double   smoothedTime = 0.375;
    double   smoothedFb   = 0.4;
    double   smoothedMix  = 0.0;
    double   timeCoeff    = 1.0;
    double   levelCoeff   = 1.0;

    OnePoleLP damper;
    AdaaTanh  fbSat;
};
