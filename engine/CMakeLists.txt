cmake_minimum_required(VERSION 3.22)

# Link the MSVC runtime statically (/MT) so the shipped exe and VST3 run on machines
# without the Visual C++ Redistributable. Must be set before project() and before
# JUCE targets are created so every target (including JUCE helpers) inherits it.
cmake_policy(SET CMP0091 NEW)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

project(Epiktone VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(
    JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.13
    GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(JUCE)

# WebView2 headers and the static loader. JUCE looks for a *Microsoft.Web.WebView2* folder.
set(_webview2_root "${CMAKE_BINARY_DIR}/nuget/Microsoft.Web.WebView2.1.0.2903.40")
if(NOT EXISTS "${_webview2_root}/build/native/include/WebView2.h")
    set(_webview2_nupkg "${CMAKE_BINARY_DIR}/Microsoft.Web.WebView2.1.0.2903.40.zip")
    file(DOWNLOAD
        https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40
        "${_webview2_nupkg}"
        STATUS _webview2_status
        TLS_VERIFY ON)
    list(GET _webview2_status 0 _webview2_code)
    if(NOT _webview2_code EQUAL 0)
        message(FATAL_ERROR "WebView2 package download failed: ${_webview2_status}")
    endif()
    file(ARCHIVE_EXTRACT INPUT "${_webview2_nupkg}" DESTINATION "${_webview2_root}")
endif()
set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${CMAKE_BINARY_DIR}/nuget" CACHE PATH "NuGet folder that contains Microsoft.Web.WebView2" FORCE)

juce_add_plugin(Epiktone
    COMPANY_NAME "Epiktone"
    BUNDLE_ID com.epiktone.plugin
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT FALSE
    NEEDS_MIDI_OUTPUT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS TRUE
    COPY_PLUGIN_AFTER_BUILD FALSE
    PLUGIN_MANUFACTURER_CODE Epik
    PLUGIN_CODE Ekt1
    FORMATS VST3 Standalone
    PRODUCT_NAME "Epiktone"
    ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/icon.png"
    NEEDS_WEB_BROWSER TRUE
    NEEDS_WEBVIEW2 TRUE)

target_sources(Epiktone
    PRIVATE
        src/AnalyzerHost.cpp
        src/CabinetIR.cpp
        src/PresetLibrary.cpp
        src/Riff.cpp
        src/PluginProcessor.cpp
        src/PluginEditor.cpp
        src/AudioBytes.cpp
        src/HostHooks.cpp)

add_executable(EpiktoneChainSmoke src/chain_smoke.cpp)
target_include_directories(EpiktoneChainSmoke PRIVATE src)

# Exercise the actual processor and its host state without opening an audio device.
add_executable(EpiktoneProcessorSmoke EXCLUDE_FROM_ALL src/processor_smoke.cpp)
target_link_libraries(EpiktoneProcessorSmoke PRIVATE Epiktone)
target_include_directories(EpiktoneProcessorSmoke PRIVATE $<TARGET_PROPERTY:Epiktone,INCLUDE_DIRECTORIES>)
target_compile_definitions(EpiktoneProcessorSmoke PRIVATE $<TARGET_PROPERTY:Epiktone,COMPILE_DEFINITIONS>)

# The analyzer's process handling, with stand-in helper and setup scripts.
add_executable(EpiktoneAnalyzerSmoke EXCLUDE_FROM_ALL src/analyzer_smoke.cpp src/AnalyzerHost.cpp)
target_link_libraries(EpiktoneAnalyzerSmoke PRIVATE juce::juce_core juce::juce_recommended_config_flags)
target_compile_definitions(EpiktoneAnalyzerSmoke PRIVATE JUCE_USE_CURL=0 JUCE_STANDALONE_APPLICATION=1)

if(TARGET Epiktone_Standalone)
    add_executable(EpiktoneAudioSmoke EXCLUDE_FROM_ALL src/audio_smoke.cpp)
    target_link_libraries(EpiktoneAudioSmoke PRIVATE Epiktone)
    target_include_directories(EpiktoneAudioSmoke PRIVATE $<TARGET_PROPERTY:Epiktone,INCLUDE_DIRECTORIES>)
    target_compile_definitions(EpiktoneAudioSmoke PRIVATE $<TARGET_PROPERTY:Epiktone,COMPILE_DEFINITIONS>)
    target_sources(Epiktone_Standalone PRIVATE src/StandaloneHooks.cpp)
    # Supply the ASIO-enabled device module directly to the executable. Other
    # formats retain the default module from JUCE's shared static archive.
    option(EPIKTONE_ASIO "Enable Steinberg ASIO for Windows Standalone" ON)
    foreach(device_target Epiktone_Standalone EpiktoneAudioSmoke)
        target_sources(${device_target} PRIVATE src/StandaloneAudio.cpp)
        if(WIN32 AND EPIKTONE_ASIO)
            target_sources(${device_target} PRIVATE "${JUCE_MODULES_DIR}/juce_audio_devices/juce_audio_devices.cpp")
            target_compile_definitions(${device_target} PRIVATE JUCE_ASIO=1)
        endif()
    endforeach()
    # Allow a side-by-side QA build while the regular Windows binary is running.
    if(EPIKTONE_STANDALONE_QA)
        target_compile_definitions(Epiktone_Standalone PRIVATE EPIKTONE_STANDALONE_QA=1)
        set_target_properties(Epiktone_Standalone PROPERTIES
            RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/Epiktone_artefacts/$<CONFIG>/Standalone-QA")
    endif()
endif()

target_compile_definitions(Epiktone
    PUBLIC
        JUCE_WEB_BROWSER=1
        JUCE_USE_CURL=0
        JUCE_VST3_CAN_REPLACE_VST2=0
        JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1
        EPICKTONE_DEV=$<IF:$<BOOL:$ENV{EPICKTONE_DEV}>,1,0>)

target_link_libraries(Epiktone
    PRIVATE
        juce::juce_audio_utils
        juce::juce_dsp
        juce::juce_gui_extra
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_warning_flags)

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../dist/index.html")
    foreach(artefact Epiktone_VST3 Epiktone_Standalone)
        if(TARGET ${artefact})
            add_custom_command(TARGET ${artefact} POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E copy_directory
                    "${CMAKE_CURRENT_SOURCE_DIR}/../dist"
                    "$<TARGET_FILE_DIR:${artefact}>/ui")
        endif()
    endforeach()
endif()

if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../extractor/extract_tone.py")
    foreach(artefact Epiktone_VST3 Epiktone_Standalone)
        if(TARGET ${artefact})
            add_custom_command(TARGET ${artefact} POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E make_directory "$<TARGET_FILE_DIR:${artefact}>/analyzer"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/../extractor/extract_tone.py"
                    "$<TARGET_FILE_DIR:${artefact}>/analyzer/extract_tone.py"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/../extractor/requirements.txt"
                    "$<TARGET_FILE_DIR:${artefact}>/analyzer/requirements.txt"
                COMMAND ${CMAKE_COMMAND} -E copy_if_different
                    "${CMAKE_CURRENT_SOURCE_DIR}/../extractor/setup_analyzer.ps1"
                    "$<TARGET_FILE_DIR:${artefact}>/analyzer/setup_analyzer.ps1")
        endif()
    endforeach()
endif()
