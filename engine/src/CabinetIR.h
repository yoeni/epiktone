#pragma once

#include "Chain.h"
#include <juce_core/juce_core.h>
#include <atomic>
#include <vector>

namespace epiktone
{
constexpr size_t maxIrBytes = 2 * 1024 * 1024;
bool validCabinetWav(const juce::MemoryBlock& wav);
int factoryCabinet(const juce::String& id); // index of the built-in profile, or -1
juce::MemoryBlock floatWav(const float* const* channels, int numChannels, int frames, double rate);

// The base cabinet as the engine hears it, convolved with `fir`: at most 8192
// samples at `rate`. Null WAV = factory profile `model`. Empty on failure.
juce::MemoryBlock correctedCabinet(int model, const juce::MemoryBlock* wav, double rate,
                                   const std::vector<float>& fir, const std::atomic<bool>& cancel);

// Called on the control side, never from processBlock. Null WAV = factory profile.
std::unique_ptr<CabinetFilter> makeCabinetFilter(const ChainState& state, double rate,
                                                int blockSize, const juce::MemoryBlock* wav);
}
