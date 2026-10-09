"""Copy small provenance/evaluation reports to Git; never copy weights or corpus."""
import json
from prepare import ROOT, LAB, write, sha

target = ROOT / 'packages/intent-engine/validation'
for name in ['source-manifest.json', 'evaluation-report.json', 'evaluation-v2-report.json', 'browser-model-report.json']:
    write(target/name, json.loads((LAB/name).read_text(encoding='utf-8')))
corpus = json.loads((LAB/'corpus-manifest.json').read_text(encoding='utf-8'))
corpus.pop('ids', None)
corpus['completeManifestSha256'] = sha(LAB/'corpus-manifest.json')
corpus['articleAttribution'] = 'Complete article URLs retained in artifacts/intent-engine/corpus.jsonl'
write(target/'corpus-manifest.json',corpus)
for size in [32768,49152,65536]:
    path = LAB/f'candidate-{size}/trim-manifest.json'
    info = json.loads(path.read_text(encoding='utf-8'))
    info.pop('oldToNew',None)
    info['completeRemappingManifestSha256'] = sha(path)
    write(target/f'trim-{size}.json',info)
write(target/'asset-manifest.json',json.loads((ROOT/'public/models/vel-intent/manifest.json').read_text(encoding='utf-8')))
print('Small reports exported to',target)
