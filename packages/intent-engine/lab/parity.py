"""Browser reference: single-query Q8 vectors and token IDs, not batches of unrelated queries."""
import json
from prepare import LAB, ROOT, embed_onnx, write
from transformers import AutoTokenizer
manifest=json.loads((ROOT/'public/models/vel-intent/manifest.json').read_text(encoding='utf-8'))
path=LAB/('candidate-'+manifest['model'].split('-')[2])
texts=['Coloque a idade como 23 anos.','Tenho vinte e três anos','Meu nome é João e Maria Santos','Meu endereço é Rua São José, 25','Meu e-mail é ana@example.com','Tenho CNH categoria A e B','Não altere minha idade','Trabalhei 23 anos','Atualize minha profissão para Técnico de enfermagem','Texto\u00a0com espaço especial','João'.replace('ã','a\u0303'),'Substitua inglês por espanhol']
tokenizer=AutoTokenizer.from_pretrained(path,local_files_only=True)
filename={'portable':'model_quantized_portable.onnx','weights':'model_quantized_weights.onnx'}.get(manifest.get('quantizationVariant'))
vectors=[embed_onnx(path,[text],True,filename=filename)[0].tolist() for text in texts]
write(LAB/'parity.json',{'model':manifest['model'],'cases':[{'text':text,'ids':tokenizer.encode(text),'vector':vector} for text,vector in zip(texts,vectors)]})
print('Single-query reference prepared:',len(texts),'cases')
