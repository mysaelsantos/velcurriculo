"""Stage a local quantization experiment with truthful, separate approval metadata."""
import argparse,hashlib,json,shutil
from prepare import ROOT,LAB,write,sha

def stage(size=32768,variant='portable'):
    base=LAB/f'candidate-{size}'
    filename={'portable':'model_quantized_portable.onnx','weights':'model_quantized_weights.onnx','original':'model_quantized.onnx'}[variant]
    weight=base/'onnx'/filename
    bank=json.loads((base/'bank.json').read_text(encoding='utf-8'))
    identity=sha(weight)+sha(base/'tokenizer.json')+json.dumps(bank['entries'],sort_keys=True)
    model=f'ptbr-minilm-{size}-{variant}-'+hashlib.sha256(identity.encode()).hexdigest()[:12]
    root=ROOT/'public/models/vel-intent';previous=json.loads((root/'manifest.json').read_text(encoding='utf-8'))
    target=root/model;target.mkdir(parents=True,exist_ok=True)
    for name in ['tokenizer.json','config.json','tokenizer_config.json','special_tokens_map.json']:
        shutil.copy2(base/name,target/name)
    (target/'onnx').mkdir(exist_ok=True);shutil.copy2(weight,target/'onnx/model_quantized.onnx')
    bank['model']=model;write(target/'bank.json',bank)
    for name in ['LICENSE.txt','NOTICE.json']:
        shutil.copy2(root/previous['model']/name,target/name)
    write(root/'manifest.json',{'model':model,'catalogVersion':bank['version'],'approved':False,'approvedOffline':False,'experimental':True,'quantizationVariant':variant,'candidateSize':size,'reason':'Active local experiment; release validation tracked separately','assetBytes':sum(p.stat().st_size for p in target.rglob('*') if p.is_file()),'files':{p.relative_to(target).as_posix():sha(p) for p in target.rglob('*') if p.is_file()}})
    print('Staged active local experiment',model,flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--size',type=int,default=32768);parser.add_argument('--variant',choices=['portable','weights','original'],default='portable');args=parser.parse_args();stage(args.size,args.variant)
