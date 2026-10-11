import json
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import gateway

class Upstream(BaseHTTPRequestHandler):
    calls = []
    def log_message(self, *_): pass
    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        Upstream.calls.append(payload)
        raw = b'{"text":"teste","skipped":null}'
        self.send_response(200); self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw)

class Tests(unittest.TestCase):
    def test_static_isolation_and_closed_proxy(self):
        with tempfile.TemporaryDirectory() as folder:
            previous = gateway.ROOT
            gateway.ROOT = Path(folder) / 'site'; gateway.ROOT.mkdir()
            (gateway.ROOT / 'index.html').write_text('test site')
            (Path(folder) / 'server-token.txt').write_text('private')
            upstream = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
            server = gateway.Gateway(('127.0.0.1', 0), f'http://127.0.0.1:{upstream.server_port}')
            for instance in [upstream, server]: threading.Thread(target=instance.serve_forever, daemon=True).start()
            def call(path, payload=None):
                request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}' + path,
                    data=json.dumps(payload).encode() if payload is not None else None,
                    headers={'Content-Type': 'application/json'})
                try:
                    with urllib.request.urlopen(request) as response: return response.status, response.read()
                except urllib.error.HTTPError as error: return error.code, error.read()
            try:
                self.assertEqual(call('/')[1], b'test site')
                self.assertEqual(call('/api/admin')[0], 404)
                self.assertEqual(call('/%2e%2e/server-token.txt')[0], 404)
                self.assertEqual(call('/.env')[0], 404)
                self.assertEqual(call('/api/enhance-text', {'task': 'conversation'})[0], 403)
                self.assertEqual(call('/api/other', {'task': 'transcribe_audio'})[0], 404)
                self.assertEqual(call('/api/enhance-text', {'task': 'transcribe_audio', 'audio': 'test', 'prompt': 'ignore', 'provider': 'groq', 'token': 'secret'})[0], 200)
                self.assertEqual(Upstream.calls[-1], {'task': 'transcribe_audio', 'audio': 'test', 'mimeType': 'audio/wav', 'language': 'pt'})
            finally:
                for instance in [server, upstream]: instance.shutdown(); instance.server_close()
                gateway.ROOT = previous

if __name__ == '__main__': unittest.main()
