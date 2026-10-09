"""Reproducible vocabulary trimming. Large artifacts stay outside Git.
Run with the isolated CPU environment; see ../README.md. No fine-tuning.
"""
import argparse, collections, hashlib, json, os, shutil, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
LAB = ROOT / 'artifacts/intent-engine'
os.environ['HF_HOME'] = str(LAB/'hf-cache')
os.environ['HF_HUB_CACHE'] = str(LAB/'hf-cache/hub')
os.environ['HF_DATASETS_CACHE'] = str(LAB/'hf-cache/datasets')
os.environ['HF_HUB_DISABLE_SYMLINKS_WARNING'] = '1'
SOURCE = LAB / 'source'
REPO = 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'
REVISION = 'e8f8c211226b894fcb81acc59f3b34ba3efd5f42'
DATASET_REVISION = 'b04c8d1ceb2f5cd4588862100d08de323dccfbaa'
CATALOG = json.loads((ROOT / 'packages/intent-engine/catalog.json').read_text(encoding='utf-8'))

def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')

def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''): h.update(chunk)
    return h.hexdigest()

def model_id(path, entries):
    identity=sha(path/'onnx/model_quantized.onnx')+sha(path/'tokenizer.json')+sha(ROOT/'packages/intent-engine/catalog.json')+json.dumps(entries,sort_keys=True)
    return f'ptbr-minilm-{len(json.loads((path/"tokenizer.json").read_text(encoding="utf-8"))["model"]["vocab"])}-'+hashlib.sha256(identity.encode()).hexdigest()[:12]

def download():
    SOURCE.mkdir(parents=True, exist_ok=True)
    files = ['config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','sentence_bert_config.json','model.safetensors','1_Pooling/config.json']
    for name in files:
        target = SOURCE / name
        if target.exists(): continue
        target.parent.mkdir(parents=True, exist_ok=True)
        url = f'https://huggingface.co/{REPO}/resolve/{REVISION}/{name}'
        temp = target.with_suffix(target.suffix + '.partial')
        print('Downloading', name, flush=True)
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=90) as response, temp.open('wb') as out:
                    count = 0
                    while chunk := response.read(1024*1024):
                        out.write(chunk); count += len(chunk)
                        if count % (50*1024*1024) == 0: print(f'  {count//1048576} MiB', flush=True)
                if name == 'model.safetensors' and temp.stat().st_size != 470641600: raise ValueError('Unexpected weight size')
                temp.replace(target); break
            except Exception:
                if attempt == 2: raise
                time.sleep(2)
    write(LAB / 'source-manifest.json', {'repository':REPO,'revision':REVISION,'license':'Apache-2.0','files':{str(p.relative_to(SOURCE)):sha(p) for p in SOURCE.rglob('*') if p.is_file()}})

def corpus(documents):
    from datasets import load_dataset
    from transformers import AutoTokenizer
    tokenizer = AutoTokenizer.from_pretrained(SOURCE, local_files_only=True)
    counts = collections.Counter()
    dataset_revision = DATASET_REVISION
    data = load_dataset('wikimedia/wikipedia', '20231101.pt', split='train', streaming=True, revision=dataset_revision)
    digest = hashlib.sha256(); ids = []; start=time.time()
    path=LAB/'corpus.jsonl'
    with path.open('w',encoding='utf-8') as out:
        for document in data:
            text = document['text'][:2000]
            if not text.strip(): continue
            ids.append(document['id']); digest.update(text.encode('utf-8'))
            out.write(json.dumps({'id':document['id'],'url':document['url'],'text':text},ensure_ascii=False)+'\n')
            counts.update(tokenizer.encode(text,add_special_tokens=False,truncation=False))
            if len(ids)%5000==0: print('Corpus',len(ids),'documents',round(time.time()-start),'s',flush=True)
            if len(ids)>=documents: break
    # Repetition is intentional only for vocabulary retention, not semantic ranking.
    domain = [text for d in CATALOG['fields'] for text in d['examples']+d['negatives']+d['aliases']]
    domain += ['Ação São José João Luís Antônio CPF CNH SENAC SENAI WhatsApp LinkedIn GitHub Excel JavaScript Python São Paulo Rio de Janeiro Brasília Belo Horizonte técnico enfermagem recepcionista operador empilhadeira atendimento ao público', '14 23 32 99 2022 2026 11987654321 ana@example.com https://linkedin.com/in/ana']
    for text in domain: counts.update({k: v*1000 for k,v in collections.Counter(tokenizer.encode(text,add_special_tokens=False)).items()})
    write(LAB/'frequencies.json',{str(k):v for k,v in counts.items()})
    write(LAB/'corpus-manifest.json',{'dataset':'wikimedia/wikipedia','subset':'20231101.pt','revision':dataset_revision,'documents':len(ids),'ids':ids,'maxCharactersPerDocument':2000,'sha256':digest.hexdigest(),'licenses':['CC-BY-SA-3.0','GFDL'],'attribution':'Wikipedia contributors; article URLs retained in corpus.jsonl.','sampling':'first nonempty documents in pinned shard order','domain':'synthetic PT-BR examples; no customer data'})

def trim(size):
    import torch
    from transformers import AutoModel, AutoTokenizer
    torch.set_num_threads(4)
    original = json.loads((SOURCE/'tokenizer.json').read_text(encoding='utf-8'))
    assert original['model']['type']=='Unigram'
    vocab=original['model']['vocab']; counts={int(k):v for k,v in json.loads((LAB/'frequencies.json').read_text()).items()}
    special={token['id'] for token in original['added_tokens']}
    # Preserve all single codepoints present in upstream, including accented letters.
    mandatory=special | {i for i,(token,_) in enumerate(vocab) if len(token)==1}
    selected=mandatory | set(sorted((i for i in range(len(vocab)) if i not in mandatory),key=lambda i:(-counts.get(i,0),i))[:size-len(mandatory)])
    keep=sorted(selected); remap={old:new for new,old in enumerate(keep)}
    original['model']['vocab']=[vocab[i] for i in keep]
    original['model']['unk_id']=remap[original['model']['unk_id']]
    for token in original['added_tokens']: token['id']=remap[token['id']]
    processor=original.get('post_processor',{})
    for token in processor.get('special_tokens',{}).values(): token['ids']=[remap[i] for i in token['ids']]
    model=AutoModel.from_pretrained(SOURCE,local_files_only=True).eval()
    assert model.config.num_hidden_layers==12 and model.config.hidden_size==384
    embedding=model.get_input_embeddings()
    replacement=torch.nn.Embedding(len(keep),embedding.embedding_dim,padding_idx=remap[model.config.pad_token_id])
    replacement.weight=torch.nn.Parameter(embedding.weight.detach()[keep].clone(),requires_grad=False)
    model.set_input_embeddings(replacement); model.config.vocab_size=len(keep); model.config.pad_token_id=remap[model.config.pad_token_id]
    path=LAB/f'candidate-{size}'; path.mkdir(parents=True,exist_ok=True)
    model.save_pretrained(path,safe_serialization=True)
    tokenizer=AutoTokenizer.from_pretrained(SOURCE,local_files_only=True)
    tokenizer.save_pretrained(path)
    write(path/'tokenizer.json',original)
    # Avoid stale binary SentencePiece vocab files: JSON is the sole authoritative model.
    config=json.loads((path/'tokenizer_config.json').read_text(encoding='utf-8')); config['model_max_length']=128; config['tokenizer_class']='PreTrainedTokenizerFast'
    if 'added_tokens_decoder' in config: config['added_tokens_decoder']={str(remap[int(k)]):v for k,v in config['added_tokens_decoder'].items() if int(k) in remap}
    write(path/'tokenizer_config.json',config)
    trimmed=AutoTokenizer.from_pretrained(path,local_files_only=True)
    assert len(trimmed)==len(keep)
    assert model.get_input_embeddings().num_embeddings==len(trimmed)
    write(path/'trim-manifest.json',{'sourceRevision':REVISION,'size':len(keep),'oldToNew':remap,'specialTokens':original['added_tokens'],'normalizerPreserved':True,'layers':12,'dimensions':384,'maxSequenceLength':128})
    inputs=trimmed(['Coloque a idade como 23 anos','Meu endereço é Rua São José'],padding=True,truncation=True,max_length=128,return_tensors='pt')
    onnx_path=path/'onnx';onnx_path.mkdir(exist_ok=True)
    torch.onnx.export(model,(inputs['input_ids'],inputs['attention_mask'],inputs.get('token_type_ids',torch.zeros_like(inputs['input_ids']))),str(onnx_path/'model.onnx'),input_names=['input_ids','attention_mask','token_type_ids'],output_names=['last_hidden_state','pooler_output'],dynamic_axes={'input_ids':{0:'batch',1:'sequence'},'attention_mask':{0:'batch',1:'sequence'},'token_type_ids':{0:'batch',1:'sequence'},'last_hidden_state':{0:'batch',1:'sequence'},'pooler_output':{0:'batch'}},opset_version=17,do_constant_folding=True)
    from onnxruntime.quantization import quantize_dynamic,QuantType
    quantize_dynamic(str(onnx_path/'model.onnx'),str(onnx_path/'model_quantized.onnx'),weight_type=QuantType.QUInt8,op_types_to_quantize=['MatMul','Gather'],extra_options={'MatMulConstBOnly':True})
    import onnx
    graph=onnx.load(onnx_path/'model_quantized.onnx')
    onnx.checker.check_model(graph)
    quantized_embeddings=[v for v in graph.graph.initializer if 'word_embeddings' in v.name and v.data_type==onnx.TensorProto.UINT8]
    assert quantized_embeddings, 'Word embeddings were not quantized'
    print('Candidate',size,'exported; quantized embeddings verified',flush=True)

def embed_torch(path,texts):
    import torch,numpy as np
    from transformers import AutoModel,AutoTokenizer
    torch.set_num_threads(4)
    tokenizer=AutoTokenizer.from_pretrained(path,local_files_only=True);model=AutoModel.from_pretrained(path,local_files_only=True).eval()
    output=[]
    with torch.no_grad():
        for begin in range(0,len(texts)):
            data=tokenizer(texts[begin:begin+1],padding=True,truncation=True,max_length=128,return_tensors='pt')
            hidden=model(**data).last_hidden_state;mask=data['attention_mask'].unsqueeze(-1)
            vectors=(hidden*mask).sum(1)/mask.sum(1).clamp(min=1)
            output.extend(torch.nn.functional.normalize(vectors,p=2,dim=1).numpy())
    return np.asarray(output), tokenizer

def embed_onnx(path,texts,quantized,filename=None):
    import numpy as np,onnxruntime as ort
    from transformers import AutoTokenizer
    tokenizer=AutoTokenizer.from_pretrained(path,local_files_only=True)
    options=ort.SessionOptions();options.intra_op_num_threads=4
    session=ort.InferenceSession(str(path/'onnx'/(filename or ('model_quantized.onnx' if quantized else 'model.onnx'))),options,providers=['CPUExecutionProvider'])
    output=[]
    for begin in range(0,len(texts)):
        data=dict(tokenizer(texts[begin:begin+1],padding=True,truncation=True,max_length=128,return_tensors='np'))
        hidden=session.run(None,{i.name:data[i.name].astype(np.int64) for i in session.get_inputs()})[0]
        mask=data['attention_mask'][...,None];vectors=(hidden*mask).sum(1)/mask.sum(1).clip(min=1)
        output.extend(vectors/np.linalg.norm(vectors,axis=1,keepdims=True).clip(min=1e-9))
    return np.asarray(output)

def evaluate():
    import numpy as np
    fixture=json.loads((ROOT/'packages/intent-engine/lab/evaluation.json').read_text(encoding='utf-8'))
    examples=[(d['id'],text,negative) for d in CATALOG['fields'] for negative,key in [(False,'examples'),(True,'negatives')] for text in dict.fromkeys(d[key])]
    cases=fixture['calibration']+fixture['test'];texts=[x[1] for x in examples]+[x['text'] for x in cases]
    n=len(examples);baseline=None;reports=[];frozen=None
    for size in [None,32768,49152,65536]:
        path=SOURCE if size is None else LAB/f'candidate-{size}'
        reference,tokenizer=embed_torch(path,texts)
        stages={'python':reference} if size is None else {'python':reference,'onnx':embed_onnx(path,texts,False),'q8':embed_onnx(path,texts,True)}
        entries=[]
        for d in CATALOG['fields']:
            entries.append({'id':d['id'],'vectors':[],'negatives':[],'threshold':0.6,'margin':0.04})
        last=None
        for stage,vectors in stages.items():
            for entry in entries:
                entry['vectors']=[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==entry['id'] and not e[2]]
                entry['negatives']=[vectors[i].tolist() for i,e in enumerate(examples) if e[0]==entry['id'] and e[2]]
            def prediction(index,threshold,margin):
                v=vectors[n+index];scores=[max(np.dot(v,p) for p in e['vectors']) for e in entries];order=np.argsort(scores)[::-1];top=entries[order[0]];score=scores[order[0]]
                neg=max([np.dot(v,p) for p in top['negatives']]+[-1])
                return top['id'] if score>=threshold and score>neg and score-scores[order[1]]>=margin else None
            # Calibration only: maximize correct coverage under >=99% observed precision.
            best=(0,0.95,0.14)
            for threshold in np.arange(0.55,0.951,0.025):
                for margin in [0.02,0.04,0.06,0.08,0.10,0.14]:
                    predictions=[prediction(i,threshold,margin) for i in range(len(fixture['calibration']))]
                    accepted=sum(p is not None for p in predictions);correct=sum(p is not None and p==cases[i]['target'] for i,p in enumerate(predictions))
                    if accepted and correct/accepted>=0.99 and correct>best[0]:best=(correct,float(threshold),margin)
            if frozen is None: frozen=best[1:]
            # Freeze the original calibration operating point across all stages.
            # Recalibrating each stage would confound model loss with threshold changes.
            threshold,margin=frozen
            for e in entries:e['threshold']=threshold;e['margin']=margin
            start=len(fixture['calibration']);predictions=[prediction(i,threshold,margin) for i in range(start,len(cases))]
            test=fixture['test'];accepted=sum(p is not None for p in predictions);correct=sum(p is not None and p==c['target'] for p,c in zip(predictions,test));positive=sum(c['target'] is not None for c in test)
            per={d['id']:{'positive':sum(c['target']==d['id'] for c in test),'correct':sum(p==d['id'] and c['target']==d['id'] for p,c in zip(predictions,test))} for d in CATALOG['fields']}
            parity=float(np.max(np.abs(vectors-reference)))
            report={'size':size,'stage':stage,'testCases':len(test),'accepted':accepted,'correct':correct,'precision':correct/accepted if accepted else 0,'coverage':correct/positive if positive else 0,'criticalErrors':sum(c.get('critical',False) and p is not None and p!=c['target'] for p,c in zip(predictions,test)),'threshold':threshold,'margin':margin,'independentCalibrationOptimum':list(best[1:]),'maxVectorDifferenceFromPython':parity,'perField':per,'errors':[{'text':c['text'],'expected':c['target'],'predicted':p} for p,c in zip(predictions,test) if p is not None and p!=c['target']]}
            reports.append(report);last=report;print('Evaluation',size,stage,json.dumps({k:v for k,v in report.items() if k!='perField'}),flush=True)
            if size is not None and stage=='q8':
                model=model_id(path,entries);write(path/'bank.json',{'version':CATALOG['version'],'model':model,'dimension':384,'entries':entries})
        if size is None:baseline=last['coverage']
        else:
            asset_bytes=sum((path/p).stat().st_size for p in ['onnx/model_quantized.onnx','tokenizer.json','config.json','tokenizer_config.json','special_tokens_map.json','bank.json'])
            last['assetBytes']=asset_bytes;last['approvedOffline']=last['precision']>=0.99 and last['criticalErrors']==0 and last['coverage']>=baseline-0.02 and asset_bytes<=60000000
    write(LAB/'evaluation-report.json',{'sourceRevision':REVISION,'catalogVersion':CATALOG['version'],'fixtureSha256':sha(ROOT/'packages/intent-engine/lab/evaluation.json'),'thresholdPolicy':'original calibration operating point frozen across stages','queryBatchSize':1,'reports':reports,'mobileValidated':False,'browserValidated':False})

def publish(experimental=False):
    report=json.loads((LAB/'evaluation-report.json').read_text())
    candidates=[r for r in report['reports'] if r.get('approvedOffline')]
    if not candidates:
        if not experimental: raise ValueError('No candidate passed offline gates; rules remain available')
        candidates=[r for r in report['reports'] if r.get('stage')=='q8']
    winner=min(candidates,key=lambda r:r['assetBytes']);size=winner['size'];path=LAB/f'candidate-{size}';model=json.loads((path/'bank.json').read_text(encoding='utf-8'))['model']
    target=ROOT/'public/models/vel-intent'/model;target.mkdir(parents=True,exist_ok=True)
    for name in ['tokenizer.json','config.json','tokenizer_config.json','special_tokens_map.json','bank.json','onnx/model_quantized.onnx']:
        dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(path/name,dest)
    with urllib.request.urlopen('https://www.apache.org/licenses/LICENSE-2.0.txt',timeout=30) as response: (target/'LICENSE.txt').write_bytes(response.read())
    write(target/'NOTICE.json',{'modelRepository':REPO,'modelRevision':REVISION,'modelLicense':'Apache-2.0','corpus':{'repository':'wikimedia/wikipedia','licenses':['CC-BY-SA-3.0','GFDL'],'attribution':'Wikipedia contributors; complete article URLs in local corpus manifest'},'normalization':'Unigram scores and upstream normalizer retained; no fine-tuning','sequenceLength':128,'pooling':'attention-mask mean, L2 normalized','queryBatchSize':1})
    write(target.parent/'manifest.json',{'model':model,'catalogVersion':CATALOG['version'],'sourceRevision':REVISION,'approved':False,'approvedOffline':winner.get('approvedOffline',False),'experimental':experimental,'reason':'Offline coverage gate failed; browser numeric parity and physical Android pending' if not winner.get('approvedOffline') else 'Awaiting browser parity, latency and device validation','assetBytes':sum(p.stat().st_size for p in target.rglob('*') if p.is_file()),'files':{p.relative_to(target).as_posix():sha(p) for p in target.rglob('*') if p.is_file()}})
    print('Prepared browser assets',target,'semantic activation still gated',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--stage',choices=['download','corpus','trim','evaluate','publish','stage-experimental','all'],default='all');parser.add_argument('--documents',type=int,default=50000);args=parser.parse_args()
    if not 1 <= args.documents <= 50000: parser.error('--documents must be between 1 and 50000')
    if args.stage in ['download','all']:download()
    if args.stage in ['corpus','all']:corpus(args.documents)
    if args.stage in ['trim','all']:
        for size in [32768,49152,65536]:trim(size)
    if args.stage in ['evaluate','all']:evaluate()
    if args.stage in ['publish','all']:publish()
    if args.stage=='stage-experimental':publish(experimental=True)
