# Epiktone local analyzer: splits the guitar out of a short song excerpt.
# It never runs inside the audio callback and never leaves this computer.
#
# Started by the app (engine/src/AnalyzerHost.cpp):
#   python -I -u -X utf8 extract_tone.py
#   Binds a free port on 127.0.0.1, makes a random token and reports both on its
#   own stdout, a pipe only the parent process can read:
#     EPIKTONE-READY {"port": 50123, "token": "..."}
#
# Browser development, from the repo root:
#   python extractor/extract_tone.py --dev
#   Writes port and token to node_modules/.epiktone-analyzer.json. The Vite
#   server reads that file and proxies /analyzer, so the page never sees them.
#
# Setup:
#   python extract_tone.py --fetch-model    (downloads the weights, then exits)
#
# POST /extract takes WAV bytes (Content-Type: audio/wav) and returns
# JSON { ok, wavBase64, error, message }. There is deliberately no way to name a
# file: the helper reads and writes no audio on disk.
#
# Model: htdemucs_6s, guitar stem only, shifts=1 (--shifts N, 1..5). PyPI demucs
# 4.0.1 has no demucs.api, so this uses get_model and apply_model.

from __future__ import annotations

import argparse
import base64
import hmac
import io
import json
import math
import os
import secrets
import socket
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "127.0.0.1"
MAX_BYTES = 32 * 1024 * 1024
MODEL = "htdemucs_6s"
TOKEN_HEADER = "X-Epiktone-Token"
DEV_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")
PEAK_FLOOR = 1e-3
RMS_FLOOR = 1e-4
# Guitar stem quieter than this relative to the mix is mostly bleed/artefacts.
STEM_TO_MIX_FLOOR_DB = -24.0


def report(kind: str, value: str = "") -> None:
    """One line for the parent process. AnalyzerHost.cpp parses these."""
    print(f"EPIKTONE-{kind} {value}".rstrip(), flush=True)


def fail(error: str, message: str) -> dict:
    return {"ok": False, "error": error, "message": message}


def use_bundled_weights() -> None:
    # setup_analyzer.ps1 keeps the weights inside the private runtime.
    bundled = Path(sys.prefix) / "torch-home"
    if bundled.is_dir():
        os.environ["TORCH_HOME"] = str(bundled)


def load_model():
    from demucs.pretrained import get_model

    model = get_model(MODEL)
    model.to("cpu")
    model.eval()
    return model


def separate_mix(body: bytes, shifts: int) -> dict:
    import soundfile as sf
    import torch
    from demucs.apply import apply_model
    from demucs.audio import convert_audio

    try:
        data, rate = sf.read(io.BytesIO(body), dtype="float32", always_2d=True)
    except Exception as exc:
        return fail("bad-audio", str(exc)[:400])
    if not len(data):
        return fail("bad-audio", "The recording is empty")

    report("STAGE", "model")
    model = load_model()
    report("STAGE", "split")
    wav = convert_audio(torch.from_numpy(data.T.copy()), rate, model.samplerate, model.audio_channels)
    mix_rms = float(torch.sqrt(torch.mean(wav * wav)))
    ref = wav.mean(0)
    std = ref.std().clamp_min(1e-8)
    with torch.no_grad():
        # progress=True writes a percentage to stderr; the app shows it.
        sources = apply_model(model, ((wav - ref.mean()) / std)[None], device="cpu",
                              shifts=shifts, split=True, overlap=0.25, progress=True)[0]
    sources = sources * std + ref.mean()

    names = list(model.sources)
    if "guitar" not in names:
        return fail("stem-missing", "Demucs did not return a guitar stem")
    guitar = sources[names.index("guitar")]
    peak = float(guitar.abs().max())
    rms = float(torch.sqrt(torch.mean(guitar * guitar)))
    ratio_db = 20.0 * math.log10(max(rms, 1e-12) / max(mix_rms, 1e-12))
    if peak < PEAK_FLOOR or rms < RMS_FLOOR or ratio_db < STEM_TO_MIX_FLOOR_DB:
        return fail("stem-weak", f"Guitar level: {ratio_db:.1f} dB relative to the mix "
                                 f"(limit {STEM_TO_MIX_FLOOR_DB:.0f} dB)")

    out = io.BytesIO()
    sf.write(out, guitar.numpy().T, model.samplerate, format="WAV", subtype="FLOAT")
    return {"ok": True, "wavBase64": base64.b64encode(out.getvalue()).decode("ascii")}


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # The base class sets SO_REUSEADDR, which on Windows lets a second process
    # bind the same port and take its requests.
    allow_reuse_address = False

    def __init__(self, port: int, token: str, origins: tuple = (), shifts: int = 1):
        super().__init__((HOST, port), Handler)
        self.token = token
        self.origins = origins
        self.shifts = shifts
        self.work = threading.Lock()  # one split at a time


class Handler(BaseHTTPRequestHandler):
    server: Server

    def log_message(self, fmt: str, *args) -> None:
        pass

    def _send(self, payload: dict, status: int = 200) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(raw)

    def _refuse(self, payload: dict, status: int) -> None:
        """Answer without using the body. Windows resets a connection closed with
        unread bytes, which can lose the reply, so throw a little away first."""
        self._send(payload, status)
        self.close_connection = True
        try:
            self.connection.shutdown(socket.SHUT_WR)
            self.connection.settimeout(0.5)
            for _ in range(16):
                if not self.connection.recv(65536):
                    break
        except OSError:
            pass

    def _allowed(self) -> bool:
        """No CORS headers are ever sent. Host stops DNS rebinding, Origin stops
        web pages, the token stops everything that is not our parent."""
        origin = self.headers.get("Origin")
        token = self.headers.get(TOKEN_HEADER, "")
        ok = (
            self.headers.get("Host") == f"{HOST}:{self.server.server_address[1]}"
            and (origin is None or origin in self.server.origins)
            and hmac.compare_digest(token.encode("utf-8"), self.server.token.encode("utf-8"))
        )
        if not ok:
            self._refuse(fail("forbidden", "Not allowed"), 403)
        return ok

    def do_GET(self) -> None:
        if not self._allowed():
            return
        if self.path == "/health":
            self._send({"ok": True, "model": MODEL})
        else:
            self._refuse(fail("not-found", "Use POST /extract"), 404)

    def do_POST(self) -> None:
        if not self._allowed():
            return
        if self.path != "/extract":
            return self._refuse(fail("not-found", "Use POST /extract"), 404)
        if self.headers.get("Content-Type") != "audio/wav":
            return self._refuse(fail("bad-type", "Send audio/wav"), 415)
        length = self.headers.get("Content-Length", "")
        if not length.isdecimal() or int(length) == 0:
            return self._refuse(fail("bad-audio", "The recording is empty"), 411)
        if int(length) > MAX_BYTES:
            return self._refuse(fail("big", "The excerpt is over the 32 MB limit"), 413)
        body = self.rfile.read(int(length))
        try:
            with self.server.work:
                result = separate_mix(body, self.server.shifts)
        except Exception as exc:
            traceback.print_exc()
            result = fail("demucs", f"{type(exc).__name__}: {exc}"[:400])
        self._send(result, 200 if result["ok"] else 422)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dev", action="store_true")
    parser.add_argument("--fetch-model", action="store_true")
    parser.add_argument("--shifts", type=int, default=1)
    args = parser.parse_args()

    use_bundled_weights()
    try:
        import demucs.apply  # noqa: F401
        import demucs.pretrained  # noqa: F401
        import soundfile  # noqa: F401
    except Exception as exc:
        report("ERROR", f"demucs-missing {type(exc).__name__}: {exc}")
        return 3

    if args.fetch_model:
        try:
            load_model()
        except Exception as exc:
            report("ERROR", f"model-download {type(exc).__name__}: {exc}")
            return 4
        return 0

    token = secrets.token_urlsafe(32)
    server = Server(0, token, DEV_ORIGINS if args.dev else (), max(1, min(5, args.shifts)))
    address = json.dumps({"port": server.server_address[1], "token": token})
    if args.dev:
        target = Path(__file__).resolve().parents[1] / "node_modules" / ".epiktone-analyzer.json"
        target.write_text(address, encoding="utf-8")
        print(f"Analyzer for npm run dev is ready ({target})", flush=True)
    else:
        report("READY", address)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
