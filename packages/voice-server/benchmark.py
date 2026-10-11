"""Real HTTP benchmark using synthetic fixtures, never the user's microphone."""
import base64
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import statistics
import time
import urllib.error
import urllib.request
import wave

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'artifacts' / 'voice-server'
TOKEN = (OUTPUT / 'server-token.txt').read_text(encoding='utf-8').strip()
ORIGIN = os.environ.get('VOICE_BENCHMARK_ORIGIN', 'http://127.0.0.1:8765')
CASES = [
    ('name', 'Mude o nome para Marcos Santos.'),
    ('age', 'Coloque a idade como 23 anos.'),
    ('skill', 'Remova a habilidade Photoshop.'),
]

def request(path, body=None):
    headers = {'Authorization': 'Bearer ' + TOKEN}
    if body is not None:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(ORIGIN + path, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            return {'status': response.status, 'responseMs': (time.perf_counter() - started) * 1000,
                    'result': json.load(response)}
    except urllib.error.HTTPError as error:
        return {'status': error.code, 'responseMs': (time.perf_counter() - started) * 1000,
                'result': json.load(error)}

def payload(name):
    raw = (ROOT / 'artifacts' / 'voice-tiny' / (name + '.wav')).read_bytes()
    return {'audio': base64.b64encode(raw).decode(), 'mimeType': 'audio/wav', 'language': 'pt'}

if __name__ == '__main__':
    report = {'health': request('/health')['result'], 'sampleType': 'synthetic Microsoft Maria PT-BR',
              'quality': [], 'bursts': []}
    for name, expected in CASES:
        measured = request('/v1/audio/transcriptions', payload(name))
        report['quality'].append({'case': name, 'expected': expected, **measured})
        print(json.dumps({'case': name, **measured}, ensure_ascii=False), flush=True)
    for concurrency in [1, 2, 4, 8]:
        started = time.perf_counter()
        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            results = list(pool.map(lambda index: request('/v1/audio/transcriptions', payload(CASES[index % len(CASES)][0])), range(concurrency)))
        elapsed = time.perf_counter() - started
        success = [item for item in results if item['status'] == 200]
        entry = {'simultaneousRequests': concurrency, 'elapsedS': elapsed, 'success': len(success),
                 'failed': len(results) - len(success), 'completedRequestsPerSecond': len(success) / elapsed,
                 'responseMedianMs': statistics.median(item['responseMs'] for item in results),
                 'successfulResponseMedianMs': statistics.median(item['responseMs'] for item in success) if success else None,
                 'successfulResponseMaxMs': max((item['responseMs'] for item in success), default=None),
                 'responseMaxMs': max(item['responseMs'] for item in results), 'results': results}
        report['bursts'].append(entry)
        print(json.dumps({key: value for key, value in entry.items() if key != 'results'}), flush=True)
    report['finalHealth'] = request('/health')['result']
    filename = 'benchmark-' + str(report['health']['workers']) + 'workers-' + str(report['health']['threads']) + 'threads.json'
    (OUTPUT / filename).write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({'report': str(OUTPUT / filename), 'health': report['finalHealth']}), flush=True)
