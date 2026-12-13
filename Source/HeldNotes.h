#pragma once
#include <array>

// Note MIDI tenute, con priorita' all'ultima premuta.
class HeldNotes
{
public:
    void press (int note)
    {
        release (note);
        if (count == capacity)
            removeAt (0);
        notes[static_cast<size_t> (count++)] = note;
    }

    void release (int note)
    {
        for (int i = 0; i < count; ++i)
            if (notes[static_cast<size_t> (i)] == note)
                return removeAt (i);
    }

    void clear()         { count = 0; }
    bool isEmpty() const { return count == 0; }
    int  last()    const { return notes[static_cast<size_t> (count - 1)]; }

private:
    void removeAt (int index)
    {
        for (int i = index; i < count - 1; ++i)
            notes[static_cast<size_t> (i)] = notes[static_cast<size_t> (i + 1)];
        --count;
    }

    static constexpr int capacity = 16;
    std::array<int, capacity> notes {};
    int count = 0;
};
