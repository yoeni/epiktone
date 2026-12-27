#pragma once

#include "Chain.h"
#include <juce_core/juce_core.h>
#include <atomic>
#include <condition_variable>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>

class EpiktoneProcessor;

namespace epiktone
{
// "Play the riff": records the dry guitar, renders it through any tone offline and
// builds a corrected cabinet. Contract: docs/agents/analysis.md. The recording lives
// only in memory. Nothing here touches the live chain.
class Riff
{
public:
    explicit Riff(EpiktoneProcessor& owner) : processor(owner) {}
    ~Riff();

    // Control side. Replies carry the request's token and are fetched with collect().
    void handle(const juce::var& request);
    std::vector<juce::var> collect();
    juce::var status(); // hostMeters.riff, or void when there is nothing to show

    void prepare(double sampleRate); // a device start or stop ends a recording
    void release();
    void hide();  // no visible indicator: stop and delete an unfinished recording
    void close(); // the editor is gone: delete everything and cancel all work

    // Audio thread: copy into memory that is already there.
    void capture(const float* mono, int n, bool offline) noexcept;
    void interrupt() noexcept; // the stream went silent under the recording

private:
    struct Take
    {
        juce::String id;
        double rate = 0.;
        int capacity = 0;
        std::unique_ptr<float[]> data;
        std::atomic<int> written { 0 };
        std::atomic<float> peak { 0.f };
        std::atomic<bool> clipped { false }, broken { false };
        bool stopped = false;
        bool full() const { return written.load(std::memory_order_acquire) == capacity; }
    };
    using Cancel = std::shared_ptr<std::atomic<bool>>;
    struct Job
    {
        juce::var token;
        const char* error;
        std::function<juce::var(const std::atomic<bool>&)> work; // void = failed
    };

    juce::var start(const juce::var& request);
    void enqueue(const juce::var& token, const char* error, std::function<juce::var(const std::atomic<bool>&)> work);
    void reply(juce::var result, const juce::var& token);
    void abort(const char* reason);
    void detach();
    void cancelJobs();
    void run();

    EpiktoneProcessor& processor;

    // Guards the control side only. The audio thread uses the atomics below.
    std::recursive_mutex control;
    std::shared_ptr<Take> take;
    juce::var aborted;
    double rate = 0.; // 0 while no stream is prepared

    std::atomic<Take*> active { nullptr };
    std::atomic<bool> inside { false };

    std::mutex jobLock;
    std::condition_variable wake;
    std::deque<Job> jobs;
    std::vector<juce::var> replies;
    Cancel cancelled = std::make_shared<std::atomic<bool>>(false);
    bool quit = false;
    std::thread worker;
};
}
