"""Quantized local inference for calibration and full-resume evaluation, offline."""
import os,json,argparse
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];LAB=ROOT/'artifacts/intent-engine/extraction/v2';ASSETS=ROOT/'public/models/vel-intent'
os.environ['HF_HUB_OFFLINE']='1';os.environ['HF_HOME']=str(ROOT/'artifacts/intent-engine/hf-cache')
import numpy as np
import torch
import onnxruntime as ort
from transformers import AutoTokenizer
torch.set_num_threads(4)
parser=argparse.ArgumentParser();parser.add_argument('--split',choices=['calibration','test'],default='calibration');parser.add_argument('--grid',action='store_true');parser.add_argument('--manifest',default=str(LAB/'candidate-manifest.json'));parser.add_argument('--threshold',type=float);args=parser.parse_args()
meta=json.loads(Path(args.manifest).read_text(encoding='utf8'));model=json.loads((ASSETS/meta['path']).read_text(encoding='utf8'));weights=model['weights'];labels=model['labels']
thresholds=[.8,.9,.95,.97,.98,.99,.995,.999] if args.grid else [args.threshold or model['threshold']]
tokenizer=AutoTokenizer.from_pretrained(ASSETS/meta['encoder'],local_files_only=True)
opts=ort.SessionOptions();opts.intra_op_num_threads=4
session=ort.InferenceSession(str(ASSETS/meta['encoder']/'onnx/model_quantized.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
w1,b1,w2,b2=[torch.tensor(weights[k]) for k in ['w1','b1','w2','b2']]
outputs={t:[] for t in thresholds}
token_ids=[]
rows=json.loads((LAB/'dataset.json').read_text(encoding='utf8'))[args.split]
with torch.no_grad():
    for row in rows:
        text=row['text'];e=tokenizer(text,return_offsets_mapping=True,return_tensors='np');off=e.pop('offset_mapping')[0]
        token_ids.append(e['input_ids'][0].tolist())
        h=torch.from_numpy(session.run(None,{k:v.astype(np.int64) for k,v in e.items()})[0]);mean=h.mean(1)
        features=torch.cat([torch.nn.functional.normalize(h,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(h)],-1)
        probs=torch.nn.functional.linear(torch.tanh(torch.nn.functional.linear(features,w1,b1)),w2,b2).softmax(-1)[0].numpy()
        spans=[];active=None;invalid=False
        for p,(a,b) in zip(probs,off):
            bio=np.array([p[0],p[1::2].sum(),p[2::2].sum()]);label=int(bio.argmax());score=float(bio.max());field_scores=p[1::2]+p[2::2]
            if b<=a or label==0:
                if active:spans.append(active);active=None
                continue
            if label==1:
                if active:spans.append(active)
                active=[int(a),int(b),field_scores.copy(),score]
            elif not active:invalid=True;break
            else:active[1]=int(b);active[2]+=field_scores;active[3]=min(active[3],score)
        if active:spans.append(active)
        for threshold in thresholds:
            pred=[]
            if not invalid and not any(score<threshold for _,_,scores,score in spans):
                for a,b,scores,_ in spans:
                    while b>a and text[b-1] in '.!…, ':b-=1
                    if b<=a:pred=[];break
                    field=labels[1+2*int(scores.argmax())][2:] if float(scores.max()/scores.sum())>=.7 else None;pred.append([a,b,field])
            outputs[threshold].append({**row,'predicted':pred})
for threshold,cases in outputs.items():
    directory=LAB/(args.split+'-t'+str(threshold).replace('.','')) if args.grid else LAB
    directory.mkdir(exist_ok=True)
    path=directory/'predictions.json'
    if not args.grid:path=LAB/(args.split+'-predictions.json')
    path.write_text(json.dumps({'encoder':meta['encoder'],'decoding':'factorized-bio-v2','fieldThreshold':.7,'threshold':threshold,'split':args.split,'cases':cases},ensure_ascii=False,indent=2),encoding='utf8')
    if args.split=='test' and not args.grid:
        reference=[]
        for row,ids in zip(cases[:60],token_ids[:60]):
            spans=[[len(row['text'][:a].encode('utf-16-le'))//2,len(row['text'][:b].encode('utf-16-le'))//2,field] for a,b,field in row['predicted']]
            reference.append({'text':row['text'],'spans':[[a,b] for a,b,_ in spans],'typedSpans':spans,'ids':ids})
        (LAB/'browser-reference.json').write_text(json.dumps({'encoder':meta['encoder'],'cases':reference},ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps({'split':args.split,'threshold':threshold,'cases':len(cases),'predictions':str(path)}),flush=True)
