#include "Pattern.h"

Pattern::Pattern()
{
    for (auto& s : steps)
        s.store (pack ({}), std::memory_order_relaxed);
}

uint32_t Pattern::pack (const Step& s)
{
    const auto note   = static_cast<uint32_t> (juce::jlimit (0, 127, s.note));
    const auto octave = static_cast<uint32_t> (juce::jlimit (-MAX_OCTAVE, MAX_OCTAVE, s.octave) + MAX_OCTAVE);

    return note | (octave << 8)
         | (s.gate   ? 1u << 16 : 0u)
         | (s.accent ? 1u << 17 : 0u)
         | (s.slide  ? 1u << 18 : 0u);
}

Step Pattern::unpack (uint32_t bits)
{
    Step s;
    s.note   = static_cast<int> (bits & 0x7f);
    s.octave = static_cast<int> ((bits >> 8) & 0x7) - MAX_OCTAVE;
    s.gate   = (bits & (1u << 16)) != 0;
    s.accent = (bits & (1u << 17)) != 0;
    s.slide  = (bits & (1u << 18)) != 0;
    return s;
}

void Pattern::setLength (int newLength)
{
    length.store (juce::jlimit (1, MAX_STEPS, newLength), std::memory_order_relaxed);
}

int Pattern::getLength() const { return length.load (std::memory_order_relaxed); }

Step Pattern::getStep (int index) const
{
    if (! juce::isPositiveAndBelow (index, MAX_STEPS))
        return {};

    return unpack (steps[static_cast<size_t> (index)].load (std::memory_order_relaxed));
}

void Pattern::setStep (int index, const Step& step)
{
    if (juce::isPositiveAndBelow (index, MAX_STEPS))
        steps[static_cast<size_t> (index)].store (pack (step), std::memory_order_relaxed);
}

juce::ValueTree Pattern::toValueTree() const
{
    juce::ValueTree tree ("Pattern");
    tree.setProperty ("length", getLength(), nullptr);

    for (int i = 0; i < MAX_STEPS; ++i)
    {
        const auto s = getStep (i);
        juce::ValueTree child ("Step");
        child.setProperty ("note",   s.note,           nullptr);
        child.setProperty ("gate",   s.gate   ? 1 : 0, nullptr);
        child.setProperty ("accent", s.accent ? 1 : 0, nullptr);
        child.setProperty ("slide",  s.slide  ? 1 : 0, nullptr);
        child.setProperty ("octave", s.octave,         nullptr);
        tree.appendChild (child, nullptr);
    }
    return tree;
}

void Pattern::fromValueTree (const juce::ValueTree& tree)
{
    if (! tree.hasType ("Pattern"))
        return;

    setLength (tree.getProperty ("length", MAX_STEPS));

    int index = 0;
    for (const auto& child : tree)
    {
        if (! child.hasType ("Step") || index >= MAX_STEPS)
            continue;

        Step s;
        s.note   = child.getProperty ("note", 48);
        s.gate   = static_cast<int> (child.getProperty ("gate",   0)) != 0;
        s.accent = static_cast<int> (child.getProperty ("accent", 0)) != 0;
        s.slide  = static_cast<int> (child.getProperty ("slide",  0)) != 0;
        s.octave = child.getProperty ("octave", 0);
        setStep (index++, s);
    }
}
