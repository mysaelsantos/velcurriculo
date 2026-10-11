"""Download a pinned public model; weights and dependency lock stay outside Git."""
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
from huggingface_hub import snapshot_download

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'artifacts' / 'voice-server'
REPO = 'dropbox-dash/faster-whisper-large-v3-turbo'
REVISION = '0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf'

if __name__ == '__main__':
    OUTPUT.mkdir(parents=True, exist_ok=True)
    print('Downloading Whisper Large V3 Turbo (pinned revision)', flush=True)
    snapshot_download(REPO, revision=REVISION, local_dir=OUTPUT / 'model',
                      allow_patterns=['model.bin', '*.json', 'README.md'])
    files = []
    for path in sorted((OUTPUT / 'model').glob('*')):
        if path.is_file():
            digest = hashlib.sha256()
            with path.open('rb') as handle:
                for block in iter(lambda: handle.read(1024 * 1024), b''):
                    digest.update(block)
            files.append({'path': path.name, 'bytes': path.stat().st_size, 'sha256': digest.hexdigest()})
    manifest = {'repository': REPO, 'revision': REVISION, 'license': 'MIT', 'device': 'cpu',
                'computeType': 'int8', 'files': files,
                'dependencies': {name: importlib.metadata.version(name) for name in
                                 ['faster-whisper', 'ctranslate2', 'huggingface-hub', 'psutil']}}
    (OUTPUT / 'model-manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    token_file = OUTPUT / 'server-token.txt'
    if not token_file.exists():
        import secrets
        token_file.write_text(secrets.token_urlsafe(48), encoding='utf-8')
    print(json.dumps({'ready': True, 'bytes': sum(item['bytes'] for item in files), 'revision': REVISION}), flush=True)
