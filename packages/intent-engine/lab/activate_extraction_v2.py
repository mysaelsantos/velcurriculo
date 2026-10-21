"""Activate the experimentally validated local model; never deploys the site."""
import json,hashlib,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];LAB=ROOT/'artifacts/intent-engine/extraction/v2';ASSETS=ROOT/'public/models/vel-intent'
read=lambda p:json.loads(p.read_text(encoding='utf8'))
meta=read(LAB/'candidate-manifest.json');cal=read(LAB/'calibration-selection.json');execution=read(LAB/'execution-report.json');hybrid=read(LAB/'hybrid-report.json');browser=read(LAB/'browser-report.json')
calibration=read(LAB/('calibration-t'+str(cal['threshold']).replace('.',''))/'execution-report.json')
assert execution['split']=='test' and execution['cases']>=700 and execution['invalidFixtures']==0
assert cal['calibration']['counts']['incorrect_write']==execution['counts']['incorrect_write']==hybrid['counts']['incorrect_write']==0
assert execution['counts']['exactChanges']>=150,'Do not approve a model that merely refuses every input.'
assert meta['encoder']==execution['encoder']==browser['encoder'] and browser['spanParity'] and browser['providerCalls']==0 and browser['cases']>=60
# Never stamp today's source hashes onto yesterday's successful reports.
# Each runner records the exact implementation it exercised and verifies it did
# not change during the run. Activation rejects missing or stale evidence.
evidence=execution['evidence']
assert evidence['encoder']==meta['encoder'] and evidence['headSha256']==meta['sha256']
for source,digest in evidence['implementationSha256'].items():
    assert hashlib.sha256((ROOT/source).read_bytes()).hexdigest()==digest,'Stale validation: '+source
required=['packages/intent-engine/src/'+name+'.ts' for name in ['slotModel','extraction','vel','execution','index']]+['services/velIntentEngine.ts','services/velLocalExtraction.ts','workers/velExtraction.worker.ts']
assert all(source in evidence['implementationSha256'] for source in required),'Incomplete implementation evidence'
assert calibration['split']=='calibration' and calibration['counts']['incorrect_write']==0
for report in [hybrid,browser,calibration]:
    for key in ['implementationSha256','encoder','headSha256','threshold']:assert report['evidence'][key]==evidence[key],'Mismatched validation evidence: '+key
assert hashlib.sha256((LAB/'test-predictions.json').read_bytes()).hexdigest()==evidence['predictionsSha256'],'Predictions changed after evaluation'
for relative,digest in meta['encoderFiles'].items():assert hashlib.sha256((ASSETS/meta['encoder']/relative).read_bytes()).hexdigest()==digest
assert hashlib.sha256((ASSETS/meta['path']).read_bytes()).hexdigest()==meta['sha256']
model=read(ASSETS/meta['path']);assert model['threshold']==cal['threshold']==execution['threshold'] and model['decoding']=='factorized-bio-v2'
assert evidence['threshold']==model['threshold']
flow=read(LAB/'flow-browser-report.json')
assert len(flow)>=2 and all(r['encoder']==meta['encoder'] and r['enabled'] and r['providerCalls']==0 and r['neuralEdit'] and r['undo'] and not r['errors'] for r in flow)
assert all(all(r['evidence'][key]==evidence[key] for key in ['implementationSha256','encoder','headSha256','threshold']) for r in flow),'Stale chat validation'
if '--check' in sys.argv:
    print(json.dumps({'valid':True,'encoder':meta['encoder'],'reportsMatchCurrentImplementation':True}))
    raise SystemExit(0)
previous=ASSETS/'extraction/manifest.json'
if not (LAB/'previous-manifest.json').exists():(LAB/'previous-manifest.json').write_bytes(previous.read_bytes())
meta.update({'enabled':True,'activation':'local-experimental','physicalAndroidValidated':False})
previous.write_text(json.dumps(meta,indent=2),encoding='utf8')
summary={'version':2,'date':'2026-10-19','modelEnabled':True,'experimental':True,'syntheticOnly':True,'manifest':meta,'dataset':read(LAB/'dataset-manifest.json'),'training':{k:v for k,v in read(LAB/'report.json').items() if k not in ['calibration','calibrationOptions','quantizedTest']},'calibration':cal,'modelExecution':{k:v for k,v in execution.items() if k not in ['observations','errors']},'combinedExecution':hybrid['counts'],'browser':browser,'limits':'Synthetic development evaluation. Test families were frozen before training; runtime guards were refined during evaluation. Not real-user accuracy, universal comprehension, or physical Android approval.'}
summary['activeArtifacts']={'headBytes':(ASSETS/meta['path']).stat().st_size,'encoderBytes':(ASSETS/meta['encoder']/'onnx/model_quantized.onnx').stat().st_size}
summary['implementationSha256']=evidence['implementationSha256']
summary['flowBrowser']=flow
summary['currentCalibration']={k:v for k,v in calibration.items() if k not in ['observations','errors']}
(ROOT/'packages/intent-engine/validation/local-extraction-v2-2026-10-19.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({'enabled':True,'encoder':meta['encoder'],'experimental':True,'combined':hybrid['counts']}))
