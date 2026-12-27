#include "PluginEditor.h"
#include "CabinetIR.h"
#include "HostHooks.h"
#include "UiScale.h"
#include <algorithm>
#include <cmath>
#include <cstring>

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX 1
 #endif
 #include <windows.h>
#endif

namespace
{
juce::String hostScriptFor(const juce::String& kind)
{
    return juce::String(R"JS(
(function () {
  if (!window.__JUCE__ || !window.__JUCE__.backend) return;
  var backend = window.__JUCE__.backend;
  var kind = ")JS") + kind + juce::String(R"JS(";
  function askAnalyzer(name, request) {
    return new Promise(function (resolve) {
      var id = String(Date.now()) + Math.random();
      var subscription = backend.addEventListener("analyzerDone", function (event) {
        if (!event || event.id !== id) return;
        backend.removeEventListener(subscription);
        resolve(event.result || { ok: false, error: "helper" });
      });
      backend.emitEvent(name, { id: id, request: request || {} });
    });
  }
  window.epiktoneHost = {
    kind: kind,
    requestState: function () { backend.emitEvent("requestState", {}); },
    audioDevice: kind === "standalone" ? function (request) {
      backend.emitEvent("audioDevice", request);
    } : undefined,
    preset: function (request) {
      return new Promise(function (resolve) {
        var token = String(Date.now()) + Math.random();
        var subscription = backend.addEventListener("presetResult", function (result) {
          if (!result || result.token !== token) return;
          backend.removeEventListener(subscription);
          resolve(result);
        });
        backend.emitEvent("preset", Object.assign({}, request, { token: token }));
      });
    },
    riff: function (request) {
      return new Promise(function (resolve) {
        var token = String(Date.now()) + Math.random();
        var subscription = backend.addEventListener("riffResult", function (result) {
          if (!result || result.token !== token) return;
          backend.removeEventListener(subscription);
          resolve(result);
        });
        backend.emitEvent("riff", Object.assign({}, request, { token: token }));
      });
    },
    chooseIr: function () {
      return new Promise(function (resolve) {
        var subscription = backend.addEventListener("cabinetResult", function (result) {
          backend.removeEventListener(subscription);
          resolve(result);
        });
        backend.emitEvent("chooseIr", {});
      });
    },
    pushState: function (state) {
      backend.emitEvent("pushState", state || {});
    },
    openAudioSettings: function () {
      backend.emitEvent("openAudioSettings", {});
    },
    setUiScale: function (scale, restored) {
      backend.emitEvent("setUiScale", { scale: Number(scale) || 1, restored: !!restored });
    },
    prepareAnalyzer: function () { return askAnalyzer("prepareAnalyzer", {}); },
    startToneExtract: function (request) { return askAnalyzer("startToneExtract", request); },
    installAnalyzer: function () { return askAnalyzer("installAnalyzer", {}); },
    // Ends the helper or a running setup. Its open request then answers "cancelled".
    sendAudio: function (piece) { backend.emitEvent("sendAudio", { piece: piece }); },
    releaseAnalyzer: function () { backend.emitEvent("releaseAnalyzer", {}); },
    onAnalyzerProgress: function (listener) {
      var subscription = backend.addEventListener("analyzerProgress", listener);
      return function () { backend.removeEventListener(subscription); };
    },
    setParam: function (module, key, value) {
      if (window.epiktone && window.epiktone.dispatch)
        window.epiktone.dispatch({ type: "setParam", module: module, key: key, value: value });
    }
  };
})();
)JS");
}

juce::String mimeFor(const juce::String& name)
{
    if (name.endsWithIgnoreCase(".js") || name.endsWithIgnoreCase(".mjs")) return "text/javascript";
    if (name.endsWithIgnoreCase(".css")) return "text/css";
    if (name.endsWithIgnoreCase(".svg")) return "image/svg+xml";
    if (name.endsWithIgnoreCase(".png")) return "image/png";
    if (name.endsWithIgnoreCase(".jpg") || name.endsWithIgnoreCase(".jpeg")) return "image/jpeg";
    if (name.endsWithIgnoreCase(".webp")) return "image/webp";
    if (name.endsWithIgnoreCase(".ico")) return "image/x-icon";
    if (name.endsWithIgnoreCase(".woff2")) return "font/woff2";
    if (name.endsWithIgnoreCase(".woff")) return "font/woff";
    if (name.endsWithIgnoreCase(".wasm")) return "application/wasm";
    if (name.endsWithIgnoreCase(".json")) return "application/json";
    return "text/html";
}

juce::String resourcePath(juce::String url)
{
    url = url.upToFirstOccurrenceOf("?", false, false).upToFirstOccurrenceOf("#", false, false);
    if (url.contains("://"))
        url = url.fromFirstOccurrenceOf("://", false, false);
    if (! url.startsWithChar('/') && url.containsChar('/'))
    {
        const auto host = url.upToFirstOccurrenceOf("/", false, false);
        if (host.containsChar('.'))
            url = url.fromFirstOccurrenceOf("/", true, false);
    }
    while (url.startsWithChar('/'))
        url = url.substring(1);
    return url.isEmpty() ? juce::String("index.html") : url;
}

juce::File moduleDirectory()
{
#if JUCE_WINDOWS
    auto* handle = static_cast<HMODULE>(juce::Process::getCurrentModuleInstanceHandle());
    WCHAR buffer[MAX_PATH] {};
    if (GetModuleFileNameW(handle, buffer, MAX_PATH) > 0)
        return juce::File(buffer).getParentDirectory();
#endif
    return juce::File::getSpecialLocation(juce::File::currentExecutableFile).getParentDirectory();
}

juce::var analyzerResult(const epiktone::AnalyzerHost::Outcome& outcome)
{
    auto* root = new juce::DynamicObject();
    root->setProperty("ok", outcome.error.isEmpty());
    root->setProperty("error", outcome.error);
    root->setProperty("message", outcome.detail);
    root->setProperty("canInstall", outcome.canInstall);
    return juce::var(root);
}

std::optional<juce::WebBrowserComponent::Resource> serveUi(const juce::String& url)
{
    const auto path = resourcePath(url);
    if (path.contains("..")) return std::nullopt;
    const auto root = moduleDirectory().getChildFile("ui");
    const auto file = root.getChildFile(path);
    if (! file.existsAsFile() || ! file.isAChildOf(root)) return std::nullopt;
    juce::MemoryBlock data;
    file.loadFileAsData(data);
    std::vector<std::byte> bytes(data.getSize());
    if (data.getSize() > 0)
        std::memcpy(bytes.data(), data.getData(), data.getSize());
    return juce::WebBrowserComponent::Resource { std::move(bytes), mimeFor(file.getFileName()) };
}

const juce::Displays::Display* screenFor(const juce::Component& editor, bool standalone)
{
    const auto& displays = juce::Desktop::getInstance().getDisplays();
    if (editor.isShowing()) return displays.getDisplayForRect(editor.getScreenBounds());
    // Not in a window yet. In a DAW the pointer is where the player just opened it.
    return standalone ? displays.getPrimaryDisplay() : displays.getDisplayForPoint(juce::Desktop::getInstance().getMainMouseSource().getScreenPosition());
}

bool mouseHeld()
{
   #if JUCE_WINDOWS
    // The page runs in another process, so JUCE does not see its mouse buttons.
    return ((GetAsyncKeyState(VK_LBUTTON) | GetAsyncKeyState(VK_RBUTTON)) & 0x8000) != 0;
   #else
    return juce::ModifierKeys::getCurrentModifiersRealtime().isAnyMouseButtonDown();
   #endif
}

// Shown in place of the page. It cannot use the page's own translations.
class MissingRuntime : public juce::Component
{
public:
    MissingRuntime()
    {
        const bool turkish = juce::SystemStats::getDisplayLanguage().startsWithIgnoreCase("tr");
        const auto text = [turkish](const char* en, const char* tr) { return juce::String(juce::CharPointer_UTF8(turkish ? tr : en)); };
        add(title, text("Microsoft Edge WebView2 Runtime is missing",
                        u8"Microsoft Edge WebView2 Runtime eksik"), 24.f, juce::Colours::white);
        add(body, text("Epiktone needs it to show its controls. The sound keeps working without it.\n"
                       "After installing it, close Epiktone and open it again.",
                       u8"Epiktone, kontrollerini g\u00f6stermek i\u00e7in buna ihtiya\u00e7 duyar. Ses onsuz da \u00e7al\u0131\u015fmaya devam eder.\n"
                       u8"Kurduktan sonra Epiktone'u kapat\u0131p yeniden a\u00e7."), 16.f, juce::Colour(0xffb8b8c2));
        download.setButtonText(text("Download from Microsoft", u8"Microsoft'tan indir"));
        download.setColour(juce::TextButton::buttonColourId, juce::Colour(0xff3a3a44));
        download.onClick = [] { juce::URL("https://go.microsoft.com/fwlink/p/?LinkId=2124703").launchInDefaultBrowser(); };
        addAndMakeVisible(download);
    }

    void paint(juce::Graphics& g) override { g.fillAll(juce::Colour(0xff131317)); }

    void resized() override
    {
        auto area = getLocalBounds().withSizeKeepingCentre(juce::jmin(getWidth() - 40, 720), 200);
        title.setBounds(area.removeFromTop(44));
        body.setBounds(area.removeFromTop(90));
        area.removeFromTop(16);
        download.setBounds(area.removeFromTop(40).withSizeKeepingCentre(240, 40));
    }

private:
    void add(juce::Label& label, const juce::String& text, float height, juce::Colour colour)
    {
        label.setText(text, juce::dontSendNotification);
        label.setFont(juce::Font(juce::FontOptions(height)));
        label.setColour(juce::Label::textColourId, colour);
        label.setJustificationType(juce::Justification::centred);
        addAndMakeVisible(label);
    }

    juce::Label title, body;
    juce::TextButton download;
};
}

EpiktoneEditor::EpiktoneEditor(EpiktoneProcessor& owner)
    : AudioProcessorEditor(owner), processor(owner),
      analyzer(moduleDirectory(), epiktone::AnalyzerHost::defaultStateDirectory())
{
    auto options = juce::WebBrowserComponent::Options{}
                       .withBackend(juce::WebBrowserComponent::Options::Backend::webview2)
                       .withWinWebView2Options(juce::WebBrowserComponent::Options::WinWebView2{}
                           .withUserDataFolder(juce::File::getSpecialLocation(juce::File::tempDirectory)
                                                   .getChildFile("Epiktone").getChildFile("webview2")))
                       .withNativeIntegrationEnabled()
                       .withKeepPageLoadedWhenBrowserIsHidden()
                       .withUserScript(hostScriptFor(processor.hostKind()))
                       .withEventListener("startToneExtract", [this](juce::var payload) { runAnalyzer(AnalyzerJob::extract, payload); })
                       .withEventListener("prepareAnalyzer", [this](juce::var payload) { runAnalyzer(AnalyzerJob::prepare, payload); })
                       .withEventListener("releaseAnalyzer", [this](juce::var) { resetAnalyzer(); })
                       .withEventListener("sendAudio", [this](juce::var payload) { upload.add(payload["piece"].toString()); })
                       .withEventListener("installAnalyzer", [this](juce::var payload) { runAnalyzer(AnalyzerJob::install, payload); })
                       .withEventListener("requestState", [this](juce::var) {
                           stateRevision = -1;
                           uiReady = sendLibrary = true;
                           processor.riff().close(); // a new page cannot know about an older recording
                           resetAnalyzer();
                           processor.audioBytes().open();
                       })
                       .withEventListener("preset", [this](juce::var payload) { handlePreset(payload); })
                       .withEventListener("riff", [this](juce::var payload) { processor.riff().handle(payload); })
                       .withEventListener("pushState", [this](juce::var payload) { processor.pushState(payload, stateRevision); })
                       .withEventListener("chooseIr", [this](juce::var) { chooseCabinet(); })
                       .withEventListener("audioDevice", [this](juce::var payload) {
                           if (auto* audio = processor.audioDevice())
                               if (payload.isObject())
                                   deviceResult = audio->handle(payload);
                       })
                       .withEventListener("openAudioSettings", [this](juce::var) { openAudioSettings(); })
                       .withEventListener("setUiScale", [this](juce::var payload) { setUiScale(double(payload.getProperty("scale", 1.0)), bool(payload["restored"])); });

    processor.audioBytes().open();
    const auto serve = [this](const juce::String& url) -> std::optional<juce::WebBrowserComponent::Resource> {
        if (!epiktone::AudioBytes::handles(url)) return serveUi(url);
        // An empty answer means gone. No answer would send the request to the network.
        return juce::WebBrowserComponent::Resource { processor.audioBytes().take(url).value_or(std::vector<std::byte>()), "audio/wav" };
    };

    // Without the runtime JUCE would fall back to an old Internet Explorer view, which stays empty.
    if (juce::WebBrowserComponent::areOptionsSupported(options))
    {
#if EPICKTONE_DEV
        browser = std::make_unique<juce::WebBrowserComponent>(options.withResourceProvider(serve, "http://localhost:5173"));
        addAndMakeVisible(*browser);
        browser->goToURL("http://localhost:5173/");
#else
        browser = std::make_unique<juce::WebBrowserComponent>(
            options.withResourceProvider(serve));
        addAndMakeVisible(*browser);
        browser->goToURL(juce::WebBrowserComponent::getResourceProviderRoot());
#endif
    }
    else
    {
        missingRuntime = std::make_unique<MissingRuntime>();
        addAndMakeVisible(*missingRuntime);
    }
    setResizable(true, false);
    setResizeLimits(int(std::round(epiktone::uiWidth * epiktone::minUiScale)), int(std::round(epiktone::uiHeight * epiktone::minUiScale)),
                    int(epiktone::uiWidth * epiktone::maxUiScale), int(epiktone::uiHeight * epiktone::maxUiScale));
    if (auto* bounds = getConstrainer())
        bounds->setFixedAspectRatio(double(epiktone::uiWidth) / double(epiktone::uiHeight));
    applyUiScale(fitToScreen(true));
    startTimerHz(30);
}

EpiktoneEditor::~EpiktoneEditor()
{
    stopTimer();
    processor.stopTuner();
    // Ends the helper, then waits for the workers: a DAW may unload this module next.
    analyzer.stop(true);
    analyzerWorkers.removeAllJobs(true, -1);
    processor.riff().close();
    processor.audioBytes().close();
}

void EpiktoneEditor::setUiScale(double scaleFactor, bool restored)
{
    wantedScale = scaleFactor;
    juce::MessageManager::callAsync([safe = juce::Component::SafePointer<EpiktoneEditor>(this), restored]
    {
        if (safe != nullptr) safe->applyUiScale(safe->fitToScreen(restored));
    });
}

// The wanted scale, or less if the screen has no room for it. A DAW's own bars around
// the plugin cannot be measured: leave room for them unless the player chose the size.
double EpiktoneEditor::fitToScreen(bool roomForHost) const
{
    const bool standalone = processor.hostKind() == "standalone";
    const auto* screen = screenFor(*this, standalone);
    if (screen == nullptr) return epiktone::fitUiScale(wantedScale, 1.e6, 1.e6, 0, 0);
    // A host may scale the editor by itself, so count in the editor's own units.
    const double unit = isShowing() && getWidth() > 0 ? double(getScreenBounds().getWidth()) / getWidth() : 1.0;
    double frameWidth = roomForHost ? 40 : 16, frameHeight = roomForHost ? 90 : 40;
    if (standalone)
    {
        // JUCE's title bar and the yellow muted-input bar.
        const auto* window = getTopLevelComponent();
        frameWidth = std::max(4, window->getWidth() - getWidth());
        frameHeight = std::max(60, window->getHeight() - getHeight());
    }
    return epiktone::fitUiScale(wantedScale, screen->userBounds.getWidth() / unit, screen->userBounds.getHeight() / unit, frameWidth, frameHeight);
}

void EpiktoneEditor::applyUiScale(double scale)
{
    const int width = int(std::round(epiktone::uiWidth * scale));
    const int height = int(std::round(epiktone::uiHeight * scale));
    if (getWidth() == width && getHeight() == height) return;
    setSize(width, height);
    // Only the Standalone window is ours to move, and never under the player's hand.
    if (processor.hostKind() != "standalone" || !isShowing() || mouseHeld()) return;
    if (const auto* screen = screenFor(*this, true))
    {
        auto* window = getTopLevelComponent();
        const auto area = screen->userBounds.toNearestInt();
        window->setTopLeftPosition(std::max(area.getX(), std::min(window->getX(), area.getRight() - window->getWidth())),
                                   std::max(area.getY(), std::min(window->getY(), area.getBottom() - window->getHeight())));
    }
}

// The real screen is known only once the window shows, and it may change later.
void EpiktoneEditor::followScreen()
{
    if (!isShowing() || mouseHeld()) return;
    const auto* screen = screenFor(*this, false);
    if (screen == nullptr) return;
    const auto area = screen->userBounds.toNearestInt();
    if (area == screenArea) return;
    const bool opening = screenArea.isEmpty();
    screenArea = area;
    const double scale = fitToScreen(true);
    // Later only shrink: growing could push the window back and forth between two screens.
    if (opening || std::round(epiktone::uiWidth * scale) < getWidth()) applyUiScale(scale);
}

void EpiktoneEditor::timerCallback()
{
    followScreen();
    pushHostMeters();
}

// Says nothing about being covered or on another virtual desktop.
bool EpiktoneEditor::isOnScreen() const
{
   #if JUCE_WINDOWS
    const auto* peer = getPeer();
    const auto window = peer != nullptr ? static_cast<HWND>(peer->getNativeHandle()) : nullptr;
    if (! IsWindowVisible(window)) return false; // checks every parent too
    for (auto parent = window; parent != nullptr; parent = GetAncestor(parent, GA_PARENT))
        if (IsIconic(parent)) return false;
   #endif
    return true;
}

void EpiktoneEditor::pushHostMeters()
{
    // A host may hide or minimise its own window and keep the editor.
    const auto now = juce::Time::getMillisecondCounter();
    if (isOnScreen()) lastOnScreen = now;
    else if (now - lastOnScreen > 250) processor.riff().hide(); // a host moving the window hides it for a moment
    if (browser == nullptr || !browser->isShowing())
    {
        // The page holds the recording indicator. Never record without it.
        processor.riff().hide();
        return;
    }
    processor.audioBytes().expire(juce::Time::getMillisecondCounter());
    for (const auto& reply : processor.riff().collect())
        browser->emitEventIfBrowserIsVisible("riffResult", reply);
    for (const auto& reply : presetResults)
    {
        if (bool(reply["chooser"])) presetChooser.reset();
        browser->emitEventIfBrowserIsVisible("presetResult", reply);
    }
    presetResults.clear();
    if (cabinetResult.isObject())
    {
        browser->emitEventIfBrowserIsVisible("cabinetResult", cabinetResult);
        cabinetResult = juce::var();
        cabinetChooser.reset();
    }
    float inPeak = 0.f;
    float outPeak = 0.f;
    float compGrDb = 0.f;
    float gateGain = 1.f;
    bool gateOpen = true;
    processor.copyPeaks(inPeak, outPeak);
    processor.copyTelemetry(compGrDb, gateGain, gateOpen);
    auto db = [](float peak) {
        return peak > 0.0001f ? 20.0 * std::log10(double(peak)) : -60.0;
    };
    auto* event = new juce::DynamicObject();
    if (auto* audio = processor.audioDevice())
    {
        event->setProperty("dspLatency", processor.getLatencySamples());
        if (deviceResult.isObject() || --devicePoll <= 0 || sendLibrary)
        {
            devicePoll = 30;
            auto device = deviceResult.isObject() ? deviceResult : audio->handle(juce::JSON::parse(R"({"action":"status"})"));
            if (device.isObject()) event->setProperty("device", device);
            deviceResult = juce::var();
        }
    }
    if (sendLibrary)
    {
        sendLibrary = false;
        event->setProperty("library", presets.run(processor, juce::JSON::parse(R"({"action":"list"})")));
    }
    juce::var snapshot;
    if (uiReady && processor.copyRestoredState(stateRevision, snapshot))
    {
        event->setProperty("restore", true);
        if (snapshot.isObject()) event->setProperty("state", snapshot);
    }
    event->setProperty("cpu", processor.getCpuLoad());
    event->setProperty("sampleRate", processor.getSampleRate());
    event->setProperty("inPeak", inPeak);
    event->setProperty("outPeak", outPeak);
    event->setProperty("inDb", db(inPeak));
    event->setProperty("outDb", db(outPeak));
    event->setProperty("compGrDb", compGrDb);
    event->setProperty("gateGain", gateGain);
    event->setProperty("gateOpen", gateOpen);
    event->setProperty("writes", processor.getParamWrites());
    const auto riff = processor.riff().status();
    if (riff.isObject()) event->setProperty("riff", riff);
    float rms = 0.f;
    float freq = 0.f;
    if (processor.copyTunerFrame(rms, freq))
    {
        auto* tuner = new juce::DynamicObject();
        tuner->setProperty("rms", rms);
        tuner->setProperty("freq", freq);
        event->setProperty("tuner", juce::var(tuner));
    }
    browser->emitEventIfBrowserIsVisible("hostMeters", juce::var(event));
}

void EpiktoneEditor::handlePreset(const juce::var& request)
{
    const auto action = request["action"].toString();
    const bool saving = action == "export";
    if ((!saving && action != "import") || presetChooser) return finishPreset(request);
    const auto initial = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory);
    presetChooser = std::make_unique<juce::FileChooser>("Epiktone - Preset",
        saving ? initial.getChildFile("Preset.epiktone") : initial, "*.epiktone");
    using Dialog = juce::FileBrowserComponent;
    const int mode = saving ? (Dialog::saveMode | Dialog::warnAboutOverwriting) : Dialog::openMode;
    presetChooser->launchAsync(mode | Dialog::canSelectFiles,
        [safe = juce::Component::SafePointer<EpiktoneEditor>(this), request](const juce::FileChooser& chooser)
        {
            if (safe != nullptr) safe->finishPreset(request, &chooser);
        });
}

void EpiktoneEditor::finishPreset(const juce::var& request, const juce::FileChooser* chooser)
{
    auto result = presets.run(processor, request, chooser ? chooser->getResult() : juce::File());
    result.getDynamicObject()->setProperty("chooser", chooser != nullptr);
    result.getDynamicObject()->setProperty("token", request["token"]);
    presetResults.add(result);
}

void EpiktoneEditor::chooseCabinet()
{
    if (cabinetChooser) return;
    cabinetChooser = std::make_unique<juce::FileChooser>("Epiktone - WAV IR", juce::File(), "*.wav");
    cabinetChooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
        [safe = juce::Component::SafePointer<EpiktoneEditor>(this)](const juce::FileChooser& chooser)
        {
            if (safe == nullptr) return;
            const auto file = chooser.getResult();
            auto* result = new juce::DynamicObject();
            safe->cabinetResult = juce::var(result);
            if (file == juce::File())
            {
                result->setProperty("cancelled", true);
                return;
            }
            juce::MemoryBlock data;
            juce::String id;
            if (file.getSize() > 0 && file.getSize() <= juce::int64(epiktone::maxIrBytes)
                && file.loadFileAsData(data))
                id = safe->processor.importCabinet(file.getFileName(), std::move(data));
            result->setProperty("id", id);
            result->setProperty("name", file.getFileName());
        });
}

void EpiktoneEditor::openAudioSettings()
{
    if (auto* open = epiktone::openAudioSettingsHook())
        open();
}

void EpiktoneEditor::resized()
{
    if (browser != nullptr)
        browser->setBounds(getLocalBounds());
    if (missingRuntime != nullptr)
        missingRuntime->setBounds(getLocalBounds());
}

// Ends the running work and drops audio nobody waits for any more.
void EpiktoneEditor::resetAnalyzer()
{
    analyzerTicket = analyzer.begin();
    upload.clear();
    processor.audioBytes().release(&analyzer);
}

void EpiktoneEditor::runAnalyzer(AnalyzerJob job, const juce::var& payload)
{
    const auto id = payload.getProperty("id", {}).toString();
    // A split belongs to the helper that prepareAnalyzer started; the others begin anew.
    if (job != AnalyzerJob::extract)
        resetAnalyzer();
    const auto ticket = analyzerTicket;
    const auto wav = job == AnalyzerJob::extract ? upload.take(juce::int64(payload["request"]["size"])) : juce::MemoryBlock();
    const auto safe = juce::Component::SafePointer<EpiktoneEditor>(this);

    analyzerWorkers.addJob([this, safe, job, id, ticket, wav]
    {
        const auto progress = [safe, ticket](const epiktone::AnalyzerHost::Progress& step)
        {
            juce::MessageManager::callAsync([safe, ticket, step]
            {
                if (safe == nullptr || safe->browser == nullptr || safe->analyzerTicket != ticket)
                    return;
                auto* event = new juce::DynamicObject();
                event->setProperty("stage", step.stage);
                event->setProperty("item", step.item);
                event->setProperty("percent", step.percent);
                safe->browser->emitEventIfBrowserIsVisible("analyzerProgress", juce::var(event));
            });
        };

        juce::var result;
        auto stem = std::make_shared<std::vector<std::byte>>();
        if (job == AnalyzerJob::prepare)
            result = analyzerResult(analyzer.start(ticket, progress));
        else if (job == AnalyzerJob::install)
            result = analyzerResult(analyzer.install(ticket, progress));
        else
        {
            result = wav.isEmpty() ? analyzerResult({ "helper", "incomplete upload", false }) : analyzer.extract(ticket, wav);
            juce::MemoryOutputStream decoded;
            if (juce::Base64::convertFromBase64(decoded, result["wavBase64"].toString()))
            {
                const auto* bytes = static_cast<const std::byte*>(decoded.getData());
                stem->assign(bytes, bytes + decoded.getDataSize());
            }
            if (auto* object = result.getDynamicObject()) object->removeProperty("wavBase64");
        }

        juce::MessageManager::callAsync([safe, id, ticket, result, stem]
        {
            if (safe == nullptr || safe->browser == nullptr)
                return;
            // Here, not on the worker: a cancel cannot slip in between and leave the stem behind.
            if (! stem->empty() && safe->analyzerTicket == ticket)
                result.getDynamicObject()->setProperty("wavUrl", safe->processor.audioBytes().put(std::move(*stem), &safe->analyzer));
            auto* event = new juce::DynamicObject();
            event->setProperty("id", id);
            event->setProperty("result", result);
            safe->browser->emitEventIfBrowserIsVisible("analyzerDone", juce::var(event));
        });
    });
}
