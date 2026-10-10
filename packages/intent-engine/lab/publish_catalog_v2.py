"""Build a query-v4 bank without touching any weight/tokenizer URL or legacy bank.
Run in the pinned lab CPU environment. Original and trimmed models share one policy.
"""
import json, hashlib, subprocess
import numpy as np
from prepare import ROOT, LAB, SOURCE, CATALOG, sha, write, embed_torch, embed_onnx

public=ROOT/'public/models/vel-intent'
manifest=json.loads((public/'manifest.json').read_text(encoding='utf-8'))
legacy_raw=(public/manifest['model']/'bank.json').read_bytes()
legacy=json.loads(legacy_raw)
training_path=ROOT/'packages/intent-engine/lab/semantic-training.json'
training=json.loads(training_path.read_text(encoding='utf-8'))
fixture=json.loads((ROOT/'packages/intent-engine/lab/evaluation.json').read_text(encoding='utf-8'))
examples=[]
for d in CATALOG['fields']:
    positives=d['examples']+[f'Editar {alias} do currículo' for alias in d['aliases']+training['fields'][d['id']]]
    examples.extend((d['id'],text,negative) for negative,texts in [(False,positives),(True,d['negatives'])] for text in dict.fromkeys(texts))
records=[{'text':e[1]} for e in examples]+fixture['calibration']+fixture['test']
prepared=json.loads(subprocess.run(['node','--import','tsx','packages/intent-engine/lab/prepare_queries.ts'],cwd=ROOT,input=json.dumps(records,ensure_ascii=False),encoding='utf-8',capture_output=True,check=True).stdout)
texts=[p['text'] for p in prepared]; n=len(examples)
reports=[]; selected=None
for stage in ['original','weights_q8']:
    print('Embedding',stage,len(texts),'queries',flush=True)
    vectors=embed_torch(SOURCE,texts)[0] if stage=='original' else embed_onnx(LAB/'candidate-32768',texts,True,'model_quantized_weights.onnx')
    entries=[{'id':d['id'],'vectors':[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==d['id'] and not e[2]],'negatives':[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==d['id'] and e[2]],'threshold':.55,'margin':.06} for d in CATALOG['fields']]
    def predict(i):
        if prepared[n+i]['blocked']: return None
        scores=[max(np.dot(vectors[n+i],v) for v in e['vectors']) for e in entries]; order=np.argsort(scores)[::-1]; top=entries[order[0]]
        negative=max([np.dot(vectors[n+i],v) for v in top['negatives']]+[-1])
        return top['id'] if scores[order[0]]>=top['threshold'] and scores[order[0]]>negative and scores[order[0]]-scores[order[1]]>=top['margin'] else None
    offset=len(fixture['calibration']); cases=fixture['test']; predicted=[predict(offset+i) for i in range(len(cases))]
    accepted=sum(p is not None for p in predicted);correct=sum(p is not None and p==c['target'] for p,c in zip(predicted,cases));positive=sum(c['target'] is not None for c in cases)
    report={'stage':stage,'cases':len(cases),'accepted':accepted,'correct':correct,'precision':correct/accepted if accepted else 0,'coverage':correct/positive,'criticalErrors':sum(bool(c.get('critical')) and p is not None and p!=c['target'] for p,c in zip(predicted,cases)),'errors':[{'text':c['text'],'expected':c['target'],'predicted':p} for p,c in zip(predicted,cases) if p is not None and p!=c['target']]}
    reports.append(report);print(json.dumps(report,ensure_ascii=False),flush=True)
    if stage=='weights_q8':selected={'version':CATALOG['version'],'model':manifest['model'],'dimension':384,'queryVersion':4,'entries':entries}
write(LAB/'catalog-v2-classification-report.json',{'queryVersion':4,'reports':reports,'fixtureSha256':sha(ROOT/'packages/intent-engine/lab/evaluation.json'),'trainingSha256':sha(training_path),'querySha256':sha(ROOT/'packages/intent-engine/src/semantic.ts'),'analysisSha256':sha(ROOT/'packages/intent-engine/src/analysis.ts'),'note':'Classification only; editing is evaluated separately against complete expected resumes.'})
if reports[-1]['precision']<.99 or reports[-1]['criticalErrors'] or reports[-1]['coverage']<reports[0]['coverage']-.02:raise RuntimeError('Classification gate failed; manifest unchanged')
raw=json.dumps(selected,ensure_ascii=False,indent=2).encode('utf-8');digest=hashlib.sha256(raw).hexdigest();path=f'banks/vel-resume-2-q4-{digest[:16]}.json'
target=public/path;target.parent.mkdir(parents=True,exist_ok=True)
if target.exists() and target.read_bytes()!=raw:raise RuntimeError('Immutable path collision')
target.write_bytes(raw)
manifest['catalogs']={**manifest.get('catalogs',{}),'vel-resume-1':{'path':f"{manifest['model']}/bank.json",'sha256':hashlib.sha256(legacy_raw).hexdigest(),'queryVersion':legacy.get('queryVersion',1)},'vel-resume-2':{'path':path,'sha256':digest,'queryVersion':4}}
write(public/'manifest.json',manifest)
write(ROOT/'packages/intent-engine/lab/catalog-v2-manifest.json',{'model':manifest['model'],'queryVersion':4,'catalogVersion':CATALOG['version'],'bank':manifest['catalogs']['vel-resume-2'],'weightsSha256':manifest['files']['onnx/model_quantized.onnx'],'legacyBankSha256':hashlib.sha256(legacy_raw).hexdigest(),'reports':reports,'trainingSha256':sha(training_path),'querySha256':sha(ROOT/'packages/intent-engine/src/semantic.ts'),'analysisSha256':sha(ROOT/'packages/intent-engine/src/analysis.ts')})
print('Published bank',path,'with unchanged weights',manifest['model'],flush=True)
