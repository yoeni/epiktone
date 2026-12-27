// Process handling of AnalyzerHost with stand-in scripts. Installs nothing.
//   EpiktoneAnalyzerSmoke <python.exe>
//   EpiktoneAnalyzerSmoke --real <module dir> <state dir> <in.wav> <out.wav>
#include "AnalyzerHost.h"

#if JUCE_WINDOWS
 #include <windows.h>
#endif
#include <atomic>
#include <iostream>
#include <thread>
#include <vector>

using epiktone::AnalyzerHost;

namespace
{
int failures = 0;

void check(bool ok, const juce::String& what)
{
    std::cout << (ok ? "ok   " : "FAIL ") << what << std::endl;
    failures += ok ? 0 : 1;
}

juce::uint32 now() { return juce::Time::getMillisecondCounter(); }

bool isAlive(const juce::File& pidFile)
{
#if JUCE_WINDOWS
    const auto handle = OpenProcess(SYNCHRONIZE, FALSE, DWORD(pidFile.loadFileAsString().getIntValue()));
    if (handle == nullptr)
        return false;
    const bool alive = WaitForSingleObject(handle, 0) == WAIT_TIMEOUT;
    CloseHandle(handle);
    return alive;
#else
    juce::ignoreUnused(pidFile);
    return false;
#endif
}

bool waitUntil(int ms, const std::function<bool()>& condition)
{
    for (const auto began = now(); now() - began < juce::uint32(ms); juce::Thread::sleep(20))
        if (condition())
            return true;
    return condition();
}

// Prints far more than a pipe holds, then answers like the real helper.
const char* const helperScript = R"PY(
import http.server, json, os, pathlib, subprocess, sys, time
here = pathlib.Path(__file__).parent
for i in range(4000): print("noise " * 10, file=sys.stderr)
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
(here / "child.pid").write_text(str(child.pid))
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if body == b"slow": (here / "busy").write_text("1"); time.sleep(60)
        if body == b"die": os._exit(9)
        for i in range(4000): print("noise " * 10)
        raw = json.dumps({"ok": True, "size": len(body), "token": self.headers["X-Epiktone-Token"], "type": self.headers["Content-Type"]}).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
(here / "helper.pid").write_text(str(os.getpid()))
print("EPIKTONE-READY " + json.dumps({"port": s.server_address[1], "token": "t"}), flush=True)
s.serve_forever()
)PY";

juce::MemoryBlock bytes(const char* text) { return { text, std::strlen(text) }; }

int real(int argc, char** argv)
{
    if (argc != 6)
        return 2;
    AnalyzerHost host { juce::File(argv[2]), juce::File(argv[3]) };
    juce::MemoryBlock wav;
    juce::File(argv[4]).loadFileAsData(wav);
    const auto print = [](const AnalyzerHost::Progress& p) { std::cout << p.stage << " " << p.item << " " << p.percent << std::endl; };
    const auto ticket = host.begin();
    const auto t0 = now();
    const auto started = host.start(ticket, print);
    std::cout << "start " << (started.error.isEmpty() ? "ok" : started.error) << " " << started.detail << " " << (now() - t0) << " ms" << std::endl;
    const auto t1 = now();
    const auto result = host.extract(ticket, wav);
    std::cout << "extract " << (now() - t1) << " ms, " << result.getProperty("error", {}).toString() << " " << result.getProperty("message", {}).toString() << std::endl;
    juce::MemoryOutputStream out;
    juce::Base64::convertFromBase64(out, result.getProperty("wavBase64", {}).toString());
    return bool(result.getProperty("ok", false)) && juce::File(argv[5]).replaceWithData(out.getData(), out.getDataSize()) ? 0 : 1;
}
}

int main(int argc, char** argv)
{
    if (argc > 1 && juce::String(argv[1]) == "--real")
        return real(argc, argv);
    if (argc != 2 || ! juce::File(argv[1]).existsAsFile())
        return 2;
#if JUCE_WINDOWS
    SetEnvironmentVariableW(L"PATH", juce::File(argv[1]).getParentDirectory().getFullPathName().toWideCharPointer());
#endif
    const auto root = juce::File::getSpecialLocation(juce::File::tempDirectory).getNonexistentChildFile("epiktone analyzer (smoke)", "");
    const auto folder = root.getChildFile("app").getChildFile("analyzer");
    const auto state = root.getChildFile("state");
    folder.createDirectory();
    state.createDirectory();
    const auto script = folder.getChildFile("extract_tone.py");
    const auto setup = folder.getChildFile("setup_analyzer.ps1");
    const auto helperPid = folder.getChildFile("helper.pid"), childPid = folder.getChildFile("child.pid");
    const auto fresh = [&] { return std::make_unique<AnalyzerHost>(folder.getParentDirectory(), state); };

    {
        auto host = fresh();
        const auto outcome = host->start(host->begin(), {});
        check(outcome.error == "analyzerMissing" && outcome.canInstall, "no script: offers the setup");
    }

    script.replaceWithText(helperScript);
    {
        auto host = fresh(), other = fresh();
        const auto ticket = host->begin(), otherTicket = other->begin();
        const auto outcome = host->start(ticket, {});
        check(outcome.error.isEmpty(), "a helper with 240 KB of output starts: " + outcome.error + " " + outcome.detail);
        const auto pid = helperPid.loadFileAsString();
        auto result = host->extract(ticket, bytes("abc"));
        check(int(result["size"]) == 3 && result["token"] == "t" && result["type"] == "audio/wav", "the WAV arrives with token and type");
        check(other->start(otherTicket, {}).error.isEmpty() && helperPid.loadFileAsString() != pid, "a second window has its own helper");
        other->stop();
        check(bool(host->extract(ticket, bytes("abc"))["ok"]), "stopping one window leaves the other working");

        result = host->extract(ticket, bytes("die"));
        check(result["error"] == "analyzerCrashed", "a helper that dies during a split is reported");
        check(host->start(host->begin(), {}).error.isEmpty(), "and can be started again");

        const auto slow = host->begin();
        host->start(slow, {});
        juce::var answer;
        std::thread worker([&] { answer = host->extract(slow, bytes("slow")); });
        check(waitUntil(5000, [&] { return folder.getChildFile("busy").existsAsFile(); }), "a long split runs");
        const auto t = now();
        host->stop();
        check(now() - t < 100, "stop returns at once");
        worker.join();
        check(answer["error"] == "cancelled" && now() - t < 3000, "cancel ends the split");
        check(waitUntil(3000, [&] { return ! isAlive(helperPid) && ! isAlive(childPid); }), "and every process it started");
        check(host->extract(slow, bytes("abc"))["error"] == "cancelled", "an old ticket cannot start work");

        host->start(host->begin(), {});
        check(isAlive(helperPid), "a helper runs");
        host.reset();
        check(waitUntil(3000, [&] { return ! isAlive(helperPid) && ! isAlive(childPid); }), "closing the window ends it");
    }

    script.replaceWithText("import sys\nprint('Traceback', file=sys.stderr)\nprint('ImportError: broken', file=sys.stderr)\nsys.exit(1)\n");
    {
        auto host = fresh();
        const auto t = now();
        const auto outcome = host->start(host->begin(), {});
        check(outcome.error == "analyzerCrashed" && outcome.detail == "ImportError: broken" && now() - t < 10000, "a dead helper is noticed at once: " + outcome.detail);
    }
    script.replaceWithText("print('EPIKTONE-ERROR demucs-missing No module')\n");
    {
        auto host = fresh();
        check(host->start(host->begin(), {}).error == "analyzerMissing", "a Python without Demucs offers the setup");
    }
    script.replaceWithText("import time\ntime.sleep(60)\n");
    {
        auto host = fresh();
        const auto ticket = host->begin();
        AnalyzerHost::Outcome outcome;
        std::thread worker([&] { outcome = host->start(ticket, {}); });
        juce::Thread::sleep(500);
        host->stop();
        worker.join();
        check(outcome.error == "cancelled", "cancel while the helper starts");
    }

    setup.replaceWithText("param([string]$Target)\n1..3000 | ForEach-Object { \"line $_ ............................................\" }\n"
                          "'EPIKTONE-STAGE packages'\n'Downloading torch-2.16.0-cp312-cp312-win_amd64.whl (110 MB)'\n'Progress 50 of 200'\n"
                          "Set-Content -LiteralPath \"$Target.txt\" -Value done\nexit 0\n");
    {
        auto host = fresh();
        juce::StringArray steps;
        const auto outcome = host->install(host->begin(), [&](const AnalyzerHost::Progress& p) { steps.add(p.stage + "/" + p.item + "/" + juce::String(p.percent)); });
        check(outcome.error.isEmpty() && state.getChildFile("analyzer-runtime.txt").existsAsFile(), "a setup with 160 KB of output finishes: " + outcome.error + " " + outcome.detail);
        check(steps.contains("packages/torch/25"), "setup progress: " + steps.joinIntoString(" "));
    }
    for (auto [line, code] : { std::pair { "disk-space C:\\ 1.0 GB / 2.5 GB", "diskSpace" }, std::pair { "network offline", "installNetwork" }, std::pair { "packages", "installFailed" } })
    {
        setup.replaceWithText("'ERROR: pip said no'\n'EPIKTONE-ERROR " + juce::String(line) + "'\nexit 1\n");
        auto host = fresh();
        const auto outcome = host->install(host->begin(), {});
        check(outcome.error == code && outcome.detail.isNotEmpty(), juce::String(code) + ": " + outcome.detail);
    }
    setup.replaceWithText("param([string]$Target)\nNew-Item -ItemType Directory \"$Target.new\" | Out-Null\nSet-Content \"$Target.new\\x\" 1\nStart-Sleep 60\n");
    {
        auto host = fresh(), other = fresh();
        const auto partial = state.getChildFile("analyzer-runtime.new");
        const auto ticket = host->begin();
        AnalyzerHost::Outcome outcome;
        std::thread worker([&] { outcome = host->install(ticket, {}); });
        check(waitUntil(10000, [&] { return partial.getChildFile("x").existsAsFile(); }), "a long setup runs");
        check(other->install(other->begin(), {}).error == "installBusy", "a second setup is refused");
        host->stop();
        worker.join();
        check(outcome.error == "cancelled" && ! partial.exists(), "cancel ends the setup and clears its folder");
    }

    {
        // The real script must send UTF-8.
        const auto source = juce::File(juce::CharPointer_UTF8(__FILE__)).getParentDirectory().getParentDirectory().getSiblingFile("extractor").getChildFile("setup_analyzer.ps1");
        const auto head = source.loadFileAsString().upToFirstOccurrenceOf("$here = ", false, false);
        check(head.contains("OutputEncoding"), "the setup script is found");
        setup.replaceWithText(head + "\n$text = [string][char]0x0130 + [char]0x015F + 'lem'\nWrite-Output \"EPIKTONE-ERROR install $text\"\nexit 1\n");
        auto host = fresh();
        const auto outcome = host->install(host->begin(), {});
        check(outcome.detail == juce::String(juce::CharPointer_UTF8("\xc4\xb0\xc5\x9flem")), "Turkish errors arrive intact: " + outcome.detail);
    }
#if JUCE_WINDOWS
    {
        // A foreign process that inherited our pipe must not hold up closing.
        script.replaceWithText(helperScript);
        std::atomic<bool> spawning { true };
        std::vector<HANDLE> foreign;
        std::thread spawner([&]
        {
            while (spawning && foreign.size() < 400)
            {
                STARTUPINFOW info {};
                info.cb = sizeof(info);
                PROCESS_INFORMATION started {};
                wchar_t line[] = L"C:\\Windows\\System32\\ping.exe -n 20 127.0.0.1";
                if (CreateProcessW(nullptr, line, nullptr, nullptr, TRUE, CREATE_NO_WINDOW, nullptr, nullptr, &info, &started))
                {
                    CloseHandle(started.hThread);
                    foreign.push_back(started.hProcess);
                }
            }
        });
        juce::uint32 worst = 0;
        for (int i = 0; i < 20; ++i)
        {
            auto host = fresh();
            host->start(host->begin(), {});
            const auto t = now();
            host.reset();
            const auto took = now() - t;
            if (took > 300)
                std::cout << "     close " << i << ": " << took << " ms\n";
            worst = juce::jmax(worst, took);
        }
        spawning = false;
        spawner.join();
        for (auto handle : foreign)
        {
            TerminateProcess(handle, 0);
            CloseHandle(handle);
        }
        check(worst < 1000, "closing stays fast while others start processes: worst " + juce::String(worst) + " ms, " + juce::String(foreign.size()) + " processes");
    }
#endif
    setup.replaceWithText("param([string]$Target)\n1..15000 | ForEach-Object { [IO.Directory]::CreateDirectory(\"$Target.new\\d$($_ % 100)\") | Out-Null; [IO.File]::WriteAllText(\"$Target.new\\d$($_ % 100)\\$_\", 'x') }\nSet-Content \"$Target.ready\" 1\nStart-Sleep 60\n");
    {
        auto host = fresh(), other = fresh();
        const auto ticket = host->begin();
        std::thread worker([&] { host->install(ticket, {}); });
        check(waitUntil(60000, [&] { return state.getChildFile("analyzer-runtime.ready").existsAsFile(); }), "a setup with 15000 files");
        host->stop();
        juce::Thread::sleep(300);
        const auto t = now();
        host->stop(true);
        worker.join();
        check(now() - t < 1000, "closing does not wait for the cleanup: " + juce::String(now() - t) + " ms");
        setup.replaceWithText("exit 0\n");
        check(other->install(other->begin(), {}).error.isEmpty(), "and a new setup can start");
    }

    root.deleteRecursively();
    std::cout << (failures == 0 ? "Analyzer smoke passed" : "Analyzer smoke FAILED") << std::endl;
    return failures == 0 ? 0 : 1;
}
