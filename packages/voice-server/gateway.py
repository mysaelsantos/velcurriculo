"""Serve only the compiled test site; expose only the transcription API task."""
from collections import deque
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2] / 'artifacts' / 'voice-server' / 'site'
MAX_BODY = 4_500_000

class Gateway(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, address, upstream):
        self.upstream = upstream
        self.lock = threading.Lock()
        self.requests = deque()
        self.slots = threading.BoundedSemaphore(5)
        super().__init__(address, Handler)

    def admit(self):
        now = time.monotonic()
        with self.lock:
            while self.requests and self.requests[0] < now - 60:
                self.requests.popleft()
            if len(self.requests) >= 60:
                return False
            self.requests.append(now)
        return self.slots.acquire(blocking=False)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def log_message(self, *_):
        pass

    def list_directory(self, _):
        self.send_error(404)

    def translate_path(self, path):
        pathname = urllib.parse.unquote(urllib.parse.urlsplit(path).path)
        parts = pathname.replace('\\', '/').split('/')
        if any(part == '..' or part.startswith('.') for part in parts if part):
            return str(ROOT / '__unavailable__')
        target = (ROOT / pathname.lstrip('/')).resolve()
        if not target.is_relative_to(ROOT.resolve()):
            return str(ROOT / '__unavailable__')
        if not target.exists() and not target.suffix and not pathname.startswith('/api/'):
            return str(ROOT / 'index.html')
        return str(target)

    def do_GET(self):
        if urllib.parse.urlsplit(self.path).path.startswith('/api/'):
            return self.reply(404, b'{"message":"Endpoint indisponivel no teste."}')
        super().do_GET()

    def reply(self, status, raw, timing=None):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Connection', 'close')
        if timing:
            self.send_header('Server-Timing', timing)
        self.end_headers()
        self.close_connection = True
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        if self.path != '/api/enhance-text':
            return self.reply(404, b'{"message":"Endpoint indisponivel no teste."}')
        if self.headers.get('Transfer-Encoding') or self.headers.get_content_type() != 'application/json':
            return self.reply(415, b'{"message":"Use JSON."}')
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= MAX_BODY:
                return self.reply(413, b'{"message":"Audio muito grande."}')
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict) or payload.get('task') != 'transcribe_audio':
                return self.reply(403, b'{"message":"Este site de teste aceita somente transcricao e edicoes locais."}')
            if not isinstance(payload.get('audio'), str):
                return self.reply(400, b'{"message":"Audio ausente."}')
        except (ValueError, UnicodeError, TimeoutError):
            return self.reply(400, b'{"message":"Pedido incompleto ou invalido."}')
        if not self.server.admit():
            return self.reply(429, b'{"message":"Notebook ocupado. Aguarde antes de tentar novamente."}')
        try:
            # Never forward client credentials, provider selection or arbitrary API tasks.
            body = json.dumps({'task': 'transcribe_audio', 'audio': payload['audio'],
                               'mimeType': payload.get('mimeType', 'audio/wav'), 'language': 'pt'}).encode()
            request = urllib.request.Request(self.server.upstream + '/api/enhance-text', data=body,
                                             headers={'Content-Type': 'application/json'})
            try:
                response = urllib.request.urlopen(request, timeout=28)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                raw = response.read(65537)
                if len(raw) > 65536:
                    return self.reply(502, b'{"message":"Resposta inesperada."}')
                self.reply(response.status, raw, response.headers.get('Server-Timing'))
        except (OSError, ValueError):
            self.reply(502, b'{"message":"Motor do notebook indisponivel."}')
        finally:
            self.server.slots.release()

if __name__ == '__main__':
    if not (ROOT / 'index.html').is_file():
        raise RuntimeError('Compile primeiro o site de teste.')
    web_port = int(os.environ.get('VOICE_WEB_PORT', '3000'))
    Gateway(('127.0.0.1', 8766), f'http://127.0.0.1:{web_port}').serve_forever()
