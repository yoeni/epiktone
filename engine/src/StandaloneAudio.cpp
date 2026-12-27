#include "StandaloneAudio.h"

namespace epiktone
{
namespace
{
using namespace juce;

AudioIODeviceType* findDriver(AudioDeviceManager& manager, const String& name)
{
    for (auto* type : manager.getAvailableDeviceTypes())
        if (type->getTypeName() == name) return type;
    return nullptr;
}

bool online(AudioDeviceManager& manager)
{
    auto* device = manager.getCurrentAudioDevice();
    return device && device->isOpen() && device->isPlaying() && device->getCurrentSampleRate() > 0
        && !device->getActiveOutputChannels().isZero();
}

String defaultName(AudioIODeviceType& type, bool input)
{
    const auto names = type.getDeviceNames(input);
    if (names.isEmpty()) return {};
    const int index = type.getDefaultDeviceIndex(input);
    return names[isPositiveAndBelow(index, names.size()) ? index : 0];
}

StringArray route(AudioDeviceManager& manager)
{
    const auto setup = manager.getAudioDeviceSetup();
    return { manager.getCurrentAudioDeviceType(), setup.inputDeviceName, setup.outputDeviceName,
             setup.inputChannels.toString(2), setup.outputChannels.toString(2) };
}

bool matches(const XmlElement& xml, const StringArray& actual)
{
    const auto legacy = xml.getStringAttribute("audioDeviceName");
    return xml.getStringAttribute("deviceType") == actual[0]
        && xml.getStringAttribute("audioInputDeviceName", legacy) == actual[1]
        && xml.getStringAttribute("audioOutputDeviceName", legacy) == actual[2]
        && xml.getStringAttribute("audioDeviceInChans", actual[3]) == actual[3]
        && xml.getStringAttribute("audioDeviceOutChans", actual[4]) == actual[4];
}

void openFallback(AudioDeviceManager& manager)
{
    auto* shared = findDriver(manager, "Windows Audio");
    if (!shared) return;
    manager.closeAudioDevice();
    // Temporary routes must not replace the explicit preference in the XML.
    manager.setCurrentAudioDeviceType(shared->getTypeName(), false);
    if (online(manager)) return;
    AudioDeviceManager::AudioDeviceSetup safe;
    safe.outputDeviceName = defaultName(*shared, false);
    safe.inputDeviceName = defaultName(*shared, true);
    if (safe.outputDeviceName.isNotEmpty() && manager.setAudioDeviceSetup(safe, false).isNotEmpty())
    {
        safe.inputDeviceName.clear();
        manager.setAudioDeviceSetup(safe, false);
    }
}

// Open the requested pair directly. Switching type first would also open the
// driver's default device, which may be a different ASIO interface.
String connect(AudioDeviceManager& manager, const String& driver, const String& input, const String& output)
{
    auto xml = manager.createStateXml();
    if (!xml) xml = std::make_unique<XmlElement>("DEVICESETUP");
    for (auto attr : { "audioDeviceName", "audioDeviceRate", "audioDeviceBufferSize",
                       "audioDeviceInChans", "audioDeviceOutChans" })
        xml->removeAttribute(attr);
    xml->setAttribute("deviceType", driver);
    xml->setAttribute("audioInputDeviceName", input);
    xml->setAttribute("audioOutputDeviceName", output);
    manager.closeAudioDevice();
    return manager.initialise(2, 2, xml.get(), false);
}

bool parseChannels(const var& value, int count, BigInteger& channels)
{
    auto bits = value.toString();
    if (bits.isEmpty() || bits.length() > jmax(1, count) || !bits.containsOnly("01")) return false;
    channels.parseString(bits, 2);
    const auto n = channels.countNumberOfSetBits();
    return n == 1 || (n == 2 && channels[channels.getHighestBit() - 1]) || (count == 0 && n == 0);
}

String apply(AudioDeviceManager& manager, const var& request)
{
    const auto driver = request["driver"].toString();
    auto* type = findDriver(manager, driver);
    const auto input = request["input"].toString(), output = request["output"].toString();
    if (!type || output.isEmpty() || !type->getDeviceNames(false).contains(output)
        || (input.isNotEmpty() && !type->getDeviceNames(true).contains(input))
        || (!type->hasSeparateInputsAndOutputs() && input != output))
        return "device";

    auto setup = manager.getAudioDeviceSetup();
    const bool different = !online(manager) || driver != manager.getCurrentAudioDeviceType()
        || input != setup.inputDeviceName || output != setup.outputDeviceName;
    if (request["action"].toString() == "connect")
        return connect(manager, driver, input, output);
    if (different) return "device";

    auto* device = manager.getCurrentAudioDevice();
    setup.sampleRate = double(request["sr"]);
    setup.bufferSize = int(request["buf"]);
    setup.useDefaultInputChannels = setup.useDefaultOutputChannels = false;
    if ((!device->getAvailableSampleRates().contains(setup.sampleRate) && setup.sampleRate != device->getCurrentSampleRate())
        || (!device->getAvailableBufferSizes().contains(setup.bufferSize) && setup.bufferSize != device->getCurrentBufferSizeSamples())
        || !parseChannels(request["inMask"], device->getInputChannelNames().size(), setup.inputChannels)
        || !parseChannels(request["outMask"], device->getOutputChannelNames().size(), setup.outputChannels)
        || setup.outputChannels.isZero())
        return "format";
    return manager.setAudioDeviceSetup(setup, true);
}

template <typename T>
var numbers(const Array<T>& values)
{
    Array<var> result;
    for (auto n : values) if (n > 0) result.add(n);
    return result;
}

void describe(AudioDeviceManager& manager, DynamicObject& info, bool full)
{
    const auto setup = manager.getAudioDeviceSetup();
    info.setProperty("driver", manager.getCurrentAudioDeviceType());
    info.setProperty("input", setup.inputDeviceName);
    info.setProperty("output", setup.outputDeviceName);
    info.setProperty("online", online(manager));
    if (full)
    {
        Array<var> drivers;
        for (auto* type : manager.getAvailableDeviceTypes())
        {
            auto* item = new DynamicObject();
            item->setProperty("id", type->getTypeName());
            item->setProperty("separate", type->hasSeparateInputsAndOutputs());
            item->setProperty("inputs", type->getDeviceNames(true));
            item->setProperty("outputs", type->getDeviceNames(false));
            item->setProperty("defaultInput", defaultName(*type, true));
            item->setProperty("defaultOutput", defaultName(*type, false));
            drivers.add(var(item));
        }
        info.setProperty("drivers", drivers);
    }
    if (!online(manager)) return;
    auto* device = manager.getCurrentAudioDevice();
    info.setProperty("sr", device->getCurrentSampleRate());
    info.setProperty("buf", device->getCurrentBufferSizeSamples());
    info.setProperty("inMask", device->getActiveInputChannels().toString(2));
    info.setProperty("outMask", device->getActiveOutputChannels().toString(2));
    info.setProperty("inLatency", device->getInputLatencyInSamples());
    info.setProperty("outLatency", device->getOutputLatencyInSamples());
    info.setProperty("panel", device->hasControlPanel());
    if (!full) return;
    info.setProperty("rates", numbers(device->getAvailableSampleRates()));
    info.setProperty("buffers", numbers(device->getAvailableBufferSizes()));
    info.setProperty("inputNames", device->getInputChannelNames());
    info.setProperty("outputNames", device->getOutputChannelNames());
}
}

StandaloneAudio::StandaloneAudio(juce::AudioDeviceManager& devices, std::atomic<bool>& mute, juce::Value& value,
                                 std::unique_ptr<juce::XmlElement> saved, std::function<void()> saveSettings)
    : manager(devices), muteInput(mute), muteValue(value), savedSetup(std::move(saved)), save(std::move(saveSettings))
{
    manager.addChangeListener(this);
    startTimer(500); // Also cover drivers that stop without a device-list notification.
}

StandaloneAudio::~StandaloneAudio()
{
    stopTimer();
    manager.removeChangeListener(this);
}

void StandaloneAudio::changeListenerCallback(juce::ChangeBroadcaster*)
{
    timerCallback();
}

void StandaloneAudio::timerCallback()
{
    static const auto status = juce::JSON::parse(R"({"action":"status"})");
    handle(status);
}

void StandaloneAudio::setMuted(bool muted)
{
    muteInput = muted;
    if (bool(muteValue.getValue()) != muted) muteValue.setValue(muted);
}

juce::var StandaloneAudio::handle(const juce::var& request)
{
    using namespace juce;
    if (busy) return {}; // Some vendor panels run a nested message loop.
    const ScopedValueSetter<bool> guard(busy, true);
    const auto action = request["action"].toString();
    const bool status = action == "status";
    if (action == "list")
        for (auto* type : manager.getAvailableDeviceTypes()) type->scanForDevices();
    const auto checking = stream.load();
    const auto previous = manager.getAudioDeviceSetup();
    const auto oldDriver = manager.getCurrentAudioDeviceType();
    const bool wasOnline = online(manager);
    const auto before = route(manager);
    const auto explicitSetup = manager.createStateXml();
    const auto* preferred = savedSetup ? savedSetup.get() : explicitSetup.get();
    const bool outputDisabled = preferred && previous.outputDeviceName.isEmpty() && matches(*preferred, before);
    const bool changed = !first && before != lastRoute;
    // The native selector commits a new explicit setup. JUCE's automatic
    // replacement keeps the old XML, even if the new microphone is already live.
    if (first || changed)
        fallback = preferred ? !matches(*preferred, before) : changed;
    const bool mustMute = !wasOnline || changed || (first && (fallback || !preferred));
    setMuted(mustMute || bool(muteValue.getValue()));
    first = false;
    savedSetup.reset();

    String error;
    if (action == "apply" || action == "connect")
    {
        error = apply(manager, request);
        if (error.isEmpty() && !online(manager)) error = "device";
        if (error.isNotEmpty() && wasOnline && !online(manager))
        {
            if (action == "connect" && explicitSetup)
                manager.initialise(2, 2, explicitSetup.get(), false);
            if (manager.getCurrentAudioDeviceType() != oldDriver)
                manager.setCurrentAudioDeviceType(oldDriver, false);
            manager.setAudioDeviceSetup(previous, !fallback);
        }
        if (error.isEmpty()) fallback = false;
    }
    else if (action == "panel" && wasOnline)
    {
        auto* device = manager.getCurrentAudioDevice();
        if (device->hasControlPanel() && device->showControlPanel()
            && device == manager.getCurrentAudioDevice() && route(manager) == before)
        {
            auto setup = previous;
            // A newly created driver reports the vendor's rate and preferred
            // buffer. The pre-dialog device may still cache both old values.
            setup.sampleRate = 0.0;
            setup.bufferSize = 0;
            manager.closeAudioDevice();
            error = manager.setAudioDeviceSetup(setup, !fallback);
            if (error.isEmpty() && !online(manager)) error = "device";
            if (error.isNotEmpty())
            {
                setMuted(true);
                manager.closeAudioDevice();
                manager.setAudioDeviceSetup(previous, !fallback);
            }
        }
    }
    else if (action == "test" && wasOnline) manager.playTestSound();
    else if (action == "monitor" && wasOnline)
    {
        const bool enable = bool(request["enabled"]);
        if (enable && (changed || request["driver"].toString() != oldDriver
            || request["input"].toString() != previous.inputDeviceName
            || request["output"].toString() != previous.outputDeviceName
            || request["inMask"].toString() != before[3] || request["outMask"].toString() != before[4]))
            error = "device";
        else
            setMuted(!enable);
    }

    // "No output" in the native selector is a deliberate choice, not a dropout.
    if (!online(manager) && !outputDisabled)
    {
        setMuted(true);
        fallback = true;
        if (!recoveryAttempted || action == "list")
        {
            recoveryAttempted = true;
            openFallback(manager);
        }
    }
    lastRoute = route(manager);
    if (lastRoute != before) setMuted(true);
    const bool running = online(manager);
    if (running || outputDisabled) recoveryAttempted = false;
    approved = running && !muteInput.load() ? checking : 0;
    if (save && error.isEmpty() && (changed || action == "monitor" || action == "apply"
                                    || action == "connect" || action == "panel"))
        save();
    var result(new DynamicObject());
    auto& info = *result.getDynamicObject();
    info.setProperty("muted", muteInput.load());
    info.setProperty("fallback", fallback);
    info.setProperty("error", error);
    describe(manager, info, !status);
    return result;
}
}
