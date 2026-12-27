#pragma once

#include "AnalyzerHost.h"
#include "PluginProcessor.h"
#include "PresetLibrary.h"
#include <juce_gui_extra/juce_gui_extra.h>

class EpiktoneEditor : public juce::AudioProcessorEditor,
                           private juce::Timer
{
public:
    explicit EpiktoneEditor(EpiktoneProcessor&);
    ~EpiktoneEditor() override;

    void resized() override;

private:
    void timerCallback() override;
    void pushHostMeters();
    bool isOnScreen() const;
    void openAudioSettings();
    void chooseCabinet();
    void handlePreset(const juce::var&);
    void finishPreset(const juce::var&, const juce::FileChooser* = nullptr);
    void setUiScale(double scaleFactor, bool restored);
    double fitToScreen(bool roomForHost) const;
    void applyUiScale(double scale);
    void followScreen();
    enum class AnalyzerJob { prepare, extract, install };
    void runAnalyzer(AnalyzerJob job, const juce::var& payload);
    void resetAnalyzer();

    EpiktoneProcessor& processor;
    int stateRevision = -1;
    bool uiReady = false;
    std::unique_ptr<juce::WebBrowserComponent> browser; // null without the WebView2 Runtime
    std::unique_ptr<juce::Component> missingRuntime;
    double wantedScale = 1.0; // the saved choice; the window may be smaller
    juce::Rectangle<int> screenArea;
    std::unique_ptr<juce::FileChooser> cabinetChooser;
    juce::var cabinetResult;
    epiktone::PresetLibrary presets;
    std::unique_ptr<juce::FileChooser> presetChooser;
    juce::Array<juce::var> presetResults;
    bool sendLibrary = false;
    juce::var deviceResult;
    int devicePoll = 0;
    juce::uint32 lastOnScreen = 0;
    epiktone::AnalyzerHost analyzer;
    int analyzerTicket = 0;
    epiktone::AudioUpload upload;
    juce::ThreadPool analyzerWorkers { 2 };

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(EpiktoneEditor)
};
