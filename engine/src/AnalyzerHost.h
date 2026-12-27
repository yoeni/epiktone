#pragma once

#include <juce_core/juce_core.h>
#include <atomic>
#include <functional>
#include <memory>
#include <mutex>

namespace epiktone
{

/** Runs the optional local analyzer (extractor/extract_tone.py) and its setup.

    Each editor owns one host and each host owns its own helper process on its own
    port, so two windows, a DAW and the Standalone never share or stop each other's
    work. The process sits in a Windows job object: it ends with this object, and
    also when the application crashes.

    begin() and stop() return at once and may be called from the message thread.
    start(), extract() and install() block; call them from a worker with the ticket
    begin() returned. A newer begin() or stop() makes them return "cancelled". */
class AnalyzerHost
{
public:
    struct Outcome
    {
        juce::String error;   // empty on success, otherwise an error.<code> text of i18n.js
        juce::String detail;
        bool canInstall = false;
    };

    struct Progress
    {
        juce::String stage;   // refStage.<stage> in i18n.js
        juce::String item;
        int percent = -1;
    };

    using ProgressCallback = std::function<void(const Progress&)>;   // called from another thread

    AnalyzerHost(juce::File moduleDirectory, juce::File stateDirectory);
    ~AnalyzerHost();

    static juce::File defaultStateDirectory();

    int begin();
    void stop(bool closing = false);

    Outcome start(int ticket, ProgressCallback);
    juce::var extract(int ticket, const juce::MemoryBlock& wav);
    Outcome install(int ticket, ProgressCallback);

private:
    class Child;

    static juce::var post(const Child&, const juce::MemoryBlock& wav, const std::function<bool()>& wanted);
    juce::File findPython() const;
    bool isCurrent(int ticket) const noexcept { return ticket == current.load(); }
    std::shared_ptr<Child> launch(int ticket, const juce::StringArray& command, ProgressCallback, bool& started);
    std::shared_ptr<Child> childFor(int ticket);
    void finish(const std::shared_ptr<Child>&);

    const juce::File module, state;
    std::mutex lock;                // guards child and changes of current
    std::shared_ptr<Child> child;
    std::atomic<int> current { 0 };
    std::atomic<bool> shuttingDown { false };
};

} // namespace epiktone
