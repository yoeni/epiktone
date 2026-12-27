#pragma once

#include "Chain.h"
#include "HostHooks.h"
#include "Riff.h"
#include "AudioBytes.h"
#include <juce_audio_processors/juce_audio_processors.h>
#include <array>
#include <atomic>
#include <map>
#include <vector>

class EpiktoneProcessor : public juce::AudioProcessor
{
public:
    EpiktoneProcessor();
    ~EpiktoneProcessor() override = default;

    void prepareToPlay(double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    void reset() override;
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    void processBlockBypassed(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "Epiktone"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return tailLength.load(); }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return {}; }
    void changeProgramName(int, const juce::String&) override {}

    void getStateInformation(juce::MemoryBlock&) override;
    void setStateInformation(const void*, int) override;

    bool isBusesLayoutSupported(const BusesLayout& layouts) const override;

    void pushState(const juce::var& state, int revision);
    juce::String importCabinet(const juce::String& name, juce::MemoryBlock wav, juce::String id = {});
    bool copyCabinet(const juce::String& id, juce::String& name, juce::MemoryBlock& wav);
    bool copyRestoredState(int& revision, juce::var& snapshot);
    void stopTuner();
    juce::String hostKind() const;
    double getCpuLoad() const { return loadMeasurer.getLoadAsPercentage(); }
    void copyPeaks(float& inPeak, float& outPeak);
    void copyTelemetry(float& compGrDbOut, float& gateGainOut, bool& gateOpenOut) const;
    bool copyTunerFrame(float& rms, float& freq);
    int getParamWrites() const { return paramWrites.load(); }
    epiktone::DeviceSession* audioDevice() const { return deviceSession.get(); }

    static epiktone::ChainState readState(const juce::var& state);
    epiktone::Riff& riff() { return riffSession; }
    epiktone::AudioBytes& audioBytes() { return bytesForPage; }
    // False while the standalone stream waits for approval or is muted, and offline.
    bool hearsInput() const;

private:
    bool applyState(const juce::var& state, bool restore);
    void publishTuner(const float* mono, int n);
    void render(juce::AudioBuffer<float>&, bool hostBypass);

    epiktone::Chain chain;
    struct CabinetFile { juce::String name; juce::MemoryBlock wav; };
    // Serialises control-side writers only. Audio never waits for a file or FFT.
    juce::CriticalSection editLock;
    std::map<juce::String, CabinetFile> cabinetFiles;
    int hostBlock = 0; // announced by prepareToPlay; 0 before that
    juce::SpinLock stateLock;
    std::unique_ptr<epiktone::CabinetFilter> activeCabinet, fadingCabinet, stagedCabinet;
    bool cabinetReady = false;
    epiktone::ChainState pendingState, audioState;
    juce::var savedState;
    int restoreRevision = 0;
    bool markedDirty = false; // host already told since the last save; guarded by editLock
    std::atomic<bool> resetRequested { false };
    std::atomic<double> tailLength { epiktone::tailSeconds({}) };
    std::atomic<int> paramWrites { 0 };
    std::atomic<float> inPeak { 0.f };
    std::atomic<float> outPeak { 0.f };
    std::atomic<float> compGrDb { 0.f };
    std::atomic<float> gateGain { 1.f };
    std::atomic<bool> gateOpen { true };
    juce::AudioProcessLoadMeasurer loadMeasurer;
    std::atomic<double> currentRate { 48000.0 };
    std::array<std::atomic<float>, 32768> tunerRing {};
    std::atomic<size_t> tunerWrite { 0 };
    size_t lastTunerRead = 0; // editor timer only
    bool wasListening = false; // audio thread only
    std::vector<float> monoScratch;
    std::vector<float> tunerTap;
    std::unique_ptr<epiktone::DeviceSession> deviceSession;
    epiktone::AudioBytes bytesForPage;
    epiktone::Riff riffSession { *this }; // last: its worker must stop before anything else goes

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(EpiktoneProcessor)
};
