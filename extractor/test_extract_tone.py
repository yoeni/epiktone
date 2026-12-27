# python -m unittest discover -s extractor
# Needs only the standard library; the Demucs call is replaced.
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import extract_tone as tone

TOKEN = "right-token"
ORIGIN = "http://localhost:5173"


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.server = tone.Server(0, TOKEN, (ORIGIN,))
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.bodies = []
        patch = mock.patch.object(tone, "separate_mix", self.split)
        patch.start()
        self.addCleanup(patch.stop)

    def split(self, body, shifts):
        self.bodies.append((body, shifts))
        return {"ok": True, "wavBase64": "AAAA"}

    def send(self, method="POST", path="/extract", body=b"RIFF", **headers):
        sent = {"Host": f"127.0.0.1:{self.port}", "Content-Type": "audio/wav", tone.TOKEN_HEADER: TOKEN}
        sent.update({name.replace("_", "-"): value for name, value in headers.items()})
        link = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        link.request(method, path, body, {k: v for k, v in sent.items() if v is not None})
        reply = link.getresponse()
        raw = reply.read()
        link.close()
        self.assertFalse([k for k, _ in reply.getheaders() if k.lower().startswith("access-control")])
        return reply.status, raw

    def test_the_app_can_split(self):
        status, raw = self.send()
        self.assertEqual((status, json.loads(raw)["ok"]), (200, True))
        self.assertEqual(self.bodies, [(b"RIFF", 1)])

    def test_a_web_page_cannot_read_a_local_file(self):
        with tempfile.TemporaryDirectory() as folder:
            secret = Path(folder) / "secret.txt"
            secret.write_text("private words")
            attack = json.dumps({"path": str(secret), "mode": "guitar"})
            for headers in (
                {"Content_Type": "application/json"},
                {"Content_Type": "text/plain; application/json"},
                # Even a caller that somehow has the token cannot name a file.
                {"Content_Type": "application/json", "X_Epiktone_Token": TOKEN, "Origin": None},
            ):
                sent = {"Origin": "https://evil.example", "X_Epiktone_Token": None, **headers}
                status, raw = self.send(body=attack, **sent)
                self.assertIn(status, (403, 415))
                self.assertNotIn(b"wavBase64", raw)
        self.assertEqual(self.bodies, [])

    def test_origin_host_and_token_are_all_checked(self):
        for headers in (
            {"X_Epiktone_Token": None}, {"X_Epiktone_Token": "wrong"},
            {"Origin": "https://evil.example"}, {"Origin": "null"},
            {"Host": f"evil.example:{self.port}"}, {"Host": "127.0.0.1"},
        ):
            self.assertEqual(self.send(**headers)[0], 403, headers)
            self.assertEqual(self.send("GET", "/health", None, **headers)[0], 403, headers)
        self.assertEqual(self.send(Origin=ORIGIN)[0], 200)

    def test_preflight_is_refused(self):
        self.assertEqual(self.send("OPTIONS", body=None, Origin="https://evil.example")[0], 501)

    def test_bad_requests(self):
        self.assertEqual(self.send(Content_Type="audio/wav; x=application/json")[0], 415)
        self.assertEqual(self.send(body=b"")[0], 411)
        self.assertEqual(self.send(body=None, Content_Length="-1")[0], 411)
        self.assertEqual(self.send(body=None, Content_Length=str(tone.MAX_BYTES + 1))[0], 413)
        self.assertEqual(self.bodies, [])

    def test_a_crash_is_an_error_and_the_next_request_works(self):
        with mock.patch.object(tone, "separate_mix", side_effect=RuntimeError("boom")), \
                mock.patch.object(tone.traceback, "print_exc"):
            status, raw = self.send()
        self.assertEqual((status, json.loads(raw)["message"]), (422, "RuntimeError: boom"))
        self.assertEqual(self.send()[0], 200)

    def test_two_helpers_never_share_a_port(self):
        with self.assertRaises(OSError):
            tone.Server(self.port, TOKEN)


if __name__ == "__main__":
    unittest.main()
