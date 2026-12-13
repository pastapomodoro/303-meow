#include "StepSequencer.h"
#include "../Synth/TB303Engine.h"
#include <cmath>

void StepSequencer::prepare (double newSampleRate)
{
    sampleRate = newSampleRate;
    lastIndex.reset();
}

void StepSequencer::play()
{
    position      = 0.0;
    lastIndex.reset();
    previousSlide = false;
    followingHost = false;
    chainPosition = -1;
    currentStep.store (0, std::memory_order_relaxed);
    playing.store (true, std::memory_order_relaxed);
}

void StepSequencer::stop (TB303Engine& engine)
{
    if (! isPlaying())
        return;

    playing.store (false, std::memory_order_relaxed);
    engine.noteOff();
    previousSlide = false;

    // Un cambio ancora in coda vale per il prossimo avvio.
    applyQueuedBank();
    const int queued = pendingPattern.exchange (-1, std::memory_order_relaxed);
    if (queued >= 0)
        currentPattern.store (queued, std::memory_order_relaxed);

    currentStep.store (0, std::memory_order_relaxed);
}

void StepSequencer::selectPattern (int index)
{
    if (! juce::isPositiveAndBelow (index, NUM_PATTERNS))
        return;

    chain.store (0, std::memory_order_relaxed);

    if (isPlaying())
    {
        // Ripremere il pattern che suona annulla la coda.
        const bool cancels = index == getCurrentPatternIndex() && ! bankQueued.load (std::memory_order_relaxed);
        pendingPattern.store (cancels ? -1 : index, std::memory_order_relaxed);
        return;
    }

    pendingPattern.store (-1, std::memory_order_relaxed);
    currentPattern.store (index, std::memory_order_relaxed);
}

static void copyBank (const StepSequencer::Bank& from, StepSequencer::Bank& to)
{
    for (size_t p = 0; p < from.size(); ++p)
    {
        to[p].setLength (from[p].getLength());
        for (int s = 0; s < Pattern::MAX_STEPS; ++s)
            to[p].setStep (s, from[p].getStep (s));
    }
}

void StepSequencer::loadBank (const Bank& bank)
{
    chain.store (0, std::memory_order_relaxed);
    bankQueued.store (false, std::memory_order_release);

    if (isPlaying())
    {
        copyBank (bank, queuedBank);
        pendingPattern.store (0, std::memory_order_relaxed);
        bankQueued.store (true, std::memory_order_release);
        return;
    }

    copyBank (bank, patterns);
    pendingPattern.store (-1, std::memory_order_relaxed);
    currentPattern.store (0, std::memory_order_relaxed);
}

bool StepSequencer::applyQueuedBank()
{
    if (! bankQueued.exchange (false, std::memory_order_acquire))
        return false;

    copyBank (queuedBank, patterns);
    return true;
}

const Pattern& StepSequencer::getPatternToSave (int index) const
{
    const auto& bank = bankQueued.load (std::memory_order_acquire) ? queuedBank : patterns;
    return bank[static_cast<size_t> (juce::jlimit (0, NUM_PATTERNS - 1, index))];
}

void StepSequencer::setChain (const std::vector<int>& indexes)
{
    uint64_t packed = 0;
    uint64_t count  = 0;

    for (int i : indexes)
        if (juce::isPositiveAndBelow (i, NUM_PATTERNS) && count < 15)
            packed |= static_cast<uint64_t> (i) << (4 * ++count);

    pendingPattern.store (-1, std::memory_order_relaxed);
    chain.store (count >= 2 ? (packed | count) : 0, std::memory_order_relaxed);
}

std::vector<int> StepSequencer::getChain() const
{
    const auto packed = chain.load (std::memory_order_relaxed);
    std::vector<int> result;
    for (uint64_t i = 1; i <= (packed & 0xf); ++i)
        result.push_back (static_cast<int> ((packed >> (4 * i)) & 0xf));
    return result;
}

void StepSequencer::setStepResolution (int r)
{
    if (r == 1 || r == 2 || r == 4)
        resolution.store (r, std::memory_order_relaxed);
}

juce::int64 StepSequencer::stepIndexAt (double pos) const
{
    const double pair = std::floor (pos * 0.5) * 2.0;
    return static_cast<juce::int64> (pair) + (pos - pair < 1.0 + swing ? 0 : 1);
}

double StepSequencer::stepStart (juce::int64 index) const
{
    return static_cast<double> (index) + ((index & 1) != 0 ? swing : 0.0);
}

void StepSequencer::beginBlock (const Clock& clock)
{
    const double stepsPerQuarter = getStepResolution();
    stepsPerSample = juce::jmax (1.0, clock.bpm) / 60.0 * stepsPerQuarter / sampleRate;

    const bool wasFollowing = followingHost;
    followingHost = clock.ppq.has_value();
    loopStart = loopEnd = 0.0;

    if (! followingHost || ! isPlaying())
        return;

    if (clock.loop && clock.loop->second > clock.loop->first)
    {
        loopStart = clock.loop->first  * stepsPerQuarter;
        loopEnd   = clock.loop->second * stepsPerQuarter;
    }

    const double target = *clock.ppq * stepsPerQuarter;
    const double error  = target - position;

    if (! wasFollowing || std::abs (error) >= 0.5)
    {
        // Avvio o salto dell'host. Se si entra oltre la meta' di uno step la
        // sua nota si salta: suonarla adesso vorrebbe dire suonarla in ritardo.
        position = target;
        const auto index = stepIndexAt (position);
        if (position - stepStart (index) < 0.5)
            lastIndex.reset();
        else
            lastIndex = index;
    }
    else if (std::abs (error) > 1.0e-6)
    {
        position = target;
    }
}

void StepSequencer::advanceSample (TB303Engine& engine)
{
    if (! isPlaying())
        return;

    // Tolleranza di un millesimo di campione: gli errori di arrotondamento non
    // devono spostare l'attacco al campione dopo.
    const auto index = stepIndexAt (position + stepsPerSample * 1.0e-3);

    // Una correzione all'indietro di pochi campioni non deve risuonare lo step.
    if (! lastIndex || index > *lastIndex)
    {
        lastIndex = index;
        enterStep (engine, index);
    }

    position += stepsPerSample;

    if (loopEnd > loopStart && position >= loopEnd - stepsPerSample * 1.0e-3
        && position - stepsPerSample < loopEnd)
    {
        position = loopStart + juce::jmax (0.0, position - loopEnd);
        lastIndex.reset();
    }
}

void StepSequencer::enterStep (TB303Engine& engine, juce::int64 index)
{
    const auto stepIn = [index] (int length)
    {
        const auto m = index % length;
        return static_cast<int> (m < 0 ? m + length : m);
    };

    int step = stepIn (getPattern (getCurrentPatternIndex()).getLength());

    if (step == 0)
    {
        advancePattern();
        step = stepIn (getPattern (getCurrentPatternIndex()).getLength());
    }

    currentStep.store (step, std::memory_order_relaxed);

    const auto s = getPattern (getCurrentPatternIndex()).getStep (step);

    if (s.gate)
        engine.noteOn (juce::jlimit (0, 127, s.note + s.octave * 12 + transpose), s.accent, previousSlide);

    previousSlide = s.gate && s.slide;
}

void StepSequencer::advancePattern()
{
    applyQueuedBank();

    const auto packed = chain.load (std::memory_order_relaxed);
    const int  count  = static_cast<int> (packed & 0xf);

    if (count >= 2)
    {
        chainPosition = (chainPosition + 1) % count;
        currentPattern.store (static_cast<int> ((packed >> (4 * (chainPosition + 1))) & 0xf), std::memory_order_relaxed);
        return;
    }

    chainPosition = -1;
    const int queued = pendingPattern.exchange (-1, std::memory_order_relaxed);
    if (queued >= 0)
        currentPattern.store (queued, std::memory_order_relaxed);
}
