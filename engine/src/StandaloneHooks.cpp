#include "HostHooks.h"
#include "StandaloneAudio.h"
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_audio_plugin_client/Standalone/juce_StandaloneFilterWindow.h>

#ifndef NOMINMAX
 #define NOMINMAX
#endif
#include <windows.h>

namespace
{
void openSettings()
{
    if (auto* holder = juce::StandalonePluginHolder::getInstance())
        holder->showAudioSettingsDialog();
}

std::unique_ptr<epiktone::DeviceSession> createDeviceSession()
{
    auto* holder = juce::StandalonePluginHolder::getInstance();
    if (!holder) return {};
    return std::make_unique<epiktone::StandaloneAudio>(
        holder->deviceManager, holder->muteInput, holder->getMuteInputValue(),
        holder->settings != nullptr ? holder->settings->getXmlValue("audioSetup") : nullptr,
        [holder] { holder->saveAudioDeviceState(); });
}

#if ! EPIKTONE_STANDALONE_QA
struct Search { DWORD process; bool found; };

BOOL CALLBACK bringForward(HWND window, LPARAM parameter)
{
    auto& search = *reinterpret_cast<Search*>(parameter);
    DWORD process = 0;
    wchar_t title[64] {};
    GetWindowThreadProcessId(window, &process);
    if (process != search.process || !IsWindowVisible(window) || GetWindow(window, GW_OWNER) != nullptr
        || GetWindowTextW(window, title, 64) == 0 || juce::String(title) != JucePlugin_Name) return TRUE;
    if (IsIconic(window)) ShowWindowAsync(window, SW_RESTORE);
    SetForegroundWindow(GetLastActivePopup(window));
    search.found = true;
    return FALSE;
}

// Every Standalone uses the same settings file, and the last one to close overwrites it.
// A second launch therefore shows the running window and ends here, before JUCE starts
// or a device opens. Windows frees the mutex even after a crash.
void keepOneInstance()
{
    const auto mutex = CreateMutexW(nullptr, FALSE, L"Local\\EpiktoneStandalone");
    const auto mapping = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(DWORD), L"Local\\EpiktoneStandaloneProcess");
    if (mutex == nullptr || mapping == nullptr) return;
    auto* running = static_cast<volatile DWORD*>(MapViewOfFile(mapping, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(DWORD)));
    if (running == nullptr) return;
    const auto acquired = [&](DWORD wait) {
        const auto result = WaitForSingleObject(mutex, wait);
        if (result != WAIT_OBJECT_0 && result != WAIT_ABANDONED) return false;
        *running = GetCurrentProcessId();
        return true;
    };
    // The other one may still be opening its window, or closing: then this one takes over.
    // After ten seconds without a window it is stuck, and starting is the better choice.
    for (int i = 0; i < 100 && !acquired(100); ++i)
    {
        Search search { *running, false };
        EnumWindows(bringForward, reinterpret_cast<LPARAM>(&search));
        if (search.found)
        {
            if (acquired(1500)) return;
            ExitProcess(0);
        }
    }
}
#endif

struct Install
{
    Install()
    {
       #if ! EPIKTONE_STANDALONE_QA
        keepOneInstance();
       #endif
        epiktone::openAudioSettingsHook() = openSettings;
        epiktone::audioDeviceHook() = createDeviceSession;
    }
};

const Install install;
}

// Referenced so the linker keeps this translation unit's static installer.
extern "C" void epiktoneStandaloneHooksLinked() {}
