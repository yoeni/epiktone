#pragma once

#include <juce_core/juce_core.h>
#include <cstddef>
#include <deque>
#include <mutex>
#include <optional>
#include <vector>

namespace epiktone
{
// Hands audio to the page without the JSON bridge, whose text handling blocks the
// message thread for seconds. put() returns a URL that ends in the size; every request
// to it gets the next part, once, from the editor's resource provider. Everything is in memory only. Contract: docs/agents/bridge.md.
class AudioBytes
{
public:
    static constexpr size_t limit = size_t(32) << 20; // of unread bytes; the oldest go first
    static constexpr size_t part = size_t(256) << 10; // WebView2 reads an answer on the message thread
    static constexpr juce::uint32 lifetimeMs = 30000;

    void open();  // a new page: forget what the old one never read
    void close(); // the editor is gone: accept nothing until the next open()

    // Any thread. Empty when closed, empty or too large. `owner` groups what release() drops.
    juce::String put(std::vector<std::byte> bytes, const void* owner);
    void release(const void* owner);

    // Message thread. The next unread part; the last one frees the entry.
    static bool handles(const juce::String& url);
    std::optional<std::vector<std::byte>> take(const juce::String& url);
    // Call only while the page can receive events: the clock of an entry starts at the
    // first call after a read or put(), so a result that waits for a hidden page is not lost.
    void expire(juce::uint32 now);

private:
    struct Entry
    {
        juce::String id;
        const void* owner;
        std::vector<std::byte> bytes;
        size_t read = 0;
        std::optional<juce::uint32> since;
    };
    std::mutex lock;
    std::deque<Entry> entries;
    bool closed = false;
};

// The other direction: the page sends a WAV as Base64 pieces, because one long message
// blocks the message thread for half a second. Message thread only.
class AudioUpload
{
public:
    void clear() { audio.reset(); broken = false; }
    void add(const juce::String& base64);
    // The whole upload, or nothing when it is not exactly `size` bytes. Forgets it either way.
    juce::MemoryBlock take(juce::int64 size);

private:
    juce::MemoryOutputStream audio;
    bool broken = false; // a piece was unreadable or exceeded AudioBytes::limit
};
}
