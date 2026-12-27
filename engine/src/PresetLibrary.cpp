#include "PresetLibrary.h"
#include "PluginProcessor.h"
#include "CabinetIR.h"
#include "BoundedJson.h"

namespace epiktone
{
namespace
{
using namespace juce;
constexpr int maxHeader = 128 * 1024;

bool validId(const String& id)
{
    return id.length() == 32 && id.containsOnly("0123456789abcdef");
}

bool validRig(const var& rig)
{
    if (!rig["nameRaw"].isString() || rig["nameRaw"].toString().trim().isEmpty()
        || rig["nameRaw"].toString().length() > 64 || !rig["ampModelId"].isString()
        || !rig["irId"].isString() || !rig["enabled"].isObject() || !rig["values"].isObject())
        return false;
    for (auto key : { "gate", "comp", "drive", "amp", "cab", "chorus", "delay", "reverb" })
        if (!rig["values"][key].isObject() || !rig["enabled"][key].isBool()) return false;
    return true;
}

// Little-endian length, UTF-8 JSON, optional raw WAV. Listing reads just the header.
var readPreset(const File& file, MemoryBlock* wav = nullptr)
{
    FileInputStream input(file);
    if (!input.openedOk()) return {};
    const auto length = input.readInt();
    const auto remaining = input.getTotalLength() - 4 - length;
    if (length <= 0 || length > maxHeader || remaining < 0 || remaining > int64(maxIrBytes)) return {};
    MemoryBlock header;
    if (input.readIntoMemoryBlock(header, length) != size_t(length)
        || !CharPointer_UTF8::isValidString(static_cast<const char*>(header.getData()), length)) return {};
    auto doc = parseBoundedJson(String::fromUTF8(static_cast<const char*>(header.getData()), length), maxPresetDepth);
    if (doc["format"].toString() != "Epiktone/1") return {};
    const auto rig = doc["rig"];
    if (!validRig(rig) || !validId(rig["presetId"].toString()) || !validId(rig["presetRevision"].toString()))
        return {};
    if (rig["irId"].toString().startsWith("ir_user_") != (remaining > 0)
        || (remaining > 0 && !rig["irName"].isString())) return {};
    if (wav != nullptr && remaining > 0
        && (input.readIntoMemoryBlock(*wav, int(remaining)) != size_t(remaining) || !validCabinetWav(*wav)))
        return {};
    return rig;
}

bool writePreset(const File& file, const var& rig, const MemoryBlock& wav)
{
    DynamicObject::Ptr doc(new DynamicObject());
    doc->setProperty("format", "Epiktone/1");
    doc->setProperty("rig", rig);
    const auto header = JSON::toString(var(doc.get()), true);
    if (header.getNumBytesAsUTF8() > maxHeader || !jsonWithinDepth(header, maxPresetDepth)) return false;
    MemoryOutputStream data;
    data.writeInt(int(header.getNumBytesAsUTF8()));
    data.write(header.toRawUTF8(), header.getNumBytesAsUTF8());
    if (wav.getSize()) data.write(wav.getData(), wav.getSize());
    TemporaryFile temp(file);
    return temp.getFile().appendData(data.getData(), data.getDataSize())
        && temp.getFile().getSize() == int64(data.getDataSize()) && temp.overwriteTargetFileWithTemporary();
}
}

juce::var PresetLibrary::run(EpiktoneProcessor& processor, const juce::var& request, const juce::File& chosen) const
{
    using namespace juce;
    var result(new DynamicObject());
    auto* reply = result.getDynamicObject();
    const auto fail = [&](const char* error = "presetDisk") {
        reply->setProperty("error", error);
        return result;
    };
    const auto action = request["action"].toString();
    const auto importing = action == "import";
    const auto exporting = action == "export";
    if ((importing || exporting) && chosen == File())
    {
        reply->setProperty("cancelled", true);
        return result;
    }
    if (!exporting && root.createDirectory().failed()) return fail();
    if (action == "list")
    {
        Array<var> entries;
        int skipped = 0;
        for (const auto& file : root.findChildFiles(File::findFiles, false, "*.epiktone"))
        {
            auto rig = readPreset(file);
            if (rig.isObject() && rig["presetId"].toString() == file.getFileNameWithoutExtension())
                entries.add(rig);
            else ++skipped;
        }
        reply->setProperty("presets", entries);
        reply->setProperty("skipped", skipped);
        return result;
    }

    // Check the revision and replace the file under one lock across DAWs and Standalone.
    InterProcessLock mutex("EpiktonePresetLibrary_v1");
    const InterProcessLock::ScopedLockType guard(mutex);
    if (!guard.isLocked()) return fail();
    const auto id = request["id"].toString();
    const bool creating = importing || exporting || (action == "save" && id.isEmpty());
    if (!creating && !validId(id)) return fail("presetInvalid");
    const auto key = creating ? Uuid().toString() : id;
    const auto destination = exporting ? chosen : root.getChildFile(key + ".epiktone");
    if (exporting && (!chosen.hasFileExtension("epiktone") || chosen.isAChildOf(root))) return fail("presetExport");

    MemoryBlock wav;
    var rig;
    if (!creating)
    {
        rig = readPreset(destination, action == "save" || action == "delete" ? nullptr : &wav);
        if (!rig.isObject() || rig["presetId"].toString() != id
            || rig["presetRevision"].toString() != request["revision"].toString()) return fail("presetConflict");
    }
    if (action == "delete")
    {
        if (!destination.deleteFile()) return fail();
        return result;
    }
    if (importing)
    {
        rig = readPreset(chosen, &wav);
        if (!rig.isObject()) return fail("presetInvalid");
        if (wav.getSize()) rig.getDynamicObject()->setProperty("irId", "ir_user_" + Uuid().toString());
    }
    else if (action == "save" || exporting)
    {
        rig = request["rig"].clone();
        if (!validRig(rig)) return fail("presetInvalid");
        const auto ir = rig["irId"].toString();
        if (ir.startsWith("ir_user_"))
        {
            String name;
            if (!processor.copyCabinet(ir, name, wav)) return fail("presetInvalid");
            rig.getDynamicObject()->setProperty("irName", name);
        }
        else rig.getDynamicObject()->removeProperty("irName");
    }
    else if (action == "rename")
    {
        rig.getDynamicObject()->setProperty("nameRaw", request["name"].toString().trim());
        if (!validRig(rig)) return fail("presetInvalid");
    }
    else if (action != "load") return fail("presetInvalid");

    if ((action == "load" || importing) && wav.getSize()
        && processor.importCabinet(rig["irName"].toString(), wav, rig["irId"].toString()).isEmpty())
        return fail("presetInvalid");
    if (action != "load")
    {
        rig.getDynamicObject()->setProperty("presetId", key);
        rig.getDynamicObject()->setProperty("presetRevision", Uuid().toString());
        if (!writePreset(destination, rig, wav)) return fail();
    }
    reply->setProperty("rig", rig);
    return result;
}
}
