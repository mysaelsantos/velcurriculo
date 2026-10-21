"""Typed local BIO extraction, calibrated without inspecting held-out predictions.
Does not activate a model: publication follows full-resume and browser evaluation.
"""
import os,json,random,hashlib,time,shutil,math
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];LAB=ROOT/'artifacts/intent-engine/extraction/v2'
os.environ['HF_HOME']=str(ROOT/'artifacts/intent-engine/hf-cache');os.environ['HF_HUB_OFFLINE']='1'
import numpy as np
import torch
from transformers import AutoModel,AutoTokenizer
from weight_quantization import quantize_file
import onnxruntime as ort
from extraction_corpus_v2 import FIELDS

SEED=77422;EPOCHS=4
random.seed(SEED);np.random.seed(SEED);torch.manual_seed(SEED);torch.set_num_threads(4)
data=json.loads((LAB/'dataset.json').read_text(encoding='utf8'))
labels=['O']+[prefix+field for field in FIELDS for prefix in ['B-','I-']]
candidate=ROOT/'artifacts/intent-engine/candidate-32768'
tokenizer=AutoTokenizer.from_pretrained(candidate,local_files_only=True)
encoder=AutoModel.from_pretrained(candidate,local_files_only=True,attn_implementation='eager')
for p in encoder.parameters():p.requires_grad=False
for layer in encoder.encoder.layer[-4:]:
    for p in layer.parameters():p.requires_grad=True
head=torch.nn.Sequential(torch.nn.Linear(768,128),torch.nn.Tanh(),torch.nn.Dropout(.1),torch.nn.Linear(128,len(labels)))
def logits(e):
    hidden=encoder(**e).last_hidden_state;mask=e['attention_mask'].unsqueeze(-1);mean=(hidden*mask).sum(1)/mask.sum(1)
    features=torch.cat([torch.nn.functional.normalize(hidden,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(hidden)],-1)
    return head(features)
def batch(rows):
    e=tokenizer([r['text'] for r in rows],padding=True,return_offsets_mapping=True,return_tensors='pt');offsets=e.pop('offset_mapping')
    if e['input_ids'].shape[1]>128:raise ValueError('Supervision must fit the production token limit, never silently truncate.')
    y=torch.full_like(e['input_ids'],-100)
    for i,row in enumerate(rows):
        for j,(a,b) in enumerate(offsets[i].tolist()):
            if b>a:y[i,j]=0
        for a,b,field in row['spans']:
            inside=[j for j,(s,t) in enumerate(offsets[i].tolist()) if t>s and t>a and s<b]
            for k,j in enumerate(inside):y[i,j]=labels.index(('B-' if k==0 else 'I-')+field)
    return e,y,offsets
# Tokenization/alignment is frozen once; sentences and order are independent of model output.
encoded={}
for split,rows in data.items():
    encoded[split]=[]
    for row in rows:
        e,y,off=batch([row]);encoded[split].append((row,e,y,off))
def packed(items):
    length=max(i[1]['input_ids'].shape[1] for i in items)
    e={key:torch.cat([torch.nn.functional.pad(i[1][key],(0,length-i[1][key].shape[1]),value=tokenizer.pad_token_id if key=='input_ids' else 0) for i in items]) for key in ['input_ids','attention_mask','token_type_ids']}
    y=torch.cat([torch.nn.functional.pad(i[2],(0,length-i[2].shape[1]),value=-100) for i in items]);return e,y
opt=torch.optim.AdamW([{'params':[p for p in encoder.parameters() if p.requires_grad],'lr':4e-5},{'params':head.parameters(),'lr':.001}],weight_decay=.01)
steps=math.ceil(len(data['train'])/32)*EPOCHS;step=0
loss_fn=torch.nn.CrossEntropyLoss(weight=torch.tensor([.35]+[1.]*(len(labels)-1)))
start=time.time()
for epoch in range(EPOCHS):
    encoder.train();head.train();order=list(encoded['train']);random.shuffle(order);total=0
    for at in range(0,len(order),32):
        step+=1;scale=min(step/(steps*.08),max(.1,(steps-step)/(steps*.92)))
        opt.param_groups[0]['lr']=4e-5*scale;opt.param_groups[1]['lr']=.001*scale
        e,y=packed(order[at:at+32]);opt.zero_grad();loss=loss_fn(logits(e).reshape(-1,len(labels)),y.reshape(-1));loss.backward();torch.nn.utils.clip_grad_norm_([p for p in encoder.parameters() if p.requires_grad]+list(head.parameters()),1);opt.step();total+=float(loss)
        if at%960==0:print(f'v2 epoch {epoch+1}/{EPOCHS} {at}/{len(order)} loss={float(loss):.4f} elapsed={time.time()-start:.1f}s',flush=True)
    print(f'v2 epoch {epoch+1} completed loss={total:.3f}',flush=True)
encoder.eval();head.eval()
def decode(text,p,offsets,threshold):
    spans=[];active=None
    for prob,(a,b) in zip(p,offsets):
        label=int(prob.argmax());score=float(prob.max())
        if b<=a or label==0:
            if active:spans.append(active);active=None
            continue
        name=labels[label];field=name[2:]
        if name.startswith('B-'):
            if active:spans.append(active)
            active=[int(a),int(b),field,score]
        elif not active or active[2]!=field:return [] # Orphan I tokens never become new values.
        else:active[1]=int(b);active[3]=min(active[3],score)
    if active:spans.append(active)
    if any(score<threshold for _,_,_,score in spans):return []
    out=[]
    for a,b,field,_ in spans:
        while b>a and text[b-1] in '.!… ':b-=1
        if b<=a:return []
        out.append([a,b,field])
    return out
def metrics(rows,threshold):
    exact=accepted=wrong=missed=0;errors=[];predictions=[]
    for row,p,off in rows:
        pred=decode(row['text'],p,off,threshold);gold=row['spans'];same=sorted(pred)==sorted(gold)
        exact+=same;accepted+=bool(pred);wrong+=not same and bool(pred);missed+=not same and not bool(pred)
        predictions.append({**row,'predicted':pred})
        if not same and len(errors)<20:errors.append({'text':row['text'],'gold':gold,'predicted':pred})
    return {'total':len(rows),'positive':sum(bool(r['spans']) for r,_,_ in rows),'exact':exact,'accepted':accepted,'incorrectAccepted':wrong,'missed':missed,'errors':errors},predictions
def infer(split):
    result=[]
    with torch.no_grad():
        for at in range(0,len(encoded[split]),32):
            items=encoded[split][at:at+32];e,_=packed(items);p=logits(e).softmax(-1).numpy()
            for item,prob in zip(items,p):
                row,inputs,_,off=item;n=inputs['input_ids'].shape[1];result.append((row,prob[:n],off[0].tolist()))
    return result
cal=infer('calibration');choices=[{'threshold':t,**metrics(cal,t)[0]} for t in [.8,.9,.95,.97,.98,.99,.995,.999]]
eligible=[c for c in choices if c['incorrectAccepted']==0]
selected=max(eligible,key=lambda c:c['accepted']) if eligible else min(choices,key=lambda c:(c['incorrectAccepted'],-c['accepted']))
threshold=selected['threshold'];print(json.dumps({'calibration':selected}),flush=True)
stage=LAB/'fine-tuned';(stage/'onnx').mkdir(parents=True,exist_ok=True)
class ExportEncoder(torch.nn.Module):
    def __init__(self):super().__init__();self.base=encoder
    def forward(self,input_ids,attention_mask,token_type_ids):return self.base(input_ids=input_ids,attention_mask=attention_mask,token_type_ids=token_type_ids).last_hidden_state
dummy=tokenizer('Meu nome é Ana Silva',return_tensors='pt')
torch.onnx.export(ExportEncoder().eval(),(dummy['input_ids'],dummy['attention_mask'],dummy['token_type_ids']),str(stage/'onnx/model.onnx'),input_names=['input_ids','attention_mask','token_type_ids'],output_names=['last_hidden_state'],dynamic_axes={k:{0:'batch',1:'sequence'} for k in ['input_ids','attention_mask','token_type_ids','last_hidden_state']},opset_version=17)
quantize_file(stage/'onnx/model.onnx',stage/'onnx/model_quantized.onnx')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
encoder_hash=sha(stage/'onnx/model_quantized.onnx');model_id='ptbr-slots-'+encoder_hash[:16];assets=ROOT/'public/models/vel-intent';target=assets/model_id;(target/'onnx').mkdir(parents=True,exist_ok=True)
shutil.copy2(stage/'onnx/model_quantized.onnx',target/'onnx/model_quantized.onnx')
for name in ['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json']:shutil.copy2(candidate/name,target/name)
original=assets/json.loads((assets/'manifest.json').read_text(encoding='utf8'))['model'];shutil.copy2(original/'LICENSE.txt',target/'LICENSE.txt')
notice=json.loads((original/'NOTICE.json').read_text(encoding='utf8'));notice.update({'normalization':'Upstream tokenizer retained; four encoder layers fine-tuned locally.','pooling':'Unpooled tokens for typed BIO extraction','fineTuning':{'seed':SEED,'epochs':EPOCHS,'trainExamples':len(data['train']),'syntheticOnly':True,'datasetSha256':sha(LAB/'dataset.json'),'script':'packages/intent-engine/lab/finetune_extraction_v2.py'}})
(target/'NOTICE.json').write_text(json.dumps(notice,ensure_ascii=False,indent=2),encoding='utf8')
model_json={'version':2,'strategy':'typed-bio-v2','encoder':model_id,'encoderSha256':encoder_hash,'tokenizerSha256':sha(target/'tokenizer.json'),'dimension':384,'hidden':128,'labels':labels,'threshold':threshold,'weights':{'w1':head[0].weight.detach().tolist(),'b1':head[0].bias.detach().tolist(),'w2':head[3].weight.detach().tolist(),'b2':head[3].bias.detach().tolist()}}
payload=json.dumps(model_json,separators=(',',':')).encode();head_hash=hashlib.sha256(payload).hexdigest();head_path='extraction/slots-'+head_hash[:16]+'.json';(assets/head_path).write_bytes(payload)
files={p.relative_to(target).as_posix():sha(p) for p in target.rglob('*') if p.is_file()}
meta={'version':1,'path':head_path,'sha256':head_hash,'encoder':model_id,'encoderFiles':files,'experimental':True,'syntheticOnly':True,'enabled':False,'candidateVersion':2}
(LAB/'candidate-manifest.json').write_text(json.dumps(meta,indent=2),encoding='utf8')
opts=ort.SessionOptions();opts.intra_op_num_threads=4
session=ort.InferenceSession(str(target/'onnx/model_quantized.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
quant=[]
with torch.no_grad():
    for row,e,_,off in encoded['test']:
        h=torch.from_numpy(session.run(None,{k:v.numpy().astype(np.int64) for k,v in e.items()})[0]);mean=h.mean(1)
        features=torch.cat([torch.nn.functional.normalize(h,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(h)],-1)
        quant.append((row,head(features).softmax(-1).numpy()[0],off[0].tolist()))
test,predictions=metrics(quant,threshold)
(LAB/'predictions.json').write_text(json.dumps({'encoder':model_id,'threshold':threshold,'cases':predictions},ensure_ascii=False,indent=2),encoding='utf8')
reference=[]
for row,p,off in quant[:60]:
    spans=decode(row['text'],p,off,threshold)
    reference.append({'text':row['text'],'spans':[[a,b] for a,b,_ in spans],'typedSpans':spans,'ids':tokenizer(row['text'])['input_ids']})
(LAB/'browser-reference.json').write_text(json.dumps({'encoder':model_id,'cases':reference},ensure_ascii=False,indent=2),encoding='utf8')
report={'version':2,'seed':SEED,'epochs':EPOCHS,'train':len(data['train']),'calibration':selected,'calibrationOptions':[{k:v for k,v in c.items() if k!='errors'} for c in choices],'quantizedTest':test,'threshold':threshold,'encoder':model_id,'encoderBytes':(target/'onnx/model_quantized.onnx').stat().st_size,'headBytes':len(payload),'elapsedSeconds':round(time.time()-start,1),'datasetSha256':sha(LAB/'dataset.json'),'syntheticOnly':True,'heldoutFamiliesFrozenBeforeTraining':True}
(LAB/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps(report,ensure_ascii=True),flush=True)
