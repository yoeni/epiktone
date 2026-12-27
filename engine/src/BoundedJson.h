#pragma once

#include <juce_core/juce_core.h>

namespace epiktone
{
// Deepest nesting accepted from files and hosts. Real presets are 4 to 6 levels deep.
// A project may go deeper than a preset, because it wraps the other slot's rig in
// `editor.other`: a preset that loads must also survive a project save.
constexpr int maxPresetDepth = 32;
constexpr int maxStateDepth = 64;

// JUCE parses, copies, prints and frees nested JSON recursively, so a small file can
// overflow the host's stack. This reads strings exactly as juce::JSON does: single or
// double quotes, and a backslash always hides the next character. JUCE also takes any
// character after a minus as a digit, even a quote, so only a real digit may follow one.
inline bool jsonWithinDepth(const juce::String& text, int limit)
{
    int depth = 0;
    juce::juce_wchar quote = 0;
    for (auto p = text.getCharPointer(); auto c = p.getAndAdvance();)
    {
        if (quote != 0)
        {
            if (c == quote) quote = 0;
            else if (c == '\\' && p.getAndAdvance() == 0) break;
        }
        else if (c == '"' || c == '\'') quote = c;
        else if (c == '-') { if (!p.findEndOfWhitespace().isDigit()) return false; }
        else if (c == '[' || c == '{') { if (++depth > limit) return false; }
        else if (c == ']' || c == '}') --depth;
    }
    return true;
}

// Void for text that is nested too deeply, as for any other broken JSON.
inline juce::var parseBoundedJson(const juce::String& text, int limit)
{
    return jsonWithinDepth(text, limit) ? juce::JSON::parse(text) : juce::var();
}
}
