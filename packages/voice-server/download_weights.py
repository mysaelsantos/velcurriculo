"""Resumable range download for connections that stall on a single large stream."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import os
from pathlib import Path
import time
import urllib.request
from prepare import OUTPUT, REPO, REVISION

SIZE = 1617884929
SHA256 = 'e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da'
CHUNK = 4 * 1024 * 1024
PARTS = OUTPUT / 'download-parts'
TARGET = OUTPUT / 'model' / 'model.bin'

def part(index):
    start = index * CHUNK
    end = min(SIZE, start + CHUNK) - 1
    path = PARTS / str(index)
    if path.exists() and path.stat().st_size == end - start + 1:
        return end - start + 1
    for attempt in range(4):
        try:
            url = f'https://huggingface.co/{REPO}/resolve/{REVISION}/model.bin?part={index}'
            request = urllib.request.Request(url, headers={'Range': f'bytes={start}-{end}'})
            with urllib.request.urlopen(request, timeout=30) as response:
                if response.status != 206 or response.headers.get('Content-Range') != f'bytes {start}-{end}/{SIZE}':
                    raise RuntimeError('Unexpected range response')
                with path.with_suffix('.tmp').open('wb') as output:
                    written = 0
                    while written < end - start + 1:
                        block = response.read(min(65536, end - start + 1 - written))
                        if not block:
                            raise RuntimeError('Incomplete range')
                        output.write(block)
                        written += len(block)
            os.replace(path.with_suffix('.tmp'), path)
            return written
        except Exception:
            if attempt == 3:
                raise RuntimeError(f'Download failed for range {index}') from None
            time.sleep(attempt + 1)

if __name__ == '__main__':
    if TARGET.is_file() and TARGET.stat().st_size == SIZE:
        digest = hashlib.sha256()
        with TARGET.open('rb') as source:
            for block in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(block)
        if digest.hexdigest() == SHA256:
            print('Pinned weights already verified.', flush=True)
            raise SystemExit(0)
    PARTS.mkdir(parents=True, exist_ok=True)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    count = (SIZE + CHUNK - 1) // CHUNK
    received = 0
    started = time.perf_counter()
    with ThreadPoolExecutor(max_workers=32) as pool:
        for future in as_completed([pool.submit(part, index) for index in range(count)]):
            received += future.result()
            if received // CHUNK % 16 == 0 or received == SIZE:
                print(f'{received / SIZE:.1%} ({received / 1e6:.0f} MB), {time.perf_counter() - started:.0f}s', flush=True)
    digest = hashlib.sha256()
    with TARGET.with_suffix('.tmp').open('wb') as output:
        for index in range(count):
            with (PARTS / str(index)).open('rb') as source:
                for block in iter(lambda: source.read(1024 * 1024), b''):
                    digest.update(block)
                    output.write(block)
    if digest.hexdigest() != SHA256:
        raise RuntimeError('Model hash does not match pinned origin')
    os.replace(TARGET.with_suffix('.tmp'), TARGET)
    print('Verified model weights ready.', flush=True)
