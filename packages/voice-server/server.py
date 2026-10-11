"""Persistent CPU inference service. No audio or transcripts are written to disk."""
import base64
import binascii
from concurrent.futures import ThreadPoolExecutor
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import threading
import time
import wave
import numpy as np
import psutil
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS = ROOT / 'artifacts' / 'voice-server'
MAX_BODY = 4_500_000
MAX_AUDIO = 3_200_000

class InputError(Exception):
    pass

def decode_audio(payload):
    if not isinstance(payload, dict) or payload.get('language', 'pt') != 'pt':
        raise InputError('Use audio WAV e idioma pt.')
    if payload.get('mimeType', 'audio/wav') not in ['audio/wav', 'audio/x-wav', 'audio/wave']:
        raise InputError('O teste aceita somente WAV PCM16 mono de 16 kHz.')
    encoded = payload.get('audio')
    if not isinstance(encoded, str) or len(encoded) > ((MAX_AUDIO + 2) // 3) * 4:
        raise InputError('Audio ausente ou muito grande.')
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX_AUDIO:
            raise InputError('Audio muito grande.')
        with wave.open(io.BytesIO(raw), 'rb') as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or wav.getframerate() != 16000:
                raise InputError('Use WAV PCM16 mono de 16 kHz.')
            frames = wav.getnframes()
            if frames > 30 * 16000 or not frames:
                raise InputError('Audio deve ter ate 30 segundos.')
            pcm = wav.readframes(frames)
            if len(pcm) != frames * 2:
                raise InputError('WAV incompleto.')
        return np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768.0
    except (binascii.Error, wave.Error, EOFError, ValueError) as error:
        raise InputError('Audio invalido.') from error

class Engine:
    def __init__(self, threads=8, workers=1, queue=4, model=None, max_wait=12):
        self.workers = workers
        self.threads = threads
        self.queue = queue
        self.max_wait = max_wait
        self.lock = threading.Lock()
        self.active = 0
        self.waiting = 0
        self.completed = 0
        self.capacity = threading.BoundedSemaphore(workers + queue)
        self.pool = ThreadPoolExecutor(max_workers=workers)
        self.model = model or WhisperModel(str(ARTIFACTS / 'model'), device='cpu', compute_type='int8',
                                          cpu_threads=threads, num_workers=workers, local_files_only=True)

    def status(self):
        with self.lock:
            return {'ready': True, 'model': 'Whisper Large V3 Turbo', 'device': 'cpu', 'computeType': 'int8',
                    'threads': self.threads, 'workers': self.workers, 'maxQueued': self.queue, 'maxQueueWaitS': self.max_wait,
                    'active': self.active, 'queued': self.waiting, 'completed': self.completed,
                    'memoryMB': round(psutil.Process().memory_info().rss / 1e6, 1)}

    def submit(self, audio):
        if not self.capacity.acquire(blocking=False):
            return None
        submitted = time.perf_counter()
        with self.lock:
            self.waiting += 1
        try:
            return self.pool.submit(self.run, audio, submitted)
        except Exception:
            with self.lock:
                self.waiting -= 1
            self.capacity.release()
            raise

    def run(self, audio, submitted):
        started = time.perf_counter()
        with self.lock:
            self.waiting -= 1
            self.active += 1
        try:
            # Requests that waited too long do not consume expensive inference.
            if started - submitted > self.max_wait:
                return {'error': 'Fila de transcricao ocupada. Tente novamente.', 'status': 503}
            duration = len(audio) / 16000
            if duration < .3 or float(np.max(np.abs(audio))) < .008:
                return {'text': '', 'duration': duration, 'segments': [], 'skipped': 'silencio',
                        'timing': {'queueMs': (started - submitted) * 1000, 'inferenceMs': 0}}
            segments, info = self.model.transcribe(audio, language='pt', beam_size=1, temperature=0,
                                                  condition_on_previous_text=False, vad_filter=True,
                                                  vad_parameters={'min_silence_duration_ms': 300})
            output = [{'text': s.text, 'avg_logprob': s.avg_logprob, 'no_speech_prob': s.no_speech_prob,
                       'compression_ratio': s.compression_ratio} for s in segments]
            with self.lock:
                self.completed += 1
            return {'text': ''.join(item['text'] for item in output).strip(), 'duration': info.duration,
                    'segments': output, 'timing': {'queueMs': (started - submitted) * 1000,
                                                 'inferenceMs': (time.perf_counter() - started) * 1000}}
        finally:
            with self.lock:
                self.active -= 1
            self.capacity.release()

class Server(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, address, engine, token):
        self.engine = engine
        self.token = token
        super().__init__(address, Handler)

class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def log_message(self, *_):
        pass

    def reply(self, status, body):
        raw = json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.close_connection = True
        try:
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(raw)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Connection', 'close')
            if status == 503:
                self.send_header('Retry-After', '2')
            self.end_headers()
            self.wfile.write(raw)
        except OSError:
            pass

    def authorized(self):
        return hmac.compare_digest(self.headers.get('Authorization', '').encode('utf-8'), ('Bearer ' + self.server.token).encode('utf-8'))

    def do_GET(self):
        if not self.authorized():
            return self.reply(401, {'message': 'Nao autorizado.'})
        if self.path != '/health':
            return self.reply(404, {'message': 'Endpoint inexistente.'})
        self.reply(200, self.server.engine.status())

    def do_POST(self):
        if not self.authorized():
            return self.reply(401, {'message': 'Nao autorizado.'})
        if self.path != '/v1/audio/transcriptions':
            return self.reply(404, {'message': 'Endpoint inexistente.'})
        if self.headers.get('Transfer-Encoding') or self.headers.get_content_type() != 'application/json':
            return self.reply(415, {'message': 'Use JSON com tamanho declarado.'})
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= MAX_BODY:
                return self.reply(413, {'message': 'Corpo ausente ou muito grande.'})
            data = self.rfile.read(length)
            if len(data) != length:
                return self.reply(400, {'message': 'Corpo incompleto.'})
            audio = decode_audio(json.loads(data))
        except TimeoutError:
            return self.reply(408, {'message': 'Envio do audio demorou demais.'})
        except (InputError, ValueError, UnicodeError) as error:
            return self.reply(400, {'message': str(error) if isinstance(error, InputError) else 'Pedido invalido.'})
        future = self.server.engine.submit(audio)
        if future is None:
            return self.reply(503, {'message': 'Fila de transcricao cheia. Tente novamente.'})
        try:
            result = future.result()
            self.reply(result.pop('status', 200), result)
        except Exception:
            self.reply(500, {'message': 'Falha no motor do notebook.'})

if __name__ == '__main__':
    token = (ARTIFACTS / 'server-token.txt').read_text(encoding='utf-8').strip()
    if len(token) < 32:
        raise RuntimeError('Prepare um token privado de pelo menos 32 caracteres.')
    threads = int(os.environ.get('VOICE_CPU_THREADS', '8'))
    workers = int(os.environ.get('VOICE_INFERENCE_WORKERS', '1'))
    if not 1 <= threads <= 16 or not 1 <= workers <= 4:
        raise RuntimeError('Configuracao de concorrencia invalida.')
    print('Loading Whisper Large V3 Turbo CPU INT8...', flush=True)
    engine = Engine(threads=threads, workers=workers)
    # Warm initialization so a user's first phrase does not initialize the VAD runtime.
    list(engine.model.transcribe(np.zeros(16000, dtype=np.float32), language='pt', beam_size=1, vad_filter=True)[0])
    print(json.dumps(engine.status()), flush=True)
    Server(('127.0.0.1', int(os.environ.get('VOICE_SERVER_PORT', '8765'))), engine, token).serve_forever()
