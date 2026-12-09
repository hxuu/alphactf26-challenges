import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            with urlopen(os.environ.get('BACKEND_URL', 'http://127.0.0.1:8081'), timeout=2) as response:
                body = response.read(4096)
            self.send_response(200)
        except OSError:
            body = b'Backend not ready'; self.send_response(503)
        self.end_headers(); self.wfile.write(body)
ThreadingHTTPServer(('0.0.0.0', int(os.environ.get('PORT', '8080'))), Handler).serve_forever()
