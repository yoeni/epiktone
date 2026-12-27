#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <vector>

// Parameter-driven guitar chain. The knob names match the React pedals.
// Supports dynamic module ordering (chainOrder), dual-mic cab shaping (micA/micB/micBlend),
// and live DSP telemetry (compressor gain reduction in dB + noise gate open/gain state).

namespace epiktone
{

// Module indices matching PEDALS order:
// 0=gate, 1=comp, 2=drive, 3=amp, 4=cab, 5=chorus, 6=delay, 7=reverb
constexpr int kNumModules = 8;

struct ChainState
{
    float inTrimDb = 0.f;
    float outGainDb = 0.f;
    float gateThresh = -54.f;
    float gateAttack = 1.5f;
    float gateRelease = 85.f;
    float gateHold = 25.f;
    float compThresh = -18.f;
    float compRatio = 3.5f;
    float compAttack = 14.f;
    float compBlend = 70.f;
    float compMakeup = 3.5f;
    float driveAmt = 32.f;
    float driveTone = 56.f;
    float driveLow = 110.f;
    float driveLevel = 64.f;
    float ampGain = 42.f;
    float ampBass = 52.f;
    float ampMid = 48.f;
    float ampTreble = 62.f;
    float ampPresence = 55.f;
    float ampMaster = 72.f;
    float cabLow = 80.f;
    float cabHigh = 9400.f;
    float cabMix = 100.f;
    float cabRoom = 18.f;
    // Dual-mic 12" cone stage coordinates (0=dust cap center .. 1=paper cone edge, dist 0=close .. 1=far)
    float cabMicAAxis = 0.22f;
    float cabMicADist = 0.18f;
    float cabMicBAxis = 0.64f;
    float cabMicBDist = 0.36f;
    float cabMicBlend = 35.f; // 0% = Mic A (DYN 57), 100% = Mic B (RIB 121)
    float chorusRate = 0.8f;
    float chorusDepth = 46.f;
    float chorusMix = 38.f;
    float chorusWidth = 85.f;
    float delayTime = 430.f;
    float delayFb = 38.f;
    float delayMix = 26.f;
    float delayDamp = 4800.f;
    float revDecay = 3.8f;
    float revMix = 32.f;
    float revPredelay = 24.f;
    float revDamp = 42.f;
    int ampChannel = 0;
    std::array<int, kNumModules> order { { 0, 1, 2, 3, 4, 5, 6, 7 } };
    bool gateOn = true;
    bool compOn = false;
    bool driveOn = false;
    bool ampOn = true;
    bool cabOn = true;
    bool chorusOn = false;
    bool delayOn = false;
    bool reverbOn = false;
    bool tight = false;
    bool bright = false;
    bool phaseInvert = false;
    bool tunerMuted = false;
    bool bypass = false;
    bool tunerListen = false;
    bool outputMuted = false;
    int gateMode = 0;
    int compMode = 0;
    int driveMode = 0;
    int cabMode = 0;
    int chorusMode = 0;
    int delayMode = 0;
    int revMode = 0;
    int cabModel = 0;
    int cabVoice = -1; // factory voicing for a user IR; -1 = neutral
    bool cabHiRes = false;
    bool cabUserIR = false;
    bool gateHissCut = false;
    bool gateLookahead = false;
    bool compScHpf = false;
    bool compAir = false;
    bool driveFat = false;
    bool driveHiVolt = false;
    bool chorusWarm = false;
    bool chorusWide = false;
    bool delayDucking = false;
    bool revPreHpf = false;
    bool revFreeze = false;
    float gateHysteresis = 4.3f;
    float gateRange = 86.f;
    float compRelease = 205.f;
    float driveMidHump = 54.f;
    float driveCleanMix = 12.f;
    float cabLevel = 0.f;
    float chorusTone = 62.f;
    float chorusPredelay = 5.9f;
    float delayWow = 30.f;
    float delayStereo = 68.f;
    float revLowcut = 168.f;
    float revMod = 32.f;
};

inline int gateLookaheadSamples(double rate)
{
    return int(std::round(rate * 0.003));
}

inline int gateLatencySamples(const ChainState& s, double rate)
{
    return s.gateOn && s.gateLookahead && !s.bypass ? gateLookaheadSamples(rate) : 0;
}

// Drive and Amp distort at a higher rate, or their harmonics would fold back as
// inharmonic tones. High host rates need less.
inline int oversampling(double rate) { return rate < 88200.0 ? 4 : 2; }

// Delay of one oversampled stage, a whole number of samples by construction.
inline int shaperLatencySamples(double rate) { return oversampling(rate) == 4 ? 19 : 15; }

// Total delay of the chain. Both stages always count, on or off and in bypass,
// so switching them neither shifts the guitar nor makes the host realign tracks.
inline int latencySamples(const ChainState& s, double rate)
{
    return gateLatencySamples(s, rate) + 2 * shaperLatencySamples(rate);
}

// Seconds of output the host should still collect after the input stops, down to
// about -90 dBFS. Freeze and near-unity feedback never end, so they are capped.
constexpr double maxTailSeconds = 30.0;

inline double tailSeconds(const ChainState& s)
{
    constexpr double base = 0.5; // cabinet IR, room and gain glides
    if (s.bypass) return base;
    double tail = 0.0;
    bool boosted = false; // a gain stage after an effect also lifts its tail
    for (int i = kNumModules; --i >= 0;)
    {
        const int module = s.order[size_t(i)];
        const double reach = boosted ? 4.0 / 3.0 : 1.0;
        if ((module == 1 && s.compOn) || (module == 2 && s.driveOn) || (module == 3 && s.ampOn)) boosted = true;
        if (module == 6 && s.delayOn && s.delayMix > 0.f)
        {
            const double fb = std::max(0.0, std::min(0.92, s.delayFb * 0.01));
            const double repeats = fb > 0.0 ? std::ceil(std::log(3.162e-5) / std::log(fb) * reach) : 0.0;
            tail += std::max(20.0, std::min(1900.0, double(s.delayTime))) * 0.001 * (repeats + 1.0);
        }
        if (module == 7 && s.reverbOn && s.revMix > 0.f)
        {
            if (s.revFreeze) return maxTailSeconds;
            tail += 0.18 + 1.5 * reach * std::max(0.3, std::min(10.0, double(s.revDecay)));
        }
    }
    return std::min(maxTailSeconds, base + tail);
}

inline float dbToGain(float db)
{
    return std::pow(10.f, db / 20.f);
}

inline float eqDb(float knob)
{
    return (std::max(0.f, std::min(100.f, knob)) - 50.f) * 0.2f;
}

inline float clampf(float v, float lo, float hi)
{
    return std::max(lo, std::min(hi, v));
}

struct PitchFrame
{
    float rms = 0.f;
    float freq = 0.f;
    bool voiced = false;
};

inline PitchFrame detectPitch(const float* buf, int length, double sampleRate)
{
    PitchFrame frame;
    if (buf == nullptr || length < 64 || sampleRate < 8000.0)
        return frame;
    // Same fixed-window YIN estimator as src/engine/tuner.js, off the audio thread.
    const int stride = std::max(1, int(std::ceil(sampleRate / 24000.0)));
    const double rate = sampleRate / stride;
    std::array<float, 2048> signal {};
    const int count = std::min(int(signal.size()), length / stride);
    const int maxLag = std::min(int(std::ceil(rate / 45.0)), count / 2 - 1);
    if (maxLag < 3)
        return frame;
    buf += length - count * stride;
    double sum = 0.0, energy = 0.0;
    for (int i = 0; i < count; ++i)
    {
        double value = 0.0;
        for (int j = 0; j < stride; ++j)
            value += buf[i * stride + j];
        value /= stride;
        signal[size_t(i)] = float(value);
        sum += value;
        energy += value * value;
    }
    frame.rms = float(std::sqrt(std::max(0.0, energy / count - (sum / count) * (sum / count))));
    if (frame.rms < 0.003f)
        return frame;

    std::array<float, 536> diff {};
    double total = 0.0;
    for (int lag = 1; lag <= maxLag; ++lag)
    {
        double error = 0.0;
        for (int i = 0; i < count - maxLag; ++i)
        {
            const double d = signal[size_t(i)] - signal[size_t(i + lag)];
            error += d * d;
        }
        total += error;
        diff[size_t(lag)] = total > 0.0 ? float(error * lag / total) : 1.f;
    }
    for (int lag = std::max(2, int(rate / 1100.0)); lag < maxLag; ++lag)
    {
        const auto i = size_t(lag);
        const float a = diff[i - 1], b = diff[i], c = diff[i + 1];
        if (b >= 0.16f || b >= a || b > c)
            continue;
        const double offset = (a - c) / (2.0 * (a - 2.0 * b + c));
        frame.freq = float(rate / (lag + offset));
        frame.voiced = true;
        break;
    }
    return frame;
}

// The host owns the prepared convolution. The standalone chain test can also
// exercise the mic, room and filter stages without a JUCE dependency.
struct CabinetFilter
{
    virtual ~CabinetFilter() = default;
    virtual void reset() noexcept = 0;
    virtual const float* const* render(const float* left, const float* right, int count) noexcept = 0;
};

class Chain
{
public:
    // A new cabinet fades in over the previous one, which must stay alive while
    // cabinetBusy() is true.
    void setCabinetFilter(CabinetFilter* filter) noexcept
    {
        const bool audible = !snapAll && wet > 0.f && level[cabModule] > 0.f && cabinetFilter != nullptr;
        fadingFilter = audible ? cabinetFilter : nullptr;
        cabinetFade = 0.f;
        cabinetFilter = filter;
    }

    bool cabinetBusy() const noexcept { return fadingFilter != nullptr; }

    void prepare(double sampleRate)
    {
        const double rate = sampleRate >= 8000.0 && sampleRate <= 768000.0 ? sampleRate : 48000.0;
        sr = float(rate);
        gateDelaySamples = gateLookaheadSamples(rate);
        for (auto& line : gateDelay) line.prepare(float(gateDelaySamples));
        for (auto& line : delay) line.prepare(sr * 2.f);
        for (auto& line : chorus) line.prepare(sr * 0.05f);
        for (auto& line : room) line.prepare(sr * 0.03f);
        for (auto& line : tank) line.prepare(sr * 0.09f);
        pre.prepare(sr * 0.2f);
        shimmer.prepare(sr * 0.05f);
        rampCoef = 1.f - std::exp(-1.f / (gainRampMs * 0.001f * sr));
        glideCoef = 1.f - std::exp(-1.f / (glideMs * 0.001f * sr));
        rampLength = int(14.f * gainRampMs * 0.001f * sr);
        glideLength = int(14.f * glideMs * 0.001f * sr);
        shaperDelay = shaperLatencySamples(rate);
        shaperFactor = oversampling(rate);
        for (auto& line : hostDelay) line.prepare(float(gateDelaySamples + 2 * shaperDelay));
        for (auto& line : thru) line.prepare(float(2 * shaperDelay));
        for (auto& pair : aligned) for (auto& line : pair) line.prepare(float(shaperDelay));
        designHalfBand(wideTaps, 6.);
        designHalfBand(shortTaps, 5.);
        input = {};
        reset();
    }

    // Mono guitar from one or two inputs. The choice follows slow envelopes, so
    // hum on the unused input cannot replace a fading note and an equal stereo
    // take does not flip between its channels. A change crossfades over 5 ms.
    void selectInput(const float* ch0, const float* ch1, int n, int numInputs, float* mono)
    {
        if (mono == nullptr || n <= 0) return;
        const float* first = ch0 != nullptr ? ch0 : ch1;
        if (numInputs < 1 || first == nullptr)
        {
            std::fill(mono, mono + n, 0.f);
            return;
        }
        if (numInputs < 2 || ch0 == nullptr || ch1 == nullptr)
        {
            if (first != mono) std::copy(first, first + n, mono);
            return;
        }
        const float seconds = float(n) / sr;
        const float quick = std::exp(-seconds / 0.05f), slow = std::exp(-seconds / 3.f);
        const float* channels[] = { ch0, ch1 };
        for (int ch = 0; ch < 2; ++ch)
        {
            float peak = 0.f;
            for (int i = 0; i < n; ++i) peak = std::max(peak, std::abs(channels[ch][i]));
            input.quick[ch] = std::max(peak, input.quick[ch] * quick);
            input.slow[ch] = std::max(peak, input.slow[ch] * slow);
        }
        const int other = 1 - input.source;
        // Follow a guitar that was replugged without waiting for the slow envelope.
        const bool replugged = input.quick[other] > 0.01f && input.quick[other] > 8.f * input.quick[input.source];
        input.wait = replugged ? input.wait + seconds : 0.f;
        if ((input.slow[other] > 1.e-6f && input.slow[other] > 1.25f * input.slow[input.source]) || input.wait > 0.1f)
        {
            input.source = other;
            input.wait = 0.f;
            input.slow[1 - other] = input.quick[1 - other];
        }
        const float target = float(input.source), step = 1.f / (0.005f * sr);
        if (input.fresh) input.mix = target;
        input.fresh = false;
        for (int i = 0; i < n; ++i)
        {
            if (input.mix < target) input.mix = std::min(target, input.mix + step);
            else if (input.mix > target) input.mix = std::max(target, input.mix - step);
            mono[i] = input.mix == 0.f ? ch0[i] : input.mix == 1.f ? ch1[i] : ch0[i] + input.mix * (ch1[i] - ch0[i]);
        }
    }

    // The untouched input, late by the latency reported to the host, so both the
    // host's bypass and ours line up with the processed signal.
    void rawInput(const float* ch0, const float* ch1, float* left, float* right, int n, int latency)
    {
        const float late = float(std::max(0, std::min(latency, gateDelaySamples + 2 * shaperDelay)));
        for (int i = 0; i < n; ++i)
        {
            const float l = ch0[i], r = ch1 != nullptr ? ch1[i] : l;
            left[i] = late > 0.f ? hostDelay[0].read(late) : l;
            right[i] = late > 0.f ? hostDelay[1].read(late) : r;
            hostDelay[0].push(l);
            hostDelay[1].push(r);
        }
    }

    // Forget all audio memory. Safe on the audio thread: only counters and filters change.
    void reset()
    {
        resetModules();
        for (auto& line : hostDelay) line.reset();
        for (auto& line : thru) line.reset();
        snapAll = true;
    }

    // One-pole time constant for In trim, Out gain and amp Master changes.
    // About 95 % of a step is reached after 3 time constants (~21 ms).
    static constexpr float gainRampMs = 7.f;
    static constexpr float glideMs = 28.f;  // delay times: slow enough not to chirp
    static constexpr float switchMs = 10.f; // bypass and module on/off crossfade
    static constexpr float cabinetFadeMs = 30.f;
    static constexpr int maxChunk = 256;

    double rate() const { return sr; }
    float getCompGrDb() const { return lastCompGrDb; }
    float getGateGain() const { return gate.active ? gate.gain : 1.f; }
    bool isGateOpen() const { return !gate.active || gate.open; }

    // `rawLeft` / `rawRight` are what bypass lets through; without them it is the input itself.
    void process(float* left, float* right, int n, const ChainState& s, float& inPeak, float& outPeak,
                 const float* rawLeft = nullptr, const float* rawRight = nullptr, bool hostBypass = false)
    {
        inPeak = 0.f;
        outPeak = 0.f;
        if (left == nullptr || n <= 0)
            return;
        if (right == left)
            right = nullptr;
        for (int at = 0; at < n; at += maxChunk)
            processChunk({ left + at, right != nullptr ? right + at : nullptr, std::min(maxChunk, n - at) }, s, inPeak, outPeak,
                         rawLeft != nullptr ? rawLeft + at : nullptr, rawRight != nullptr ? rawRight + at : nullptr, hostBypass);
    }

private:
    struct Audio
    {
        float* left;
        float* right;
        int count;

        template <typename Process>
        void frames(Process process) const
        {
            if (right)
                for (int i = 0; i < count; ++i)
                    process(left[i], right[i]);
            else
                for (int i = 0; i < count; ++i)
                {
                    float r = left[i];
                    process(left[i], r);
                    left[i] = (left[i] + r) * 0.5f;
                }
        }
    };

    static bool moduleOn(const ChainState& s, int module)
    {
        const bool on[] { s.gateOn, s.compOn, s.driveOn, s.ampOn, s.cabOn, s.chorusOn, s.delayOn, s.reverbOn };
        return module >= 0 && module < kNumModules && on[module];
    }

    void resetModules()
    {
        for (int module = 0; module < kNumModules; ++module) resetModule(module);
        for (auto& pair : aligned) for (auto& line : pair) line.reset();
    }

    // Linear-phase half-band filter with 4K + 3 taps. Apart from the centre, every
    // second tap is zero, so each direction needs only the 2K + 2 side taps.
    template <int K> using HalfBandTaps = std::array<float, size_t(2 * K + 2)>;

    template <size_t N>
    static void designHalfBand(std::array<float, N>& taps, double beta)
    {
        auto bessel = [](double x) {
            double sum = 1., term = 1.;
            for (int i = 1; i < 30; ++i) sum += term *= (x / (2. * i)) * (x / (2. * i));
            return sum;
        };
        const double centre = double(N) - 1.;
        double sum = 0., h[N];
        for (size_t i = 0; i < N; ++i)
        {
            const double x = 2. * double(i) - centre, ratio = x / centre;
            h[i] = std::sin(1.5707963267948966 * x) / x * bessel(beta * std::sqrt(std::max(0., 1. - ratio * ratio)));
            sum += h[i];
        }
        for (size_t i = 0; i < N; ++i) taps[i] = float(0.5 * h[i] / sum); // exact unity at DC
    }

    template <int K>
    struct HalfBand
    {
        static constexpr int length = 2 * K + 2;
        float side[2 * length] {}, centre[2 * length] {}; // written twice, so every read is contiguous
        int pos = 0;
        void push(float a, float b)
        {
            pos = pos == 0 ? length - 1 : pos - 1;
            side[pos] = side[pos + length] = a;
            centre[pos] = centre[pos + length] = b;
        }
        float sum(const HalfBandTaps<K>& taps) const
        {
            float y = 0.f;
            for (int i = 0; i <= K; ++i) y += taps[size_t(i)] * (side[pos + i] + side[pos + length - 1 - i]);
            return y;
        }
        void up(float x, float (&y)[2], const HalfBandTaps<K>& taps)
        {
            push(x, x);
            y[0] = 2.f * sum(taps);
            y[1] = centre[pos + K];
        }
        float down(float a, float b, const HalfBandTaps<K>& taps)
        {
            push(a, b);
            return sum(taps) + 0.5f * centre[pos + K + 1];
        }
    };

    // Runs a memoryless shaper at 2x or 4x the host rate.
    struct Shaper
    {
        HalfBand<7> up, down;
        HalfBand<3> up2, down2;
        float late = 0.f;
    };

    template <typename Curve>
    float oversample(float x, Shaper& f, Curve&& shape)
    {
        float twice[2];
        f.up.up(x, twice, wideTaps);
        for (float& v : twice)
        {
            if (shaperFactor == 2) { v = shape(v); continue; }
            float four[2];
            f.up2.up(v, four, shortTaps);
            const float y = f.down2.down(shape(four[0]), shape(four[1]), shortTaps);
            v = f.late; // rounds the delay up to a whole host sample
            f.late = y;
        }
        return f.down.down(twice[0], twice[1], wideTaps);
    }

    // The input of Drive or Amp, late by their shaper: the clean share and the skipped module.
    void align(int module, Audio io)
    {
        auto& lines = aligned[size_t(module - driveModule)];
        for (int i = 0; i < io.count; ++i)
        {
            const float l = io.left[i], r = io.right != nullptr ? io.right[i] : l;
            skipLeft[size_t(i)] = lines[0].read(float(shaperDelay));
            skipRight[size_t(i)] = lines[1].read(float(shaperDelay));
            lines[0].push(l);
            lines[1].push(r);
        }
    }

    // Raised curve for crossfades; exact at both ends.
    static float curve(float x) { return x * x * (3.f - 2.f * x); }

    static float approach(float value, float target, float step)
    {
        return value < target ? std::min(target, value + step) : std::max(target, value - step);
    }

    void processChunk(Audio io, const ChainState& s, float& inPeak, float& outPeak,
                      const float* rawLeft, const float* rawRight, bool hostBypass)
    {
        const int n = io.count;
        const bool bypass = s.bypass || hostBypass;
        const bool muted = !hostBypass && (s.tunerMuted || s.outputMuted || (!bypass && s.ampOn && s.ampMaster <= 0.f));
        bool dry = s.inTrimDb == 0.f && s.outGainDb == 0.f;
        for (int module = 0; module < kNumModules; ++module) dry = dry && !moduleOn(s, module);
        dry = dry || bypass;
        lastCompGrDb = 0.f;

        // Bypass passes the original channels, not the mono guitar.
        for (int i = 0; i < n; ++i)
        {
            const float l = bypass && rawLeft != nullptr ? rawLeft[i] : io.left[i];
            const float r = bypass && rawRight != nullptr ? rawRight[i] : io.right != nullptr ? io.right[i] : l;
            inPeak = std::max(inPeak, std::max(std::abs(l), std::abs(r)));
        }
        if (muted)
        {
            // Mute is immediate and also forgets every tail.
            std::fill(io.left, io.left + n, 0.f);
            if (io.right != nullptr) std::fill(io.right, io.right + n, 0.f);
            reset();
            return;
        }

        const float inTarget = dbToGain(clampf(s.inTrimDb, -96.f, 36.f));
        const float outTarget = dbToGain(clampf(s.outGainDb, -96.f, 36.f));
        const float wetTarget = dry ? 0.f : 1.f, rawTarget = bypass ? 1.f : 0.f;
        if (snapAll) wet = wetTarget;
        if (snapAll || wet == 1.f) raw = rawTarget;
        if (snapAll || wet == 0.f)
        {
            // Nothing processed is audible yet: start from the final settings.
            inRamp.value = inTarget;
            outRamp.value = outTarget;
            for (int module = 0; module < kNumModules; ++module) level[size_t(module)] = moduleOn(s, module) ? 1.f : 0.f;
            onset.fill(snapAll ? 1.f : 0.f);
            liveOrder = s.order;
            orderGain = 1.f;
            snapAll = false;
        }

        for (int i = 0; i < n; ++i)
        {
            const float l = io.left[i], r = io.right != nullptr ? io.right[i] : l;
            dryLeft[size_t(i)] = thru[0].read(float(2 * shaperDelay));
            dryRight[size_t(i)] = thru[1].read(float(2 * shaperDelay));
            thru[0].push(l);
            thru[1].push(r);
        }
        const float switchStep = 1.f / (switchMs * 0.001f * sr);
        const bool blending = wet != 1.f || wetTarget != 1.f;
        if (blending)
            for (int i = 0; i < n; ++i)
            {
                raw = approach(raw, rawTarget, switchStep);
                float& l = dryLeft[size_t(i)];
                float& r = dryRight[size_t(i)];
                if (rawLeft != nullptr) l = mix(l, rawLeft[i], raw);
                if (rawRight != nullptr) r = mix(r, rawRight[i], raw);
            }
        if (wet == 0.f && wetTarget == 0.f)
        {
            std::copy_n(dryLeft.data(), n, io.left);
            if (io.right != nullptr) std::copy_n(dryRight.data(), n, io.right);
            outPeak = std::max(outPeak, inPeak);
            return;
        }

        for (int i = 0; i < n; ++i)
        {
            const float inGain = inRamp.next(inTarget, rampCoef);
            io.left[i] *= inGain;
            if (io.right != nullptr) io.right[i] *= inGain;
        }
        // Dispatch once per chunk. Disabled modules do no filtering, gain or LFO work.
        for (int module : liveOrder)
        {
            const float target = moduleOn(s, module) ? 1.f : 0.f;
            float& amount = level[size_t(module)];
            const bool shaped = module == driveModule || module == ampModule;
            if (shaped) align(module, io);
            if (amount == 0.f && target == 0.f)
            {
                if (!shaped) continue;
                std::copy_n(skipLeft.data(), n, io.left);
                if (io.right != nullptr) std::copy_n(skipRight.data(), n, io.right);
                continue;
            }
            if (amount == 0.f) onset[size_t(module)] = 0.f;
            const bool switching = amount != target;
            if (switching && !shaped)
            {
                std::copy_n(io.left, n, skipLeft.data());
                if (io.right != nullptr) std::copy_n(io.right, n, skipRight.data());
            }
            processModule(module, io, s);
            if (!switching) continue;
            for (int i = 0; i < n; ++i)
            {
                amount = approach(amount, target, switchStep);
                const float gain = curve(amount);
                io.left[i] = mix(skipLeft[size_t(i)], io.left[i], gain);
                if (io.right != nullptr) io.right[i] = mix(skipRight[size_t(i)], io.right[i], gain);
            }
            if (amount == 0.f) resetModule(module);
        }

        // Two module orders cannot be crossfaded, so the swap hides in a 10 ms dip.
        const bool reorder = liveOrder != s.order;
        const float orderStep = 2.f * switchStep;
        bool broken = false;
        int frame = 0;
        io.frames([&](float& l, float& r) {
            const float outGain = outRamp.next(outTarget, rampCoef);
            orderGain = approach(orderGain, reorder ? 0.f : 1.f, orderStep);
            const float dip = curve(orderGain);
            l = limit(l * outGain * dip);
            r = limit(r * outGain * dip);
            broken |= !(std::abs(l) <= 1.f && std::abs(r) <= 1.f);
            if (blending)
            {
                wet = approach(wet, wetTarget, switchStep);
                const float gain = curve(wet);
                l = mix(dryLeft[size_t(frame)], l, gain);
                r = mix(dryRight[size_t(frame)], r, gain);
            }
            outPeak = std::max(outPeak, std::max(std::abs(l), std::abs(r)));
            ++frame;
        });
        if (reorder && orderGain == 0.f) liveOrder = s.order;
        if (broken)
        {
            // A NaN in any filter would otherwise circulate forever.
            std::fill(io.left, io.left + n, 0.f);
            if (io.right != nullptr) std::fill(io.right, io.right + n, 0.f);
            outPeak = 0.f;
            reset();
        }
        else if (wet == 0.f)
        {
            resetModules();
            // the crossfade is complete; modules restart from their settings
        }
    }

    // A delay line that starts in the middle of a note would replay its hard
    // edge later, so what enters a freshly switched-on module fades in.
    float enter(int module)
    {
        float& amount = onset[size_t(module)];
        if (amount < 1.f) amount = std::min(1.f, amount + 1.f / (switchMs * 0.001f * sr));
        return curve(amount);
    }

    void processModule(int module, Audio block, const ChainState& s)
    {
        switch (module)
        {
            case 0: processGate(block, s); break;
            case 1: processComp(block, s); break;
            case 2: processDrive(block, s); break;
            case 3: processAmp(block, s); break;
            case 4: processCab(block, s); break;
            case 5: processChorus(block, s); break;
            case 6: processDelay(block, s); break;
            case 7: processReverb(block, s); break;
            default: break;
        }
    }

    // The validity counter invalidates tails on bypass without clearing large
    // buffers on the audio thread. Read before pushing; delay is >= 1 sample.
    struct Line
    {
        std::vector<float> data;
        int pos = 0, valid = 0;
        void reset() { pos = valid = 0; }
        void prepare(float length)
        {
            data.assign(size_t(length) + 3, 0.f);
            reset();
        }
        void push(float x)
        {
            if (data.empty()) return;
            data[size_t(pos)] = x;
            if (++pos == int(data.size())) pos = 0;
            if (valid < int(data.size())) ++valid;
        }
        float read(float samples) const
        {
            const int whole = int(samples);
            if (whole < 1 || whole > valid) return 0.f;
            int index = pos - whole;
            if (index < 0) index += int(data.size());
            const float a = data[size_t(index)];
            const float b = whole == valid ? 0.f : data[size_t(index ? index - 1 : int(data.size()) - 1)];
            return a + (samples - float(whole)) * (b - a);
        }
    };

    struct Gate
    {
        bool active = false, open = false;
        int hold = 0;
        float gain = 0.f, hiss[2] {};
    } gate;
    struct Compressor
    {
        float env = 0.f, side[2] {}, air[2] {};
    } comp;
    struct Amp
    {
        float hp = 0.f, bright = 0.f, bass = 0.f, mid = 0.f, treble = 0.f, presence = 0.f;
        Shaper shaper;
    };
    struct Drive
    {
        float hp = 0.f, bass = 0.f, mid = 0.f, tone = 0.f, dc = 0.f;
        Shaper shaper;
    };
    struct Cab
    {
        float hp = 0.f, body = 0.f, mid = 0.f, mic[2] {};
    };
    struct Echo
    {
        float phase = 0.f, flutter = 0.f, time = 0.f, env = 0.f, damp[2] {};
    } echo;
    struct Ensemble
    {
        float phase = 0.f, tone[2] {};
    } ensemble;
    struct Reverb
    {
        float phase = 0.f, grain = 0.f, hp = 0.f, preHp = 0.f, damp[4] {};
    } rev;
    std::array<Amp, 2> amp {};
    std::array<Drive, 2> drive {};
    std::array<Cab, 2> cab {};
    CabinetFilter* cabinetFilter = nullptr;
    std::array<Line, 2> gateDelay, delay, chorus, room;
    int gateDelaySamples = 0;
    std::array<Line, 2> hostDelay, thru;
    std::array<std::array<Line, 2>, 2> aligned; // Drive, Amp
    HalfBandTaps<7> wideTaps {};
    HalfBandTaps<3> shortTaps {};
    int shaperDelay = 0, shaperFactor = 4;
    struct InputChoice
    {
        float quick[2] {}, slow[2] {}, mix = 0.f, wait = 0.f;
        int source = 0;
        bool fresh = true;
    } input;
    std::array<Line, 4> tank;
    Line pre, shimmer;
    float sr = 48000.f;
    float lastCompGrDb = 0.f;

    // Linear gain glide. Settles exactly on the target, so steady-state gain
    // stays bit-identical to an unsmoothed multiply.
    struct Ramp
    {
        float value = 1.f;
        float next(float target, float coef)
        {
            // Snap once float rounding stalls the glide (a ~-80 dB residual).
            const float moved = value + coef * (target - value);
            value = moved == value || std::abs(target - moved) < 1.e-6f ? target : moved;
            return value;
        }
    };
    Ramp inRamp, outRamp;

    // Smoothed settings of one module: gains, mixes, filter coefficients and
    // mode weights. A module that was silent starts on its settings; after a
    // change all of them glide together and land exactly on the target.
    template <size_t N>
    struct Knobs
    {
        std::array<float, N> value {}, target {};
        int left = 0;
        bool fresh = true;
        void aim(const std::array<float, N>& next, int length)
        {
            if (fresh) value = target = next, left = 0;
            else if (next != target)
            {
                target = next;
                left = length;
            }
            fresh = false;
        }
        void tick(float coef)
        {
            if (left == 0) return;
            if (--left == 0) value = target;
            else for (size_t i = 0; i < N; ++i) value[i] += coef * (target[i] - value[i]);
        }
        float operator[](size_t i) const { return value[i]; }
    };
    Knobs<2> gateKnobs;
    Knobs<6> compKnobs;
    Knobs<12> driveKnobs;
    Knobs<9> ampKnobs;
    Knobs<12> cabKnobs;
    Knobs<7> chorusKnobs;
    Knobs<8> delayKnobs;
    Knobs<12> reverbKnobs;
    Knobs<1> cabTime, chorusTime, reverbTime;

    static constexpr int driveModule = 2, ampModule = 3, cabModule = 4;
    float rampCoef = 1.f, glideCoef = 1.f;
    int rampLength = 1, glideLength = 1;
    bool snapAll = true;        // the next block starts on its settings, without fades
    float wet = 1.f, raw = 0.f; // processed share; original channels within the dry share
    std::array<float, kNumModules> level {}; // module on/off crossfades
    std::array<int, kNumModules> liveOrder { { 0, 1, 2, 3, 4, 5, 6, 7 } };
    std::array<float, kNumModules> onset {}; // fade-in of what enters the delay lines
    float orderGain = 1.f;
    CabinetFilter* fadingFilter = nullptr;
    float cabinetFade = 0.f;
    std::array<float, maxChunk> dryLeft {}, dryRight {}, skipLeft {}, skipRight {};

    void resetModule(int module)
    {
        switch (module)
        {
            case 0:
                gate = {};
                gateKnobs.fresh = true;
                for (auto& line : gateDelay) line.reset();
                break;
            case 1: comp = {}; compKnobs.fresh = true; break;
            case 2: drive = {}; driveKnobs.fresh = true; break;
            case 3: amp = {}; ampKnobs.fresh = true; break;
            case 4:
                if (cabinetFilter) cabinetFilter->reset();
                fadingFilter = nullptr;
                cab = {};
                cabKnobs.fresh = cabTime.fresh = true;
                for (auto& line : room) line.reset();
                break;
            case 5:
                ensemble = {};
                chorusKnobs.fresh = chorusTime.fresh = true;
                for (auto& line : chorus) line.reset();
                break;
            case 6:
                echo = {};
                delayKnobs.fresh = true;
                for (auto& line : delay) line.reset();
                break;
            case 7:
                rev = {};
                reverbKnobs.fresh = reverbTime.fresh = true;
                pre.reset();
                shimmer.reset();
                for (auto& line : tank) line.reset();
                break;
            default: break;
        }
    }

    static float pct(float knob) { return clampf(knob, 0.f, 100.f) * 0.01f; }
    static float mix(float dry, float wet, float amount) { return dry * (1.f - amount) + wet * amount; }
    static float limit(float x)
    {
        if (x > 0.9f) return 0.9f + 0.1f * std::tanh(10.f * (x - 0.9f));
        if (x < -0.9f) return -0.9f + 0.1f * std::tanh(10.f * (x + 0.9f));
        return x;
    }
    static constexpr float tau = 6.28318530718f;
    static float advance(float& phase, float increment)
    {
        phase += increment;
        if (phase >= tau) phase -= tau;
        return phase;
    }

    float coef(float ms) const
    {
        return std::exp(-1000.f / (std::max(0.05f, ms) * sr));
    }

    float onePole(float freq) const
    {
        const float f = clampf(freq, 10.f, sr * 0.45f);
        return 1.f - std::exp(-tau * f / sr);
    }

    static float lp(float x, float& state, float a)
    {
        state += a * (x - state);
        return state;
    }

    void processAmp(Audio block, const ChainState& s)
    {
        enum { hp, pre_, lead, top, bass, mid, treble, presence, master };
        const float gain = pct(s.ampGain);
        ampKnobs.aim({ onePole(s.tight ? 155.f : 40.f),
                       s.ampChannel == 2 ? 2.2f + 8.f * gain : s.ampChannel == 1 ? 1.1f + 4.5f * gain : 0.35f + 1.5f * gain,
                       s.ampChannel == 2 ? 1.f : 0.f, s.bright ? 0.68f : 0.f,
                       dbToGain(eqDb(s.ampBass)), dbToGain(eqDb(s.ampMid)), dbToGain(eqDb(s.ampTreble)),
                       dbToGain(eqDb(s.ampPresence)) - 1.f, pct(s.ampMaster) }, rampLength);
        const float brightCoef = onePole(2200.f), bassCoef = onePole(180.f), midCoef = onePole(1250.f);
        const float trebleCoef = onePole(4200.f), presenceCoef = onePole(3300.f), smooth = rampCoef;
        auto k = ampKnobs;
        auto channel = [&](float x, Amp& a) {
            x -= lp(x, a.hp, k[hp]);
            x += k[top] * (x - lp(x, a.bright, brightCoef));
            x = oversample(x * k[pre_], a.shaper, [&](float v) {
                v = std::tanh(v);
                return k[lead] > 0.f ? mix(v, std::tanh(1.55f * v), k[lead]) : v;
            });
            // Complementary tone bands sum to unity at noon; presence is a post-EQ shelf.
            const float low = lp(x, a.bass, bassCoef);
            const float body = lp(x, a.mid, midCoef);
            const float high = lp(x, a.treble, trebleCoef);
            x = low * k[bass] + (body - low) * k[mid] + (high - body) * k[treble] + (x - high);
            return k[master] * (x + k[presence] * (x - lp(x, a.presence, presenceCoef)));
        };
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            l = channel(l, amp[0]);
            r = channel(r, amp[1]);
        });
        ampKnobs = k;
    }

    void processDelay(Audio block, const ChainState& s)
    {
        enum { width, wetMix, fb, damp, wow, ping, heat, duck };
        const bool bbd = s.delayMode == 1;
        const float time = clampf(s.delayTime, 20.f, 1900.f) * sr * 0.001f;
        if (echo.time == 0.f) echo.time = time;
        delayKnobs.aim({ pct(s.delayStereo), pct(s.delayMix), clampf(s.delayFb, 0.f, 92.f) * 0.01f,
                         onePole(s.delayDamp * (bbd ? 0.57f : 1.f)), pct(s.delayWow) * sr * (bbd ? 0.0024f : 0.0016f),
                         s.delayMode == 2 ? 1.f : 0.f, bbd ? 1.8f : 1.15f, s.delayDucking ? 8.f : 0.f }, rampLength);
        const float slow = tau * (bbd ? 0.83f : 0.45f) / sr, fast = tau * 5.8f / sr;
        const float attack = 1.f - coef(3.f), release = 1.f - coef(165.f), smooth = rampCoef;
        auto k = delayKnobs;
        auto colour = [&](int ch, float samples) {
            const float x = lp(delay[size_t(ch)].read(samples), echo.damp[ch], k[damp]);
            return k[ping] == 1.f ? x : mix(std::tanh(k[heat] * x) / k[heat], x, k[ping]);
        };
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            lp(time, echo.time, glideCoef);
            const float drift = k[wow] * (std::sin(advance(echo.phase, slow))
                                        + 0.075f * std::sin(advance(echo.flutter, fast)));
            const float a = colour(0, echo.time + drift);
            const float b = colour(1, echo.time + mix(drift * (1.f - 2.f * k[width]) + k[width] * sr * 0.009f, drift, k[ping]));
            // Read both taps before either write. At full width only L receives
            // the input; each repeat then travels to the opposite channel.
            const float in = enter(6);
            const float sendL = in * mix(l, (l + r) * 0.5f, k[width] * k[ping]);
            const float sendR = in * r * (1.f - k[width] * k[ping]);
            delay[0].push(sendL + mix(a, b, k[ping]) * k[fb]);
            delay[1].push(sendR + mix(b, a, k[ping]) * k[fb]);
            const float peak = std::max(std::abs(l), std::abs(r));
            lp(peak, echo.env, peak > echo.env ? attack : release);
            const float duckGain = 1.f / (1.f + k[duck] * echo.env);
            l = mix(l, a * duckGain, k[wetMix]);
            r = mix(r, b * duckGain, k[wetMix]);
        });
        delayKnobs = k;
    }

    void processGate(Audio block, const ChainState& s)
    {
        enum { hissMix, late };
        const float threshold = dbToGain(clampf(s.gateThresh, -96.f, 0.f));
        const float close = threshold * dbToGain(-clampf(s.gateHysteresis, 0.f, 12.f));
        const float speed = s.gateMode == 2 ? 0.25f : s.gateMode == 1 ? 0.5f : 1.f;
        const float attack = 1.f - coef(s.gateAttack * speed * 0.4f);
        const float release = 1.f - coef(s.gateRelease * speed * 0.4f);
        const int latency = s.gateLookahead ? gateDelaySamples : 0;
        // Keep the gate open until the triggering sample reaches the output, even at zero hold.
        const int hold = latency + int(clampf(s.gateHold, 0.f, 1000.f) * sr * 0.001f);
        const float floor = 1.f - pct(s.gateRange);
        const float hiss = onePole(5400.f), smooth = rampCoef;
        gateKnobs.aim({ s.gateHissCut ? 1.f : 0.f, s.gateLookahead ? 1.f : 0.f }, rampLength);
        auto k = gateKnobs;
        if (!gate.active) gate.gain = floor;
        gate.active = true;
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            const float peak = std::max(std::abs(l), std::abs(r));
            if (peak >= (gate.open ? close : threshold))
            {
                gate.open = true;
                gate.hold = hold;
            }
            else if (gate.hold > 0) --gate.hold;
            else gate.open = false;
            const float target = gate.open ? 1.f : floor;
            lp(target, gate.gain, target > gate.gain ? attack : release);
            if (gate.gain < 1.e-7f) gate.gain = 0.f;
            // Only delay the audio path; the linked detector above hears the current frame.
            const float delayedL = gateDelay[0].read(float(gateDelaySamples));
            const float delayedR = gateDelay[1].read(float(gateDelaySamples));
            const float in = enter(0);
            gateDelay[0].push(l * in);
            gateDelay[1].push(r * in);
            l = mix(l, delayedL, k[late]);
            r = mix(r, delayedR, k[late]);
            const float filteredL = lp(l, gate.hiss[0], hiss);
            const float filteredR = lp(r, gate.hiss[1], hiss);
            l = mix(l, filteredL, k[hissMix]) * gate.gain;
            r = mix(r, filteredR, k[hissMix]) * gate.gain;
        });
        gateKnobs = k;
    }

    void processComp(Audio block, const ChainState& s)
    {
        enum { threshold, slope, blend, makeup, boost, rms };
        const bool opto = s.compMode == 1, vca = s.compMode == 2;
        const float attack = 1.f - coef(s.compAttack * (opto ? 1.6f : vca ? 1.f : 0.45f));
        const float release = 1.f - coef(s.compRelease * (opto ? 1.6f : vca ? 0.8f : 1.f));
        const float hp = onePole(165.f), air = onePole(3800.f), smooth = rampCoef;
        compKnobs.aim({ dbToGain(clampf(s.compThresh, -80.f, 0.f)), 1.f - 1.f / std::max(1.f, s.compRatio),
                        pct(s.compBlend), dbToGain(clampf(s.compMakeup, -6.f, 18.f)), s.compAir ? 0.6f : 0.f,
                        vca ? 1.f : 0.f }, rampLength);
        auto k = compKnobs;
        float minGain = 1.f;
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            const float sideL = l - lp(l, comp.side[0], hp);
            const float sideR = r - lp(r, comp.side[1], hp);
            const float a = s.compScHpf ? sideL : l, b = s.compScHpf ? sideR : r;
            const float peak = std::max(std::abs(a), std::abs(b));
            const float detector = k[rms] > 0.f ? mix(peak, std::sqrt(0.5f * (a * a + b * b)), k[rms]) : peak;
            lp(detector, comp.env, detector > comp.env ? attack : release);
            const float gain = comp.env > k[threshold] ? std::pow(k[threshold] / comp.env, k[slope]) : 1.f;
            minGain = std::min(minGain, gain);
            const float topL = l - lp(l, comp.air[0], air);
            const float topR = r - lp(r, comp.air[1], air);
            l = mix(l, (l + k[boost] * topL) * gain * k[makeup], k[blend]);
            r = mix(r, (r + k[boost] * topR) * gain * k[makeup], k[blend]);
        });
        compKnobs = k;
        // The GR meter is tapped before parallel blend and makeup.
        lastCompGrDb = -20.f * std::log10(std::max(minGain, 1.e-8f));
    }

    void processCab(Audio block, const ChainState& s)
    {
        enum { micA, micB, hp, bodyGain, midGain, gainA, gainB, blend, output, sign, wetMix, air };
        // Process only the wet path; the dry reference remains phase aligned.
        const auto* filtered = cabinetFilter
            ? cabinetFilter->render(block.left, block.right, block.count) : nullptr;
        const auto* fading = fadingFilter
            ? fadingFilter->render(block.left, block.right, block.count) : nullptr;
        struct Voice { float body, mids, air, reflectionMs; };
        constexpr Voice voices[] {
            { -0.22f, 0.04f, 1.12f, 8.1f },  // open bright
            {  0.08f, 0.12f, 0.95f, 15.7f }, // 2x12 room
            {  0.21f, 0.48f, 0.78f, 11.3f }, // 4x12 mid
            { -0.08f, 0.3f,  0.87f, 6.8f },  // 4x12 tight
            {  0.48f, 0.08f, 0.54f, 12.9f }  // dark
        };
        constexpr Voice neutral { 0.f, 0.f, 1.f, 10.f };
        const int voice = s.cabUserIR ? s.cabVoice : s.cabModel >= 0 && s.cabModel < 5 ? s.cabModel : 0;
        const Voice& v = voice >= 0 && voice < 5 ? voices[voice] : neutral;
        const float distA = clampf(s.cabMicADist, 0.f, 1.f), distB = clampf(s.cabMicBDist, 0.f, 1.f);
        cabKnobs.aim({ onePole(s.cabHigh * v.air * (1.15f - 0.52f * s.cabMicAAxis - 0.14f * distA)),
                       onePole(s.cabHigh * v.air * (0.83f - 0.41f * s.cabMicBAxis - 0.13f * distB)),
                       onePole(s.cabLow), v.body, v.mids, 1.f - 0.32f * distA, 1.f - 0.38f * distB,
                       s.cabMode == 1 ? 0.f : s.cabMode == 2 ? 1.f : pct(s.cabMicBlend),
                       dbToGain(clampf(s.cabLevel, -18.f, 6.f)), s.phaseInvert ? -1.f : 1.f,
                       pct(s.cabMix), 0.42f * pct(s.cabRoom) }, rampLength);
        cabTime.aim({ sr * 0.001f * v.reflectionMs }, glideLength);
        const float body = onePole(260.f), mid = onePole(1850.f), smooth = rampCoef;
        const float fadeStep = 1.f / (cabinetFadeMs * 0.001f * sr);
        auto k = cabKnobs;
        int frame = 0;
        auto channel = [&](float dry, int ch) {
            auto& c = cab[size_t(ch)];
            float x = filtered ? filtered[ch][frame] : dry;
            if (fading) x = mix(fading[ch][frame], x, curve(cabinetFade));
            const float band = x - lp(x, c.hp, k[hp]);
            const float low = lp(band, c.body, body);
            const float mids = lp(band, c.mid, mid) - low;
            const float voiced = band + k[bodyGain] * low + k[midGain] * mids;
            const float dyn = lp(voiced + 0.15f * mids, c.mic[0], k[micA]) * k[gainA];
            const float rib = lp(voiced + 0.32f * low, c.mic[1], k[micB]) * k[gainB];
            const float direct = mix(dyn, rib, k[blend]);
            const float wall = room[size_t(ch)].read(cabTime[0]);
            room[size_t(ch)].push(direct + k[air] * wall);
            return k[output] * mix(dry, (direct + k[air] * wall) * k[sign], k[wetMix]);
        };
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            cabTime.tick(glideCoef);
            if (fading) cabinetFade = std::min(1.f, cabinetFade + fadeStep);
            l = channel(l, 0);
            r = channel(r, 1);
            ++frame;
        });
        cabKnobs = k;
        if (cabinetFade >= 1.f) fadingFilter = nullptr;
    }

    void processChorus(Audio block, const ChainState& s)
    {
        enum { depth, width, tone, wetMix, single, dimension, tri };
        const float base = clampf(s.chorusPredelay, 2.f, 17.f) * sr * 0.001f;
        chorusTime.aim({ base }, glideLength);
        chorusKnobs.aim({ pct(s.chorusDepth) * std::min(0.0045f * sr, 0.8f * base),
                          pct(s.chorusWidth) * (s.chorusWide ? 1.f : 0.64f),
                          onePole((1200.f + 10800.f * pct(s.chorusTone)) * (s.chorusWarm ? 0.48f : 1.f)), pct(s.chorusMix),
                          s.chorusMode == 0 ? 1.f : 0.f, s.chorusMode == 1 ? 1.f : 0.f, s.chorusMode == 2 ? 1.f : 0.f }, rampLength);
        const float step = tau * clampf(s.chorusRate, 0.1f, 5.f) / sr, smooth = rampCoef;
        auto k = chorusKnobs;
        float in = 1.f;
        auto channel = [&](float x, int ch, float phase) {
            auto& line = chorus[size_t(ch)];
            const float offset = (ch ? 1.f : -1.f) * k[width];
            const float angle = phase + offset * 1.4f;
            const float t = chorusTime[0] * (1.f + 0.14f * offset);
            const float mod = k[depth] * std::sin(angle);
            float voice = 0.f;
            if (k[single] > 0.f) voice += k[single] * line.read(t + mod);
            if (k[dimension] > 0.f) // two opposed, shallow sweeps
                voice += k[dimension] * 0.5f * (line.read(t + mod * 0.45f) + line.read(1.65f * t - mod * 0.45f));
            if (k[tri] > 0.f) // three evenly phased taps
                voice += k[tri] * (line.read(t + mod) + line.read(1.5f * t + k[depth] * std::sin(angle + tau / 3.f))
                                 + line.read(2.f * t + k[depth] * std::sin(angle - tau / 3.f))) / 3.f;
            line.push(x * in);
            return mix(x, lp(voice, ensemble.tone[ch], k[tone]), k[wetMix]);
        };
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            chorusTime.tick(glideCoef);
            in = enter(5);
            const float phase = advance(ensemble.phase, step);
            l = channel(l, 0, phase);
            r = channel(r, 1, phase);
        });
        chorusKnobs = k;
    }

    // Two crossfaded, forward-running grains read at twice the write rate.
    // Pitch shifting is on the send only, outside the feedback loop.
    float octaveUp(float x)
    {
        const float span = sr * 0.035f;
        const float p = rev.grain, q = p < 0.5f ? p + 0.5f : p - 0.5f;
        const float a = shimmer.read(1.f + (1.f - p) * span);
        const float b = shimmer.read(1.f + (1.f - q) * span);
        shimmer.push(x);
        rev.grain += 1.f / span;
        if (rev.grain >= 1.f) rev.grain -= 1.f;
        return mix(a, b, std::abs(2.f * p - 1.f));
    }

    void processReverb(Audio block, const ChainState& s)
    {
        enum { hp, damp, depth, wetMix, feedback, hallMix = feedback + 4, shimmerMix, frozen, preCut };
        const bool hall = s.revMode == 1, freeze = s.revFreeze;
        const float decay = clampf(s.revDecay, 0.3f, 10.f);
        constexpr float times[] = { 0.0233f, 0.0297f, 0.0371f, 0.0437f };
        float roomTap[4], hallTap[4], loop[4];
        for (int t = 0; t < 4; ++t)
        {
            roomTap[t] = float(int(times[t] * sr));
            hallTap[t] = float(int(times[t] * sr * 1.72f));
            loop[t] = freeze ? 1.f : std::exp(-6.907755f * (hall ? hallTap[t] : roomTap[t]) / (decay * sr));
        }
        reverbKnobs.aim({ onePole(s.revLowcut), onePole((hall ? 9000.f : 11500.f) - 7900.f * pct(s.revDamp)),
                          freeze ? 0.f : sr * 0.00085f * pct(s.revMod), pct(s.revMix),
                          loop[0], loop[1], loop[2], loop[3], hall ? 1.f : 0.f, s.revMode == 2 ? 1.f : 0.f,
                          freeze ? 1.f : 0.f, s.revPreHpf ? 1.f : 0.f }, rampLength);
        reverbTime.aim({ clampf(s.revPredelay, 0.f, 180.f) * sr * 0.001f }, glideLength);
        const float preHp = onePole(240.f), step = tau * (hall ? 0.31f : 0.58f) / sr, smooth = rampCoef;
        auto k = reverbKnobs;
        if (freeze && k[frozen] == 1.f) pre.reset();
        if ((freeze && k[frozen] == 1.f) || (s.revMode != 2 && k[shimmerMix] == 0.f)) shimmer.reset();
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            reverbTime.tick(glideCoef);
            float send = 0.f;
            if (k[frozen] < 1.f)
            {
                const float mono = (l + r) * 0.5f * enter(7);
                float x = mono - lp(mono, rev.hp, k[hp]);
                x -= k[preCut] * lp(x, rev.preHp, preHp);
                const float wait = reverbTime[0];
                send = wait < 1.f ? mix(x, pre.read(1.f), wait) : pre.read(wait);
                pre.push(x);
                if (k[shimmerMix] > 0.f) send = mix(send, 0.65f * send + 0.65f * octaveUp(send), k[shimmerMix]);
                send *= 1.f - k[frozen];
            }
            const float phase = advance(rev.phase, step);
            const float a = k[depth] * std::sin(phase), b = k[depth] * std::sin(phase + tau * 0.25f);
            const float shift[] = { a, b, -a, -b };
            float y[4], sum = 0.f;
            for (int t = 0; t < 4; ++t)
            {
                const auto& line = tank[size_t(t)];
                float tap = 0.f;
                if (k[hallMix] < 1.f) tap += (1.f - k[hallMix]) * line.read(roomTap[t] + shift[t]);
                if (k[hallMix] > 0.f) tap += k[hallMix] * line.read(hallTap[t] + shift[t]);
                y[t] = k[frozen] == 1.f ? tap : mix(lp(tap, rev.damp[t], k[damp]), tap, k[frozen]);
                sum += y[t];
            }
            // Orthogonal reflection preserves energy at unity feedback. Frozen
            // lines also use integer taps, no damping and no new excitation.
            for (int t = 0; t < 4; ++t)
                tank[size_t(t)].push(0.5f * send + k[size_t(feedback + t)] * (y[t] - 0.5f * sum));
            l = mix(l, (y[0] + y[1] - y[2] + y[3]) * 0.5f, k[wetMix]);
            r = mix(r, (y[0] - y[1] + y[2] + y[3]) * 0.5f, k[wetMix]);
        });
        reverbKnobs = k;
    }

    void processDrive(Audio block, const ChainState& s)
    {
        enum { hp, mid, fat, hump, gain, od, klone, rodent, boost, trim, output, clean };
        const float amount = pct(s.driveAmt);
        const int mode = s.driveMode;
        driveKnobs.aim({ onePole(s.driveLow * (s.driveFat ? 0.65f : 1.f)),
                         onePole(mode == 1 ? 2000.f : mode == 2 ? 2600.f : 1550.f), s.driveFat ? 0.41f : 0.f,
                         dbToGain(pct(s.driveMidHump) * (mode == 0 ? 9.f : 6.f)) - 1.f,
                         (mode == 1 ? 0.75f + 3.f * amount : mode == 2 ? 1.f + 7.f * amount : 0.6f + 4.f * amount)
                             * (s.driveHiVolt ? 0.65f : 1.f),
                         mode == 0 ? 1.f : 0.f, mode == 1 ? 1.f : 0.f, mode == 2 ? 1.f : 0.f,
                         dbToGain(0.8f * eqDb(s.driveTone)) - 1.f, s.driveHiVolt ? 1.f : 0.8f,
                         pct(s.driveLevel), pct(s.driveCleanMix) }, rampLength);
        const float bass = onePole(310.f), tone = onePole(1700.f), dc = onePole(18.f), smooth = rampCoef;
        auto k = driveKnobs;
        int frame = 0;
        auto shape = [&](float x) {
            float y = 0.f;
            if (k[od] > 0.f) y += k[od] * std::tanh(x * (x < 0.f ? 1.65f : 2.2f));
            if (k[klone] > 0.f) y += k[klone] * 1.5f * x / (1.f + 0.5f * std::abs(x));
            if (k[rodent] > 0.f) y += k[rodent] * clampf(2.8f * x, -0.92f, 0.92f);
            return y;
        };
        // The clean share comes from the aligned input, in step with the shaper.
        auto channel = [&](float dry, float clean_, Drive& d) {
            float x = dry - lp(dry, d.hp, k[hp]);
            const float low = lp(x, d.bass, bass);
            x += k[hump] * (lp(x, d.mid, k[mid]) - low) + k[fat] * low;
            x = oversample(x * k[gain], d.shaper, shape);
            x -= lp(x, d.dc, dc);
            x += k[boost] * (x - lp(x, d.tone, tone));
            return k[output] * mix(x * k[trim], clean_, k[clean]);
        };
        block.frames([&](float& l, float& r) {
            k.tick(smooth);
            l = channel(l, skipLeft[size_t(frame)], drive[0]);
            r = channel(r, skipRight[size_t(frame)], drive[1]);
            ++frame;
        });
        driveKnobs = k;
    }
};

inline float bufferPeak(const float* samples, int n)
{
    float peak = 0.f;
    if (samples == nullptr)
        return peak;
    for (int i = 0; i < n; ++i)
        peak = std::max(peak, std::abs(samples[i]));
    return peak;
}

inline void copySamples(const float* src, float* dst, int n)
{
    if (src == nullptr || dst == nullptr || src == dst)
        return;
    for (int i = 0; i < n; ++i)
        dst[i] = src[i];
}

// A broken upstream plug-in can send NaN, Inf or absurd levels. One such sample
// must not poison the filters, meters or tuner. +36 dBFS is far above any real signal.
inline void sanitise(float* samples, int n)
{
    constexpr float ceiling = 64.f;
    if (samples == nullptr) return;
    for (int i = 0; i < n; ++i)
        if (!(std::abs(samples[i]) <= ceiling))
            samples[i] = std::isfinite(samples[i]) ? std::copysign(ceiling, samples[i]) : 0.f;
}

struct BlockIo
{
    float inPeak = 0.f;
    float outPeak = 0.f;
    float compGrDb = 0.f;
    float gateGain = 1.f;
    bool gateOpen = true;
};

inline BlockIo processGuitarStereo(Chain& chain, float* ch0, float* ch1, int n, int numInputs,
                                   const ChainState& state, float* scratch, float* tunerTap, bool hostBypass = false)
{
    BlockIo io;
    if (n <= 0 || scratch == nullptr || (ch0 == nullptr && ch1 == nullptr))
        return io;
    if (numInputs > 0) sanitise(ch0, n);
    if (numInputs > 1) sanitise(ch1, n);
    float* main = ch0 != nullptr ? ch0 : ch1;
    float* side = ch0 != nullptr ? ch1 : nullptr;
    const int latency = latencySamples(state, chain.rate());
    std::array<float, Chain::maxChunk> rawLeft, rawRight;
    for (int at = 0; at < n; at += Chain::maxChunk)
    {
        const int count = std::min(Chain::maxChunk, n - at);
        float* l = main + at;
        float* r = side != nullptr ? side + at : nullptr;
        chain.rawInput(l, numInputs > 1 ? r : nullptr, rawLeft.data(), rawRight.data(), count, latency);
        // The effects hear one guitar on both channels; bypass gets the original pair.
        chain.selectInput(l, r, count, numInputs, scratch + at);
        if (tunerTap != nullptr)
            copySamples(scratch + at, tunerTap + at, count);
        copySamples(scratch + at, l, count);
        copySamples(scratch + at, r, count);
        float inPeak = 0.f, outPeak = 0.f;
        chain.process(l, r, count, state, inPeak, outPeak, rawLeft.data(), rawRight.data(), hostBypass);
        io.inPeak = std::max(io.inPeak, inPeak);
        io.outPeak = std::max(io.outPeak, outPeak);
        io.compGrDb = std::max(io.compGrDb, chain.getCompGrDb());
    }
    io.gateGain = chain.getGateGain();
    io.gateOpen = chain.isGateOpen();
    return io;
}

} // namespace epiktone
