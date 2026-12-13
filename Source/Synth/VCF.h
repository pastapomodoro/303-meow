#pragma once

// Ladder a quattro stadi con feedback dal quarto e uscita dal terzo polo
// (18 dB/ottava), sovracampionato 4x.
class VCF
{
public:
    void prepare (double sampleRate);
    void reset();

    void setCutoff (double hz)        { cutoff = hz; }
    void setResonance (double amount) { resonance = amount; }
    void setEnvMod (double amount)    { envMod = amount; }
    void setAccent (double amount)    { accent = amount; }

    // envelope e accentEnvelope vanno da 0 a 1; noteHz guida l'inseguimento di tastiera
    double process (double input, double envelope, double accentEnvelope, double noteHz);

private:
    double ladderStep (double input, double g, double feedback);

    double sampleRate = 44100.0;
    double cutoff = 800.0, resonance = 0.5, envMod = 0.5, accent = 0.5;
    double stage[4] {}, stageTanh[4] {};
    double previousInput = 0.0;
    double dcX = 0.0, dcY = 0.0;
};
