import base64
import io
import json
import threading
import time
import unittest
import urllib.error
import urllib.request
import wave
import numpy as np
from server import decode_audio, Engine, InputError, Server

def wav_payload(audio):
    stream = io.BytesIO()
    with wave.open(stream, 'wb') as wav:
        wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(16000)
        wav.writeframes((audio * 32767).astype('<i2').tobytes())
    return {'audio': base64.b64encode(stream.getvalue()).decode(), 'mimeType': 'audio/wav', 'language': 'pt'}

class FakeModel:
    def transcribe(self, audio, **kwargs):
        time.sleep(.05)
        segment = type('Segment', (), {'text': ' teste', 'avg_logprob': -.1, 'no_speech_prob': 0, 'compression_ratio': 1})()
        info = type('Info', (), {'duration': len(audio) / 16000})()
        return iter([segment]), info

class Tests(unittest.TestCase):
    def test_expired_queue_does_not_transcribe_and_releases_capacity(self):
        model = FakeModel()
        model.transcribe = lambda *_args, **_kwargs: self.fail('Expired work reached model')
        engine = Engine(threads=1, workers=1, queue=0, model=model)
        try:
            self.assertTrue(engine.capacity.acquire(blocking=False))
            engine.waiting = 1
            result = engine.run(np.ones(16000, dtype=np.float32), time.perf_counter() - 13)
            self.assertEqual(result['status'], 503)
            self.assertEqual(engine.status()['active'], 0)
            self.assertTrue(engine.capacity.acquire(blocking=False))
            engine.capacity.release()
        finally: engine.pool.shutdown()

    def test_decode_and_invalid_inputs(self):
        payload = wav_payload(np.ones(16000, dtype=np.float32) * .1)
        self.assertEqual(len(decode_audio(payload)), 16000)
        for value in [None, {}, {'audio': '!!!!'}, {**payload, 'language': 'en'}, {**payload, 'mimeType': 'audio/mp3'}]:
            with self.assertRaises(InputError): decode_audio(value)
        with self.assertRaises(InputError): decode_audio(wav_payload(np.zeros(31 * 16000)))

    def test_silence_and_bounded_concurrency(self):
        engine = Engine(threads=1, workers=1, queue=0, model=FakeModel())
        try:
            silence = engine.submit(np.zeros(16000, dtype=np.float32)).result()
            self.assertEqual(silence['text'], '')
            first = engine.submit(np.ones(16000, dtype=np.float32) * .1)
            self.assertIsNone(engine.submit(np.ones(16000, dtype=np.float32)))
            self.assertEqual(first.result()['text'], 'teste')
            self.assertEqual(engine.status()['active'], 0)
        finally: engine.pool.shutdown()

    def test_http_auth_body_and_endpoint(self):
        engine = Engine(threads=1, workers=1, model=FakeModel())
        server = Server(('127.0.0.1', 0), engine, 'private-test-token-at-least-32-characters')
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        origin = 'http://127.0.0.1:' + str(server.server_port)
        def call(path, body=None, authorized=True):
            headers = {'Content-Type': 'application/json'}
            if authorized: headers['Authorization'] = 'Bearer ' + server.token
            request = urllib.request.Request(origin + path, data=json.dumps(body).encode() if body is not None else None, headers=headers)
            try:
                with urllib.request.urlopen(request) as response: return response.status, json.load(response)
            except urllib.error.HTTPError as error: return error.code, json.load(error)
        try:
            self.assertEqual(call('/health', authorized=False)[0], 401)
            self.assertEqual(call('/health')[0], 200)
            self.assertEqual(call('/unknown')[0], 404)
            self.assertEqual(call('/v1/audio/transcriptions', {})[0], 400)
            status, result = call('/v1/audio/transcriptions', wav_payload(np.ones(16000, dtype=np.float32) * .1))
            self.assertEqual(status, 200); self.assertEqual(result['text'], 'teste')
        finally:
            server.shutdown(); server.server_close(); engine.pool.shutdown()

if __name__ == '__main__': unittest.main()
