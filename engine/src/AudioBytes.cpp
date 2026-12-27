#include "AudioBytes.h"
#include <juce_gui_extra/juce_gui_extra.h>
#include <algorithm>
#include <random>

namespace epiktone
{
namespace
{
constexpr auto folder = "/audio/";

juce::String unguessableId()
{
    std::random_device random; // the system's cryptographic generator on Windows
    juce::String id;
    for (int i = 0; i < 4; ++i) id << juce::String::toHexString(int(random())).paddedLeft('0', 8);
    return id;
}

template <typename Entries, typename Test>
void drop(Entries& entries, Test test)
{
    entries.erase(std::remove_if(entries.begin(), entries.end(), test), entries.end());
}
}

void AudioBytes::open()
{
    const std::lock_guard<std::mutex> guard(lock);
    entries.clear();
    closed = false;
}

void AudioBytes::close()
{
    const std::lock_guard<std::mutex> guard(lock);
    entries.clear();
    closed = true;
}

juce::String AudioBytes::put(std::vector<std::byte> bytes, const void* owner)
{
    if (bytes.empty() || bytes.size() > limit) return {};
    const auto id = unguessableId() + "/" + juce::String(juce::uint64(bytes.size()));
    const std::lock_guard<std::mutex> guard(lock);
    if (closed) return {};
    size_t total = bytes.size();
    for (const auto& entry : entries) total += entry.bytes.size();
    for (; total > limit; entries.pop_front()) total -= entries.front().bytes.size();
    entries.push_back({ id, owner, std::move(bytes), 0, {} });
    return juce::WebBrowserComponent::getResourceProviderRoot().trimCharactersAtEnd("/") + folder + id;
}

void AudioBytes::release(const void* owner)
{
    const std::lock_guard<std::mutex> guard(lock);
    drop(entries, [owner](const Entry& entry) { return entry.owner == owner; });
}

bool AudioBytes::handles(const juce::String& url)
{
    return url.contains(folder);
}

std::optional<std::vector<std::byte>> AudioBytes::take(const juce::String& url)
{
    const auto id = url.fromFirstOccurrenceOf(folder, false, false);
    const std::lock_guard<std::mutex> guard(lock);
    const auto found = std::find_if(entries.begin(), entries.end(), [&](const Entry& entry) { return entry.id == id; });
    if (found == entries.end()) return {};
    const auto from = found->bytes.begin() + std::ptrdiff_t(found->read);
    const auto count = std::min(part, found->bytes.size() - found->read);
    std::vector<std::byte> next(from, from + std::ptrdiff_t(count));
    found->read += count;
    found->since.reset();
    if (found->read == found->bytes.size()) entries.erase(found);
    return next;
}

void AudioBytes::expire(juce::uint32 now)
{
    const std::lock_guard<std::mutex> guard(lock);
    drop(entries, [now](Entry& entry) {
        if (!entry.since) entry.since = now;
        return now - *entry.since > lifetimeMs;
    });
}

void AudioUpload::add(const juce::String& base64)
{
    if (broken) return;
    broken = audio.getDataSize() + base64.length() / 4 * 3 > AudioBytes::limit
             || !juce::Base64::convertFromBase64(audio, base64);
    if (broken) audio.reset();
}

juce::MemoryBlock AudioUpload::take(juce::int64 size)
{
    juce::MemoryBlock all;
    if (!broken && size > 0 && juce::int64(audio.getDataSize()) == size) all = audio.getMemoryBlock();
    clear();
    return all;
}
}
