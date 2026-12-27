#include "StandaloneAudio.h"
#include "PluginProcessor.h"
#include <juce_audio_utils/juce_audio_utils.h>
#include <cstdio>

namespace
{
using namespace juce;
double hardwareRate = 48000.;
int hardwareBuffer = 128;
bool failPanel = false;
std::unique_ptr<epiktone::DeviceSession> nextSession;

// Exercise JUCE's actual device manager, without opening any system devices.
class Device final : public AudioIODevice
{
public:
    Device(const String& name, const String& type) : AudioIODevice(name, type) {}
    StringArray getOutputChannelNames() override { return { "L", "R", "Headphone L", "Headphone R" }; }
    StringArray getInputChannelNames() override { return { "Mic", "Guitar" }; }
    Array<double> getAvailableSampleRates() override { return { 48000., 96000. }; }
    Array<int> getAvailableBufferSizes() override { return { 64, 128, 256 }; }
    int getDefaultBufferSize() override { return getTypeName() == "ASIO" ? hardwareBuffer : 128; }
    String open(const BigInteger& ins, const BigInteger& outs, double sr, int size) override
    {
        if (getName() == "Busy" || size == 256) return "Device busy";
        inputs = ins;
        outputs = outs;
        rate = sr;
        buffer = size;
        opened = true;
        return {};
    }
    void close() override { opened = false; }
    bool isOpen() override { return opened; }
    void start(AudioIODeviceCallback* cb) override
    {
        callback = cb;
        callback->audioDeviceAboutToStart(this);
        playing = true;
    }
    void stop() override
    {
        if (playing) callback->audioDeviceStopped();
        playing = false;
    }
    bool isPlaying() override { return playing; }
    String getLastError() override { return {}; }
    int getCurrentBufferSizeSamples() override { return buffer; }
    double getCurrentSampleRate() override { return rate; }
    int getCurrentBitDepth() override { return 24; }
    BigInteger getActiveOutputChannels() const override { return outputs; }
    BigInteger getActiveInputChannels() const override { return inputs; }
    int getOutputLatencyInSamples() override { return 120; }
    int getInputLatencyInSamples() override { return 96; }
    bool hasControlPanel() const override { return getTypeName() == "ASIO"; }
    bool showControlPanel() override
    {
        hardwareRate = 96000.;
        hardwareBuffer = failPanel ? 256 : 128;
        return true;
    }
private:
    AudioIODeviceCallback* callback = nullptr;
    BigInteger inputs, outputs;
    bool opened = false, playing = false;
    int buffer = 128;
    double rate = getTypeName() == "ASIO" ? hardwareRate : 48000.;
};

class Driver final : public AudioIODeviceType
{
public:
    explicit Driver(const String& name) : AudioIODeviceType(name) {}
    void scanForDevices() override {}
    StringArray getDeviceNames(bool input) const override
    {
        if (!hasSeparateInputsAndOutputs()) return { "USB", "Busy" };
        return { input ? "Mic" : "Speakers" };
    }
    int getDefaultDeviceIndex(bool) const override { return 0; }
    int getIndexOfDevice(AudioIODevice*, bool) const override { return 0; }
    bool hasSeparateInputsAndOutputs() const override { return getTypeName() != "ASIO"; }
    AudioIODevice* createDevice(const String& output, const String&) override { return new Device(output, getTypeName()); }
};

struct Manager final : AudioDeviceManager
{
    void createAudioDeviceTypes(OwnedArray<AudioIODeviceType>& types) override
    {
        types.add(new Driver("Windows Audio"));
        types.add(new Driver("ASIO"));
    }
};
}

int main()
{
    using namespace juce;
    ScopedJuceInitialiser_GUI init;
   #if JUCE_WINDOWS && JUCE_ASIO
    std::unique_ptr<AudioIODeviceType> asio(AudioIODeviceType::createAudioIODeviceType_ASIO());
    if (!asio || asio->getTypeName() != "ASIO") return 1;
    std::puts("Windows ASIO backend linked");
   #endif
    Manager manager;
    std::atomic<bool> mute { false };
    Value muteValue(var(false));
    auto saved = parseXML(R"(<DEVICESETUP deviceType="Windows Audio" audioInputDeviceName="Mic" audioOutputDeviceName="Speakers"/>)");
    std::unique_ptr<XmlElement> persisted;
    nextSession = std::make_unique<epiktone::StandaloneAudio>(manager, mute, muteValue,
        std::make_unique<XmlElement>(*saved), [&] { persisted = manager.createStateXml(); });
    epiktone::audioDeviceHook() = [] { return std::move(nextSession); };
    AudioProcessor::setTypeOfNextNewPlugin(AudioProcessor::wrapperType_Standalone);
    auto processor = std::make_unique<EpiktoneProcessor>();
    AudioProcessor::setTypeOfNextNewPlugin(AudioProcessor::wrapperType_Undefined);
    if (!processor->audioDevice() || manager.initialise(2, 2, saved.get(), true).isNotEmpty()) return 2;
    AudioProcessorPlayer player;
    player.setProcessor(processor.get());
    manager.addAudioCallback(&player);
    processor->pushState(JSON::parse(R"({"values":{},"bypass":true})"), 0);
    auto signal = [&] {
        AudioBuffer<float> audio(2, 64);
        MidiBuffer midi;
        for (int ch = 0; ch < 2; ++ch) std::fill_n(audio.getWritePointer(ch), 64, 0.25f);
        processor->processBlock(audio, midi);
        return audio.getMagnitude(0, 64);
    };
    auto run = [&](const char* json) { return processor->audioDevice()->handle(JSON::parse(json)); };
    // Recording a riff obeys the same protection as listening.
    auto riff = [&](const char* json) {
        processor->riff().handle(JSON::parse(json));
        const auto replies = processor->riff().collect();
        return replies.empty() ? var() : replies.front();
    };
    const auto startRiff = R"({"action":"start","maxSeconds":5})";
    if (signal() != 0.f) return 16;
    if (riff(startRiff)["error"].toString() != "riffInput") return 29;
    manager.dispatchPendingMessages();
    if (mute || !processor->audioDevice()->ready() || signal() < 0.1f)
    {
        std::printf("Startup: mute=%d, ready=%d, peak=%f\n", int(mute.load()), int(processor->audioDevice()->ready()), signal());
        return 17;
    }
    const auto list = run(R"({"action":"list"})");
    if (list["drivers"].size() != 2 || list["rates"].size() != 2 || list["buffers"].size() != 3
        || !bool(list["drivers"][0]["separate"]) || bool(list["drivers"][1]["separate"])) return 3;
    auto result = run(R"({"action":"connect","driver":"ASIO","input":"USB","output":"USB"})");
    if (!bool(result["online"]) || !bool(result["panel"]) || result["driver"].toString() != "ASIO") return 4;
    result = run(R"({"action":"apply","driver":"ASIO","input":"USB","output":"USB","inMask":"10","outMask":"1100","sr":96000,"buf":64})");
    if (int(result["buf"]) != 64 || int(result["sr"]) != 96000 || result["inMask"].toString() != "10"
        || result["outMask"].toString() != "1100" || int(result["inLatency"]) + int(result["outLatency"]) != 216) return 5;
    auto xml = manager.createStateXml();
    Manager reopened;
    if (!xml || reopened.initialise(2, 2, xml.get(), false).isNotEmpty()
        || reopened.getCurrentAudioDeviceType() != "ASIO" || reopened.getAudioDeviceSetup().bufferSize != 64
        || reopened.getAudioDeviceSetup().inputChannels.toString(2) != "10") return 6;
    result = run(R"({"action":"apply","driver":"ASIO","input":"USB","output":"USB","inMask":"100","outMask":"11","sr":48000,"buf":128})");
    if (result["error"].toString() != "format" || int(result["buf"]) != 64) return 7;
    result = run(R"({"action":"connect","driver":"ASIO","input":"Busy","output":"Busy"})");
    if (result["error"].toString().isEmpty() || result["output"].toString() != "USB" || int(result["buf"]) != 64) return 8;
    result = run(R"({"action":"apply","driver":"ASIO","input":"USB","output":"USB","inMask":"1","outMask":"11","sr":48000,"buf":256})");
    if (result["error"].toString().isEmpty() || int(result["buf"]) != 64) return 9;
    result = run(R"({"action":"apply","driver":"ASIO","input":"USB","output":"USB","inMask":"10","outMask":"1100","sr":48000,"buf":64})");
    if (int(result["sr"]) != 48000 || int(result["buf"]) != 64) return 18;
    result = run(R"({"action":"panel"})");
    if (!bool(result["online"]) || int(result["sr"]) != 96000 || int(result["buf"]) != 128
        || result["inMask"].toString() != "10" || result["outMask"].toString() != "1100"
        || !persisted || persisted->getIntAttribute("audioDeviceRate") != 96000
        || persisted->getIntAttribute("audioDeviceBufferSize") != 128) return 10;
    Manager afterPanel;
    if (afterPanel.initialise(2, 2, persisted.get(), false).isNotEmpty()
        || afterPanel.getAudioDeviceSetup().sampleRate != 96000.
        || afterPanel.getAudioDeviceSetup().bufferSize != 128
        || afterPanel.getAudioDeviceSetup().outputChannels.toString(2) != "1100") return 28;
    failPanel = true;
    result = run(R"({"action":"panel"})");
    if (result["error"].toString().isEmpty() || !bool(result["online"]) || !mute
        || int(result["buf"]) != 128 || int(result["sr"]) != 96000) return 19;
    failPanel = false;
    hardwareBuffer = 128;
    const auto enableUSB = R"({"action":"monitor","enabled":true,"driver":"ASIO","input":"USB","output":"USB","inMask":"10","outMask":"1100"})";
    if (bool(run(enableUSB)["muted"]) || signal() < 0.1f) return 20;
    if (riff(startRiff)["takeId"].toString().isEmpty() || signal() < 0.1f
        || processor->riff().status()["state"].toString() != "recording"
        || std::abs(double(processor->riff().status()["seconds"]) - 64. / processor->getSampleRate()) > 1.e-9) return 30;

    // JUCE has already switched before any editor/status work: the very first
    // block must be silent even though the input mute flag is still false.
    manager.closeAudioDevice();
    manager.setCurrentAudioDeviceType("Windows Audio", false);
    if (mute || signal() != 0.f) return 21;
    if (processor->riff().status()["reason"].toString() != "device") return 31;
    manager.dispatchPendingMessages();
    if (!mute || !bool(muteValue.getValue()) || signal() != 0.f || !bool(run(enableUSB)["muted"])) return 22;
    if (riff(startRiff)["error"].toString() != "riffInput") return 32;
    if (!bool(run(R"({"action":"status"})")["fallback"]) || manager.createStateXml()->getStringAttribute("deviceType") != "ASIO") return 23;

    // An explicit native Options choice must survive both status and rescan.
    manager.closeAudioDevice();
    manager.setCurrentAudioDeviceType("ASIO", true);
    manager.dispatchPendingMessages();
    result = run(R"({"action":"list"})");
    if (bool(result["fallback"]) || result["driver"].toString() != "ASIO" || !mute) return 24;
    muteValue.setValue(false);
    manager.sendSynchronousChangeMessage();
    if (signal() < 0.1f || mute) return 25;
    manager.closeAudioDevice();
    manager.dispatchPendingMessages();
    if (!mute || signal() != 0.f || manager.getCurrentAudioDeviceType() != "Windows Audio") return 26;
    result = run(R"({"action":"status"})");
    if (!bool(result["online"]) || !bool(result["muted"]) || !bool(result["fallback"])
        || result["driver"].toString() != "Windows Audio" || result["output"].toString() != "Speakers") return 11;
    if (manager.createStateXml()->getStringAttribute("deviceType") != "ASIO") return 12;
    result.getDynamicObject()->setProperty("action", "monitor");
    result.getDynamicObject()->setProperty("enabled", true);
    if (bool(processor->audioDevice()->handle(result)["muted"]) || signal() < 0.1f) return 13;
    {
        Manager startup;
        if (startup.initialise(2, 2, nullptr, true).isNotEmpty()) return 27;
        Value restoredMute(var(false));
        std::atomic<bool> startupMuted { false };
        epiktone::StandaloneAudio missing(startup, startupMuted, restoredMute, manager.createStateXml(), {});
        result = missing.handle(JSON::parse(R"({"action":"status"})"));
        if (!startupMuted || missing.ready() || !bool(result["fallback"]) || !bool(result["online"])) return 14;
    }
    result = run(R"({"action":"connect","driver":"Windows Audio","input":"","output":"Speakers"})");
    if (!bool(result["online"]) || bool(result["fallback"]) || !result["input"].toString().isEmpty()) return 15;
    auto manual = manager.getAudioDeviceSetup();
    manual.inputDeviceName = "Mic";
    if (manager.setAudioDeviceSetup(manual, true).isNotEmpty()) return 29;
    manager.dispatchPendingMessages();
    result = run(R"({"action":"list"})");
    if (bool(result["fallback"]) || result["input"].toString() != "Mic" || !mute) return 30;
    if (manager.setAudioDeviceSetup({}, true).isNotEmpty()) return 31;
    manager.dispatchPendingMessages();
    result = run(R"({"action":"list"})");
    if (bool(result["online"]) || bool(result["fallback"]) || !mute) return 32;
    manager.removeAudioCallback(&player);
    std::puts("Riff: refused while unapproved or muted, dropped on a device change");
    std::puts("Standalone: first-block silence, hidden-window hot swap, stale unmute, native selection and muted fallback passed");
    std::puts("Simulated ASIO: 48/64 -> 96/128, channel masks, persistence, reopen, latency and rollback passed");
}
