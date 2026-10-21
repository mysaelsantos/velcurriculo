"""Train a local BIO slot head on the existing frozen, quantized MiniLM encoder.
Synthetic PT-BR only. Train/calibration/test use different sentence families and values.
No network, provider, user data or encoder fine-tuning. Reuses the deployed encoder bytes.
"""
import os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]
os.environ['HF_HOME'] = str(ROOT / 'artifacts/intent-engine/hf-cache')
os.environ['TRANSFORMERS_CACHE'] = str(ROOT / 'artifacts/intent-engine/hf-cache/transformers')
os.environ['HF_HUB_OFFLINE'] = '1'
import json, hashlib, random, time, sys
import numpy as np
import torch
import onnxruntime as ort
from transformers import AutoTokenizer

SEED=1942
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED); torch.set_num_threads(4)
LAB=ROOT/'artifacts/intent-engine/extraction'; LAB.mkdir(parents=True,exist_ok=True)
ASSETS=ROOT/'public/models/vel-intent'
manifest=json.loads((ASSETS/'manifest.json').read_text(encoding='utf8'))
encoder=ASSETS/manifest['model']
tokenizer=AutoTokenizer.from_pretrained(encoder,local_files_only=True)
options=ort.SessionOptions(); options.intra_op_num_threads=4; options.inter_op_num_threads=1
session=ort.InferenceSession(str(encoder/'onnx/model_quantized.onnx'),sess_options=options,providers=['CPUExecutionProvider'])

# Field descriptions are separate from linguistic templates and literal values.
schema=[
 ('name','nome','', ['Ana Silva','João Costa','Lara Diniz','Marcos Souza','Paula Lima','Caio Rocha','Davi Santos','Bia Almeida']),
 ('jobTitle','cargo desejado','', ['Analista de Dados','Técnico em Eletrônica','Auxiliar de Estoque','Assistente de Vendas','Motorista','Operador de Caixa','Recepcionista','Analista Financeiro']),
 ('address','endereço','', ['Rua das Flores, 25','Avenida Brasil, 800','Rua João e Maria, 12','Rua São José, 44','Avenida Central, 91','Rua das Palmeiras, 20','Rua Primavera, 400','Rua Nova, 65']),
 ('email','e-mail','', ['ana@example.com','joao@example.org','contato@example.net','paula@example.com','caio@example.org','lara@example.net','davi@example.com','bia@example.net']),
 ('phone','telefone','', ['11987654321','31912345678','21987654321','41998765432','85987654321','61976543210','51987654321','71999887766']),
 ('whatsappPhone','WhatsApp','', ['11988776655','21999887766','31987654321','41912345678','51988776655','61998765432','71987654321','85999887766']),
 ('age','idade','', ['23 anos','trinta anos','vinte e seis anos','42 anos','vinte e quatro anos','35 anos','quarenta anos','29 anos']),
 ('maritalStatus','estado civil','', ['solteira','casado','divorciada','viúvo','solteiro','casada','divorciado','viúva']),
 ('cnh','CNH','', ['A','B','A e B','C','D','E','A+B','Não possuo']),
 ('linkedin','LinkedIn','', ['https://linkedin.com/in/ana','https://linkedin.com/in/joao','https://linkedin.com/in/paula','https://linkedin.com/in/lara','https://linkedin.com/in/caio','https://linkedin.com/in/davi','https://linkedin.com/in/bia','https://linkedin.com/in/renata']),
 ('summary','resumo','', ['Atendimento e vendas','Organização do estoque','Experiência com logística','Trabalho com planilhas','Gestão de equipes','Experiência em produção','Controle de documentos','Serviços administrativos']),
 ('experiences.company','empresa','da primeira experiência',['Mercado Sol','Loja Estrela','Clínica Central','Empresa Alfa','Comércio Lua','Hospital São José','Fábrica Beta','Mercado Primavera']),
 ('experiences.jobTitle','cargo','da segunda experiência',['Vendedor','Caixa','Analista','Recepcionista','Auxiliar Administrativo','Técnico em Enfermagem','Operador de Estoque','Motorista']),
 ('experiences.location','cidade','da primeira experiência',['São Paulo','Belo Horizonte','Porto Alegre','Campinas','Osasco','Salvador','Curitiba','Recife']),
 ('experiences.description','atividades','da segunda experiência',['Atendimento ao cliente','Conferência de mercadorias','Organização do estoque','Controle de planilhas','Separação de pedidos','Vendas de produtos','Atendimento telefônico','Controle de documentos']),
 ('experiences.startDate','início','da primeira experiência',['Jan 2020','Fev 2021','Mar 2019','Abr 2022','Mai 2018','Jun 2017','Jul 2023','Ago 2024']),
 ('experiences.endDate','fim','da primeira experiência',['Dez 2022','Nov 2023','Out 2021','Set 2024','Ago 2020','Jul 2019','Jun 2025','Atual']),
 ('education.degree','formação','da segunda formação',['Técnico em Administração','Ensino médio','Engenharia de Produção','Administração','Ciências Contábeis','Enfermagem','Tecnologia da Informação','Técnico em Logística']),
 ('education.institution','instituição','da primeira formação',['Escola Central','Instituto Alfa','Faculdade Exemplo','Universidade Sul','Escola São José','Faculdade Nova','Instituto Federal','Universidade Oeste']),
 ('education.startDate','início','da segunda formação',['2010','2011','2012','2013','2014','2015','2016','2017']),
 ('education.endDate','conclusão','da primeira formação',['2014','2015','2016','2017','2018','2019','2020','2021']),
 ('courses.name','nome','do primeiro curso',['Excel Avançado','Word Básico','Informática','Power BI','Atendimento ao Cliente','Logística','Gestão de Pessoas','Comunicação']),
 ('courses.institution','instituição','do segundo curso',['Escola Alfa','Instituto Exemplo','Escola Nova','Faculdade Central','Instituto Beta','Escola Primavera','Centro de Ensino','Escola São Paulo']),
 ('courses.completionDate','conclusão','do primeiro curso',['2018','2019','2020','2021','2022','2023','2024','2025']),
 ('languages','nível de inglês','',['básico','intermediário','avançado','fluente','Básico','Intermediário','Avançado','Fluente']),
 ('skills','habilidade','',['Excel','Comunicação','Organização','Atendimento ao Cliente','Trabalho em Equipe','Power BI','Logística','Vendas']),
 ('style.color','cor','',['azul','verde','roxo','cinza','vermelho','laranja','preto','rosa']),
 ('style.template','modelo','',['clássico','moderno','minimalista','clássica','moderna','Clássico','Moderno','Minimalista']),
]
fields=[s[0] for s in schema]; labels=['O','B-value','I-value']
label_ids={name:i for i,name in enumerate(labels)}
families={
 'train':['Meu campo {h} é {v}.','Pode colocar {v} no campo {h}.','O valor do {h} é {v}.','Preencha {h} com {v}.','Para {h}, registre {v}.','O {h} que informo é {v}.','No campo {h}, quero {v}.','O meu {h} passou a ser {v}.','A informação de {h} é {v}.','Agora meu {h} é {v}.'],
 'calibration':['O {h} que utilizo atualmente é {v}.','Quero que {h} apareça como {v}.','Pode usar {v} como {h}.'],
 'test':['Em relação ao {h}, o dado correto seria {v}.','O que deve ficar registrado para {h} é {v}.','Prefiro informar {v} para {h}.']}

def rows_for(split):
    rows=[]
    for field,name,ref,values in schema:
        choices=values[:5] if split=='train' else values[5:6] if split=='calibration' else values[6:]
        for template in families[split]:
            for v in choices:
                heads=[f'{name} {ref}'.strip()]
                if split=='train' and ref: heads.append(f'{name} {ref.replace("primeira","segunda").replace("primeiro","segundo")}')
                for h in heads:
                    text=template.format(h=h,v=v); start=text.index(v)
                    rows.append({'text':text,'spans':[[start,start+len(v),field]],'family':template})
        # Negation, questions and third-party statements are not slot values.
        for v in choices:
            for text in [f'Qual {name} {ref} devo informar?',f'Talvez meu {name} {ref} seja {v}.',f'O {name} do meu irmão é {v}.',f'Não coloque {v} no {name} {ref}.']:
                rows.append({'text':text,'spans':[],'family':'negative'})
    if split=='train':
        # Multiple fields are supervised jointly, not split into isolated commands.
        for _ in range(250):
            a,b=random.sample(schema[:10],2)
            va=random.choice(a[3][:5]); vb=random.choice(b[3][:5]); text=f'Meu {a[1]} é {va} e meu {b[1]} é {vb}.'
            rows.append({'text':text,'spans':[[text.index(va),text.index(va)+len(va),a[0]],[text.rindex(vb),text.rindex(vb)+len(vb),b[0]]],'family':'multiple'})
    random.shuffle(rows); return rows

data={split:rows_for(split) for split in families}
data['test'] += [{'text':t,'spans':[],'family':'social'} for t in ['Oi, tudo bem?','Obrigado pela ajuda.','Não sei o que escrever.','Como faço para baixar o currículo?','Meu irmão está procurando trabalho.']]
data_hash=hashlib.sha256(json.dumps(data,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
(LAB/'dataset.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps({'dataset':{s:len(r) for s,r in data.items()},'hash':data_hash}),flush=True)
if '--dataset-only' in sys.argv:
    raise SystemExit(0)

def features(split):
    cache=LAB/f'{split}-spans-{data_hash[:12]}.npz'
    if cache.exists():
        saved=np.load(cache); return saved['x'],saved['y'],saved['bounds'],json.loads(str(saved['offsets']))
    xs=[];ys=[];bounds=[];all_offsets=[];cursor=0
    for at in range(0,len(data[split]),24):
        batch=data[split][at:at+24]
        enc=tokenizer([r['text'] for r in batch],padding=True,return_offsets_mapping=True,return_tensors='np')
        offsets=enc.pop('offset_mapping')
        inputs={i.name:enc[i.name].astype(np.int64) for i in session.get_inputs()}
        hidden=session.run(['last_hidden_state'],inputs)[0]
        for row,emb,mask,off in zip(batch,hidden,enc['attention_mask'],offsets):
            n=int(mask.sum()); emb=emb[:n].copy(); off=off[:n]
            mean=emb.mean(0); mean=mean/max(np.linalg.norm(mean),1e-9)
            emb/=np.maximum(np.linalg.norm(emb,axis=1,keepdims=True),1e-9)
            x=np.concatenate([emb,np.tile(mean,(n,1))],axis=1)
            y=np.zeros(n,dtype=np.int64)
            for start,end,field in row['spans']:
                inside=[i for i,(a,b) in enumerate(off) if b>a and b>start and a<end]
                for j,i in enumerate(inside):y[i]=1 if j==0 else 2
            xs.append(x.astype(np.float16));ys.append(y);bounds.append([cursor,cursor+n]);all_offsets.append(off.tolist());cursor+=n
        if at%240==0: print(f'Encoding {split}: {at}/{len(data[split])}',flush=True)
    result=(np.concatenate(xs),np.concatenate(ys),np.array(bounds),all_offsets)
    np.savez_compressed(cache,x=result[0],y=result[1],bounds=result[2],offsets=json.dumps(all_offsets));return result

start=time.time(); fx={s:features(s) for s in data}
print(f'Feature extraction: {time.time()-start:.1f}s',flush=True)
head=torch.nn.Sequential(torch.nn.Linear(768,128),torch.nn.Tanh(),torch.nn.Linear(128,len(labels)))
opt=torch.optim.AdamW(head.parameters(),lr=.002,weight_decay=.001)
x=torch.from_numpy(fx['train'][0].astype(np.float32)); y=torch.from_numpy(fx['train'][1])
weights=torch.ones(len(labels));weights[0]=.3
loss_fn=torch.nn.CrossEntropyLoss(weight=weights)
for epoch in range(24):
    head.train();order=torch.randperm(len(x));loss_total=0
    for at in range(0,len(order),1024):
        idx=order[at:at+1024];opt.zero_grad();loss=loss_fn(head(x[idx]),y[idx]);loss.backward();opt.step();loss_total+=float(loss)
    if epoch%4==0: print(f'Epoch {epoch+1}: loss={loss_total:.3f}',flush=True)
head.eval()

def predictions(split):
    with torch.no_grad():
        chunks=[head(torch.from_numpy(fx[split][0][i:i+2048].astype(np.float32))).softmax(-1).numpy() for i in range(0,len(fx[split][0]),2048)]
    return np.concatenate(chunks)
def decode(row,probs,offsets,threshold):
    out=[];active=None
    for i,((a,b),p) in enumerate(zip(offsets,probs)):
        label=labels[int(p.argmax())];score=float(p.max())
        if b<=a or label=='O':
            if active:out.append(active);active=None
            continue
        field='value'
        if label.startswith('B-') or not active or active[2]!=field:
            if active:out.append(active)
            active=[a,b,field,score]
        else:active[1]=b;active[3]=min(active[3],score)
    if active:out.append(active)
    # A low-confidence span invalidates the whole predicted assignment group.
    if any(s[3]<threshold for s in out):return []
    return [[a,b,f] for a,b,f,_ in out]
def metrics(split,probs,threshold):
    exact=wrong=missed=accepted=0;examples=[]
    for row,(a,b),offsets in zip(data[split],fx[split][2],fx[split][3]):
        pred=decode(row,probs[a:b],offsets,threshold);gold=[[a,b,'value'] for a,b,_ in row['spans']]
        same=sorted(pred)==sorted(gold)
        exact+=same;accepted+=bool(pred)
        if not same:
            if pred:wrong+=1
            else:missed+=1
            if len(examples)<15:examples.append({'text':row['text'],'gold':gold,'predicted':pred})
    return {'total':len(data[split]),'exact':exact,'accepted':accepted,'incorrectAccepted':wrong,'missed':missed,'examples':examples}

cal=predictions('calibration'); choices=[]
for threshold in [.8,.9,.95,.97,.98,.99,.995,.999]:
    m=metrics('calibration',cal,threshold);choices.append({'threshold':threshold,**m})
# Select only on calibration; keep all thresholds visible rather than claiming perfect accuracy.
eligible=[m for m in choices if m['incorrectAccepted']==0]
selected=max(eligible,key=lambda m:m['accepted']) if eligible else min(choices,key=lambda m:(m['incorrectAccepted'],-m['accepted']))
threshold=selected['threshold'];test=metrics('test',predictions('test'),threshold)
weights_out={
 'w1':head[0].weight.detach().numpy().tolist(),'b1':head[0].bias.detach().numpy().tolist(),
 'w2':head[2].weight.detach().numpy().tolist(),'b2':head[2].bias.detach().numpy().tolist()}
model={'version':1,'strategy':'span-head-schema-target-v1','encoder':manifest['model'],'encoderSha256':manifest['files']['onnx/model_quantized.onnx'],'tokenizerSha256':manifest['files']['tokenizer.json'],'dimension':384,'hidden':128,'labels':labels,'threshold':threshold,'weights':weights_out}
encoded=json.dumps(model,separators=(',',':')).encode();digest=hashlib.sha256(encoded).hexdigest();filename=f'extraction/slots-{digest[:16]}.json'
(ASSETS/'extraction').mkdir(exist_ok=True);(ASSETS/filename).write_bytes(encoded)
report={'seed':SEED,'task':'Literal value spans only; fields and references resolved separately by schema code. These metrics are not end-to-end filling accuracy.','syntheticOnly':True,'encoderFrozen':True,'noProvider':True,'datasetSha256':data_hash,'splitSizes':{s:len(r) for s,r in data.items()},'splitPolicy':'Disjoint sentence templates and literal values; generated with fixed seed. Not real-user or independent human annotations.','calibration':[{k:v for k,v in m.items() if k!='examples'} for m in choices],'selectedThreshold':threshold,'test':test,'asset':filename,'sha256':digest,'assetBytes':len(encoded),'seconds':round(time.time()-start,1)}
(LAB/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
(ASSETS/'extraction/manifest.json').write_text(json.dumps({'version':1,'path':filename,'sha256':digest,'encoder':manifest['model'],'experimental':True,'syntheticOnly':True},indent=2),encoding='utf8')
print(json.dumps({k:v for k,v in report.items() if k!='calibration'},ensure_ascii=True,indent=2),flush=True)
