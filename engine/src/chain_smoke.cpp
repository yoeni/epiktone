#include "Chain.h"
#include "UiScale.h"

#include <cmath>
#include <cstdio>
#include <limits>
#include <utility>
#include <vector>

namespace
{
float energy(const std::vector<float>& buf)
{
    double sum = 0.0;
    for (float v : buf)
        sum += double(v) * double(v);
    return float(std::sqrt(sum / double(buf.size())));
}

std::vector<float> tone(int n, float amp)
{
    std::vector<float> buf(static_cast<size_t>(n));
    for (int i = 0; i < n; ++i)
        buf[size_t(i)] = amp * std::sin(2.0 * 3.141592653589793 * 220.0 * i / 48000.0);
    return buf;
}

std::vector<float> run(const epiktone::ChainState& state, const std::vector<float>& input)
{
    epiktone::Chain chain;
    chain.prepare(48000.0);
    auto left = input;
    std::vector<float> right(input.size(), 0.f);
    float inPeak = 0.f;
    float outPeak = 0.f;
    chain.process(left.data(), right.data(), int(left.size()), state, inPeak, outPeak);
    return left;
}

using State = epiktone::ChainState;
using Samples = std::vector<float>;

State dryState()
{
    State s;
    s.ampOn = s.gateOn = s.cabOn = false;
    return s;
}

struct Render
{
    Samples left, right, tap;
    epiktone::BlockIo last;
};

Render render(epiktone::Chain& chain, const State& s, const Samples& input, int blockSize = 127)
{
    Render result { input, Samples(input.size()), Samples(input.size()), {} };
    Samples scratch(size_t(blockSize), 0.f);
    for (int i = 0; i < int(input.size()); i += blockSize)
    {
        const int count = std::min(blockSize, int(input.size()) - i);
        result.last = epiktone::processGuitarStereo(chain, result.left.data() + i, result.right.data() + i,
                                                   count, 1, s, scratch.data(), result.tap.data() + i);
    }
    return result;
}

Render render(const State& s, const Samples& input)
{
    epiktone::Chain chain;
    chain.prepare(48000.);
    return render(chain, s, input);
}

// Switches crossfade and settings glide; let them finish before exact comparisons.
void settle(epiktone::Chain& chain, const State& s, const Samples& input = Samples(9600))
{
    render(chain, s, input);
}

// The input as an exact dry path returns it: only late by the shapers.
Samples late(const Samples& input, double rate = 48000.)
{
    Samples out(input.size());
    const size_t delay = size_t(2 * epiktone::shaperLatencySamples(rate));
    for (size_t i = delay; i < out.size(); ++i) out[i] = input[i - delay];
    return out;
}

int failures = 0, comparisons = 0;
float minDifference = 1.f;

void check(bool ok, const char* what)
{
    if (ok) return;
    std::printf("FAIL: %s\n", what);
    ++failures;
}

// Compare both channels, not just their RMS: phase, pitch and panning can
// change significantly at constant loudness. Reject near-numerical differences.
void different(const Render& a, const Render& b, const char* name)
{
    double delta = 0., reference = 0.;
    for (size_t i = 0; i < a.left.size(); ++i)
    {
        const double l = a.left[i] - b.left[i], r = a.right[i] - b.right[i];
        delta += l * l + r * r;
        reference += a.left[i] * a.left[i] + a.right[i] * a.right[i];
    }
    const float relative = float(std::sqrt(delta / std::max(1.e-12, reference)));
    if (!(relative > 0.01f && relative < 1.e5f))
        std::printf("relative stereo difference: %g\n", relative);
    check(relative > 0.01f && relative < 1.e5f, name);
    minDifference = std::min(minDifference, relative);
    ++comparisons;
}

Samples excitation()
{
    // A bass-rich pick attack, quieter sustain, a second attack and a tail.
    Samples input(24000);
    for (size_t i = 0; i < input.size(); ++i)
    {
        const double t = 6.283185307179586 * i / 48000.;
        const double gain = i < 4800 ? 1. : i < 12000 ? 0.19 : i < 15800 ? 0.72 : 0.;
        input[i] = float(gain * (0.29 * std::sin(82.41 * t) + 0.12 * std::sin(330 * t)
                     + 0.09 * std::sin(990 * t) + 0.075 * std::sin(3100 * t) + 0.06 * std::sin(7410 * t)));
    }
    return input;
}

void parameterChecks()
{
    auto input = excitation();
    State s = dryState();
    Render base = render(s, input);
    auto change = [&](auto field, auto value, const char* name) {
        State other = s;
        other.*field = value;
        different(base, render(other, input), name);
    };
    auto modes = [&](int State::*field, int count, const char* name) {
        std::vector<Render> voices;
        for (int i = 0; i < count; ++i)
        {
            State other = s;
            other.*field = i;
            auto voice = render(other, input);
            for (const auto& previous : voices) different(previous, voice, name);
            voices.push_back(std::move(voice));
        }
    };
#define CHANGE(field, value) change(&State::field, value, #field)
#define MODES(field) modes(&State::field, 3, #field)
    CHANGE(inTrimDb, -6.f); CHANGE(outGainDb, -6.f);
    s.ampOn = true;
    base = render(s, input);
    MODES(ampChannel);
    CHANGE(ampOn, false); CHANGE(ampGain, 100.f); CHANGE(ampMaster, 25.f);
    CHANGE(ampBass, 0.f); CHANGE(ampMid, 100.f); CHANGE(ampTreble, 0.f);
    CHANGE(ampPresence, 100.f); CHANGE(tight, true); CHANGE(bright, true);

    s = dryState();
    s.delayOn = true;
    s.delayTime = 83.f;
    base = render(s, input);
    MODES(delayMode);
    CHANGE(delayOn, false); CHANGE(delayTime, 157.f); CHANGE(delayFb, 85.f);
    CHANGE(delayDamp, 1500.f); CHANGE(delayMix, 90.f); CHANGE(delayWow, 100.f);
    CHANGE(delayStereo, 0.f); CHANGE(delayDucking, true);

    s = dryState();
    s.gateOn = true;
    s.gateThresh = -20.f;
    s.gateAttack = 21.f;
    // Mid-level sustain falls below the opening threshold but above the
    // hysteresis threshold, followed by an audible below-threshold floor.
    const auto original = input;
    for (int i = 4800; i < 24000; ++i) input[i] = i < 12000 ? 0.078f : 0.035f;
    base = render(s, input);
    MODES(gateMode);
    CHANGE(gateOn, false); CHANGE(gateThresh, -40.f); CHANGE(gateHysteresis, 0.f);
    CHANGE(gateRange, 20.f); CHANGE(gateAttack, 0.5f); CHANGE(gateHold, 150.f);
    CHANGE(gateRelease, 350.f); CHANGE(gateHissCut, true);
    input = original;

    s = dryState();
    s.compOn = true;
    s.compThresh = -26.f;
    base = render(s, input);
    MODES(compMode);
    CHANGE(compOn, false); CHANGE(compThresh, -10.f); CHANGE(compRatio, 12.f);
    CHANGE(compAttack, 60.f); CHANGE(compRelease, 30.f); CHANGE(compBlend, 10.f);
    CHANGE(compMakeup, -5.f); CHANGE(compScHpf, true); CHANGE(compAir, true);

    s = dryState();
    s.cabOn = true;
    base = render(s, input);
    MODES(cabMode);
    modes(&State::cabModel, 5, "cabModel");
    CHANGE(cabOn, false); CHANGE(cabLow, 250.f); CHANGE(cabHigh, 3500.f);
    CHANGE(cabLevel, -12.f); CHANGE(cabRoom, 100.f); CHANGE(cabMix, 10.f);
    CHANGE(cabMicAAxis, 1.f); CHANGE(cabMicADist, 1.f); CHANGE(cabMicBlend, 100.f);
    CHANGE(cabMicBAxis, 0.f); CHANGE(cabMicBDist, 1.f); CHANGE(phaseInvert, true);
    for (int mode : { 1, 2 })
    {
        s.cabMode = mode;
        const auto solo = render(s, input);
        State other = s;
        other.cabMicBlend = 99.f;
        if (mode == 1) other.cabMicBAxis = other.cabMicBDist = 0.f;
        else other.cabMicAAxis = other.cabMicADist = 1.f;
        check(render(other, input).left == solo.left, "solo mic isolation");
    }

    s = dryState();
    s.chorusOn = true;
    base = render(s, input);
    MODES(chorusMode);
    CHANGE(chorusOn, false); CHANGE(chorusRate, 4.f); CHANGE(chorusDepth, 100.f);
    CHANGE(chorusMix, 90.f); CHANGE(chorusWidth, 0.f); CHANGE(chorusTone, 0.f);
    CHANGE(chorusPredelay, 15.f); CHANGE(chorusWarm, true); CHANGE(chorusWide, true);
    s.chorusWidth = 0.f;
    const auto narrow = render(s, input);
    check(narrow.left == narrow.right && base.left != base.right, "chorus mono/stereo width");

    s = dryState();
    s.reverbOn = true;
    base = render(s, input);
    MODES(revMode);
    CHANGE(reverbOn, false); CHANGE(revDecay, 0.3f); CHANGE(revMix, 95.f);
    CHANGE(revPredelay, 0.f); CHANGE(revDamp, 100.f); CHANGE(revLowcut, 360.f);
    CHANGE(revMod, 100.f); CHANGE(revPreHpf, true); CHANGE(revFreeze, true);

    s = dryState();
    s.driveOn = true;
    base = render(s, input);
    MODES(driveMode);
    CHANGE(driveOn, false); CHANGE(driveAmt, 100.f); CHANGE(driveTone, 0.f);
    CHANGE(driveLow, 340.f); CHANGE(driveLevel, 20.f); CHANGE(driveMidHump, 0.f);
    CHANGE(driveCleanMix, 95.f); CHANGE(driveFat, true); CHANGE(driveHiVolt, true);
#undef MODES
#undef CHANGE
    s.ampOn = true;
    base = render(s, input);
    std::swap(s.order[2], s.order[3]);
    different(base, render(s, input), "module order");
    std::printf("DSP: %d stereo comparisons, smallest relative RMS delta %.2f%%\n", comparisons, 100.f * minDifference);
}

void routingChecks()
{
    epiktone::Chain chain;
    chain.prepare(48000.);
    const auto input = tone(9600, 0.4f);
    const Samples silence(input.size());
    State s;
    s.compOn = s.driveOn = s.chorusOn = s.delayOn = s.reverbOn = true;
    s.delayTime = 60.f;
    s.inTrimDb = 9.f;
    s.outGainDb = -3.f;
    render(chain, s, input);
    s.ampMaster = 0.f;
    auto result = render(chain, s, input);
    check(result.left == silence && result.right == silence && result.tap == input && result.last.outPeak == 0.f,
          "master zero silences tails, not tuner");
    s.bypass = true;
    result = render(chain, s, input);
    check(result.left == late(input) && result.right == late(input) && result.tap == input &&
          result.last.inPeak == result.last.outPeak && result.last.compGrDb == 0.f &&
          result.last.gateGain == 1.f && result.last.gateOpen, "true dry bypass including trim/master/telemetry");
    settle(chain, s);
    Samples left(80), right(80), scratch(80), tap(80);
    left[0] = -0.98f;
    left[1] = 0.2f;
    right[0] = 0.04f;
    right[1] = 1.15f;
    const auto dryL = left, dryR = right;
    const auto io = epiktone::processGuitarStereo(chain, left.data(), right.data(), 80, 2, s, scratch.data(), tap.data());
    check(left == late(dryL) && right == late(dryR) && io.outPeak == 1.15f && io.inPeak == io.outPeak,
          "two-channel bypass preserves both channels at full scale");
    s.outputMuted = true;
    result = render(chain, s, input);
    check(result.left == silence && result.right == silence && result.tap == input, "mute overrides bypass");
    s.outputMuted = s.bypass = false;
    s.ampMaster = 72.f;
    result = render(chain, s, silence);
    check(result.left == silence && result.right == silence, "no stale effect tails on resume");
    s = dryState();
    settle(chain, s);
    result = render(chain, s, input);
    check(result.left == late(input) && result.right == late(input), "disabled modules are transparent");
    settle(chain, s);
    check(render(chain, s, dryR).left == late(dryR), "no hidden limiter with all modules bypassed");
    s.cabOn = s.compOn = s.chorusOn = s.delayOn = s.reverbOn = true;
    s.cabMix = s.compBlend = s.chorusMix = s.delayMix = s.revMix = 0.f;
    settle(chain, s);
    result = render(chain, s, input);
    check(result.left == late(input) && result.right == late(input), "zero mixes are dry");

    s = dryState();
    s.gateOn = true;
    s.gateThresh = -20.f;
    s.gateRange = 100.f;
    s.gateRelease = 15.f;
    const Samples quiet(9600, 0.07f);
    settle(chain, s, quiet);
    result = render(chain, s, quiet);
    check(!result.last.gateOpen && result.last.gateGain == 0.f && result.left == silence, "gate cold closure");
    result = render(chain, s, input);
    check(result.last.gateOpen && result.last.gateGain > 0.99f, "gate opens on signal");
    result = render(chain, s, quiet);
    check(result.last.gateOpen && result.last.gateGain > 0.99f, "gate hysteresis holds");
    result = render(chain, s, Samples(480, 0.01f));
    check(result.last.gateOpen, "gate hold");
    result = render(chain, s, Samples(9600, 0.01f));
    check(!result.last.gateOpen && result.last.gateGain < 0.0001f, "gate release");
    s.gateOn = false;
    settle(chain, s, quiet);
    result = render(chain, s, quiet);
    check(result.last.gateOpen && result.last.gateGain == 1.f && result.left == quiet, "gate bypass resets meter");
    s.gateOn = true;
    s.gateRange = 60.f;
    result = render(chain, s, quiet);
    check(!result.last.gateOpen && std::abs(result.last.gateGain - 0.4f) < 0.001f, "gate re-enabled at range floor");
    s.bypass = true;
    settle(chain, s, quiet);
    result = render(chain, s, quiet);
    check(result.last.gateOpen && result.last.gateGain == 1.f && result.left == quiet, "global bypass resets gate");

    s = dryState();
    s.compOn = true;
    s.compRatio = 4.f;
    s.compThresh = -20.f;
    const Samples loud(9600, 0.5f);
    const float expected = (20.f * std::log10(0.5f) + 20.f) * 0.75f;
    for (float blend : { 0.f, 30.f, 100.f })
    {
        s.compBlend = blend;
        result = render(chain, s, loud);
        check(std::abs(result.last.compGrDb - expected) < 0.01f, "GR is raw positive dB independent of blend");
    }
    s.compOn = false;
    check(render(chain, s, loud).last.compGrDb == 0.f, "GR cleared on comp bypass");
}

// In, Out and Master changes glide over ~20 ms instead of stepping, but the
// first block after prepare() and the settled gain are exact.
void rampChecks()
{
    const float dc = 0.05f;
    const Samples level(9600, dc);
    auto maxStep = [](const Samples& a, float previous) {
        float step = 0.f;
        for (float v : a)
        {
            step = std::max(step, std::abs(v - previous));
            previous = v;
        }
        return step;
    };
    // A zero cab mix is transparent but keeps the chain off the dry fast path.
    for (float State::*field : { &State::outGainDb, &State::inTrimDb })
    {
        epiktone::Chain chain;
        chain.prepare(48000.);
        State s = dryState();
        s.cabOn = true;
        s.cabMix = 0.f;
        s.*field = -12.f;
        auto before = render(chain, s, level);
        check(before.left[size_t(2 * epiktone::shaperLatencySamples(48000.))] == dc * epiktone::dbToGain(-12.f), "first block after prepare has no fade-in");
        s.*field = 12.f;
        const auto after = render(chain, s, level);
        const float jump = dc * (epiktone::dbToGain(12.f) - epiktone::dbToGain(-12.f));
        check(maxStep(after.left, before.left.back()) < 0.01f * jump, "gain step glides without a jump");
        check(std::abs(after.left[960] - dc * epiktone::dbToGain(12.f)) < 0.1f * jump, "gain glide reaches target in 20 ms");
        check(after.left.back() == dc * epiktone::dbToGain(12.f), "settled gain is exact");
    }

    epiktone::Chain chain;
    chain.prepare(48000.);
    State s = dryState();
    s.ampOn = true;
    s.ampMaster = 100.f;
    const auto sine = tone(9600, 0.1f);
    const auto loud = render(chain, s, sine);
    const float peak = epiktone::bufferPeak(loud.left.data() + 7680, 1920);
    auto unchanged = chain;
    const auto same = render(unchanged, s, sine);
    s.ampMaster = 10.f;
    const auto quiet = render(chain, s, sine);
    check(epiktone::bufferPeak(quiet.left.data(), 120) > 0.75f * epiktone::bufferPeak(same.left.data(), 120), "master change glides");
    check(std::abs(epiktone::bufferPeak(quiet.left.data() + 7680, 1920) - 0.1f * peak) < 0.005f * peak,
          "master glide settles on the new level");
}

// Energy above 5 kHz in the half second after a single change under a steady 220 Hz sine. A hard
// step in any gain, mix or routing shows up here as a click.
float clickPeak(State from, State to, bool stereoInput = false)
{
    float worst = 0.f;
    for (int phase = 0; phase < 4; ++phase)
    {
        epiktone::Chain chain;
        chain.prepare(48000.);
        const int change = 24000 + 128 * phase;
        Samples left(52800), right(left.size()), scratch(128);
        for (size_t i = 0; i < left.size(); ++i)
        {
            left[i] = 0.25f * float(std::sin(6.283185307179586 * 220. * double(i) / 48000.));
            right[i] = stereoInput ? -0.5f * left[i] : 0.f;
        }
        for (int i = 0; i < int(left.size()); i += 128)
            epiktone::processGuitarStereo(chain, left.data() + i, right.data() + i, std::min(128, int(left.size()) - i),
                                          stereoInput ? 2 : 1, i < change ? from : to, scratch.data(), nullptr);
        for (const auto* channel : { &left, &right })
        {
            // Two Butterworth high-pass sections at 5 kHz.
            const double w = 6.283185307179586 * 5000. / 48000., c = std::cos(w), alpha = std::sin(w) / 1.41421356, a0 = 1. + alpha;
            double z[4] {};
            for (int i = change - 4800; i < int(left.size()); ++i)
            {
                double x = (*channel)[size_t(i)];
                for (int k = 0; k < 4; k += 2)
                {
                    const double y = 0.5 * (1. + c) / a0 * x + z[k];
                    z[k] = -(1. + c) / a0 * x + 2. * c / a0 * y + z[k + 1];
                    z[k + 1] = 0.5 * (1. + c) / a0 * x - (1. - alpha) / a0 * y;
                    x = y;
                }
                if (i >= change) worst = std::max(worst, float(std::abs(x)));
            }
        }
    }
    return worst;
}

void clickChecks()
{
    float loudest = 0.f;
    auto quiet = [&](const char* name, const State& from, auto edit, bool stereoInput = false) {
        State to = from;
        edit(to);
        const float peak = std::max(clickPeak(from, to, stereoInput), clickPeak(to, from, stereoInput));
        const float db = 20.f * std::log10(std::max(peak, 1.e-9f));
        loudest = std::max(loudest, peak);
        if (db > -45.f) std::printf("click %.1f dBFS: %s\n", db, name);
        check(db <= -45.f, "a change must not click");
    };
    State amp = dryState();
    amp.ampOn = amp.cabOn = true;
    amp.ampGain = 24.f;
    quiet("amp gain", amp, [](State& s) { s.ampGain = 50.f; });
    quiet("amp tone", amp, [](State& s) { s.ampBass = 100.f; s.ampMid = 0.f; s.ampTreble = 100.f; s.ampPresence = 0.f; });
    quiet("amp switches", amp, [](State& s) { s.tight = s.bright = true; });
    quiet("cab level", amp, [](State& s) { s.cabLevel = -12.f; });
    quiet("cab mix", amp, [](State& s) { s.cabMix = 20.f; });
    quiet("cab phase", amp, [](State& s) { s.phaseInvert = true; });
    quiet("cab model", amp, [](State& s) { s.cabModel = 3; });
    quiet("cab mics", amp, [](State& s) { s.cabMode = 2; s.cabMicBDist = 1.f; s.cabRoom = 100.f; });
    quiet("bypass", amp, [](State& s) { s.bypass = true; });
    quiet("stereo bypass", amp, [](State& s) { s.bypass = true; }, true);
    quiet("amp off", amp, [](State& s) { s.ampOn = false; });
    quiet("cab off", amp, [](State& s) { s.cabOn = false; });
    State dirty = amp;
    dirty.driveOn = true;
    dirty.driveMode = 1;
    dirty.driveAmt = 0.f;
    dirty.driveMidHump = 0.f;
    quiet("drive off", dirty, [](State& s) { s.driveOn = false; });
    quiet("drive level", dirty, [](State& s) { s.driveLevel = 20.f; s.driveCleanMix = 90.f; });
    quiet("module order", dirty, [](State& s) { std::swap(s.order[2], s.order[4]); });
    State comp = dryState();
    comp.compOn = true;
    quiet("comp", comp, [](State& s) { s.compMakeup = 12.f; s.compThresh = -40.f; s.compBlend = 100.f; });
    quiet("comp mode", comp, [](State& s) { s.compMode = 2; s.compAir = true; });
    quiet("comp off", comp, [](State& s) { s.compOn = false; });
    State gate = dryState();
    gate.gateOn = true;
    quiet("gate switches", gate, [](State& s) { s.gateHissCut = s.gateLookahead = true; });
    quiet("gate off", gate, [](State& s) { s.gateOn = false; });
    State chorus = dryState();
    chorus.chorusOn = true;
    quiet("chorus", chorus, [](State& s) { s.chorusMix = 100.f; s.chorusPredelay = 15.f; });
    quiet("chorus mode", chorus, [](State& s) { s.chorusMode = 2; s.chorusWide = s.chorusWarm = true; });
    quiet("chorus off", chorus, [](State& s) { s.chorusOn = false; });
    State delay = dryState();
    delay.delayOn = true;
    quiet("delay", delay, [](State& s) { s.delayMix = 90.f; s.delayDucking = true; });
    quiet("delay mode", delay, [](State& s) { s.delayMode = 2; });
    quiet("delay off", delay, [](State& s) { s.delayOn = false; });
    State reverb = dryState();
    reverb.reverbOn = true;
    quiet("reverb", reverb, [](State& s) { s.revMix = 90.f; s.revDecay = 0.5f; s.revPreHpf = true; });
    quiet("reverb predelay", reverb, [](State& s) { s.revPredelay = 120.f; });
    quiet("reverb mode", reverb, [](State& s) { s.revMode = 1; });
    quiet("reverb freeze", reverb, [](State& s) { s.revFreeze = true; });
    quiet("reverb off", reverb, [](State& s) { s.reverbOn = false; });
    std::printf("clicks: loudest change %.1f dBFS above 5 kHz\n", 20.f * std::log10(std::max(loudest, 1.e-9f)));
}

// The loudest tone below 8 kHz that is not a harmonic of the note, relative to it.
float aliasDb(const State& s, double rate, double hz)
{
    constexpr int n = 8192;
    epiktone::Chain chain;
    chain.prepare(rate);
    const int bin = int(hz * n / rate) | 1;
    Samples input(size_t(3 * n));
    for (size_t i = 0; i < input.size(); ++i)
        input[i] = 0.5f * float(std::sin(6.283185307179586 * double((int64_t(i) * bin) % n) / n));
    const auto out = render(chain, s, input).left;
    std::vector<double> wave(size_t(n), 0.);
    for (int i = 0; i < n; ++i) wave[size_t(i)] = std::cos(6.283185307179586 * i / n);
    auto level = [&](int k) {
        double re = 0., im = 0.;
        for (int i = 0; i < n; ++i)
        {
            const double x = out[size_t(2 * n + i)];
            re += x * wave[size_t((int64_t(k) * i) % n)];
            im += x * wave[size_t((int64_t(k) * i + n / 4) % n)];
        }
        return std::sqrt(re * re + im * im);
    };
    double worst = 1.e-12;
    for (int k = 20; k < int(8000. * n / rate); ++k)
        if (k % bin != 0) worst = std::max(worst, level(k));
    return float(20. * std::log10(worst / level(bin)));
}

void aliasChecks()
{
    State s = dryState();
    s.ampOn = s.cabOn = true;
    s.ampChannel = 2;
    s.ampGain = 100.f;
    const float lead = aliasDb(s, 48000., 2637.);
    s.driveOn = true;
    s.driveMode = 2;
    s.driveAmt = 100.f;
    const float stacked = aliasDb(s, 48000., 1245.), high = aliasDb(s, 96000., 1245.);
    std::printf("aliasing: Lead %.1f dB, Drive + Lead %.1f dB, at 96 kHz %.1f dB\n", lead, stacked, high);
    check(lead < -70.f && stacked < -45.f && high < -43.f, "distortion stays free of audible aliasing");

    // Oversampling itself must be inaudible: a quiet signal keeps its level and arrives on time.
    for (double rate : { 44100., 48000., 96000. })
    {
        epiktone::Chain chain, plain;
        chain.prepare(rate);
        plain.prepare(rate);
        State quiet = dryState(), blend = dryState();
        blend.driveOn = true;
        blend.driveCleanMix = 100.f;
        blend.driveLevel = 100.f;
        quiet.driveOn = false;
        const auto input = tone(9600, 0.2f);
        settle(chain, blend);
        check(render(chain, blend, input).left == late(input, rate), "the clean share of Drive is only delayed");
        State amp = dryState();
        amp.ampOn = true;
        amp.ampChannel = 0;
        amp.ampGain = 0.f;
        amp.ampMaster = 100.f;
        amp.ampBass = amp.ampMid = amp.ampTreble = amp.ampPresence = 50.f;
        amp.bright = amp.tight = false;
        Samples soft(4800);
        for (size_t i = 0; i < soft.size(); ++i) soft[i] = 0.001f * float(std::sin(6.283185307179586 * 5000. * double(i) / rate));
        const auto out = render(plain, amp, soft).left;
        const size_t delay = size_t(2 * epiktone::shaperLatencySamples(rate));
        double error = 0., power = 0.;
        for (size_t i = 2400; i < soft.size(); ++i)
        {
            error += std::pow(double(out[i]) / 0.35 - soft[i - delay], 2.);
            power += std::pow(double(soft[i - delay]), 2.);
        }
        check(error < 0.0005 * power, "the shaper keeps level and timing");
    }
}

void gateLookaheadChecks()
{
    epiktone::Chain chain;
    for (double rate : { 44100., 48000., 96000., 192000. })
    {
        const int latency = int(std::round(rate * 3. / 1000.));
        chain.prepare(rate);
        State s = dryState();
        s.gateOn = true;
        s.gateThresh = -20.f;
        s.gateRange = 100.f;
        s.gateHold = 0.f;
        const int base = 2 * epiktone::shaperLatencySamples(rate), total = latency + base;
        check(epiktone::latencySamples(s, rate) == base, "lookahead defaults off");
        s.gateLookahead = true;
        check(epiktone::latencySamples(s, rate) == total, "3 ms gate latency");

        // Only the right channel crosses the threshold. The detector must open
        // immediately, before either channel produces audio.
        const int n = 2 * total + 17;
        Samples left(n), right(n);
        left[0] = 0.05f;
        right[0] = -0.5f;
        float inPeak, outPeak;
        for (int i = 0; i < n;)
        {
            const int count = std::min(n - i, 1 + i % 47);
            chain.process(left.data() + i, right.data() + i, count, s, inPeak, outPeak);
            if (i == 0)
                check(chain.isGateOpen() && inPeak == 0.5f && outPeak == 0.f, "undelayed gate detector");
            i += count;
        }
        check(right[total] < -0.49f && std::abs(left[total] + 0.1f * right[total]) < 1.e-6f,
              "lookahead preserves stereo transient at zero hold");
        left[total] = right[total] = 0.f;
        const Samples silence(n);
        check(left == silence && right == silence, "exact stereo delay across variable blocks");

        // Unity floor makes any stale audio observable even after the detector resets.
        s.gateRange = 0.f;
        chain.prepare(rate);
        Samples impulse(n), expected(n);
        impulse[0] = expected[total] = 0.5f;
        const auto delayed = render(chain, s, impulse, 7);
        check(delayed.tap == impulse, "tuner tap stays pre-lookahead");
        check(delayed.left == expected && delayed.right == expected, "gate delays both guitar outputs");

        Samples pulse(100);
        pulse[0] = 0.5f;
        const Samples pause(size_t(rate * 0.2));
        auto checkReset = [&](const char* name) {
            const auto resumed = render(chain, s, silence, 13);
            check(resumed.left == silence && resumed.right == silence, name);
        };
        render(chain, s, Samples { 0.5f });
        chain.prepare(rate);
        checkReset("prepare discards pending gate audio");
        auto interrupt = [&](State other, bool muted, const char* name) {
            settle(chain, s, pause);
            render(chain, s, Samples { 0.5f });
            // Mute acts at once; the other switches are transparent after their crossfade.
            if (!muted) settle(chain, other, pause);
            const auto result = render(chain, other, pulse);
            if (!muted) settle(chain, other, pause);
            const auto expectedOut = muted ? Samples(pulse.size()) : late(pulse, rate);
            check(epiktone::latencySamples(other, rate) == (muted ? total : base) &&
                  result.tap == pulse && result.left == expectedOut && result.right == expectedOut, name);
            checkReset(name);
        };
        State other = s;
        other.bypass = true;
        interrupt(other, false, "gate global bypass and resume");
        other = s;
        other.gateOn = false;
        interrupt(other, false, "gate disable and resume");
        other = s;
        other.gateLookahead = false;
        interrupt(other, false, "lookahead toggle and resume");
        other = s;
        other.tunerMuted = true;
        interrupt(other, true, "tuner mute keeps gate latency and clears audio");
        other = s;
        other.outputMuted = true;
        interrupt(other, true, "output mute keeps gate latency and clears audio");
    }
}

// Bad samples can also arrive between modules; the chain has to heal itself.
void brokenSampleChecks()
{
    for (float bad : { std::nanf(""), std::numeric_limits<float>::infinity() })
    {
        epiktone::Chain chain;
        chain.prepare(48000.);
        State s;
        s.compOn = s.driveOn = s.chorusOn = s.delayOn = s.reverbOn = true;
        auto left = tone(24000, 0.25f), right = left;
        left[1000] = bad;
        float inPeak = 0.f, outPeak = 0.f;
        bool finite = true;
        for (int i = 0; i < 24000; i += 120)
        {
            chain.process(left.data() + i, right.data() + i, 120, s, inPeak, outPeak);
            for (int k = i; k < i + 120; ++k) finite = finite && std::abs(left[k]) <= 1.f && std::abs(right[k]) <= 1.f;
        }
        check(finite, "a broken sample inside the chain never reaches the output");
        check(epiktone::bufferPeak(left.data() + 19200, 4800) > 0.001f, "the chain recovers from a broken sample");
    }
}

void effectChecks()
{
    State s = dryState();
    s.delayOn = true;
    s.delayMode = 2;
    s.delayMix = s.delayStereo = 100.f;
    s.delayTime = 50.f;
    s.delayWow = 0.f;
    s.delayFb = 70.f;
    Samples impulse(9600);
    impulse[0] = 0.5f;
    const auto ping = render(s, impulse);
    for (int repeat = 1; repeat <= 3; ++repeat)
    {
        const int at = repeat * 2400;
        const float l = epiktone::bufferPeak(ping.left.data() + at, 80);
        const float r = epiktone::bufferPeak(ping.right.data() + at, 80);
        check(repeat % 2 ? l > 0.01f && r < 1.e-6f : r > 0.01f && l < 1.e-6f, "ping-pong alternating taps");
    }
    s.delayStereo = 0.f;
    const auto mono = render(s, impulse);
    check(mono.left == mono.right, "ping-pong zero width");
    s.delayTime = 1400.f;
    s.delayFb = 0.f;
    Samples wrap(180000);
    wrap[80000] = 0.5f;
    const auto wrapped = render(s, wrap);
    const int repeatAt = 147200 + 2 * epiktone::shaperLatencySamples(48000.);
    check(epiktone::bufferPeak(wrapped.left.data(), repeatAt) == 0.f && wrapped.left[size_t(repeatAt)] > 0.1f,
          "long delay time after ring buffer wrap");

    s = dryState();
    s.reverbOn = true;
    s.revMix = 100.f;
    s.revDecay = 0.3f;
    s.revPredelay = 0.f;
    epiktone::Chain chain;
    chain.prepare(48000.);
    const Samples toneIn = tone(9600, 0.25f);
    const Samples silence(48000);
    render(chain, s, toneIn);
    s.revFreeze = true;
    settle(chain, s);
    auto held = chain;
    auto tail = render(held, s, silence);
    auto playing = render(chain, s, tone(48000, 0.5f));
    check(tail.left == playing.left && tail.right == playing.right, "freeze rejects fresh input");
    tail = render(held, s, silence);
    check(energy(tail.left) > 0.001f && energy(tail.right) > 0.001f, "freeze holds existing sound");
    s.revFreeze = false;
    render(held, s, silence);
    check(energy(render(held, s, silence).left) < 1.e-5f, "unfreeze resumes decay");

    s = State {};
    s.compOn = s.driveOn = s.chorusOn = s.delayOn = s.reverbOn = true;
    s.revMode = s.chorusMode = s.ampChannel = s.driveMode = 2;
    s.revMod = s.chorusDepth = s.delayWow = s.ampGain = s.driveAmt = 100.f;
    s.revDecay = 10.f;
    s.delayFb = 92.f;
    s.delayTime = 40.f;
    s.chorusPredelay = 2.f;
    const auto input = excitation();
    for (double rate : { 44100., 48000., 96000., 192000. })
    {
        chain.prepare(rate);
        const auto split = render(chain, s, input);
        chain.prepare(rate);
        const auto whole = render(chain, s, input, int(input.size()));
        check(split.left == whole.left && split.right == whole.right, "prepare reset and block independence");
        check(energy(split.left) > 0.001f && energy(split.right) > 0.001f &&
              whole.last.outPeak <= 1.f && whole.last.outPeak > 0.f, "bounded full chain at high settings");
    }
}
}

// Pure arithmetic of the editor's window size; needs no screen.
void uiScaleChecks()
{
    using epiktone::fitUiScale;
    const auto is = [](double scale, double expected) { return std::abs(scale - expected) < 1.e-9; };
    check(is(fitUiScale(1., 1920, 1040, 40, 90), 1.), "100% opens on a 1080p screen");
    check(is(fitUiScale(1., 1280, 680, 40, 90), 0.77), "a 1080p screen at 150% opens smaller");
    check(is(fitUiScale(0.7, 1280, 680, 40, 90), 0.7), "a smaller choice stays");
    check(is(fitUiScale(1.25, 1920, 1040, 40, 90), 1.25) && is(fitUiScale(1.25, 1600, 860, 40, 90), 1.01), "a larger choice shrinks only without room");
    check(is(fitUiScale(1., 900, 2000, 40, 90), 0.72), "a narrow screen limits the width");
    check(is(fitUiScale(1., 640, 400, 40, 90), 0.7) && is(fitUiScale(0.1, 1920, 1040, 40, 90), 0.7), "never below 70%");
    check(is(fitUiScale(1., 1180, 760, 0, 0), 1.), "an exact fit counts as fitting");
    bool inside = true;
    for (int height = 640; height < 1000; ++height)
        inside = inside && std::round(760 * fitUiScale(1.5, 4000, height, 40, 90)) <= height - 90;
    check(inside, "the rounded window stays inside the area");
}

int main()
{
    for (double rate : { 44100., 48000., 96000., 192000. })
    {
        const int count = 2048 * int(std::ceil(rate / 24000.));
        std::vector<float> notes(size_t(count), 0.f);
        if (epiktone::detectPitch(notes.data(), count, rate).voiced)
            return 1;
        for (double hz : { 82.41, 110., 146.83, 196., 246.94, 329.63, 440. })
        {
            for (int i = 0; i < count; ++i)
            {
                const double phase = 6.283185307179586 * hz * i / rate;
                notes[size_t(i)] = float(0.01 * (std::sin(phase) + 0.6 * std::sin(2 * phase)) + 0.01);
            }
            const auto pitch = epiktone::detectPitch(notes.data(), count, rate);
            if (!pitch.voiced || std::abs(1200. * std::log2(pitch.freq / hz)) > 2.)
            {
                std::printf("pitch %.2f Hz at %.0f Hz: %.3f Hz\n", hz, rate, pitch.freq);
                return 1;
            }
        }
    }
    std::printf("tuner: 28 string/rate checks passed\n");
    const auto input = tone(4800, 0.25f);
    epiktone::ChainState low;
    low.ampOn = true;
    low.ampChannel = 0;
    low.ampGain = 5.f;
    low.ampMaster = 40.f;
    low.cabOn = true;
    low.driveOn = false;
    low.gateOn = false;

    epiktone::ChainState high = low;
    high.ampChannel = 2;
    high.ampGain = 100.f;
    high.driveOn = true;
    high.driveAmt = 100.f;

    const float lowRms = energy(run(low, input));
    const float highRms = energy(run(high, input));
    if (!(highRms > lowRms * 1.15f))
    {
        std::printf("gain did not change the buffer: low %f high %f\n", lowRms, highRms);
        return 1;
    }

    epiktone::ChainState bypass = high;
    bypass.bypass = true;
    const float dryRms = energy(run(bypass, input));
    const float inputRms = energy(input);
    if (std::abs(dryRms - inputRms) / inputRms > 0.02f)
    {
        std::printf("bypass was not dry: dry %f input %f\n", dryRms, inputRms);
        return 1;
    }

    epiktone::ChainState muted = low;
    muted.tunerMuted = true;
    if (energy(run(muted, input)) > 0.0001f)
    {
        std::printf("mute did not silence the buffer\n");
        return 1;
    }

    std::printf("chain smoke ok low %f high %f dry %f\n", lowRms, highRms, dryRms);

    const int n = 4800;
    std::vector<float> sine(static_cast<size_t>(n));
    for (int i = 0; i < n; ++i)
        sine[size_t(i)] = 0.25f * std::sin(2.0 * 3.141592653589793 * 440.0 * i / 48000.0);

    auto channelEnergy = [](const std::vector<float>& buf) { return energy(buf); };
    epiktone::ChainState live;
    live.gateOn = false;
    live.ampOn = true;
    live.ampGain = 30.f;
    live.ampMaster = 70.f;
    live.cabOn = false;
    live.driveOn = false;
    live.bypass = false;
    live.outputMuted = false;

    auto runStereo = [&](bool signalOnRight, const epiktone::ChainState& state, std::vector<float>& tap) {
        epiktone::Chain chain;
        chain.prepare(48000.0);
        std::vector<float> ch0(static_cast<size_t>(n), 0.f);
        std::vector<float> ch1(static_cast<size_t>(n), 0.f);
        if (signalOnRight)
            ch1 = sine;
        else
            ch0 = sine;
        std::vector<float> scratch(static_cast<size_t>(n), 0.f);
        epiktone::processGuitarStereo(chain, ch0.data(), ch1.data(), n, 2, state, scratch.data(), tap.data());
        return std::pair<float, float>(channelEnergy(ch0), channelEnergy(ch1));
    };

    std::vector<float> tap(static_cast<size_t>(n), 0.f);
    const auto rightIn = runStereo(true, live, tap);
    const auto rightPitch = epiktone::detectPitch(tap.data(), n, 48000.0);
    if (rightIn.first < 0.02f || rightIn.second < 0.02f)
    {
        std::printf("right input stayed one-sided: ch0 %f ch1 %f\n", rightIn.first, rightIn.second);
        return 1;
    }
    if (!rightPitch.voiced || std::abs(rightPitch.freq - 440.f) > 4.f)
    {
        std::printf("tuner tap missed 440 Hz from the right input: freq %f voiced %d\n", rightPitch.freq, rightPitch.voiced ? 1 : 0);
        return 1;
    }

    const auto leftIn = runStereo(false, live, tap);
    if (leftIn.first < 0.02f || leftIn.second < 0.02f)
    {
        std::printf("left input was not copied to both outputs: ch0 %f ch1 %f\n", leftIn.first, leftIn.second);
        return 1;
    }

    epiktone::ChainState silenced = live;
    silenced.tunerListen = silenced.tunerMuted = silenced.bypass = true;
    const auto silentDry = runStereo(false, silenced, tap);
    if (silentDry.first != 0.f || silentDry.second != 0.f || !epiktone::detectPitch(tap.data(), n, 48000.).voiced)
        return 1;
    silenced = live;
    silenced.outputMuted = true;
    const auto mutedOut = runStereo(true, silenced, tap);
    const auto mutedPitch = epiktone::detectPitch(tap.data(), n, 48000.0);
    if (mutedOut.first > 0.0001f || mutedOut.second > 0.0001f)
    {
        std::printf("mute did not zero both outputs: ch0 %f ch1 %f\n", mutedOut.first, mutedOut.second);
        return 1;
    }
    if (!mutedPitch.voiced || std::abs(mutedPitch.freq - 440.f) > 4.f)
    {
        std::printf("mute stopped the tuner tap: freq %f\n", mutedPitch.freq);
        return 1;
    }

    std::printf("processBlock stereo right-in ch0 %f ch1 %f left-in ch0 %f ch1 %f tuner %f\n",
        rightIn.first, rightIn.second, leftIn.first, leftIn.second, rightPitch.freq);
    uiScaleChecks();
    parameterChecks();
    routingChecks();
    rampChecks();
    clickChecks();
    aliasChecks();
    gateLookaheadChecks();
    brokenSampleChecks();
    effectChecks();
    std::printf("DSP smoke: %d failures\n", failures);
    return failures == 0 ? 0 : 1;
}
