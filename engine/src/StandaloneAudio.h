#pragma once

#include "HostHooks.h"
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_data_structures/juce_data_structures.h>

namespace epiktone
{
// Message-thread controller. Only the Standalone wrapper owns an audio device.
class StandaloneAudio final : public DeviceSession, private juce::ChangeListener, private juce::Timer
{
public:
    StandaloneAudio(juce::AudioDeviceManager&, std::atomic<bool>&, juce::Value&,
                    std::unique_ptr<juce::XmlElement> saved, std::function<void()> saveSettings);
    ~StandaloneAudio() override;
    juce::var handle(const juce::var& request) override;

private:
    void changeListenerCallback(juce::ChangeBroadcaster*) override;
    void timerCallback() override;
    void setMuted(bool);

    juce::AudioDeviceManager& manager;
    std::atomic<bool>& muteInput;
    juce::Value& muteValue;
    std::unique_ptr<juce::XmlElement> savedSetup;
    std::function<void()> save;
    bool first = true, fallback = false, recoveryAttempted = false, busy = false;
    juce::StringArray lastRoute;
};
}
