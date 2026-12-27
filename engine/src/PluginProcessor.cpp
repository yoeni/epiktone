#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "CabinetIR.h"
#include "BoundedJson.h"

#include <algorithm>

namespace
{
void accumulatePeak(std::atomic<float>& peak, float sample)
{
    float previous = peak.load(std::memory_order_relaxed);
    while (previous < sample && !peak.compare_exchange_weak(previous, sample, std::memory_order_relaxed)) {}
}

float nested(const juce::var& root, const juce::String& group, const juce::String& pedal, const juce::String& name, float fallback)
{
    auto mid = root.getProperty(group, {});
    if (! mid.isObject())
        return fallback;
    auto block = mid.getProperty(pedal, {});
    if (! block.isObject())
        return fallback;
    auto leaf = block.getProperty(name, fallback);
    return leaf.isVoid() || !std::isfinite(float(leaf)) ? fallback : float(leaf);
}

bool flag(const juce::var& root, const juce::String& group, const juce::String& name, bool fallback)
{
    auto mid = root.getProperty(group, {});
    if (! mid.isObject() || ! mid.getDynamicObject()->hasProperty(name))
        return fallback;
    return bool(mid.getProperty(name, fallback));
}

int moduleIndexForId(const juce::String& id)
{
    if (id == "gate")   return 0;
    if (id == "comp")   return 1;
    if (id == "drive")  return 2;
    if (id == "amp")    return 3;
    if (id == "cab")    return 4;
    if (id == "chorus") return 5;
    if (id == "delay")  return 6;
    if (id == "reverb") return 7;
    return -1;
}

// The part of a snapshot that a user edits. Names and library ids are left out:
// the editor may normalise them after a restore without any change to the tone.
juce::String editableState(const juce::var& state, bool withEditor)
{
    juce::Array<juce::var> parts;
    if (withEditor) parts.add(state["editor"]);
    for (auto key : { "inTrim", "outGain", "bypass", "outputMuted", "irId", "irVoice", "ampModelId", "ampChannel", "tight",
                      "bright", "phaseInvert", "delaySync", "bpm", "chainOrder", "enabled", "values" })
        parts.add(state[key]);
    return juce::JSON::toString(parts, true);
}

// Two WAVs of the maximum size in Base64 plus the settings.
constexpr int maxStateBytes = 8 * 1024 * 1024;

bool decodeCabinet(const juce::var& encoded, juce::MemoryBlock& wav)
{
    if (!encoded.isString() || encoded.toString().length() > int(epiktone::maxIrBytes / 3 * 4 + 8)) return false;
    juce::MemoryOutputStream decoded;
    if (!juce::Base64::convertFromBase64(decoded, encoded.toString())) return false;
    wav = decoded.getMemoryBlock();
    return epiktone::validCabinetWav(wav);
}

// Id of the user WAV that only the inactive A/B slot needs, or an empty string.
juce::String otherSlotCabinet(const juce::var& state)
{
    const auto id = state["editor"]["other"]["irId"].toString();
    const bool valid = id.startsWith("ir_user_") && id.length() <= 64
        && id.containsOnly("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-");
    return valid && id != state["irId"].toString() ? id : juce::String();
}

// The tone of an instance that never received a state, spelled out for the editor.
juce::var untouchedState()
{
    const epiktone::ChainState d;
    auto object = [](std::initializer_list<std::pair<const char*, juce::var>> items) {
        auto* result = new juce::DynamicObject();
        for (const auto& item : items) result->setProperty(item.first, item.second);
        return juce::var(result);
    };
    return object({
        { "inTrim", d.inTrimDb }, { "outGain", d.outGainDb }, { "bypass", d.bypass }, { "outputMuted", d.outputMuted },
        { "irId", "ir_open_bright" }, { "ampModelId", "studio-clean" }, { "ampChannel", "Clean" },
        { "tight", d.tight }, { "bright", d.bright }, { "phaseInvert", d.phaseInvert },
        { "chainOrder", juce::Array<juce::var> { "gate", "comp", "drive", "amp", "cab", "chorus", "delay", "reverb" } },
        { "enabled", object({ { "gate", d.gateOn }, { "comp", d.compOn }, { "drive", d.driveOn }, { "amp", d.ampOn },
            { "cab", d.cabOn }, { "chorus", d.chorusOn }, { "delay", d.delayOn }, { "reverb", d.reverbOn } }) },
        { "values", object({
            { "gate", object({ { "thresh", d.gateThresh }, { "attack", d.gateAttack }, { "release", d.gateRelease },
                { "hold", d.gateHold }, { "hysteresis", d.gateHysteresis }, { "range", d.gateRange },
                { "mode", 0 }, { "hissCut", 0 }, { "lookahead", 0 } }) },
            { "comp", object({ { "thresh", d.compThresh }, { "ratio", d.compRatio }, { "attack", d.compAttack },
                { "blend", d.compBlend }, { "makeup", d.compMakeup }, { "release", d.compRelease },
                { "mode", 0 }, { "scHpf", 0 }, { "air", 0 } }) },
            { "drive", object({ { "drive", d.driveAmt }, { "tone", d.driveTone }, { "lowcut", d.driveLow },
                { "level", d.driveLevel }, { "midHump", d.driveMidHump }, { "cleanMix", d.driveCleanMix },
                { "mode", 0 }, { "fat", 0 }, { "hiVolt", 0 } }) },
            { "amp", object({ { "gain", d.ampGain }, { "bass", d.ampBass }, { "mid", d.ampMid }, { "treble", d.ampTreble },
                { "presence", d.ampPresence }, { "master", d.ampMaster } }) },
            { "cab", object({ { "mix", d.cabMix }, { "lowcut", d.cabLow }, { "highcut", d.cabHigh }, { "room", d.cabRoom },
                { "level", d.cabLevel }, { "micAAxis", d.cabMicAAxis }, { "micADist", d.cabMicADist },
                { "micBAxis", d.cabMicBAxis }, { "micBDist", d.cabMicBDist }, { "micBlend", d.cabMicBlend },
                { "mode", 0 }, { "hiRes", 0 } }) },
            { "chorus", object({ { "rate", d.chorusRate }, { "depth", d.chorusDepth }, { "width", d.chorusWidth },
                { "mix", d.chorusMix }, { "tone", d.chorusTone }, { "predelay", d.chorusPredelay },
                { "mode", 0 }, { "warm", 0 }, { "wide", 0 } }) },
            { "delay", object({ { "time", d.delayTime }, { "fb", d.delayFb }, { "damp", d.delayDamp }, { "mix", d.delayMix },
                { "wow", d.delayWow }, { "stereo", d.delayStereo }, { "mode", 0 }, { "ducking", 0 } }) },
            { "reverb", object({ { "decay", d.revDecay }, { "predelay", d.revPredelay }, { "damp", d.revDamp },
                { "mix", d.revMix }, { "lowcut", d.revLowcut }, { "mod", d.revMod }, { "mode", 0 },
                { "preHpf", 0 }, { "freeze", 0 } }) } }) } });
}
}

EpiktoneProcessor::EpiktoneProcessor()
    : AudioProcessor(BusesProperties()
          .withInput("Input", juce::AudioChannelSet::stereo(), true)
          .withOutput("Output", juce::AudioChannelSet::stereo(), true))
{
    if (wrapperType == wrapperType_Standalone)
        if (auto create = epiktone::audioDeviceHook())
            deviceSession = create();
}

void EpiktoneProcessor::prepareToPlay(double sampleRate, int samplesPerBlock)
{
    if (deviceSession) deviceSession->invalidate();
    riffSession.prepare(sampleRate);
    const juce::ScopedLock edit(editLock);
    currentRate = sampleRate;
    tunerWrite.store(0);
    wasListening = false;
    chain.prepare(sampleRate);
    loadMeasurer.reset(sampleRate, samplesPerBlock);
    const int cap = std::max(samplesPerBlock, 512);
    hostBlock = std::max(1, samplesPerBlock);
    monoScratch.resize(size_t(cap));
    tunerTap.resize(size_t(cap));
    const auto it = cabinetFiles.find(savedState.getProperty("irId", "").toString());
    activeCabinet = epiktone::makeCabinetFilter(pendingState, sampleRate, hostBlock,
        it == cabinetFiles.end() ? nullptr : &it->second.wav);
    chain.setCabinetFilter(activeCabinet.get());
    fadingCabinet.reset();
    stagedCabinet.reset();
    cabinetReady = false;
    setLatencySamples(epiktone::latencySamples(pendingState, sampleRate));
}

void EpiktoneProcessor::releaseResources()
{
    if (deviceSession) deviceSession->invalidate();
    riffSession.release();
}

bool EpiktoneProcessor::hearsInput() const
{
    return !isNonRealtime() && (wrapperType != wrapperType_Standalone || (deviceSession && deviceSession->ready()));
}

void EpiktoneProcessor::reset()
{
    // Hosts may call this off the audio thread, so only leave a note for it.
    resetRequested = true;
}

bool EpiktoneProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const
{
    // One guitar in, up to two channels out. Anything wider would pass through dry.
    const auto in = layouts.getMainInputChannelSet(), out = layouts.getMainOutputChannelSet();
    const auto mono = juce::AudioChannelSet::mono(), stereo = juce::AudioChannelSet::stereo();
    return (in == mono && (out == mono || out == stereo)) || (in == stereo && out == stereo);
}

juce::String EpiktoneProcessor::hostKind() const
{
    if (wrapperType == wrapperType_VST3)
        return "vst3";
    if (wrapperType == wrapperType_Standalone)
        return "standalone";
    return "browser";
}

epiktone::ChainState EpiktoneProcessor::readState(const juce::var& state)
{
    epiktone::ChainState next;
    next.inTrimDb = float(state.getProperty("inTrim", next.inTrimDb));
    next.outGainDb = float(state.getProperty("outGain", next.outGainDb));
    next.tunerMuted = bool(state.getProperty("tunerMuted", next.tunerMuted));
    next.bypass = bool(state.getProperty("bypass", next.bypass));
    next.tunerListen = bool(state.getProperty("tunerListen", next.tunerListen));
    next.outputMuted = bool(state.getProperty("outputMuted", next.outputMuted));
    next.tight = bool(state.getProperty("tight", next.tight));
    next.bright = bool(state.getProperty("bright", next.bright));
    next.phaseInvert = bool(state.getProperty("phaseInvert", next.phaseInvert));
    const auto channel = state.getProperty("ampChannel", "Clean").toString();
    next.ampChannel = channel == "Lead" ? 2 : channel == "Crunch" ? 1 : 0;
    const auto ir = state.getProperty("irId", "").toString();
    next.cabUserIR = ir.startsWith("ir_user_");
    next.cabModel = std::max(0, epiktone::factoryCabinet(ir));
    // A corrected copy of a factory cabinet keeps the voicing of the original.
    next.cabVoice = epiktone::factoryCabinet(state.getProperty("irVoice", "").toString());

    const auto chainOrder = state.getProperty("chainOrder", {});
    if (chainOrder.isArray() && chainOrder.size() == epiktone::kNumModules)
    {
        std::array<bool, epiktone::kNumModules> seen {};
        std::array<int, epiktone::kNumModules> parsed {};
        bool valid = true;
        for (int i = 0; i < epiktone::kNumModules; ++i)
        {
            const int idx = moduleIndexForId(chainOrder[i].toString());
            if (idx < 0 || idx >= epiktone::kNumModules || seen[size_t(idx)])
            {
                valid = false;
                break;
            }
            seen[size_t(idx)] = true;
            parsed[size_t(i)] = idx;
        }
        if (valid)
            next.order = parsed;
    }

    next.gateOn = flag(state, "enabled", "gate", next.gateOn);
    next.compOn = flag(state, "enabled", "comp", next.compOn);
    next.driveOn = flag(state, "enabled", "drive", next.driveOn);
    next.ampOn = flag(state, "enabled", "amp", next.ampOn);
    next.cabOn = flag(state, "enabled", "cab", next.cabOn);
    next.chorusOn = flag(state, "enabled", "chorus", next.chorusOn);
    next.delayOn = flag(state, "enabled", "delay", next.delayOn);
    next.reverbOn = flag(state, "enabled", "reverb", next.reverbOn);
    next.gateThresh = nested(state, "values", "gate", "thresh", next.gateThresh);
    next.gateAttack = nested(state, "values", "gate", "attack", next.gateAttack);
    next.gateRelease = nested(state, "values", "gate", "release", next.gateRelease);
    next.gateHold = nested(state, "values", "gate", "hold", next.gateHold);
    next.compThresh = nested(state, "values", "comp", "thresh", next.compThresh);
    next.compRatio = nested(state, "values", "comp", "ratio", next.compRatio);
    next.compAttack = nested(state, "values", "comp", "attack", next.compAttack);
    next.compBlend = nested(state, "values", "comp", "blend", next.compBlend);
    next.compMakeup = nested(state, "values", "comp", "makeup", next.compMakeup);
    next.driveAmt = nested(state, "values", "drive", "drive", next.driveAmt);
    next.driveTone = nested(state, "values", "drive", "tone", next.driveTone);
    next.driveLow = nested(state, "values", "drive", "lowcut", next.driveLow);
    next.driveLevel = nested(state, "values", "drive", "level", next.driveLevel);
    next.ampGain = nested(state, "values", "amp", "gain", next.ampGain);
    next.ampBass = nested(state, "values", "amp", "bass", next.ampBass);
    next.ampMid = nested(state, "values", "amp", "mid", next.ampMid);
    next.ampTreble = nested(state, "values", "amp", "treble", next.ampTreble);
    next.ampPresence = nested(state, "values", "amp", "presence", next.ampPresence);
    next.ampMaster = nested(state, "values", "amp", "master", next.ampMaster);
    next.cabMix = nested(state, "values", "cab", "mix", next.cabMix);
    next.cabLow = nested(state, "values", "cab", "lowcut", next.cabLow);
    next.cabHigh = nested(state, "values", "cab", "highcut", next.cabHigh);
    next.cabRoom = nested(state, "values", "cab", "room", next.cabRoom);
    next.cabMicAAxis = nested(state, "values", "cab", "micAAxis", next.cabMicAAxis);
    next.cabMicADist = nested(state, "values", "cab", "micADist", next.cabMicADist);
    next.cabMicBAxis = nested(state, "values", "cab", "micBAxis", next.cabMicBAxis);
    next.cabMicBDist = nested(state, "values", "cab", "micBDist", next.cabMicBDist);
    next.cabMicBlend = nested(state, "values", "cab", "micBlend", next.cabMicBlend);
    next.chorusRate = nested(state, "values", "chorus", "rate", next.chorusRate);
    next.chorusDepth = nested(state, "values", "chorus", "depth", next.chorusDepth);
    next.chorusMix = nested(state, "values", "chorus", "mix", next.chorusMix);
    next.chorusWidth = nested(state, "values", "chorus", "width", next.chorusWidth);
    next.delayTime = nested(state, "values", "delay", "time", next.delayTime);
    next.delayFb = nested(state, "values", "delay", "fb", next.delayFb);
    next.delayMix = nested(state, "values", "delay", "mix", next.delayMix);
    next.delayDamp = nested(state, "values", "delay", "damp", next.delayDamp);
    next.revDecay = nested(state, "values", "reverb", "decay", next.revDecay);
    next.revMix = nested(state, "values", "reverb", "mix", next.revMix);
    next.revPredelay = nested(state, "values", "reverb", "predelay", next.revPredelay);
    next.revDamp = nested(state, "values", "reverb", "damp", next.revDamp);
    auto mode = [&state](const char* pedal) {
        return int(epiktone::clampf(nested(state, "values", pedal, "mode", 0.f), 0.f, 2.f));
    };
    next.gateMode = mode("gate");
    next.compMode = mode("comp");
    next.driveMode = mode("drive");
    next.cabMode = mode("cab");
    next.chorusMode = mode("chorus");
    next.delayMode = mode("delay");
    next.revMode = mode("reverb");
    next.gateHissCut = nested(state, "values", "gate", "hissCut", 0.f) > 0.f;
    next.gateLookahead = nested(state, "values", "gate", "lookahead", 0.f) > 0.f;
    next.gateHysteresis = nested(state, "values", "gate", "hysteresis", next.gateHysteresis);
    next.gateRange = nested(state, "values", "gate", "range", next.gateRange);
    next.compScHpf = nested(state, "values", "comp", "scHpf", 0.f) > 0.f;
    next.compAir = nested(state, "values", "comp", "air", 0.f) > 0.f;
    next.compRelease = nested(state, "values", "comp", "release", next.compRelease);
    next.driveFat = nested(state, "values", "drive", "fat", 0.f) > 0.f;
    next.driveHiVolt = nested(state, "values", "drive", "hiVolt", 0.f) > 0.f;
    next.driveMidHump = nested(state, "values", "drive", "midHump", next.driveMidHump);
    next.driveCleanMix = nested(state, "values", "drive", "cleanMix", next.driveCleanMix);
    next.cabLevel = nested(state, "values", "cab", "level", next.cabLevel);
    next.cabHiRes = nested(state, "values", "cab", "hiRes", 0.f) > 0.f;
    next.chorusWarm = nested(state, "values", "chorus", "warm", 0.f) > 0.f;
    next.chorusWide = nested(state, "values", "chorus", "wide", 0.f) > 0.f;
    next.chorusTone = nested(state, "values", "chorus", "tone", next.chorusTone);
    next.chorusPredelay = nested(state, "values", "chorus", "predelay", next.chorusPredelay);
    next.delayDucking = nested(state, "values", "delay", "ducking", 0.f) > 0.f;
    next.delayWow = nested(state, "values", "delay", "wow", next.delayWow);
    next.delayStereo = nested(state, "values", "delay", "stereo", next.delayStereo);
    next.revPreHpf = nested(state, "values", "reverb", "preHpf", 0.f) > 0.f;
    next.revFreeze = nested(state, "values", "reverb", "freeze", 0.f) > 0.f;
    next.revLowcut = nested(state, "values", "reverb", "lowcut", next.revLowcut);
    next.revMod = nested(state, "values", "reverb", "mod", next.revMod);
    return next;
}

juce::String EpiktoneProcessor::importCabinet(const juce::String& name, juce::MemoryBlock wav, juce::String id)
{
    if (!epiktone::validCabinetWav(wav)) return {};
    const juce::ScopedLock edit(editLock);
    if (id.isEmpty()) id = "ir_user_" + juce::Uuid().toString();
    const auto existing = cabinetFiles.find(id);
    if (existing != cabinetFiles.end())
        return existing->second.wav == wav ? id : juce::String();
    cabinetFiles.emplace(id, CabinetFile { name.substring(0, 255), std::move(wav) });
    return id;
}

bool EpiktoneProcessor::copyCabinet(const juce::String& id, juce::String& name, juce::MemoryBlock& wav)
{
    const juce::ScopedLock edit(editLock);
    const auto file = cabinetFiles.find(id);
    if (file == cabinetFiles.end()) return false;
    name = file->second.name;
    wav = file->second.wav;
    return true;
}

void EpiktoneProcessor::pushState(const juce::var& state, int revision)
{
    {
        const juce::ScopedLock edit(editLock);
        if (revision != restoreRevision || !state.getProperty("values", {}).isObject()) return;
        // The first editor of a new instance publishes its default tone; that is
        // not a user edit. Later, one mark per host save is enough.
        const bool watch = !savedState.isVoid() && !markedDirty;
        // Opening or closing the tuner republishes everything. The editor's own
        // normalised view of an older project in that push is not a user edit.
        const bool tuner = bool(state["tunerListen"]) != pendingState.tunerListen
                        || bool(state["tunerMuted"]) != pendingState.tunerMuted;
        const auto before = watch ? editableState(savedState, !tuner) : juce::String();
        if (!applyState(state, false) || !watch || before == editableState(savedState, !tuner)) return;
        markedDirty = true;
    }
    updateHostDisplay(ChangeDetails().withNonParameterStateChanged(true));
}

bool EpiktoneProcessor::applyState(const juce::var& state, bool restore)
{
    const auto next = readState(state);
    const auto id = state.getProperty("irId", "").toString();
    const auto file = cabinetFiles.find(id);
    if (next.cabUserIR && file == cabinetFiles.end()) return false;
    auto snapshot = state.clone();
    snapshot.getDynamicObject()->removeProperty("tunerMuted");
    snapshot.getDynamicObject()->removeProperty("tunerListen");
    for (auto key : { "irWav", "irWavs", "cabinets" }) snapshot.getDynamicObject()->removeProperty(key);
    if (next.cabUserIR) snapshot.getDynamicObject()->setProperty("irName", file->second.name);
    const double rate = currentRate.load();
    std::unique_ptr<epiktone::CabinetFilter> prepared;
    if (hostBlock && (restore || savedState.getProperty("irId", "").toString() != id
                          || pendingState.cabHiRes != next.cabHiRes))
    {
        prepared = epiktone::makeCabinetFilter(next, rate, hostBlock,
            next.cabUserIR ? &file->second.wav : nullptr);
        if (!prepared) return false;
    }
    {
        const juce::SpinLock::ScopedLockType lock(stateLock);
        pendingState = next;
        if (prepared)
        {
            stagedCabinet.swap(prepared);
            cabinetReady = true;
        }
    }
    savedState = std::move(snapshot);
    if (restore) ++restoreRevision;
    else ++paramWrites;
    const auto latency = epiktone::latencySamples(next, rate);
    if (latency != getLatencySamples()) setLatencySamples(latency);
    tailLength = epiktone::tailSeconds(next);
    return true;
}

bool EpiktoneProcessor::copyRestoredState(int& revision, juce::var& snapshot)
{
    const juce::ScopedLock edit(editLock);
    if (revision == restoreRevision) return false;
    revision = restoreRevision;
    snapshot = savedState.clone();
    if (snapshot.isObject())
    {
        // The editor must not select a WAV that this instance does not hold.
        juce::Array<juce::var> ids;
        for (const auto& file : cabinetFiles) ids.add(file.first);
        snapshot.getDynamicObject()->setProperty("cabinets", ids);
    }
    return true;
}

void EpiktoneProcessor::getStateInformation(juce::MemoryBlock& dest)
{
    const juce::ScopedLock edit(editLock);
    markedDirty = false;
    auto snapshot = savedState.clone();
    const auto file = cabinetFiles.find(snapshot.getProperty("irId", "").toString());
    if (file != cabinetFiles.end())
    {
        const auto& wav = file->second.wav;
        snapshot.getDynamicObject()->setProperty("irWav", juce::Base64::toBase64(wav.getData(), wav.getSize()));
    }
    // The other A/B slot may use a WAV of its own.
    const auto other = cabinetFiles.find(otherSlotCabinet(snapshot));
    if (other != cabinetFiles.end())
    {
        auto* entry = new juce::DynamicObject();
        entry->setProperty("name", other->second.name);
        entry->setProperty("wav", juce::Base64::toBase64(other->second.wav.getData(), other->second.wav.getSize()));
        auto* entries = new juce::DynamicObject();
        entries->setProperty(juce::Identifier(other->first), juce::var(entry));
        snapshot.getDynamicObject()->setProperty("irWavs", juce::var(entries));
    }
    const auto text = juce::JSON::toString(snapshot, true);
    dest.replaceAll(text.toRawUTF8(), text.getNumBytesAsUTF8());
}

void EpiktoneProcessor::setStateInformation(const void* data, int size)
{
    if (data == nullptr || size <= 0 || size > maxStateBytes) return;
    const auto text = juce::String::fromUTF8(static_cast<const char*>(data), size);
    auto snapshot = epiktone::parseBoundedJson(text, epiktone::maxStateDepth);
    if (text.trim() == "null")
    {
        // An instance saved before it received any state. A new one already sounds like that.
        const juce::ScopedLock edit(editLock);
        if (savedState.isVoid()) return;
        snapshot = untouchedState();
    }
    if (!snapshot.getProperty("values", {}).isObject()) return;
    snapshot.getDynamicObject()->removeProperty("tunerMuted");
    snapshot.getDynamicObject()->removeProperty("tunerListen");
    const juce::ScopedLock edit(editLock);
    const auto id = snapshot.getProperty("irId", "").toString();
    if (id.startsWith("ir_user_"))
    {
        juce::MemoryBlock wav;
        if (!decodeCabinet(snapshot["irWav"], wav)) return;
        cabinetFiles[id] = { snapshot.getProperty("irName", "Cabinet.wav").toString(), std::move(wav) };
    }
    // Losing the other slot's WAV must not cost the active tone, so skip a bad one.
    const auto other = otherSlotCabinet(snapshot);
    if (other.isNotEmpty())
    {
        const auto entry = snapshot["irWavs"][juce::Identifier(other)];
        juce::MemoryBlock wav;
        if (decodeCabinet(entry["wav"], wav))
            cabinetFiles[other] = { entry.getProperty("name", "Cabinet.wav").toString().substring(0, 255), std::move(wav) };
    }
    if (applyState(snapshot, true)) markedDirty = false;
}

void EpiktoneProcessor::stopTuner()
{
    const juce::ScopedLock edit(editLock);
    const juce::SpinLock::ScopedLockType lock(stateLock);
    pendingState.tunerMuted = pendingState.tunerListen = false;
}

void EpiktoneProcessor::copyPeaks(float& inPeakOut, float& outPeakOut)
{
    inPeakOut = inPeak.exchange(0.f);
    outPeakOut = outPeak.exchange(0.f);
}

void EpiktoneProcessor::copyTelemetry(float& compGrDbOut, float& gateGainOut, bool& gateOpenOut) const
{
    compGrDbOut = compGrDb.load();
    gateGainOut = gateGain.load();
    gateOpenOut = gateOpen.load();
}

bool EpiktoneProcessor::copyTunerFrame(float& rms, float& freq)
{
    {
        const juce::SpinLock::ScopedLockType lock(stateLock);
        if (!pendingState.tunerListen) return false;
    }
    rms = freq = 0.f;
    const double rate = currentRate.load();
    const auto write = tunerWrite.load();
    std::array<float, 16384> snapshot;
    const auto count = std::min(snapshot.size(), size_t(2048 * std::ceil(rate / 24000.0)));
    if (write < count || write == lastTunerRead)
        return true;
    lastTunerRead = write;
    for (size_t i = 0; i < count; ++i)
        snapshot[i] = tunerRing[(write - count + i) % tunerRing.size()].load(std::memory_order_relaxed);
    if (tunerWrite.load() - write > tunerRing.size() - count)
        return true;
    const auto frame = epiktone::detectPitch(snapshot.data(), int(count), rate);
    rms = frame.rms;
    freq = frame.voiced ? frame.freq : 0.f;
    return true;
}

void EpiktoneProcessor::publishTuner(const float* mono, int n)
{
    auto write = wasListening ? tunerWrite.load() : size_t(0);
    for (int i = 0; i < n; ++i)
        tunerRing[write++ % tunerRing.size()].store(mono[i], std::memory_order_relaxed);
    tunerWrite.store(write);
}

void EpiktoneProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    render(buffer, false);
}

// The host's bypass uses the same path, so it fades and keeps the reported latency.
void EpiktoneProcessor::processBlockBypassed(juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    render(buffer, true);
}

void EpiktoneProcessor::render(juce::AudioBuffer<float>& buffer, bool hostBypass)
{
    if (wrapperType == wrapperType_Standalone && (!deviceSession || !deviceSession->ready()))
    {
        riffSession.interrupt();
        buffer.clear();
        return;
    }
    juce::ScopedNoDenormals noDenormals;
    juce::AudioProcessLoadMeasurer::ScopedTimer timer(loadMeasurer, buffer.getNumSamples());

    for (int channel = getTotalNumInputChannels(); channel < getTotalNumOutputChannels(); ++channel)
        buffer.clear(channel, 0, buffer.getNumSamples());

    const int n = buffer.getNumSamples();
    if (n <= 0)
        return;

    float* ch0 = buffer.getNumChannels() > 0 ? buffer.getWritePointer(0) : nullptr;
    float* ch1 = buffer.getNumChannels() > 1 ? buffer.getWritePointer(1) : nullptr;
    if (getTotalNumInputChannels() < 1 || (ch0 == nullptr && ch1 == nullptr))
    {
        buffer.clear();
        return;
    }

    if (monoScratch.empty())
    {
        buffer.clear();
        return;
    }
    {
        const juce::SpinLock::ScopedTryLockType lock(stateLock);
        if (lock.isLocked())
        {
            audioState = pendingState;
            if (cabinetReady && !chain.cabinetBusy())
            {
                // The new cabinet fades in over the active one. The engine from the
                // fade before that is retired here and destroyed by the control side.
                fadingCabinet.swap(activeCabinet);
                activeCabinet.swap(stagedCabinet);
                chain.setCabinetFilter(activeCabinet.get());
                cabinetReady = false;
            }
        }
    }
    if (resetRequested.exchange(false)) chain.reset();
    const auto& state = audioState;
    // A host may exceed the announced block size. Reuse prepared storage even then.
    for (int offset = 0; offset < n;)
    {
        const int count = std::min(n - offset, int(monoScratch.size()));
        const auto io = epiktone::processGuitarStereo(
            chain, ch0 ? ch0 + offset : nullptr, ch1 ? ch1 + offset : nullptr,
            count, getTotalNumInputChannels(), state, monoScratch.data(),
            state.tunerListen ? tunerTap.data() : nullptr, hostBypass);
        riffSession.capture(monoScratch.data(), count, isNonRealtime());
        if (state.tunerListen)
            publishTuner(tunerTap.data(), count);
        else if (wasListening)
            tunerWrite.store(0);
        wasListening = state.tunerListen;
        accumulatePeak(inPeak, io.inPeak);
        accumulatePeak(outPeak, io.outPeak);
        compGrDb.store(io.compGrDb);
        gateGain.store(io.gateGain);
        gateOpen.store(io.gateOpen);
        offset += count;
    }
}

juce::AudioProcessorEditor* EpiktoneProcessor::createEditor()
{
    return new EpiktoneEditor(*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new EpiktoneProcessor();
}
