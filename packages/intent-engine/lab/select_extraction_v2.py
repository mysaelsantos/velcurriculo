"""Select decoding policy using calibration only; does not activate the model."""
import json,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];LAB=ROOT/'artifacts/intent-engine/extraction/v2';ASSETS=ROOT/'public/models/vel-intent'
reports=[json.loads(p.read_text(encoding='utf8')) for p in LAB.glob('calibration-t*/execution-report.json')]
eligible=[r for r in reports if r['split']=='calibration' and r['counts']['incorrect_write']==0]
if not eligible:raise ValueError('No safe calibration candidate.')
selected=max(eligible,key=lambda r:r['positive']['exact'])
if selected['positive']['exact']<30:raise ValueError('Insufficient calibration coverage; do not activate a vacuous classifier.')
manifest=json.loads((LAB/'candidate-manifest.json').read_text(encoding='utf8'))
assert manifest['encoder']==selected['encoder']
model=json.loads((ASSETS/manifest['path']).read_text(encoding='utf8'))
model.update({'threshold':selected['threshold'],'decoding':'factorized-bio-v2','fieldThreshold':.7})
payload=json.dumps(model,separators=(',',':')).encode();digest=hashlib.sha256(payload).hexdigest();path='extraction/slots-'+digest[:16]+'.json';(ASSETS/path).write_bytes(payload)
manifest.update({'path':path,'sha256':digest,'decoding':'factorized-bio-v2'})
(LAB/'candidate-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
summary={'threshold':selected['threshold'],'selectedBy':'Maximal exact full-resume positives with zero incorrect writes on calibration only. Held-out test not used.','calibration':{k:v for k,v in selected.items() if k not in ['observations','errors']},'options':[{'threshold':r['threshold'],'counts':r['counts']} for r in reports]}
(LAB/'calibration-selection.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({'threshold':selected['threshold'],'encoder':manifest['encoder'],'path':path,'calibration':selected['counts']}))
