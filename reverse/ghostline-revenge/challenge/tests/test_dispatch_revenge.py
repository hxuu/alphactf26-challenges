"""Local regression tests for Revenge dispatch. Build libterminal.so before running."""
import io
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
from dispatch import (DRIVE_PATH, FINISH_BURST, FINISH_PATH, PREFIX, REJECT, SESSION_BURST,
                      SESSION_PATH, SESSION_TTL, Dispatch, DispatchHTTPServer, Handler)


class DispatchTests(unittest.TestCase):
    def setUp(self):
        self.now = 5.0
        self.service = Dispatch("Alphactf{local_only}", lambda: self.now)

    def new_session(self):
        status, reply = self.service.request(SESSION_PATH, "")
        self.assertEqual(status, 200)
        return reply.split()[1]

    def test_routes_edition_and_request_limits(self):
        self.assertRegex(PREFIX, r"^/dispatch/[a-f0-9]{32}$")
        for path in ("/v1/session", "/v9/session", PREFIX + "/", SESSION_PATH + "?v=1"):
            self.assertEqual(self.service.request(path, "")[0], 404)
        self.assertEqual(self.service.request(SESSION_PATH, "x")[0], 400)
        self.assertEqual(self.service.request(DRIVE_PATH, "x" * 97)[0], 400)
        self.assertEqual(self.service.request(FINISH_PATH, "x" * 2049)[0], 400)
        self.assertEqual(self.service.request(FINISH_PATH, "é")[0], 400)

    def test_session_budget_recovers_and_cleans_expired_runs(self):
        tokens = {self.new_session() for _ in range(SESSION_BURST)}
        self.assertEqual(len(tokens), SESSION_BURST)
        self.assertEqual(self.service.request(SESSION_PATH, "")[0], 429)
        self.now += 1
        self.new_session()
        self.now += SESSION_TTL
        fresh = self.new_session()
        self.assertEqual(list(self.service.sessions), [fresh])

    def test_ack_replay_only_reports_processed_ticks(self):
        token = self.new_session()
        body = f"{token} 0 0"
        self.assertEqual(self.service.request(DRIVE_PATH,body), (200, "ACK 1"))
        self.assertEqual(self.service.request(DRIVE_PATH,body), (200, "ACK 1"))
        self.assertEqual(self.service.request(DRIVE_PATH,f"{token} 0 7")[0], 409)
        self.assertEqual(self.service.request(DRIVE_PATH,f"{token} 1 " + "4" * 16)[0], 429)

    def test_finish_failures_share_verdict_and_spend_session_budget(self):
        token = self.new_session()
        other = self.new_session()
        self.assertEqual(self.service.request(FINISH_PATH, "0"*48), REJECT)
        for _ in range(FINISH_BURST):
            self.assertEqual(self.service.request(FINISH_PATH, token + " invalid"), REJECT)
        self.assertEqual(self.service.request(FINISH_PATH, token)[0], 429)
        self.assertEqual(self.service.request(FINISH_PATH, other), REJECT)
        self.now += 6
        self.assertEqual(self.service.request(FINISH_PATH, token), REJECT)

    def test_http_framing(self):
        with DispatchHTTPServer(("127.0.0.1", 0), Handler) as server:
            server.dispatch = self.service
            worker = threading.Thread(target=server.serve_forever)
            worker.start()
            try:
                with closing(HTTPConnection(*server.server_address, timeout=2)) as client:
                    client.request("POST", SESSION_PATH, body=b"")
                    reply = client.getresponse()
                    self.assertEqual(reply.status, 200)
                    self.assertTrue(reply.read().startswith(b"READY "))
                    client.request("POST", FINISH_PATH, body=io.BytesIO(b"test"), encode_chunked=True)
                    reply = client.getresponse()
                    self.assertEqual(reply.status, 400)
                    reply.read()
                    client.putrequest("POST", SESSION_PATH)
                    client.putheader("Content-Length","0","0")
                    client.endheaders()
                    reply = client.getresponse()
                    self.assertEqual(reply.status, 400)
                    reply.read()
            finally:
                server.shutdown()
                worker.join()


if __name__ == "__main__":
    unittest.main()
