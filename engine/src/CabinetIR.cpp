#include "CabinetIR.h"
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_dsp/juce_dsp.h>

namespace epiktone
{
namespace
{
using Buffer = juce::AudioBuffer<float>;
using Convolution = juce::dsp::Convolution;

Buffer decode(const juce::MemoryBlock& wav, double rate, int maxTaps, double& sourceRate)
{
    if (wav.getSize() < 44 || wav.getSize() > maxIrBytes) return {};
    juce::WavAudioFormat format;
    std::unique_ptr<juce::AudioFormatReader> reader(
        format.createReaderFor(new juce::MemoryInputStream(wav, false), true));
    if (!reader || reader->numChannels < 1 || reader->numChannels > 2
        || reader->lengthInSamples < 1 || !(reader->sampleRate >= 8000 && reader->sampleRate <= 384000))
        return {};
    // Preserve stereo timing when stripping leading digital silence. Limit
    // the source window before JUCE resamples to the playback sample rate.
    sourceRate = reader->sampleRate;
    const int limit = std::max(1, int(std::floor(maxTaps * sourceRate / rate)));
    const int maxLead = int(sourceRate * 0.25);
    const int count = int(std::min<juce::int64>(reader->lengthInSamples, limit + maxLead));
    Buffer audio(int(reader->numChannels), count);
    if (!reader->read(&audio, 0, count, 0, true, true)) return {};
    int first = count;
    float peak = 0.f;
    for (int ch = 0; ch < audio.getNumChannels(); ++ch)
        for (int i = 0; i < count; ++i)
        {
            const float a = std::abs(audio.getSample(ch, i));
            if (!std::isfinite(a) || a > 64.f) return {};
            if (a > 1.e-6f) first = std::min(first, i);
            peak = std::max(peak, a);
        }
    if (peak <= 1.e-6f || first > maxLead) return {};
    Buffer impulse(audio.getNumChannels(), std::min(limit, count - first));
    double maxEnergy = 0.;
    for (int ch = 0; ch < impulse.getNumChannels(); ++ch)
    {
        impulse.copyFrom(ch, 0, audio, ch, first, impulse.getNumSamples());
        double energy = 0.;
        for (int i = 0; i < impulse.getNumSamples(); ++i)
        {
            const double x = impulse.getSample(ch, i);
            energy += x * x;
        }
        maxEnergy = std::max(maxEnergy, energy);
    }
    // One gain for both channels keeps the original stereo balance.
    impulse.applyGain(float(0.85 / std::sqrt(std::max(1.e-6, maxEnergy))));
    return impulse;
}

Buffer factoryImpulse(int model, double rate, int taps)
{
    // Synthetic cabinet reflections complement the existing mic/voicing filters.
    // Both lengths share the same early response; only the tail is extended.
    constexpr double decayMs[] { 28., 57., 39., 22., 48. };
    model = std::clamp(model, 0, 4);
    Buffer impulse(1, taps);
    impulse.clear();
    impulse.setSample(0, 0, 0.94f);
    juce::Random random(7421 + model);
    for (int i = 1; i < taps; ++i)
    {
        const double ms = 1000. * i / rate;
        const double envelope = std::exp(-ms / decayMs[model]);
        const float diffuse = (random.nextFloat() - 0.5f) * 0.013f;
        impulse.setSample(0, i, float(envelope * diffuse * std::sqrt(48000. / rate)));
    }
    return impulse;
}

class PreparedCabinet final : public CabinetFilter
{
public:
    // The convolution works in pieces no longer than the host's block. A larger
    // plan would repeat a large FFT for every small piece, and allocate in it.
    PreparedCabinet(Buffer impulse, double sourceRate, double rate, int blockSize)
        : piece(std::clamp(juce::nextPowerOfTwo(blockSize), 32, Chain::maxChunk)), wet(2, Chain::maxChunk)
    {
        convolution.loadImpulseResponse(std::move(impulse), sourceRate, Convolution::Stereo::yes,
                                        Convolution::Trim::no, Convolution::Normalise::no);
        convolution.prepare({ rate, juce::uint32(piece), 2 });
    }

    void reset() noexcept override
    {
        if (active) convolution.reset();
        active = false;
    }

    const float* const* render(const float* left, const float* right, int count) noexcept override
    {
        if (count > wet.getNumSamples()) return nullptr;
        wet.copyFrom(0, 0, left, count);
        wet.copyFrom(1, 0, right ? right : left, count);
        for (int at = 0; at < count; at += piece)
        {
            auto block = juce::dsp::AudioBlock<float>(wet).getSubBlock(size_t(at), size_t(std::min(piece, count - at)));
            convolution.process(juce::dsp::ProcessContextReplacing<float>(block));
        }
        active = true;
        return wet.getArrayOfReadPointers();
    }

private:
    const int piece;
    Convolution convolution { Convolution::NonUniform { 256 } };
    Buffer wet;
    bool active = false;
};
}

bool validCabinetWav(const juce::MemoryBlock& wav)
{
    double original = 0.;
    return decode(wav, 48000., 8192, original).getNumSamples() > 0;
}

int factoryCabinet(const juce::String& id)
{
    static const juce::StringArray ids { "ir_open_bright", "ir_2x12_room", "ir_4x12_mid", "ir_4x12_tight", "ir_dark_cab" };
    return ids.indexOf(id);
}

juce::MemoryBlock floatWav(const float* const* channels, int numChannels, int frames, double rate)
{
    const int bytes = frames * numChannels * 4, hz = juce::roundToInt(rate);
    juce::MemoryOutputStream out(size_t(bytes) + 44);
    out.write("RIFF", 4);
    out.writeInt(36 + bytes);
    out.write("WAVEfmt ", 8);
    out.writeInt(16);
    out.writeShort(3); // IEEE float
    out.writeShort(short(numChannels));
    out.writeInt(hz);
    out.writeInt(hz * numChannels * 4);
    out.writeShort(short(numChannels * 4));
    out.writeShort(32);
    out.write("data", 4);
    out.writeInt(bytes);
    for (int i = 0; i < frames; ++i)
        for (int ch = 0; ch < numChannels; ++ch) out.writeFloat(channels[ch][i]);
    return out.getMemoryBlock();
}

juce::MemoryBlock correctedCabinet(int model, const juce::MemoryBlock* wav, double rate,
                                   const std::vector<float>& fir, const std::atomic<bool>& cancel)
{
    constexpr int taps = 8192;
    double original = rate;
    auto base = wav ? decode(*wav, rate, taps, original) : factoryImpulse(model, rate, taps);
    if (!base.getNumSamples()) return {};
    if (!juce::approximatelyEqual(original, rate))
    {
        // The same resampler as juce::dsp::Convolution, so a flat correction stays neutral.
        const double ratio = original / rate;
        juce::MemoryAudioSource memory(base, true);
        juce::ResamplingAudioSource resampler(&memory, false, base.getNumChannels());
        const int length = std::max(1, juce::roundToInt(base.getNumSamples() / ratio));
        resampler.setResamplingRatio(ratio);
        resampler.prepareToPlay(length, original);
        Buffer converted(base.getNumChannels(), length);
        resampler.getNextAudioBlock({ &converted, 0, length });
        base = std::move(converted);
    }
    const int n = base.getNumSamples(), m = int(fir.size());
    Buffer result(base.getNumChannels(), std::min(taps, n + m - 1));
    for (int ch = 0; ch < result.getNumChannels(); ++ch)
    {
        const float* x = base.getReadPointer(ch);
        for (int i = 0; i < result.getNumSamples(); ++i)
        {
            if ((i & 255) == 0 && cancel) return {};
            double sum = 0.;
            for (int k = std::max(0, i - n + 1); k <= std::min(i, m - 1); ++k) sum += double(fir[size_t(k)]) * x[i - k];
            result.setSample(ch, i, float(sum));
        }
    }
    const float peak = result.getMagnitude(0, result.getNumSamples());
    if (!std::isfinite(peak) || peak < 1.e-9f) return {};
    result.applyGain(0.9f / peak); // the engine normalises cabinet energy anyway
    return floatWav(result.getArrayOfReadPointers(), result.getNumChannels(), result.getNumSamples(), rate);
}

std::unique_ptr<CabinetFilter> makeCabinetFilter(const ChainState& state, double rate,
                                                int blockSize, const juce::MemoryBlock* wav)
{
    const int taps = state.cabHiRes ? 8192 : 2048;
    double original = rate;
    auto impulse = wav ? decode(*wav, rate, taps, original) : factoryImpulse(state.cabModel, rate, taps);
    if (!impulse.getNumSamples()) return {};
    return std::make_unique<PreparedCabinet>(std::move(impulse), original, rate, blockSize);
}
}
