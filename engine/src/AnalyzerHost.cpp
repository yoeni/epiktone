#include "AnalyzerHost.h"

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX 1
 #endif
 #include <windows.h>
#endif

#include <thread>
#include <vector>

namespace epiktone
{

namespace
{
constexpr int startTimeoutMs = 120 * 1000;       // a cold torch import on a busy disk
constexpr int extractTimeoutMs = 15 * 60 * 1000;

AnalyzerHost::Outcome failure(const char* code, const juce::String& detail = {}, bool canInstall = false)
{
    return { code, detail, canInstall };
}

juce::var toVar(const AnalyzerHost::Outcome& outcome)
{
    auto* root = new juce::DynamicObject();
    root->setProperty("ok", false);
    root->setProperty("error", outcome.error);
    root->setProperty("message", outcome.detail);
    return juce::var(root);
}
}

//==============================================================================
/** A process in its own job object whose output is always read: an unread pipe
    blocks the process after 4 KB. */
class AnalyzerHost::Child
{
public:
    explicit Child(ProgressCallback callback) : progress(std::move(callback)) {}

    ~Child()
    {
        kill();
        abandoned = true;   // Windows can take seconds to finish ending a process under load
        if (reader.joinable())
            reader.join();
#if JUCE_WINDOWS
        for (auto handle : { process, job, readPipe })
            if (handle != nullptr)
                CloseHandle(handle);
#endif
    }

#if JUCE_WINDOWS
    bool start(const juce::StringArray& command)
    {
        HANDLE writePipe = nullptr;
        if (! CreatePipe(&readPipe, &writePipe, nullptr, 65536))
            return false;
        SECURITY_ATTRIBUTES inherit {};
        inherit.nLength = sizeof(inherit);
        inherit.bInheritHandle = TRUE;
        HANDLE nullInput = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, 0, nullptr);

        job = CreateJobObjectW(nullptr, nullptr);
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits {};
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        bool ok = job != nullptr
                  && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits));

        // Hand over only these two handles, not whatever else the DAW has open.
        HANDLE handles[] { writePipe, nullInput };
        SIZE_T size = 0;
        InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
        std::vector<char> storage(size);
        auto* attributes = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
        const bool listed = InitializeProcThreadAttributeList(attributes, 1, 0, &size) != FALSE;
        ok = ok && listed
             && UpdateProcThreadAttribute(attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, sizeof(handles), nullptr, nullptr);

        STARTUPINFOEXW startup {};
        startup.StartupInfo.cb = sizeof(startup);
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = nullInput;
        startup.StartupInfo.hStdOutput = startup.StartupInfo.hStdError = writePipe;
        startup.lpAttributeList = attributes;

        juce::String line;
        for (const auto& part : command)
            line << (line.isEmpty() ? "" : " ") << (part.containsAnyOf(" \t&()") ? part.quoted() : part);
        std::wstring buffer(line.toWideCharPointer());

        PROCESS_INFORMATION info {};
        // Another part of the DAW may start a process right now and inherit this handle
        // too, so drain() must not rely on the pipe being closed.
        SetHandleInformation(writePipe, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
        // Below normal priority: the split uses every core and must not starve live audio.
        ok = ok && CreateProcessW(nullptr, buffer.data(), nullptr, nullptr, TRUE,
                                  CREATE_NO_WINDOW | CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT | BELOW_NORMAL_PRIORITY_CLASS,
                                  nullptr, nullptr, &startup.StartupInfo, &info);
        if (listed)
            DeleteProcThreadAttributeList(attributes);
        CloseHandle(writePipe);
        if (nullInput != INVALID_HANDLE_VALUE)
            CloseHandle(nullInput);
        if (! ok)
            return false;

        process = info.hProcess;
        // Suspended until it is in the job, so nothing it starts can escape.
        if (AssignProcessToJobObject(job, process))
            ResumeThread(info.hThread);
        else
            TerminateProcess(process, 1);
        CloseHandle(info.hThread);
        reader = std::thread([this] { drain(); });
        return true;
    }

    bool isRunning() const { return process != nullptr && WaitForSingleObject(process, 0) == WAIT_TIMEOUT; }

    void kill()
    {
        if (job != nullptr)
            TerminateJobObject(job, 1);
    }

    int exitCode() const
    {
        DWORD code = 1;
        if (process != nullptr)
            GetExitCodeProcess(process, &code);
        return int(code);
    }

    /** After the process has ended: also wait for its last output. */
    void waitForOutput()
    {
        kill();
        if (reader.joinable())
            reader.join();
    }
#else
    bool start(const juce::StringArray&) { return false; }
    bool isRunning() const { return false; }
    void kill() {}
    int exitCode() const { return 1; }
    void waitForOutput() {}
#endif

    struct Report
    {
        int port = 0;
        juce::String token, errorCode, errorDetail, lastError, lastLine;
    };

    Report report() const
    {
        const std::lock_guard<std::mutex> guard(reportLock);
        return current;
    }

private:
    std::atomic<bool> abandoned { false };

#if JUCE_WINDOWS
    void drain()
    {
        std::string line;
        char bytes[4096];
        while (! abandoned)
        {
            // Ends with the process, not with the pipe: a blocking read would wait for
            // every foreign process that holds a copy of the write end.
            const bool ended = WaitForSingleObject(process, 0) == WAIT_OBJECT_0;
            DWORD count = 0;
            if (! PeekNamedPipe(readPipe, nullptr, 0, nullptr, &count, nullptr))
                break;
            if (count == 0)
            {
                if (ended)
                    break;
                WaitForSingleObject(process, 20);
                continue;
            }
            if (! ReadFile(readPipe, bytes, sizeof(bytes), &count, nullptr))
                break;
            for (DWORD i = 0; i < count; ++i)
            {
                if (bytes[i] != '\n' && bytes[i] != '\r')
                {
                    if (line.size() < 8192)
                        line += bytes[i];
                    continue;
                }
                handleLine(line);
                line.clear();
            }
        }
        handleLine(line);
    }
#endif

    void handleLine(const std::string& raw)
    {
        const auto line = (juce::CharPointer_UTF8::isValidString(raw.data(), int(raw.size()))
                               ? juce::String::fromUTF8(raw.data(), int(raw.size()))
                               : juce::String(raw.data(), raw.size())).trim();
        if (line.isEmpty())
            return;

        auto next = shown;
        {
            const std::lock_guard<std::mutex> guard(reportLock);
            if (line.startsWith("EPIKTONE-READY "))
            {
                const auto address = juce::JSON::parse(line.fromFirstOccurrenceOf(" ", false, false));
                current.token = address.getProperty("token", {}).toString();
                current.port = int(address.getProperty("port", 0));
                return;
            }
            if (line.startsWith("EPIKTONE-ERROR "))
            {
                if (current.errorCode.isNotEmpty())
                    return;   // the first report is the cause
                const auto rest = line.fromFirstOccurrenceOf(" ", false, false);
                current.errorCode = rest.upToFirstOccurrenceOf(" ", false, false);
                current.errorDetail = rest.fromFirstOccurrenceOf(" ", false, false);
                return;
            }
            if (line.startsWith("ERROR: "))   // pip
                current.lastError = line.substring(7);
            current.lastLine = line;
        }

        if (line.startsWith("EPIKTONE-STAGE "))
            next = { line.fromFirstOccurrenceOf(" ", false, false), {}, -1 };
        else if (line.startsWith("Downloading "))                       // pip and torch.hub
            next = { next.stage, line.contains("://") ? juce::String() : line.substring(12).upToFirstOccurrenceOf("-", false, false), -1 };
        else if (line.startsWith("Installing collected packages"))      // pip, minutes without output
            next = { "unpack", {}, -1 };
        else if (line.startsWith("Progress "))                          // pip --progress-bar raw
        {
            const auto total = line.fromLastOccurrenceOf(" ", false, false).getDoubleValue();
            if (total > 0.0)
                next.percent = int(100.0 * line.substring(9).getDoubleValue() / total);
        }
        else if (const auto percent = line.upToFirstOccurrenceOf("%|", false, false); percent.length() < line.length())
            next.percent = percent.trim().getIntValue();                // tqdm

        if (next.stage == shown.stage && next.item == shown.item && next.percent == shown.percent)
            return;
        shown = next;
        if (progress && shown.stage.isNotEmpty())
            progress(shown);
    }

    ProgressCallback progress;
    Progress shown;                 // reader thread only
    mutable std::mutex reportLock;
    Report current;
    std::thread reader;
#if JUCE_WINDOWS
    HANDLE process = nullptr, job = nullptr, readPipe = nullptr;
#endif
};

//==============================================================================
/** One request to our own helper. A plain socket instead of juce::URL: WinINet may go
    through the user's proxy, repeats a POST whose connection drops and cannot be
    interrupted, which would hold up a closing editor. */
juce::var AnalyzerHost::post(const Child& helper, const juce::MemoryBlock& wav, const std::function<bool()>& wanted)
{
    const auto address = helper.report();
    juce::StreamingSocket socket;
    // Short attempts: JUCE sits out the whole timeout when the port refuses, as it does
    // when the helper was just ended.
    bool connected = false;
    for (int i = 0; i < 20 && ! connected && wanted() && helper.isRunning(); ++i)
        connected = socket.connect("127.0.0.1", address.port, 250);
    if (! connected)
        return {};

    juce::MemoryOutputStream request;
    request << "POST /extract HTTP/1.0\r\nHost: 127.0.0.1:" << address.port
            << "\r\nX-Epiktone-Token: " << address.token
            << "\r\nContent-Type: audio/wav\r\nContent-Length: " << juce::String(wav.getSize()) << "\r\n\r\n";
    request.write(wav.getData(), wav.getSize());
    const auto* data = static_cast<const char*>(request.getData());
    for (size_t sent = 0; sent < request.getDataSize();)
    {
        const int count = wanted() ? socket.write(data + sent, int(juce::jmin(size_t(65536), request.getDataSize() - sent))) : -1;
        if (count <= 0)
            return {};
        sent += size_t(count);
    }

    juce::MemoryOutputStream reply;
    juce::HeapBlock<char> buffer(65536);
    const auto began = juce::Time::getMillisecondCounter();
    while (wanted() && juce::Time::getMillisecondCounter() - began < juce::uint32(extractTimeoutMs))
    {
        const int ready = socket.waitUntilReady(true, 200);
        if (ready == 0)
            continue;
        const int count = ready > 0 ? socket.read(buffer, 65536, false) : -1;
        if (count <= 0)
            return juce::JSON::parse(reply.toString().fromFirstOccurrenceOf("\r\n\r\n", false, false));   // HTTP/1.0: the end
        reply.write(buffer, size_t(count));
    }
    return {};
}

AnalyzerHost::AnalyzerHost(juce::File moduleDirectory, juce::File stateDirectory)
    : module(std::move(moduleDirectory)), state(std::move(stateDirectory))
{
}

AnalyzerHost::~AnalyzerHost()
{
    stop(true);
}

juce::File AnalyzerHost::defaultStateDirectory()
{
#if JUCE_WINDOWS
    return juce::File::getSpecialLocation(juce::File::windowsLocalAppData).getChildFile("Epiktone");
#else
    return juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory).getChildFile("Epiktone");
#endif
}

int AnalyzerHost::begin()
{
    stop();
    return current.load();
}

void AnalyzerHost::stop(bool closing)
{
    if (closing)
        shuttingDown = true;
    std::shared_ptr<Child> ended;
    {
        const std::lock_guard<std::mutex> guard(lock);
        ++current;
        ended.swap(child);
    }
    if (ended != nullptr)
        ended->kill();
}

std::shared_ptr<AnalyzerHost::Child> AnalyzerHost::launch(int ticket, const juce::StringArray& command,
                                                          ProgressCallback callback, bool& started)
{
    started = false;
    if (! isCurrent(ticket))
        return nullptr;
    // Outside the lock: starting a process can take seconds under load, and stop() on
    // the message thread takes the lock too.
    auto next = std::make_shared<Child>(std::move(callback));
    if (! next->start(command))
        return nullptr;
    started = true;
    const std::lock_guard<std::mutex> guard(lock);
    if (isCurrent(ticket))
        child = next;
    else
        next->kill();
    return next;
}

std::shared_ptr<AnalyzerHost::Child> AnalyzerHost::childFor(int ticket)
{
    const std::lock_guard<std::mutex> guard(lock);
    return isCurrent(ticket) ? child : nullptr;
}

void AnalyzerHost::finish(const std::shared_ptr<Child>& ended)
{
    ended->waitForOutput();
    const std::lock_guard<std::mutex> guard(lock);
    if (child == ended)
        child.reset();
}

juce::File AnalyzerHost::findPython() const
{
    juce::Array<juce::File> candidates {
        module.getChildFile("analyzer").getChildFile("runtime").getChildFile("python.exe"),   // shipped with the app
        state.getChildFile("analyzer-runtime").getChildFile("python.exe"),                    // setup_analyzer.ps1
        state.getChildFile("analyzer-runtime.old").getChildFile("python.exe"),                // a setup killed while swapping
        state.getChildFile("analyzer-venv").getChildFile("Scripts").getChildFile("python.exe") // setup up to 0.1.0
    };
    // A developer's own Python with Demucs. WindowsApps holds only the Store alias,
    // which prints an advert and exits.
    for (const auto& folder : juce::StringArray::fromTokens(juce::SystemStats::getEnvironmentVariable("PATH", {}), ";", "\""))
        if (juce::File::isAbsolutePath(folder.unquoted()) && ! folder.containsIgnoreCase("WindowsApps"))
            candidates.add(juce::File(folder.unquoted()).getChildFile("python.exe"));
    for (const auto& candidate : candidates)
        if (candidate.existsAsFile())
            return candidate;
    return {};
}

AnalyzerHost::Outcome AnalyzerHost::start(int ticket, ProgressCallback callback)
{
    // Always the script of this version; only the Python environment is installed.
    const auto script = module.getChildFile("analyzer").getChildFile("extract_tone.py");
    const auto python = findPython();
    if (python == juce::File() || ! script.existsAsFile())
        return failure("analyzerMissing", {}, true);

    if (callback)
        callback({ "start", {}, -1 });
    bool started = false;
    const auto helper = launch(ticket, { python.getFullPathName(), "-I", "-u", "-X", "utf8", script.getFullPathName() },
                               std::move(callback), started);
    if (! isCurrent(ticket))
        return failure("cancelled");
    if (! started)
        return failure("analyzerCrashed", python.getFullPathName(), true);

    const auto began = juce::Time::getMillisecondCounter();
    while (helper->report().port == 0)
    {
        if (! isCurrent(ticket))
            return failure("cancelled");
        if (! helper->isRunning())
        {
            finish(helper);
            const auto report = helper->report();
            if (! isCurrent(ticket))
                return failure("cancelled");
            if (report.errorCode == "demucs-missing")
                return failure("analyzerMissing", report.errorDetail, true);
            return failure("analyzerCrashed", report.lastLine, true);
        }
        if (juce::Time::getMillisecondCounter() - began > juce::uint32(startTimeoutMs))
        {
            helper->kill();
            finish(helper);
            return failure("analyzerTimeout", {}, true);
        }
        juce::Thread::sleep(50);
    }
    return {};
}

juce::var AnalyzerHost::extract(int ticket, const juce::MemoryBlock& wav)
{
    const auto helper = childFor(ticket);
    if (helper == nullptr)
        return toVar(failure(isCurrent(ticket) ? "helper" : "cancelled"));

    const auto result = post(*helper, wav, [this, ticket] { return isCurrent(ticket); });
    if (! isCurrent(ticket))
        return toVar(failure("cancelled"));
    if (result.isObject())
        return result;
    // No usable answer. A dying process can take a moment to be reported as ended.
    for (int i = 0; i < 30 && helper->isRunning(); ++i)
        juce::Thread::sleep(100);
    if (! isCurrent(ticket))
        return toVar(failure("cancelled"));
    if (helper->isRunning())
        return toVar(failure("helper"));
    finish(helper);
    return toVar(failure("analyzerCrashed", helper->report().lastLine + " (exit code 0x"
                                                + juce::String::toHexString(helper->exitCode()) + ")"));
}

AnalyzerHost::Outcome AnalyzerHost::install(int ticket, ProgressCallback callback)
{
#if ! JUCE_WINDOWS
    juce::ignoreUnused(ticket, callback);
    return failure("installFailed");
#else
    const auto script = module.getChildFile("analyzer").getChildFile("setup_analyzer.ps1");
    if (! script.existsAsFile())
        return failure("installFailed", script.getFullPathName());

    // One setup per user, also across the Standalone and DAWs.
    juce::InterProcessLock single("Epiktone analyzer setup");
    // A cancelled setup elsewhere may still be clearing its files.
    bool entered = single.enter(0);
    for (int i = 0; i < 50 && ! entered && isCurrent(ticket); ++i)
        entered = single.enter(100);
    if (! isCurrent(ticket))
        return failure("cancelled");
    if (! entered)
        return failure("installBusy", {}, true);

    const auto target = state.getChildFile("analyzer-runtime");
    const auto shell = juce::File::getSpecialLocation(juce::File::windowsSystemDirectory)
                           .getChildFile("WindowsPowerShell\\v1.0\\powershell.exe");
    bool started = false;
    const auto setup = launch(ticket, { shell.getFullPathName(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                                        "-File", script.getFullPathName(), "-Target", target.getFullPathName() },
                              callback, started);
    if (started)
    {
        while (setup->isRunning() && isCurrent(ticket))
            juce::Thread::sleep(100);
        if (isCurrent(ticket))
            finish(setup);
        while (setup->isRunning() && ! shuttingDown)   // cancelled: it still holds files
            juce::Thread::sleep(20);
    }
    if (! isCurrent(ticket))
    {
        if (started && callback)
            callback({ "clean", {}, -1 });
        // Tens of thousands of files. A closing window or a new attempt does not wait
        // for them: the next setup clears what is left.
        const int cancelled = current.load();
        const auto partial = target.getSiblingFile("analyzer-runtime.new");
        const auto wanted = [&] { return ! shuttingDown && current.load() == cancelled; };
        for (const auto& entry : juce::RangedDirectoryIterator(partial, true, "*", juce::File::findFiles))
        {
            if (! wanted())
                break;
            entry.getFile().deleteFile();
        }
        for (int i = 0; i < 10 && wanted() && partial.exists() && ! partial.deleteRecursively(); ++i)
            juce::Thread::sleep(200);
        return failure("cancelled");
    }
    if (! started)
        return failure("installFailed", shell.getFullPathName(), true);
    if (setup->exitCode() == 0)
        return {};

    const auto report = setup->report();
    const auto detail = report.errorDetail.isNotEmpty() ? report.errorDetail
                      : report.lastError.isNotEmpty()   ? report.lastError
                                                        : report.lastLine;
    const auto& code = report.errorCode;
    return failure(code == "disk-space" ? "diskSpace"
                 : code == "network" || code == "model-download" ? "installNetwork"
                 : code == "in-use" ? "installInUse"
                                    : "installFailed", detail, true);
#endif
}

} // namespace epiktone
