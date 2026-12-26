#pragma once

// Dente di sega o quadra con PolyBLEP, piu' una quadra un'ottava sotto.
class VCO
{
public:
    void prepare (double sampleRate);
    void reset();

    void setNote (int midiNote, bool slide);   // slide = glissa dalla nota corrente
    void setPitchOffset (double semitones);    // accordatura e pitch bend, dal vivo
    void setSquare (bool shouldBeSquare) { square = shouldBeSquare; }
    void setSubVolume (double volume)    { subVolume = volume; }

    double getNoteHz() const { return targetHz * pitchRatio; }
    double process();

private:
    double sampleRate = 44100.0;
    double phase = 0.0, subPhase = 0.0;
    double currentHz = 440.0, targetHz = 440.0, slideCoeff = 0.0;
    double pitchOffset = 0.0, pitchRatio = 1.0;
    double subVolume = 0.0;
    bool   sliding = false, square = false;
};
