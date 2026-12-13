#pragma once

// Attacco esponenziale, poi decadimento RC. Non sostiene: la durata la decide il
// decadimento, oppure release() quando arriva un note-off.
class Envelope
{
public:
    Envelope (double attackSeconds, double decaySeconds)
        : attackTime (attackSeconds), decayTime (decaySeconds) {}

    void prepare (double sampleRate);
    void setDecay (double seconds);
    void trigger();     // riparte dal livello corrente: niente click
    void release();     // chiusura rapida
    void reset();

    double process();
    double getValue() const { return value; }

private:
    enum class State { idle, attack, decay, release };

    double attackTime, decayTime;
    double sampleRate = 44100.0;
    double attackCoeff = 0.0, decayCoeff = 0.0, releaseCoeff = 0.0;
    double value = 0.0;
    State  state = State::idle;
};
