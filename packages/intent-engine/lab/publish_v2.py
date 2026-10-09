"""Prepare the smallest successful v2 model for active local testing."""
import json,shutil
from prepare import LAB,ROOT,write,sha,REVISION
report=json.loads((LAB/'evaluation-v2-report.json').read_text(encoding='utf-8'))
candidates=[r for r in report['reports'] if r.get('approvedOffline')]
if not candidates:candidates=[r for r in report['reports'] if r['stage']=='weights_q8']
winner=min(candidates,key=lambda r:r['assetBytes']);size=winner['size'];base=LAB/f'candidate-{size}'
bank=json.loads((base/'bank-v2-weights.json').read_text(encoding='utf-8'));model=bank['model']
root=ROOT/'public/models/vel-intent';old=json.loads((root/'manifest.json').read_text(encoding='utf-8'));target=root/model
target.mkdir(parents=True,exist_ok=True)
for name in ['tokenizer.json','config.json','tokenizer_config.json','special_tokens_map.json']:
    shutil.copy2(base/name,target/name)
(target/'onnx').mkdir(exist_ok=True);shutil.copy2(base/'onnx/model_quantized_weights.onnx',target/'onnx/model_quantized.onnx')
write(target/'bank.json',bank)
shutil.copy2(root/old['model']/'LICENSE.txt',target/'LICENSE.txt')
notice=json.loads((root/old['model']/'NOTICE.json').read_text(encoding='utf-8'))
notice.update(quantization='uint8 Gather and column-wise MatMul weights; float32 activations',queryVersion=bank['queryVersion'],sourceRevision=REVISION)
write(target/'NOTICE.json',notice)
manifest={'model':model,'catalogVersion':bank['version'],'queryVersion':bank['queryVersion'],'sourceRevision':REVISION,'approved':False,'approvedOffline':winner.get('approvedOffline',False),'experimental':True,'quantizationVariant':'weights','candidateSize':size,'reason':'Active local experiment; offline gates measured; physical-device release validation separate','assetBytes':sum(p.stat().st_size for p in target.rglob('*') if p.is_file()),'evaluationSha256':sha(LAB/'evaluation-v2-report.json'),'files':{p.relative_to(target).as_posix():sha(p) for p in target.rglob('*') if p.is_file()}}
write(root/'manifest.json',manifest)
print('Active local v2 model:',model,'bytes:',manifest['assetBytes'],'offline passed:',manifest['approvedOffline'],flush=True)
