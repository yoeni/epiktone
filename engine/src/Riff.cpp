#include "Riff.h"
#include "CabinetIR.h"
#include "PluginProcessor.h"

#include <algorithm>
#include <cmath>
#include <new>

namespace epiktone
{
namespace
{
constexpr double maxSeconds = 30.;
constexpr int maxSamples = 16 * 1024 * 1024; // 64 MiB, reached only above 500 kHz
constexpr int maxFir = 16384;
constexpr size_t maxJobs = 4;
constexpr juce::uint32 renderBudgetMs = 60000;

double decibels(double x) { return 20. * std::log10(std::max(x, 1.e-6)); }

juce::var object(std::initializer_list<std::pair<const char*, juce::var>> items)
{
    auto* result = new juce::DynamicObject();
    for (const auto& item : items) result->setProperty(item.first, item.second);
    return juce::var(result);
}

bool isNumber(const juce::var& value)
{
    return (value.isInt() || value.isInt64() || value.isDouble()) && std::isfinite(double(value));
}

juce::var measure(const juce::String& id, const float* data, int frames, double rate)
{
    float peak = 0.f;
    int clipped = 0;
    for (int i = 0; i < frames; ++i)
    {
        const float a = std::abs(data[i]);
        peak = std::max(peak, a);
        clipped += a >= 0.999f;
    }
    // Levels of 50 ms frames: the loud ones are playing, the quiet ones are noise.
    const int size = std::max(1, std::min(frames, int(rate * 0.05)));
    std::vector<double> levels;
    for (int at = 0; at + size <= frames; at += size)
    {
        double sum = 0.;
        for (int i = at; i < at + size; ++i) sum += double(data[i]) * data[i];
        levels.push_back(std::sqrt(sum / size));
    }
    std::sort(levels.begin(), levels.end());
    auto level = [&](double part) {
        return decibels(levels.empty() ? 0. : levels[size_t(std::lround(part * double(levels.size() - 1)))]);
    };
    return object({ { "takeId", id }, { "sampleRate", rate }, { "durationSec", frames / rate },
                    { "peakDb", decibels(peak) }, { "activeDb", level(0.95) }, { "noiseDb", level(0.05) },
                    { "clipRatio", frames ? double(clipped) / frames : 0. } });
}

// Whole-number decimation to at most 48 kHz with a centred, linear-phase filter.
std::vector<float> decimate(const std::vector<float>& in, int factor, const std::atomic<bool>& cancel)
{
    const int half = 32 * factor;
    std::vector<float> taps(size_t(half) + 1);
    auto bessel = [](double x) {
        double sum = 1., term = 1.;
        for (int i = 1; i < 40; ++i) sum += term *= (x / (2. * i)) * (x / (2. * i));
        return sum;
    };
    const double cutoff = 0.92 / factor;
    double total = 0.;
    for (int k = 0; k <= half; ++k)
    {
        const double x = juce::MathConstants<double>::pi * cutoff * k, r = double(k) / half;
        const double h = cutoff * (k ? std::sin(x) / x : 1.) * bessel(8. * std::sqrt(1. - r * r));
        taps[size_t(k)] = float(h);
        total += k ? 2. * h : h;
    }
    for (auto& t : taps) t = float(t / total);
    const int n = int(in.size());
    std::vector<float> out(size_t((n + factor - 1) / factor));
    for (size_t i = 0; i < out.size(); ++i)
    {
        if ((i & 4095) == 0 && cancel) return {};
        const int centre = int(i) * factor;
        float sum = taps[0] * in[size_t(centre)];
        for (int k = 1; k <= half; ++k)
            sum += taps[size_t(k)] * ((centre >= k ? in[size_t(centre - k)] : 0.f)
                                    + (centre + k < n ? in[size_t(centre + k)] : 0.f));
        out[i] = sum;
    }
    return out;
}

// The same code as the live path, on a chain of its own.
std::vector<std::byte> renderTake(const float* dry, int frames, double rate, ChainState state,
                                  const juce::MemoryBlock* wav, const std::atomic<bool>& cancel)
{
    constexpr int block = Chain::maxChunk;
    const auto started = juce::Time::getMillisecondCounter();
    state.tunerListen = state.tunerMuted = state.outputMuted = false;
    auto cabinet = makeCabinetFilter(state, rate, block, wav);
    if (!cabinet) return {};
    auto chain = std::make_unique<Chain>();
    chain->prepare(rate);
    chain->setCabinetFilter(cabinet.get());

    juce::ScopedNoDenormals noDenormals;
    const int latency = latencySamples(state, rate);
    std::vector<float> out(size_t(frames), 0.f);
    std::array<float, block> left, right, scratch;
    for (int at = 0; at < frames + latency; at += block)
    {
        if (cancel || juce::Time::getMillisecondCounter() - started > renderBudgetMs) return {};
        const int count = std::min(block, frames + latency - at);
        for (int i = 0; i < count; ++i) left[size_t(i)] = at + i < frames ? dry[at + i] : 0.f;
        right.fill(0.f);
        processGuitarStereo(*chain, left.data(), right.data(), count, 1, state, scratch.data(), nullptr);
        for (int i = 0; i < count; ++i)
            if (const int to = at + i - latency; to >= 0) out[size_t(to)] = 0.5f * (left[size_t(i)] + right[size_t(i)]);
    }
    const int factor = std::max(1, int(std::ceil(rate / 48000. - 1.e-6)));
    if (factor > 1) out = decimate(out, factor, cancel);
    if (out.empty() || cancel) return {};
    const float* channels[] { out.data() };
    const auto file = floatWav(channels, 1, int(out.size()), rate / factor);
    const auto* bytes = static_cast<const std::byte*>(file.getData());
    return { bytes, bytes + file.getSize() };
}
}

Riff::~Riff()
{
    close();
    {
        const std::lock_guard<std::mutex> lock(jobLock);
        quit = true;
    }
    wake.notify_all();
    if (worker.joinable()) worker.join();
}

void Riff::capture(const float* mono, int n, bool offline) noexcept
{
    inside.store(true);
    if (auto* t = active.load())
    {
        if (offline) t->broken = true;
        else if (!t->broken)
        {
            const int at = t->written.load(std::memory_order_relaxed);
            const int count = std::min(n, t->capacity - at);
            float peak = t->peak.load(std::memory_order_relaxed);
            for (int i = 0; i < count; ++i)
            {
                t->data[size_t(at + i)] = mono[i];
                peak = std::max(peak, std::abs(mono[i]));
            }
            t->peak.store(peak, std::memory_order_relaxed);
            if (peak >= 0.999f) t->clipped = true;
            t->written.store(at + count, std::memory_order_release);
        }
    }
    inside.store(false);
}

void Riff::interrupt() noexcept
{
    inside.store(true);
    if (auto* t = active.load()) t->broken = true;
    inside.store(false);
}

// After this the audio thread cannot reach the take. Only this side ever waits,
// and at most for the copy of one block.
void Riff::detach()
{
    active.store(nullptr);
    while (inside.load()) std::this_thread::yield();
}

void Riff::abort(const char* reason)
{
    if (!take || take->stopped) return;
    detach();
    aborted = object({ { "takeId", take->id }, { "state", "aborted" }, { "reason", reason },
                       { "seconds", take->written.load() / take->rate }, { "peakDb", -90. },
                       { "clipped", take->clipped.load() } });
    take.reset();
}

void Riff::prepare(double sampleRate)
{
    const std::lock_guard<std::recursive_mutex> lock(control);
    if (take && !take->full()) abort("device");
    rate = sampleRate;
}

void Riff::release()
{
    const std::lock_guard<std::recursive_mutex> lock(control);
    if (take && !take->full()) abort("device");
    rate = 0.;
}

void Riff::hide()
{
    const std::lock_guard<std::recursive_mutex> lock(control);
    abort("hidden");
}

void Riff::close()
{
    const std::lock_guard<std::recursive_mutex> lock(control);
    detach();
    cancelJobs();
    take.reset();
    aborted = juce::var();
    const std::lock_guard<std::mutex> guard(jobLock);
    replies.clear();
}

juce::var Riff::status()
{
    const std::lock_guard<std::recursive_mutex> lock(control);
    if (take && !take->stopped)
    {
        const bool full = take->full();
        if (!full && (take->broken || !processor.hearsInput())) abort("device");
        else
            return object({ { "takeId", take->id }, { "state", full ? "full" : "recording" },
                            { "seconds", take->written.load() / take->rate },
                            { "peakDb", std::max(-90., decibels(take->peak.exchange(0.f))) },
                            { "clipped", take->clipped.load() } });
    }
    return aborted;
}

juce::var Riff::start(const juce::var& request)
{
    const auto error = [](const char* code) { return object({ { "error", code } }); };
    if (!isNumber(request["maxSeconds"])) return error("riffFailed");
    if (take && !take->stopped && !take->full()) return error("riffBusy");
    if (rate <= 0. || !processor.hearsInput()) return error("riffInput");
    const double seconds = juce::jlimit(1., maxSeconds, double(request["maxSeconds"]));
    detach();
    cancelJobs();
    take.reset();
    aborted = juce::var();
    auto next = std::make_shared<Take>();
    next->id = juce::Uuid().toString();
    next->rate = rate;
    next->capacity = int(std::min(double(maxSamples), seconds * rate));
    // Zeroing also maps the pages, so the audio thread never faults them in.
    next->data.reset(new (std::nothrow) float[size_t(next->capacity)] {});
    if (!next->data) return error("riffMemory");
    take = std::move(next);
    active.store(take.get());
    return object({ { "takeId", take->id } });
}

void Riff::handle(const juce::var& request)
{
    const auto token = request["token"];
    const auto fail = [&](const char* code) { reply(object({ { "error", code } }), token); };
    if (!request.isObject() || !request["action"].isString()) return fail("riffFailed");
    const auto action = request["action"].toString();
    const std::lock_guard<std::recursive_mutex> lock(control);

    if (action == "start") return reply(start(request), token);
    if (action == "correct")
    {
        const auto id = request["irId"].toString();
        const auto* fir = request["fir"].getArray();
        const double at = isNumber(request["sampleRate"]) ? double(request["sampleRate"]) : 0.;
        const int model = factoryCabinet(id);
        juce::String ignored;
        auto wav = std::make_shared<juce::MemoryBlock>();
        if (!request["irId"].isString() || !request["name"].isString() || !(at >= 8000. && at <= 384000.)
            || fir == nullptr || fir->isEmpty() || fir->size() > maxFir
            || (model < 0 && !processor.copyCabinet(id, ignored, *wav))) return fail("riffCabinet");
        std::vector<float> taps;
        for (const auto& x : *fir)
        {
            if (!isNumber(x) || std::abs(double(x)) > 64.) return fail("riffCabinet");
            taps.push_back(float(x));
        }
        auto name = request["name"].toString().trim().substring(0, 255);
        if (name.isEmpty()) name = "Cabinet.wav";
        return enqueue(token, "riffCabinet", [this, wav, model, at, name, taps = std::move(taps)](const std::atomic<bool>& cancel) {
            auto corrected = correctedCabinet(model, model < 0 ? wav.get() : nullptr, at, taps, cancel);
            if (corrected.isEmpty() || cancel) return juce::var();
            const auto made = processor.importCabinet(name, std::move(corrected));
            return made.isEmpty() ? juce::var() : object({ { "irId", made }, { "name", name } });
        });
    }

    const bool known = take && request["takeId"].isString() && request["takeId"].toString() == take->id;
    if (action == "discard")
    {
        // Repeating it, or naming an older take, changes nothing.
        if (known)
        {
            detach();
            cancelJobs();
            take.reset();
        }
        else if (aborted["takeId"] == request["takeId"]) aborted = juce::var();
        return reply(object({}), token);
    }
    if (action == "stop")
    {
        if (!known || (!take->full() && take->broken)) return fail("riffTake");
        detach();
        take->stopped = true;
        return enqueue(token, "riffTake", [held = take](const std::atomic<bool>&) {
            return measure(held->id, held->data.get(), held->written, held->rate);
        });
    }
    if (action == "render")
    {
        if (!known || !take->stopped) return fail("riffTake");
        const auto state = request["state"];
        const auto id = state["irId"].toString();
        juce::String ignored;
        auto wav = std::make_shared<juce::MemoryBlock>();
        if (!state["values"].isObject() || !state["irId"].isString() || take->written == 0) return fail("riffRender");
        const auto next = EpiktoneProcessor::readState(state);
        if (next.cabUserIR && !processor.copyCabinet(id, ignored, *wav)) return fail("riffRender");
        return enqueue(token, "riffRender", [this, held = take, next, wav](const std::atomic<bool>& cancel) {
            const auto url = processor.audioBytes().put(
                renderTake(held->data.get(), held->written, held->rate, next, next.cabUserIR ? wav.get() : nullptr, cancel), this);
            return url.isEmpty() ? juce::var() : object({ { "wavUrl", url } });
        });
    }
    fail("riffFailed");
}

std::vector<juce::var> Riff::collect()
{
    const std::lock_guard<std::mutex> lock(jobLock);
    return std::exchange(replies, {});
}

void Riff::reply(juce::var result, const juce::var& token)
{
    result.getDynamicObject()->setProperty("token", token);
    const std::lock_guard<std::mutex> lock(jobLock);
    replies.push_back(std::move(result));
}

void Riff::enqueue(const juce::var& token, const char* error, std::function<juce::var(const std::atomic<bool>&)> work)
{
    {
        const std::lock_guard<std::mutex> lock(jobLock);
        if (jobs.size() < maxJobs)
        {
            jobs.push_back({ token, error, std::move(work) });
            if (!worker.joinable()) worker = std::thread([this] { run(); });
            wake.notify_all();
            return;
        }
    }
    reply(object({ { "error", error } }), token);
}

// The running job sees its flag; waiting ones fail at once.
void Riff::cancelJobs()
{
    const std::lock_guard<std::mutex> lock(jobLock);
    cancelled->store(true);
    cancelled = std::make_shared<std::atomic<bool>>(false);
    for (const auto& job : jobs) replies.push_back(object({ { "error", job.error }, { "token", job.token } }));
    jobs.clear();
    processor.audioBytes().release(this);
}

void Riff::run()
{
    std::unique_lock<std::mutex> lock(jobLock);
    for (;;)
    {
        wake.wait(lock, [this] { return quit || !jobs.empty(); });
        if (quit) return;
        auto job = std::move(jobs.front());
        jobs.pop_front();
        const auto cancel = cancelled;
        lock.unlock();
        juce::var result;
        try { result = job.work(*cancel); }
        catch (const std::bad_alloc&) {}
        // After the flag is set nobody reads this result; cancelJobs() dropped the earlier ones.
        if (*cancel) processor.audioBytes().release(this);
        if (*cancel || !result.isObject()) result = object({ { "error", job.error } });
        reply(result, job.token);
        job = {}; // frees the take before the next wait
        lock.lock();
    }
}
}
