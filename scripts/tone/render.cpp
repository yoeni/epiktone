// Offline batch renderer for the tone benchmark: a 48 kHz mono DI through
// the real engine/src/Chain.h. Built and called by scripts/tone/renderer.mjs.
//
//   render <threads>
//   stdin:  "<samples> <jobs>\n", one line of "<field> <value> ..." per job, then
//           the DI as raw mono float32
//   stdout: interleaved stereo float32, job after job
// Pipes instead of files: a virus scanner made temporary files the slow part.
#include "Chain.h"

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <memory>
#include <sstream>
#include <string>
#include <thread>
#include <xmmintrin.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

using namespace epiktone;

namespace
{
constexpr double rate = 48000.;
constexpr int blockSize = 128, taps = 2048;

// Same sequence as juce::Random, so the impulse equals factoryImpulse in
// CabinetIR.cpp without a JUCE build.
struct Random
{
    std::int64_t seed;
    float next()
    {
        seed = std::int64_t((std::uint64_t(seed) * 0x5deece66dULL + 11) & 0xffffffffffffULL);
        const float v = float(std::uint32_t(seed >> 16)) / (float(0xffffffffu) + 1.f);
        return std::min(v, 1.f - std::numeric_limits<float>::epsilon());
    }
};

// The factory impulse as a direct convolution. Both channels are equal up to
// the cabinet in the default order, so one is enough.
struct Cabinet final : CabinetFilter
{
    std::vector<float> reversed, history, out;
    const float* pointers[2];

    explicit Cabinet(int model) : reversed(taps), history(taps - 1 + blockSize), out(blockSize), pointers { out.data(), out.data() }
    {
        constexpr double decayMs[] { 28., 57., 39., 22., 48. };
        Random random { 7421 + model };
        reversed[taps - 1] = 0.94f;
        for (int i = 1; i < taps; ++i)
        {
            const double envelope = std::exp(-1000. * i / rate / decayMs[model]);
            const float diffuse = (random.next() - 0.5f) * 0.013f;
            reversed[size_t(taps - 1 - i)] = float(envelope * diffuse * std::sqrt(48000. / rate));
        }
    }
    void reset() noexcept override { std::fill(history.begin(), history.end(), 0.f); }
    const float* const* render(const float* left, const float*, int n) noexcept override
    {
        std::copy(left, left + n, history.begin() + taps - 1);
        std::fill(out.begin(), out.end(), 0.f);
        float* y = out.data();
        for (int k = 0; k < taps; ++k) // tap by tap: the inner loop vectorises
        {
            const float gain = reversed[size_t(k)];
            const float* x = history.data() + k;
            for (int i = 0; i < n; ++i) y[i] += gain * x[i];
        }
        std::copy(history.begin() + n, history.begin() + n + taps - 1, history.begin());
        return pointers;
    }
};

void put(float& field, float v) { field = v; }
void put(int& field, float v) { field = int(v); }
void put(bool& field, float v) { field = v > 0.f; }

bool setField(ChainState& s, const std::string& name, float v)
{
// Generated from EpiktoneProcessor::readState by renderer.mjs.
#define FIELD(member) if (name == #member) { put(s.member, v); return true; }
#include "fields.inc"
#undef FIELD
    return false;
}

std::vector<float> run(const std::vector<float>& input, const ChainState& state)
{
    _mm_setcsr(_mm_getcsr() | 0x8040); // flush denormals, as processBlock does
    // Run on by the chain's latency and drop it, so output lines up with input.
    // prepare() makes the first block start on its settings, without fades.
    const size_t n = input.size(), late = size_t(latencySamples(state, rate));
    std::vector<float> left = input, scratch(blockSize);
    left.resize(n + late);
    auto right = left;
    auto chain = std::make_unique<Chain>();
    chain->prepare(rate);
    Cabinet cabinet(std::max(0, std::min(4, state.cabModel)));
    chain->setCabinetFilter(&cabinet);
    for (size_t at = 0; at < n + late; at += blockSize)
        processGuitarStereo(*chain, &left[at], &right[at], int(std::min(size_t(blockSize), n + late - at)), 1,
                            state, scratch.data(), nullptr);
    std::vector<float> both(2 * n);
    for (size_t i = 0; i < n; ++i) { both[2 * i] = left[i + late]; both[2 * i + 1] = right[i + late]; }
    return both;
}
}

int main(int argc, char** argv)
{
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    size_t samples = 0, count = 0;
    std::string line;
    std::getline(std::cin, line);
    std::istringstream(line) >> samples >> count;
    std::vector<ChainState> jobs(count);
    for (auto& state : jobs)
    {
        std::getline(std::cin, line);
        std::istringstream words(line);
        std::string name;
        for (float value; words >> name >> value;)
            if (!setField(state, name, value))
            {
                std::cerr << "unknown field " << name << '\n';
                return 2;
            }
    }
    std::vector<float> input(samples);
    std::cin.read(reinterpret_cast<char*>(input.data()), std::streamsize(samples * sizeof(float)));
    if (!std::cin || jobs.empty()) return 1;
    std::vector<std::vector<float>> outputs(count);
    std::atomic<size_t> next { 0 };
    std::vector<std::thread> pool;
    for (int t = 0; t < std::max(1, argc > 1 ? std::atoi(argv[1]) : 1); ++t)
        pool.emplace_back([&] { for (size_t i; (i = next++) < count;) outputs[i] = run(input, jobs[i]); });
    for (auto& thread : pool) thread.join();
    for (const auto& output : outputs)
        std::cout.write(reinterpret_cast<const char*>(output.data()), std::streamsize(output.size() * sizeof(float)));
    return std::cout.flush() ? 0 : 3;
}
