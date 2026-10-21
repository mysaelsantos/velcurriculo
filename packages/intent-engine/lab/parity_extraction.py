"""Generate CPU references for browser parity, without training or network access."""
import os,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
os.environ['HF_HUB_OFFLINE']='1'
os.environ['HF_HOME']=str(ROOT/'artifacts/intent-engine/hf-cache')
import numpy as np
import torch
import onnxruntime as ort
from transformers import AutoTokenizer
torch.set_num_threads(4)
assets=ROOT/'public/models/vel-intent';lab=ROOT/'artifacts/intent-engine/extraction'
manifest=json.loads((assets/'extraction/manifest.json').read_text(encoding='utf8'))
model=json.loads((assets/manifest['path']).read_text(encoding='utf8'));weights=model['weights']
tokenizer=AutoTokenizer.from_pretrained(assets/manifest['encoder'],local_files_only=True)
opts=ort.SessionOptions();opts.intra_op_num_threads=4
session=ort.InferenceSession(str(assets/manifest['encoder']/'onnx/model_quantized.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
cases=[]
rows=json.loads((lab/'dataset.json').read_text(encoding='utf8'))['test'][:40]
for row in rows:
    text=row['text'];inputs=tokenizer(text,return_offsets_mapping=True,return_tensors='np');offsets=inputs.pop('offset_mapping')[0]
    h=torch.from_numpy(session.run(None,{k:v.astype(np.int64) for k,v in inputs.items()})[0]);mean=h.mean(1)
    features=torch.cat([torch.nn.functional.normalize(h,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(h)],-1)
    z=torch.tanh(torch.nn.functional.linear(features,torch.tensor(weights['w1']),torch.tensor(weights['b1'])))
    probs=torch.nn.functional.linear(z,torch.tensor(weights['w2']),torch.tensor(weights['b2'])).softmax(-1)[0].numpy()
    spans=[];active=None
    for p,(a,b) in zip(probs,offsets):
        label=int(p.argmax());score=float(p.max())
        if b<=a or label==0:
            if active:spans.append(active);active=None
        elif label==1 or not active:
            if active:spans.append(active)
            active=[int(a),int(b),score]
        else:active[1]=int(b);active[2]=min(active[2],score)
    if active:spans.append(active)
    decoded=[]
    if not any(c<model['threshold'] for _,_,c in spans):
        for a,b,_ in spans:
            while b>a and text[b-1] in '.!… ':b-=1
            # Python code points -> original JavaScript UTF-16 offsets.
            decoded.append([len(text[:a].encode('utf-16-le'))//2,len(text[:b].encode('utf-16-le'))//2])
    cases.append({'text':text,'spans':decoded,'ids':inputs['input_ids'][0].tolist()})
(lab/'browser-reference.json').write_text(json.dumps({'encoder':manifest['encoder'],'cases':cases},ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({'cases':len(cases),'nonempty':sum(bool(c['spans']) for c in cases),'encoder':manifest['encoder']}))
