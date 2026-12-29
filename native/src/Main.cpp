// SiK.os natif — étape 1 : banc d'essai audio.
// Choix du pilote (ASIO ou Windows Audio), de la carte son et du tampon, écoute de la guitare
// en direct, vumètre, accord de test et latence mesurée.
#include <JuceHeader.h>
#include <atomic>
#include <cmath>

using namespace juce;

// ---------- Moteur : entrée → (écoute) → sortie, plus un accord de test ----------
class Engine : public AudioIODeviceCallback
{
public:
    std::atomic<bool> monitor { false };
    std::atomic<float> inPeak { 0.0f }, outPeak { 0.0f };
    std::atomic<int> toneSamplesLeft { 0 };

    void playTestChord (double seconds) { toneSamplesLeft = (int) (seconds * sampleRate.load()); toneAge = 0; }

    void audioDeviceAboutToStart (AudioIODevice* d) override { sampleRate = d->getCurrentSampleRate(); }
    void audioDeviceStopped() override {}

    void audioDeviceIOCallbackWithContext (const float* const* in, int numIn, float* const* out, int numOut,
                                           int n, const AudioIODeviceCallbackContext&) override
    {
        float ip = 0.0f, op = 0.0f;
        const double sr = sampleRate.load();
        const bool mon = monitor.load();
        int left = toneSamplesLeft.load();
        static const double freqs[] = { 196.0, 246.94, 293.66, 392.0 }; // accord de Sol
        for (int i = 0; i < n; ++i)
        {
            // entrée : somme des entrées actives (la guitare est sur l'une d'elles)
            float x = 0.0f;
            for (int c = 0; c < numIn; ++c) if (in[c] != nullptr) x += in[c][i];
            ip = jmax (ip, std::abs (x));
            float y = mon ? x : 0.0f;
            if (left > 0)
            {
                const double t = (double) toneAge / sr;
                const double env = std::exp (-t * 2.5) * jmin (1.0, t * 200.0);
                double s = 0.0;
                for (int k = 0; k < 4; ++k) if (t > k * 0.05) s += std::sin (MathConstants<double>::twoPi * freqs[k] * (t - k * 0.05));
                y += (float) (0.12 * env * s);
                ++toneAge; --left;
            }
            op = jmax (op, std::abs (y));
            for (int c = 0; c < numOut; ++c) if (out[c] != nullptr) out[c][i] = y;
        }
        toneSamplesLeft = left;
        inPeak = jmax (ip, inPeak.load() * 0.9f);
        outPeak = jmax (op, outPeak.load() * 0.9f);
    }

private:
    std::atomic<double> sampleRate { 48000.0 };
    int64 toneAge = 0;
};

// ---------- Vumètre horizontal ----------
class Meter : public Component
{
public:
    float level = 0.0f;
    void paint (Graphics& g) override
    {
        auto r = getLocalBounds().toFloat();
        g.setColour (Colour (0xff0b0c0e)); g.fillRoundedRectangle (r, 4.0f);
        const float db = Decibels::gainToDecibels (level, -60.0f);
        const float w = jlimit (0.0f, 1.0f, (db + 60.0f) / 60.0f);
        ColourGradient cg (Colour (0xff3ee06a), r.getX(), 0, Colour (0xffff3b30), r.getRight(), 0, false);
        cg.addColour (0.75, Colour (0xfff2b233));
        g.setGradientFill (cg);
        g.fillRoundedRectangle (r.withWidth (r.getWidth() * w), 4.0f);
    }
};

// ---------- Fenêtre du banc d'essai ----------
class TestBench : public Component, private Timer, private ChangeListener
{
public:
    TestBench()
        : selector (devices, 1, 2, 2, 2, false, false, false, false)
    {
        devices.initialise (2, 2, nullptr, true);
        devices.addAudioCallback (&engine);
        devices.addChangeListener (this);

        title.setText ("SiK.os natif - banc d'essai audio (etape 1)", dontSendNotification);
        title.setFont (FontOptions (22.0f, Font::bold));
        help.setText (CharPointer_UTF8 (
            "1. Type : choisis ASIO (le plus rapide) ou Windows Audio.\n"
            "2. Choisis ta carte son (Behringer UM2 : \xc2\xab USB Audio CODEC \xc2\xbb ou son pilote ASIO).\n"
            "3. Active l'entree ou est branchee la guitare (UM2 : entree 2).\n"
            "4. Coche \xc2\xab M'entendre jouer \xc2\xbb et gratte : la barre Entree doit bouger.\n"
            "5. Baisse la taille du tampon (Buffer size) jusqu'a ce que ca craque, puis remonte d'un cran."),
            dontSendNotification);
        help.setJustificationType (Justification::topLeft);
        for (auto* l : { &title, &help, &latency, &inLabel, &outLabel }) addAndMakeVisible (l);
        inLabel.setText ("Entree", dontSendNotification);
        outLabel.setText ("Sortie", dontSendNotification);
        latency.setFont (FontOptions (18.0f, Font::bold));
        latency.setColour (Label::textColourId, Colour (0xff9fe870));

        monitorBtn.setButtonText (CharPointer_UTF8 ("M'entendre jouer (guitare en direct)"));
        monitorBtn.onClick = [this] { engine.monitor = monitorBtn.getToggleState(); };
        testBtn.setButtonText ("Tester le son");
        testBtn.onClick = [this] { engine.playTestChord (1.5); };
        for (auto* c : { (Component*) &selector, (Component*) &monitorBtn, (Component*) &testBtn, (Component*) &inMeter, (Component*) &outMeter })
            addAndMakeVisible (c);

        setSize (760, 760);
        startTimerHz (30);
        updateLatency();
    }

    ~TestBench() override
    {
        devices.removeChangeListener (this);
        devices.removeAudioCallback (&engine);
    }

    void paint (Graphics& g) override { g.fillAll (Colour (0xff15161a)); }

    void resized() override
    {
        auto r = getLocalBounds().reduced (16);
        title.setBounds (r.removeFromTop (32));
        help.setBounds (r.removeFromTop (100));
        auto row = r.removeFromBottom (36);
        testBtn.setBounds (row.removeFromRight (180));
        row.removeFromRight (10);
        monitorBtn.setBounds (row);
        r.removeFromBottom (8);
        auto m2 = r.removeFromBottom (22); outLabel.setBounds (m2.removeFromLeft (60)); outMeter.setBounds (m2);
        r.removeFromBottom (6);
        auto m1 = r.removeFromBottom (22); inLabel.setBounds (m1.removeFromLeft (60)); inMeter.setBounds (m1);
        r.removeFromBottom (8);
        latency.setBounds (r.removeFromBottom (28));
        selector.setBounds (r);
    }

private:
    void timerCallback() override
    {
        inMeter.level = engine.inPeak.load(); inMeter.repaint();
        outMeter.level = engine.outPeak.load(); outMeter.repaint();
    }
    void changeListenerCallback (ChangeBroadcaster*) override { updateLatency(); }
    void updateLatency()
    {
        if (auto* d = devices.getCurrentAudioDevice())
        {
            const double sr = d->getCurrentSampleRate();
            const int bs = d->getCurrentBufferSizeSamples();
            const double ms = 1000.0 * (d->getInputLatencyInSamples() + d->getOutputLatencyInSamples() + bs) / jmax (1.0, sr);
            latency.setText (String (CharPointer_UTF8 ("Pilote : ")) + devices.getCurrentAudioDeviceType()
                             + "  |  " + d->getName() + "  |  " + String (sr, 0) + " Hz, tampon " + String (bs)
                             + String (CharPointer_UTF8 ("  |  latence aller-retour \xe2\x89\x88 ")) + String (ms, 1) + " ms",
                             dontSendNotification);
        }
        else latency.setText ("Aucune carte son ouverte", dontSendNotification);
    }

    AudioDeviceManager devices;
    Engine engine;
    AudioDeviceSelectorComponent selector;
    Label title, help, latency, inLabel, outLabel;
    ToggleButton monitorBtn;
    TextButton testBtn;
    Meter inMeter, outMeter;
};

// ---------- Application ----------
class SiKosApp : public JUCEApplication
{
public:
    const String getApplicationName() override { return JUCE_APPLICATION_NAME_STRING; }
    const String getApplicationVersion() override { return JUCE_APPLICATION_VERSION_STRING; }
    bool moreThanOneInstanceAllowed() override { return false; }

    void initialise (const String&) override
    {
        LookAndFeel::setDefaultLookAndFeel (&laf);
        window.reset (new Window (getApplicationName()));
    }
    void shutdown() override { window = nullptr; LookAndFeel::setDefaultLookAndFeel (nullptr); }
    void systemRequestedQuit() override { quit(); }

private:
    class Window : public DocumentWindow
    {
    public:
        explicit Window (const String& name)
            : DocumentWindow (name, Colour (0xff15161a), DocumentWindow::allButtons)
        {
            setUsingNativeTitleBar (true);
            setContentOwned (new TestBench(), true);
            setResizable (true, true);
            centreWithSize (getWidth(), getHeight());
            setVisible (true);
        }
        void closeButtonPressed() override { JUCEApplication::getInstance()->systemRequestedQuit(); }
    };
    LookAndFeel_V4 laf { LookAndFeel_V4::getMidnightColourScheme() };
    std::unique_ptr<Window> window;
};

START_JUCE_APPLICATION (SiKosApp)
