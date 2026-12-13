#pragma once
#include <juce_data_structures/juce_data_structures.h>
#include <array>
#include <atomic>

struct Step
{
    int  note   = 48;
    bool gate   = false;
    bool accent = false;
    bool slide  = false;
    int  octave = 0;

    bool operator== (const Step& o) const
    {
        return note == o.note && gate == o.gate && accent == o.accent
            && slide == o.slide && octave == o.octave;
    }
};

// Il pattern viene scritto dalla UI mentre l'audio lo legge: ogni step sta in
// un solo atomico a 32 bit, quindi non si legge mai uno step scritto a meta'.
class Pattern
{
public:
    static constexpr int MAX_STEPS = 16;
    static constexpr int MAX_OCTAVE = 2;

    Pattern();

    void setLength (int newLength);
    int  getLength() const;

    Step getStep (int index) const;
    void setStep (int index, const Step& step);

    juce::ValueTree toValueTree() const;
    void fromValueTree (const juce::ValueTree& tree);

private:
    static uint32_t pack (const Step& step);
    static Step     unpack (uint32_t bits);

    std::array<std::atomic<uint32_t>, MAX_STEPS> steps;
    std::atomic<int> length { MAX_STEPS };
};
