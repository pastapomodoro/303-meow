#include "PluginEditor.h"

// Apre l'editor vero, con la WebView di sistema, e interroga la pagina.
struct EditorTests : juce::UnitTest
{
    EditorTests() : juce::UnitTest ("Editor", "editor") {}

    template <typename Fn> static void onMessageThread (Fn fn)
    {
        juce::WaitableEvent done;
        juce::MessageManager::callAsync ([&] { fn(); done.signal(); });
        done.wait (-1);
    }

    juce::var eval (TB303Editor& e, const juce::String& js)
    {
        struct Reply { juce::WaitableEvent done; juce::var value; juce::String error; };
        auto reply = std::make_shared<Reply>();
        onMessageThread ([&]
        {
            e.getBrowser().evaluateJavascript ("(function(){ " + js + " })()", [reply] (juce::WebBrowserComponent::EvaluationResult r)
            {
                if (auto* v = r.getResult()) reply->value = *v;
                if (auto* err = r.getError()) reply->error = err->message;
                reply->done.signal();
            });
        });
        expect (reply->done.wait (5000), "la pagina non risponde");
        if (reply->error.isNotEmpty()) logMessage ("  JS: " + reply->error);
        return reply->value;
    }

    template <typename Fn> bool eventually (Fn fn)
    {
        for (int i = 0; i < 100; ++i) { if (fn()) return true; juce::Thread::sleep (50); }
        return false;
    }

    void runTest() override
    {
        beginTest ("La pagina si carica nella WebView e parla col plugin");

        std::unique_ptr<TB303Processor> processor;
        std::unique_ptr<juce::DocumentWindow> window;
        TB303Editor* editor = nullptr;
        onMessageThread ([&]
        {
            juce::AudioProcessor::setTypeOfNextNewPlugin (juce::AudioProcessor::wrapperType_Standalone);
            processor = std::make_unique<TB303Processor>();
            juce::AudioProcessor::setTypeOfNextNewPlugin (juce::AudioProcessor::wrapperType_Undefined);
            processor->prepareToPlay (48000, 512);
            window = std::make_unique<juce::DocumentWindow> ("test", juce::Colours::black, 0);
            editor = new TB303Editor (*processor);
            window->setContentOwned (editor, true);
            window->setVisible (true);
        });
        auto& p = *processor;

        const auto count = [&] (const char* selector)
        { return (int) eval (*editor, "return document.querySelectorAll('" + juce::String (selector) + "').length;"); };

        expect (eventually ([&] { return count ("#seq-pads .padcell") == 16; }), "16 pad");
        expectEquals (count ("#pat-btns .keycap"), 9);

        const auto text = [&] (const char* id)
        { return eval (*editor, "var e=document.getElementById('" + juce::String (id) + "'); return e?e.textContent.trim():'';").toString(); };
        expect (eventually ([&] { return text ("lcd-preset") == "Night Drive"; }), "preset iniziale: " + text ("lcd-preset"));

        beginTest ("Parametro dell'host -> display");
        auto* cutoff = p.getAPVTS().getParameter ("cutoff");
        cutoff->setValueNotifyingHost (cutoff->convertTo0to1 (2000.0f));
        expect (eventually ([&] { return text ("lcd-cut") == "2000"; }), "cutoff sul display: " + text ("lcd-cut"));

        beginTest ("Aprire la UI non altera i parametri");
        expectWithinAbsoluteError (p.getAPVTS().getRawParameterValue ("resonance")->load(), 0.52f, 0.001f);

        beginTest ("Tasto PLAY -> sequencer, testina in movimento");
        eval (*editor, "document.querySelector('[data-action=play]').click();");
        expect (eventually ([&] { return p.getAPVTS().getRawParameterValue ("play")->load() > 0.5f; }));
        juce::AudioBuffer<float> buffer (2, 512);
        juce::MidiBuffer midi;
        for (int i = 0; i < 40; ++i) { p.processBlock (buffer, midi); juce::Thread::sleep (10); }
        expect (p.getSequencer().isPlaying());

        beginTest ("Nessuna risorsa mancante");
        const auto missing = eval (*editor,
            "return Array.from(document.images).filter(i=>i.complete&&!i.naturalWidth).map(i=>i.src).join(' ');").toString();
        expectEquals (missing, juce::String());
        expect (TB303Editor::getResource ("/assets/non-esiste.png") == std::nullopt);

        onMessageThread ([&] { window.reset(); processor.reset(); });
    }
};
static EditorTests editorTests;
