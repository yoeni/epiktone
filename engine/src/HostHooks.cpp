#include "HostHooks.h"

namespace epiktone
{

void (*& openAudioSettingsHook())()
{
    static void (*fn)() = nullptr;
    return fn;
}

DeviceHook& audioDeviceHook()
{
    static DeviceHook fn = nullptr;
    return fn;
}

}
