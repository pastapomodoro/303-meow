#pragma once
#include "Pattern.h"
#include <juce_audio_basics/juce_audio_basics.h>
#include <array>
#include <atomic>
#include <optional>
#include <vector>

class TB303Engine;

// Sequencer a 16 step. La posizione e' un numero reale di step: col transport
// dell'host si ricava dalla ppq, da solo avanza col proprio clock.
class StepSequencer
{
public:
    static constexpr int NUM_PATTERNS = 9;
    static constexpr int PATTERN_ROOT = 48;   // Do3: la nota MIDI che non traspone

    void prepare (double sampleRate);

    // ── Thread audio ─────────────────────────────────────────────────────
    struct Clock
    {
        double bpm = 120.0;
        std::optional<double> ppq;                       // presente = segue l'host
        std::optional<std::pair<double, double>> loop;   // inizio e fine in ppq
    };

    void play();
    void stop (TB303Engine&);
    void beginBlock (const Clock&);
    void advanceSample (TB303Engine&);
    void setTranspose (int semitones) { transpose = semitones; }

    // Allunga gli step pari e accorcia i dispari: la coppia dura sempre uguale.
    void setSwing (double amount) { swing = juce::jlimit (0.0, 0.45, amount); }

    // ── Qualsiasi thread ─────────────────────────────────────────────────
    bool isPlaying()      const { return playing.load (std::memory_order_relaxed); }
    int  getCurrentStep() const { return currentStep.load (std::memory_order_relaxed); }

    // In riproduzione il cambio si accoda ed entra a fine giro.
    void selectPattern (int index);
    int  getCurrentPatternIndex() const { return currentPattern.load (std::memory_order_relaxed); }
    int  getPendingPattern()      const { return pendingPattern.load (std::memory_order_relaxed); }

    // Sequenza di pattern suonata in ciclo, un giro ciascuno. Meno di due = nessuna.
    void setChain (const std::vector<int>& patternIndexes);
    std::vector<int> getChain() const;

    // Sostituisce tutti i pattern: subito da fermo, a fine giro in riproduzione.
    using Bank = std::array<Pattern, NUM_PATTERNS>;
    void loadBank (const Bank&);
    void cancelQueuedBank() { bankQueued.store (false, std::memory_order_relaxed); }

    // Quello che va salvato: il banco in attesa, se c'e', altrimenti l'attuale.
    const Pattern& getPatternToSave (int index) const;

    Pattern&       getPattern (int index)       { return patterns[static_cast<size_t> (juce::jlimit (0, NUM_PATTERNS - 1, index))]; }
    const Pattern& getPattern (int index) const { return patterns[static_cast<size_t> (juce::jlimit (0, NUM_PATTERNS - 1, index))]; }

    // Step per quarto: 1, 2 o 4
    void setStepResolution (int stepsPerQuarter);
    int  getStepResolution() const { return resolution.load (std::memory_order_relaxed); }

private:
    juce::int64 stepIndexAt (double pos) const;
    double      stepStart (juce::int64 index) const;
    void        enterStep (TB303Engine&, juce::int64 index);
    void        advancePattern();
    bool        applyQueuedBank();

    Bank patterns, queuedBank;
    std::atomic<bool> bankQueued { false };

    double sampleRate     = 44100.0;
    double position       = 0.0;
    double stepsPerSample = 0.0;
    double swing          = 0.0;
    double loopStart = 0.0, loopEnd = 0.0;
    bool   followingHost  = false;
    std::optional<juce::int64> lastIndex;
    bool   previousSlide  = false;
    int    transpose      = 0;
    int    chainPosition  = -1;

    std::atomic<bool> playing        { false };
    std::atomic<int>  currentStep    { 0 };
    std::atomic<int>  currentPattern { 0 };
    std::atomic<int>  pendingPattern { -1 };
    std::atomic<int>  resolution     { 4 };

    // Catena impacchettata: 4 bit di lunghezza, poi 4 bit per pattern.
    std::atomic<uint64_t> chain { 0 };
};
