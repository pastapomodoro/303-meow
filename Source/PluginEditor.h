#pragma once
#include <juce_gui_extra/juce_gui_extra.h>
#include "PluginProcessor.h"

// L'interfaccia e' la pagina in web/, la stessa della web app. Qui ci sono solo
// il ponte verso i parametri e il sequencer, e i file della pagina.
class TB303Editor : public juce::AudioProcessorEditor,
                    private juce::Timer
{
public:
    explicit TB303Editor (TB303Processor&);
    ~TB303Editor() override;

    void resized() override;

    static std::optional<juce::WebBrowserComponent::Resource> getResource (const juce::String& url);
    juce::WebBrowserComponent& getBrowser() { return browser; }

private:
    using Arguments  = juce::Array<juce::var>;
    using Completion = juce::WebBrowserComponent::NativeFunctionCompletion;

    juce::WebBrowserComponent::Options makeOptions();
    void timerCallback() override;

    Pattern&  currentPattern();
    juce::var makeState() const;
    void      sendStateIfChanged();

    TB303Processor& processorRef;

    // L'ordine conta: i relay devono esistere prima del browser e gli
    // attachment devono morire prima di entrambi.
    std::vector<std::unique_ptr<juce::WebSliderRelay>>       sliderRelays;
    std::vector<std::unique_ptr<juce::WebToggleButtonRelay>> toggleRelays;
    juce::WebBrowserComponent browser;
    std::vector<std::unique_ptr<juce::WebSliderParameterAttachment>>       sliderAttachments;
    std::vector<std::unique_ptr<juce::WebToggleButtonParameterAttachment>> toggleAttachments;

    juce::String lastState;
    bool         wasPlaying = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (TB303Editor)
};
