"""Local span extraction: fine-tune last encoder layers plus a span head.
Reuses the synthetic corpus from train_extraction.py. No external inference or downloads.
"""
import os,json,random,hashlib,time,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];LAB=ROOT/'artifacts/intent-engine/extraction'
os.environ['HF_HOME']=str(ROOT/'artifacts/intent-engine/hf-cache');os.environ['HF_HUB_OFFLINE']='1'
import numpy as np
import torch
from transformers import AutoModel,AutoTokenizer
from weight_quantization import quantize_file
import onnxruntime as ort

random.seed(771);np.random.seed(771);torch.manual_seed(771);torch.set_num_threads(4)
data=json.loads((LAB/'dataset.json').read_text(encoding='utf8'))
candidate=ROOT/'artifacts/intent-engine/candidate-32768'
tokenizer=AutoTokenizer.from_pretrained(candidate,local_files_only=True)
encoder=AutoModel.from_pretrained(candidate,local_files_only=True,attn_implementation='eager')
for p in encoder.parameters():p.requires_grad=False
for layer in encoder.encoder.layer[-4:]:
    for p in layer.parameters():p.requires_grad=True
head=torch.nn.Sequential(torch.nn.Linear(768,128),torch.nn.Tanh(),torch.nn.Linear(128,3))
class SlotEncoder(torch.nn.Module):
    def forward(self,input_ids,attention_mask,token_type_ids):
        hidden=encoder(input_ids=input_ids,attention_mask=attention_mask,token_type_ids=token_type_ids).last_hidden_state
        mask=attention_mask.unsqueeze(-1)
        mean=(hidden*mask).sum(1)/mask.sum(1)
        features=torch.cat([torch.nn.functional.normalize(hidden,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(hidden)],-1)
        return head(features)
model=SlotEncoder()
def batch(rows):
    e=tokenizer([r['text'] for r in rows],padding=True,return_offsets_mapping=True,return_tensors='pt');offsets=e.pop('offset_mapping')
    labels=torch.full_like(e['input_ids'],-100)
    for i,r in enumerate(rows):
        labels[i][e['attention_mask'][i].bool()]=0
        for a,b,_ in r['spans']:
            inside=[j for j,(s,t) in enumerate(offsets[i].tolist()) if t>s and t>a and s<b]
            for k,j in enumerate(inside):labels[i,j]=1 if k==0 else 2
    return e,labels,offsets
opt=torch.optim.AdamW([{'params':[p for p in encoder.parameters() if p.requires_grad],'lr':3e-5},{'params':head.parameters(),'lr':.001}],weight_decay=.01)
loss_fn=torch.nn.CrossEntropyLoss(weight=torch.tensor([.3,1.,1.]))
start=time.time()
for epoch in range(6):
    encoder.train();head.train();random.shuffle(data['train']);total=0
    for at in range(0,len(data['train']),32):
        e,y,_=batch(data['train'][at:at+32]);opt.zero_grad();loss=loss_fn(model(**e).reshape(-1,3),y.reshape(-1));loss.backward();torch.nn.utils.clip_grad_norm_([p for p in encoder.parameters() if p.requires_grad]+list(head.parameters()),1);opt.step();total+=float(loss)
        if at%960==0:print(f'Fine-tuning epoch {epoch+1}/6: {at}/{len(data["train"])} loss={float(loss):.4f}',flush=True)
    print(f'Epoch {epoch+1}: loss={total:.3f}, elapsed={time.time()-start:.1f}s',flush=True)
encoder.eval();head.eval()
def infer(rows):
    result=[]
    with torch.no_grad():
        for at in range(0,len(rows),32):
            items=rows[at:at+32];e,_,offsets=batch(items);probs=model(**e).softmax(-1).numpy()
            for r,p,off,mask in zip(items,probs,offsets,e['attention_mask']):
                n=int(mask.sum());result.append((r,p[:n],off[:n].tolist()))
    return result
def decode(text,p,offsets,threshold):
    spans=[];active=None
    for prob,(a,b) in zip(p,offsets):
        label=int(prob.argmax());score=float(prob.max())
        if b<=a or label==0:
            if active:spans.append(active);active=None
        elif label==1 or not active:
            if active:spans.append(active)
            active=[a,b,score]
        else:active[1]=b;active[2]=min(active[2],score)
    if active:spans.append(active)
    if any(c<threshold for _,_,c in spans):return []
    result=[]
    for a,b,_ in spans:
        while b>a and text[b-1] in '.!… ':b-=1
        result.append([a,b])
    return result
def metrics(rows,threshold):
    exact=accepted=wrong=missed=0;errors=[]
    for r,p,off in rows:
        pred=decode(r['text'],p,off,threshold);gold=[[a,b] for a,b,_ in r['spans']]
        same=sorted(pred)==sorted(gold);exact+=same;accepted+=bool(pred)
        if not same:
            wrong+=bool(pred);missed+=not bool(pred)
            if len(errors)<12:errors.append({'text':r['text'],'expected':gold,'predicted':pred})
    return {'total':len(rows),'exact':exact,'accepted':accepted,'incorrectAccepted':wrong,'missed':missed,'errors':errors}
cal=infer(data['calibration']);choices=[{'threshold':t,**metrics(cal,t)} for t in [.8,.9,.95,.97,.98,.99,.995,.999]]
eligible=[c for c in choices if c['incorrectAccepted']==0];selected=max(eligible,key=lambda c:c['accepted']) if eligible else min(choices,key=lambda c:(c['incorrectAccepted'],-c['accepted']))
threshold=selected['threshold'];test=metrics(infer(data['test']),threshold)
print(json.dumps({'threshold':threshold,'calibration':selected,'test':test},ensure_ascii=True),flush=True)

# Export the trained encoder as a separate immutable asset; keep the old ranking encoder intact.
stage=LAB/'fine-tuned';(stage/'onnx').mkdir(parents=True,exist_ok=True)
class ExportEncoder(torch.nn.Module):
    def __init__(self):super().__init__();self.base=encoder
    def forward(self,input_ids,attention_mask,token_type_ids):return self.base(input_ids=input_ids,attention_mask=attention_mask,token_type_ids=token_type_ids).last_hidden_state
dummy=tokenizer('Meu nome é Ana Silva',return_tensors='pt')
torch.onnx.export(ExportEncoder().eval(),(dummy['input_ids'],dummy['attention_mask'],dummy['token_type_ids']),str(stage/'onnx/model.onnx'),input_names=['input_ids','attention_mask','token_type_ids'],output_names=['last_hidden_state'],dynamic_axes={k:{0:'batch',1:'sequence'} for k in ['input_ids','attention_mask','token_type_ids','last_hidden_state']},opset_version=17)
quantize_file(stage/'onnx/model.onnx',stage/'onnx/model_quantized.onnx')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
encoder_hash=sha(stage/'onnx/model_quantized.onnx');model_id='ptbr-slots-'+encoder_hash[:16]
assets=ROOT/'public/models/vel-intent';target=assets/model_id;(target/'onnx').mkdir(parents=True,exist_ok=True)
shutil.copy2(stage/'onnx/model_quantized.onnx',target/'onnx/model_quantized.onnx')
for name in ['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json']:shutil.copy2(candidate/name,target/name)
original=assets/json.loads((assets/'manifest.json').read_text(encoding='utf8'))['model']
shutil.copy2(original/'LICENSE.txt',target/'LICENSE.txt')
notice=json.loads((original/'NOTICE.json').read_text(encoding='utf8'))
notice.update({'normalization':'Upstream Unigram scores and normalizer retained; last four encoder layers fine-tuned locally.', 'pooling':'Unpooled token embeddings for BIO span extraction', 'fineTuning':{'seed':771,'epochs':6,'trainExamples':len(data['train']),'syntheticOnly':True,'script':'packages/intent-engine/lab/finetune_extraction.py'}})
(target/'NOTICE.json').write_text(json.dumps(notice,ensure_ascii=False,indent=2),encoding='utf8')
model_json={'version':1,'strategy':'span-head-schema-target-v1','encoder':model_id,'encoderSha256':encoder_hash,'tokenizerSha256':sha(target/'tokenizer.json'),'dimension':384,'hidden':128,'labels':['O','B-value','I-value'],'threshold':threshold,'weights':{'w1':head[0].weight.detach().tolist(),'b1':head[0].bias.detach().tolist(),'w2':head[2].weight.detach().tolist(),'b2':head[2].bias.detach().tolist()}}
encoded=json.dumps(model_json,separators=(',',':')).encode();head_hash=hashlib.sha256(encoded).hexdigest();head_path='extraction/slots-'+head_hash[:16]+'.json';(assets/head_path).write_bytes(encoded)
files={p.relative_to(target).as_posix():sha(p) for p in target.rglob('*') if p.is_file()}
# Quantized CPU span evaluation includes conversion loss, separate from PyTorch.
opts=ort.SessionOptions();opts.intra_op_num_threads=4
session=ort.InferenceSession(str(target/'onnx/model_quantized.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
quant_rows=[]
with torch.no_grad():
    for r in data['test']:
        e,_,off=batch([r]);h=torch.from_numpy(session.run(None,{k:v.numpy().astype(np.int64) for k,v in e.items()})[0]);mean=h.mean(1)
        f=torch.cat([torch.nn.functional.normalize(h,dim=-1),torch.nn.functional.normalize(mean,dim=-1).unsqueeze(1).expand_as(h)],-1);p=head(f).softmax(-1).numpy()[0];quant_rows.append((r,p,off[0].tolist()))
quant_test=metrics(quant_rows,threshold)
(LAB/'browser-reference.json').write_text(json.dumps({'threshold':threshold,'cases':[{'text':r['text'],'spans':decode(r['text'],p,off,threshold),'ids':tokenizer(r['text'])['input_ids']} for r,p,off in quant_rows[:40]]},ensure_ascii=False,indent=2),encoding='utf8')
report={'task':'Value span extraction; destination resolved by catalog, not by neural labels','syntheticOnly':True,'seed':771,'train':len(data['train']),'calibration':len(cal),'test':test,'quantizedTest':quant_test,'threshold':threshold,'calibrationOptions':[{k:v for k,v in c.items() if k!='errors'} for c in choices],'encoder':model_id,'encoderBytes':(target/'onnx/model_quantized.onnx').stat().st_size,'headBytes':len(encoded),'trainedLayers':4,'epochs':6,'elapsedSeconds':round(time.time()-start,1),'limitations':'Synthetic templates and literal values split; development families already inspected in earlier failed experiments. Not real-user accuracy or physical Android validation.'}
(LAB/'fine-tuned-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
meta={'version':1,'path':head_path,'sha256':head_hash,'encoder':model_id,'encoderFiles':files,'experimental':True,'syntheticOnly':True,'enabled':quant_test['incorrectAccepted']==0 and quant_test['accepted']>=50}
(assets/'extraction/manifest.json').write_text(json.dumps(meta,indent=2),encoding='utf8')
print(json.dumps({'enabled':meta['enabled'],'quantizedTest':quant_test,'encoder':model_id,'elapsedSeconds':report['elapsedSeconds']},ensure_ascii=True,indent=2),flush=True)
