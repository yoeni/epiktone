#pragma once

#include <juce_core/juce_core.h>
#include <atomic>
#include <memory>

namespace epiktone
{

void (*& openAudioSettingsHook())();

// Each device start invalidates the previous approval before any audio runs.
// A delayed message-thread check must never approve a newer stream.
class DeviceSession
{
public:
    virtual ~DeviceSession() = default;
    virtual juce::var handle(const juce::var&) = 0;
    void invalidate() noexcept { ++stream; }
    bool ready() const noexcept { return approved.load() == stream.load(); }

protected:
    std::atomic<unsigned> stream { 1 }, approved { 0 };
};

using DeviceHook = std::unique_ptr<DeviceSession> (*)();
DeviceHook& audioDeviceHook();

}
