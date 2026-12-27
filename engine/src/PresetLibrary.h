#pragma once

#include <juce_core/juce_core.h>

class EpiktoneProcessor;

namespace epiktone
{
// Control-side only. The editor supplies a chooser result for import/export;
// library operations accept opaque IDs, never paths from the web view.
class PresetLibrary
{
public:
    explicit PresetLibrary(juce::File directory = juce::File::getSpecialLocation(
        juce::File::userApplicationDataDirectory).getChildFile("Epiktone").getChildFile("Presets"))
        : root(std::move(directory)) {}

    juce::var run(EpiktoneProcessor&, const juce::var& request, const juce::File& chosen = {}) const;

private:
    juce::File root;
};
}
