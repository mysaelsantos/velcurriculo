"""Value-independent intent ranking; compare every stage at the same calibrated point."""
import hashlib,json,subprocess
import numpy as np
from prepare import ROOT,LAB,SOURCE,REVISION,CATALOG,sha,write,embed_torch,embed_onnx

fixture=json.loads((ROOT/'packages/intent-engine/lab/evaluation.json').read_text(encoding='utf-8'))
training_path=ROOT/'packages/intent-engine/lab/semantic-training.json'
training=json.loads(training_path.read_text(encoding='utf-8'))
query_version=3
examples=[]
for d in CATALOG['fields']:
    positive=d['examples']+[f'Editar {alias} do currículo' for alias in d['aliases']+training['fields'][d['id']]]
    examples.extend((d['id'],text,negative) for negative,texts in [(False,positive),(True,d['negatives'])] for text in dict.fromkeys(texts))
cases=fixture['calibration']+fixture['test']
records=[{'text':e[1]} for e in examples]+cases
prepared=json.loads(subprocess.run(['node','--import','tsx','packages/intent-engine/lab/prepare_queries.ts'],cwd=ROOT,input=json.dumps(records,ensure_ascii=False),encoding='utf-8',capture_output=True,check=True).stdout)
texts=[r['text'] for r in prepared];n=len(examples);frozen=None;baseline=None;reports=[]
write(LAB/'queries-v2.json',{'queryVersion':query_version,'trainingSha256':sha(training_path),'examples':[{'id':e[0],'text':q['text'],'negative':e[2]} for e,q in zip(examples,prepared[:n])],'cases':[{**c,'query':q['text'],'blocked':q['blocked']} for c,q in zip(cases,prepared[n:])]})
for size in [None,32768,49152,65536]:
    path=SOURCE if size is None else LAB/f'candidate-{size}'
    reference,_=embed_torch(path,texts)
    stages={'python':reference} if size is None else {'python':reference,'onnx':embed_onnx(path,texts,False),'dynamic_q8':embed_onnx(path,texts,True),'weights_q8':embed_onnx(path,texts,True,'model_quantized_weights.onnx')}
    for stage,vectors in stages.items():
        entries=[{'id':d['id'],'vectors':[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==d['id'] and not e[2]],'negatives':[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==d['id'] and e[2]],'threshold':.8,'margin':.02} for d in CATALOG['fields']]
        def predict(index,threshold,margin,guard=True):
            if guard and prepared[n+index]['blocked']:return None
            v=vectors[n+index];scores=[max(np.dot(v,p) for p in e['vectors']) for e in entries];order=np.argsort(scores)[::-1];top=entries[order[0]];score=scores[order[0]]
            negative=max([np.dot(v,p) for p in top['negatives']]+[-1])
            return top['id'] if score>=threshold and score>negative and score-scores[order[1]]>=margin else None
        if frozen is None:
            best=(0,.95,.14)
            for threshold in np.arange(.55,.951,.025):
                for margin in [.02,.04,.06,.08,.10,.14]:
                    predictions=[predict(i,threshold,margin) for i in range(len(fixture['calibration']))]
                    accepted=sum(p is not None for p in predictions);correct=sum(p is not None and p==cases[i]['target'] for i,p in enumerate(predictions))
                    if accepted and correct/accepted>=.99 and correct>best[0]:best=(correct,float(threshold),margin)
            frozen=best[1:]
        threshold,margin=frozen
        for entry in entries:entry.update(threshold=threshold,margin=margin)
        offset=len(fixture['calibration']);test=fixture['test'];predictions=[predict(offset+i,threshold,margin) for i in range(len(test))]
        accepted=sum(p is not None for p in predictions);correct=sum(p is not None and p==c['target'] for p,c in zip(predictions,test));positive=sum(c['target'] is not None for c in test)
        report={'size':size,'stage':stage,'testCases':len(test),'accepted':accepted,'correct':correct,'precision':correct/accepted if accepted else 0,'coverage':correct/positive,'criticalErrors':sum(c.get('critical',False) and p is not None and p!=c['target'] for p,c in zip(predictions,test)),'threshold':threshold,'margin':margin,'maxVectorDifferenceFromPython':float(np.max(np.abs(vectors-reference))),'perField':{d['id']:{'positive':sum(c['target']==d['id'] for c in test),'correct':sum(p==d['id'] and c['target']==d['id'] for p,c in zip(predictions,test))} for d in CATALOG['fields']},'errors':[{'text':c['text'],'expected':c['target'],'predicted':p} for p,c in zip(predictions,test) if p is not None and p!=c['target']],'rejectedPositives':[c['text'] for p,c in zip(predictions,test) if p is None and c['target'] is not None],'unguardedCriticalErrors':sum(c.get('critical',False) and predict(offset+i,threshold,margin,False) is not None for i,c in enumerate(test))}
        if size is None:baseline=report['coverage']
        if stage=='weights_q8':
            weight=path/'onnx/model_quantized_weights.onnx'
            identity=sha(weight)+sha(path/'tokenizer.json')+sha(ROOT/'packages/intent-engine/catalog.json')+sha(training_path)+sha(ROOT/'packages/intent-engine/src/semantic.ts')+json.dumps(entries,sort_keys=True)+f'query-v{query_version}'
            model=f'ptbr-minilm-{size}-weights-'+hashlib.sha256(identity.encode()).hexdigest()[:12]
            bank={'version':CATALOG['version'],'model':model,'dimension':384,'queryVersion':query_version,'entries':entries}
            write(path/'bank-v2-weights.json',bank)
            report['model']=model;report['assetBytes']=weight.stat().st_size+sum((path/p).stat().st_size for p in ['tokenizer.json','config.json','tokenizer_config.json','special_tokens_map.json','bank-v2-weights.json'])
            report['approvedOffline']=report['precision']>=.99 and report['criticalErrors']==0 and report['coverage']>=baseline-.02 and report['assetBytes']<=60000000
        reports.append(report);print('V2',size,stage,accepted,correct,'coverage',round(report['coverage']*100,2),'approved',report.get('approvedOffline'),flush=True)
    write(LAB/'evaluation-v2-report.json',{'sourceRevision':REVISION,'catalogVersion':CATALOG['version'],'queryVersion':query_version,'queryDefinitionSha256':sha(ROOT/'packages/intent-engine/src/semantic.ts'),'fixtureSha256':sha(ROOT/'packages/intent-engine/lab/evaluation.json'),'trainingSha256':sha(training_path),'queryBatchSize':1,'thresholdPolicy':'original calibration frozen; literal values excluded; explicit negation/third-party guards','reports':reports})
