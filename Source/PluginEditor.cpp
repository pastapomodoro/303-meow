#include "PluginEditor.h"
#include <BinaryData.h>

namespace
{
    constexpr int kWidth  = 1160;
    constexpr int kHeight = 700;

    const char* mimeTypeFor (const juce::String& fileName)
    {
        static const std::map<juce::String, const char*> types {
            { "html",  "text/html" },     { "css",  "text/css" },   { "js",  "text/javascript" },
            { "webp",  "image/webp" },    { "png",  "image/png" },  { "svg", "image/svg+xml" },
            { "woff2", "font/woff2" }
        };
        const auto found = types.find (fileName.fromLastOccurrenceOf (".", false, false).toLowerCase());
        return found != types.end() ? found->second : "application/octet-stream";
    }

    Step stepFromVar (const juce::var& v, Step s)
    {
        s.note   = v.getProperty ("note",   s.note);
        s.gate   = v.getProperty ("gate",   s.gate);
        s.accent = v.getProperty ("accent", s.accent);
        s.slide  = v.getProperty ("slide",  s.slide);
        s.octave = v.getProperty ("octave", s.octave);
        return s;
    }

    juce::var stepToVar (const Step& s)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("note",   s.note);
        o->setProperty ("gate",   s.gate);
        o->setProperty ("accent", s.accent);
        o->setProperty ("slide",  s.slide);
        o->setProperty ("octave", s.octave);
        return o;
    }
}

TB303Editor::TB303Editor (TB303Processor& p)
    : AudioProcessorEditor (p), processorRef (p), browser (makeOptions())
{
    auto& apvts = p.getAPVTS();

    for (size_t i = 0; i < FLOAT_PARAMS.size(); ++i)
        sliderAttachments.push_back (std::make_unique<juce::WebSliderParameterAttachment> (
            *apvts.getParameter (FLOAT_PARAMS[i].id), *sliderRelays[i]));

    for (size_t i = 0; i < TOGGLE_PARAMS.size(); ++i)
        toggleAttachments.push_back (std::make_unique<juce::WebToggleButtonParameterAttachment> (
            *apvts.getParameter (TOGGLE_PARAMS[i].id), *toggleRelays[i]));

    addAndMakeVisible (browser);
    browser.goToURL (juce::WebBrowserComponent::getResourceProviderRoot());

    const int savedWidth = p.editorWidth.load();
    setResizable (true, true);
    getConstrainer()->setFixedAspectRatio (static_cast<double> (kWidth) / kHeight);
    setResizeLimits (kWidth * 3 / 4, kHeight * 3 / 4, kWidth * 2, kHeight * 2);
    const int width = savedWidth > 0 ? juce::jlimit (kWidth * 3 / 4, kWidth * 2, savedWidth) : kWidth;
    setSize (width, juce::roundToInt (width * static_cast<double> (kHeight) / kWidth));

    startTimerHz (30);
}

TB303Editor::~TB303Editor()
{
    stopTimer();
}

void TB303Editor::resized()
{
    browser.setBounds (getLocalBounds());
    processorRef.editorWidth = getWidth();
}

Pattern& TB303Editor::currentPattern()
{
    auto& seq = processorRef.getSequencer();
    return seq.getPattern (seq.getCurrentPatternIndex());
}

juce::WebBrowserComponent::Options TB303Editor::makeOptions()
{
    auto options = juce::WebBrowserComponent::Options{}
        .withNativeIntegrationEnabled()
        .withResourceProvider ([] (const juce::String& url) { return getResource (url); });

   #if JUCE_WINDOWS
    options = options
        .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
        .withWinWebView2Options (juce::WebBrowserComponent::Options::WinWebView2{}
            .withUserDataFolder (juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory).getChildFile ("AcidLab/WebView")));
   #endif

    for (const auto& p : FLOAT_PARAMS)
    {
        sliderRelays.push_back (std::make_unique<juce::WebSliderRelay> (p.id));
        options = options.withOptionsFrom (*sliderRelays.back());
    }
    for (const auto& p : TOGGLE_PARAMS)
    {
        toggleRelays.push_back (std::make_unique<juce::WebToggleButtonRelay> (p.id));
        options = options.withOptionsFrom (*toggleRelays.back());
    }

    // Ogni funzione risponde con lo stato completo del sequencer.
    const auto add = [&options, this] (const char* name, std::function<void (const Arguments&)> action)
    {
        options = options.withNativeFunction (name, [this, action] (const Arguments& args, Completion complete)
        {
            action (args);
            complete (makeState());
        });
    };

    add ("requestState", [] (const Arguments&) {});

    add ("selectPattern", [this] (const Arguments& a)
    {
        if (a.size() > 0) processorRef.getSequencer().selectPattern (a[0]);
    });
    add ("setChain", [this] (const Arguments& a)
    {
        std::vector<int> chain;
        if (a.size() > 0)
            if (const auto* list = a[0].getArray())
                chain.assign (list->begin(), list->end());
        processorRef.getSequencer().setChain (chain);
    });
    add ("setStep", [this] (const Arguments& a)
    {
        if (a.size() > 1)
            currentPattern().setStep (a[0], stepFromVar (a[1], currentPattern().getStep (a[0])));
    });
    add ("setPattern", [this] (const Arguments& a)
    {
        if (a.size() > 0)
            if (const auto* steps = a[0].getArray())
                for (int i = 0; i < juce::jmin (steps->size(), Pattern::MAX_STEPS); ++i)
                    currentPattern().setStep (i, stepFromVar ((*steps)[i], {}));
    });
    add ("setResolution", [this] (const Arguments& a)
    {
        if (a.size() > 0) processorRef.getSequencer().setStepResolution (a[0]);
    });
    add ("loadPreset", [this] (const Arguments& a)
    {
        if (a.size() > 0) processorRef.loadPreset (a[0]);
    });
    add ("loadSynthPreset", [this] (const Arguments& a)
    {
        if (a.size() > 0) processorRef.loadSynthPreset (a[0]);
    });

    return options;
}

juce::var TB303Editor::makeState() const
{
    const auto& seq = processorRef.getSequencer();
    const auto& pattern = seq.getPattern (seq.getCurrentPatternIndex());

    juce::Array<juce::var> steps, chain;
    for (int i = 0; i < Pattern::MAX_STEPS; ++i)
        steps.add (stepToVar (pattern.getStep (i)));
    for (int i : seq.getChain())
        chain.add (i);

    auto* state = new juce::DynamicObject();
    state->setProperty ("step",           seq.getCurrentStep());
    state->setProperty ("playing",        seq.isPlaying());
    state->setProperty ("pattern",        seq.getCurrentPatternIndex());
    state->setProperty ("pendingPattern", seq.getPendingPattern());
    state->setProperty ("chain",          chain);
    state->setProperty ("resolution",     seq.getStepResolution());
    state->setProperty ("preset",         processorRef.getPresetIndex());
    state->setProperty ("synthPreset",    processorRef.getSynthPresetIndex());
    state->setProperty ("hostTransport",  processorRef.followsHostTransport());
    state->setProperty ("hostTempo",      processorRef.hasHostTempo());
    state->setProperty ("tempo",          processorRef.getEffectiveTempo());
    state->setProperty ("steps",          steps);
    return state;
}

void TB303Editor::sendStateIfChanged()
{
    auto state = makeState();

    // Lo step avanza di continuo e viaggia in "playhead": qui non conta.
    auto comparable = state.clone();
    comparable.getDynamicObject()->removeProperty ("step");
    const auto text = juce::JSON::toString (comparable, true);

    if (text != lastState)
    {
        lastState = text;
        browser.emitEventIfBrowserIsVisible ("stateUpdate", state);
    }
}

void TB303Editor::timerCallback()
{
    sendStateIfChanged();

    const bool  playing = processorRef.getSequencer().isPlaying();
    const float level   = processorRef.takeOutputPeak();

    // Anche da fermi finche' c'e' segnale: code degli effetti e note MIDI.
    if (playing || wasPlaying || level > 1.0e-5f)
    {
        auto* playhead = new juce::DynamicObject();
        playhead->setProperty ("step",    processorRef.getSequencer().getCurrentStep());
        playhead->setProperty ("playing", playing);
        playhead->setProperty ("level",   level);

        juce::Array<juce::var> wave;
        for (float x : processorRef.getScope())
            wave.add (juce::roundToInt (x * 1000.0f) / 1000.0);
        playhead->setProperty ("wave", wave);
        browser.emitEventIfBrowserIsVisible ("playhead", juce::var (playhead));
    }
    wasPlaying = playing;
}

std::optional<juce::WebBrowserComponent::Resource> TB303Editor::getResource (const juce::String& url)
{
    auto name = url.upToFirstOccurrenceOf ("?", false, false).fromLastOccurrenceOf ("/", false, false);
    if (name.isEmpty())
        name = "index.html";

    for (int i = 0; i < BinaryData::namedResourceListSize; ++i)
    {
        if (name != BinaryData::originalFilenames[i])
            continue;

        int size = 0;
        const auto* data = reinterpret_cast<const std::byte*> (BinaryData::getNamedResource (BinaryData::namedResourceList[i], size));
        return juce::WebBrowserComponent::Resource { { data, data + size }, mimeTypeFor (name) };
    }
    return {};
}
