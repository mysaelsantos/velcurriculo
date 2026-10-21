"""Deterministic, synthetic-only corpus. Freeze held-out families before training.
Previous 397 examples are regression/development, never called unseen accuracy.
"""
import ast,json,random,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
LAB=ROOT/'artifacts/intent-engine/extraction/v2'
SOURCE=Path(__file__).with_name('train_extraction.py')
schema=next(ast.literal_eval(n.value) for n in ast.parse(SOURCE.read_text(encoding='utf8')).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='schema' for t in n.targets))
FIELDS=[r[0] for r in schema]
TRAIN=[
 'Meu campo {h} é {v}.','Pode colocar {v} no campo {h}.','O valor de {h} é {v}.','Preencha {h} com {v}.',
 'Para {h}, registre {v}.','A informação de {h} que estou passando é {v}.','No campo {h}, quero {v}.',
 'A informação de {h} passou a ser {v}.','A informação de {h} é {v}.','Agora, para {h}, use {v}.',
 'O dado correto de {h} seria {v}.','O que deve ficar registrado para {h} é {v}.','Prefiro informar {v} para {h}.',
 'Quero que {h} apareça como {v}.','Pode usar {v} como {h}.','A informação de {h} que utilizo atualmente é {v}.',
 'Em {h}, eu preciso que fique {v}.','Pode registrar {h}: {v}.','A respeito de {h}, considere {v}.',
 'Pensando em {h}, a resposta é {v}.','Se precisar preencher {h}, o valor é {v}.','Escolhi {v} para {h}.',
 'Eu uso {v} quando o assunto é {h}.','Quero informar {h}, que atualmente é {v}.',
 'Em relação a {h}, o dado correto seria {v}.','O que eu quero dizer com {h} é {v}.',
 'Meus dados de {h} são {v}.','Minha resposta sobre {h}: {v}.','Preencha assim: {h} = {v}.',
 'A correção para {h} é esta: {v}.','Gostaria de substituir a informação de {h} por {v}.',
 'Em {h}, troca o que estava por {v}.','Por favor, mantém {v} como {h}.','Usa {v} para {h}, por favor.',
]
CAL=[
 'A informação que está valendo para {h} é {v}.','Decidi deixar {h} com o seguinte conteúdo: {v}.',
 'Pode atualizar o dado de {h}; agora é {v}.','A versão correta de {h} deve apresentar {v}.',
 'É para usar {v} ao preencher {h}.',
]
# Written before starting the v2 run; never consulted for threshold selection.
TEST=[
 'Falando de {h}, a informação que permanece correta é {v}.',
 'Pode considerar {v} como a informação definitiva de {h}.',
 'É {v} que eu uso quando me pedem {h}.',
 'Acabei de conferir {h}: o correto mesmo é {v}.',
 'Em vez do que está em {h}, preciso que apareça {v}.',
 'Sobre {h}, confirmei os dados e o valor é {v}.',
 'Corrigindo aquela informação de {h}: {v}.',
 'Eu confirmo {v} para preencher {h}.',
]
IMPLICIT={
 'name':(['Me chamo {v}.','Pode me identificar como {v}.','Sou conhecido como {v}.','Meu nome completo é {v}.'],['Para me identificar, escreva {v}.'],['As pessoas me conhecem por {v}.']),
 'jobTitle':(['Estou procurando uma vaga de {v}.','Quero trabalhar como {v}.','Minha profissão é {v}.','O cargo que eu tô procurando é de {v}.'],['A vaga que estou buscando é de {v}.'],['Pretendo me candidatar como {v}.']),
 'address':(['Moro em {v}.','Minha residência fica em {v}.','Eu resido em {v}.','Meu endereço é {v}.'],['Estou morando em {v}.'],['Meu local de residência atualmente fica em {v}.']),
 'age':(['Tenho {v}.','Estou com {v}.','Minha idade é {v}.','Completei {v}.'],['Eu já completei {v}.'],['A minha idade hoje é de {v}.']),
 'phone':(['Podem me ligar no {v}.','Meu número de contato é {v}.','Meu celular é {v}.','O telefone para me ligar é {v}.'],['Para ligações, use {v}.'],['Quem quiser me telefonar deve ligar para {v}.']),
 'whatsappPhone':(['Meu zap é {v}.','Pode chamar no WhatsApp {v}.','Uso o número {v} no WhatsApp.','Meu WhatsApp é {v}.'],['Para falar comigo pelo zap, use {v}.'],['Eu recebo mensagens de WhatsApp pelo número {v}.']),
 'email':(['Meu e-mail é {v}.','Pode enviar para o e-mail {v}.','Meu correio eletrônico é {v}.','Recebo e-mails em {v}.'],['O e-mail para contato é {v}.'],['Para me escrever por e-mail, o contato é {v}.']),
 'maritalStatus':(['Meu estado civil é {v}.','Atualmente sou {v}.','Sou {v}.','Minha situação conjugal é {v}.'],['Hoje meu estado civil é {v}.'],['No que diz respeito ao estado civil, sou {v}.']),
 'cnh':(['Minha CNH é {v}.','Minha habilitação é {v}.','Tenho CNH {v}.','A categoria da minha CNH é {v}.'],['Sou habilitado na categoria {v}.'],['Para a minha habilitação, registre a categoria {v}.']),
}
NEG_TRAIN=['Não altere {h} para {v}.','Talvez eu use {v} para {h}.','Qual informação de {h} devo usar?',
 'O dado de {h} do meu irmão é {v}.','Será que {v} serve para {h}?','Se eu confirmar, coloque {v} em {h}.',
 'A informação de {h} não é {v}.','Minha amiga informou {v} como {h}.']
NEG_CAL=['Ainda não tenho certeza se {h} é {v}.','O dado de {h} da minha mãe é {v}.','Estou em dúvida entre {v} e outra opção para {h}.']
NEG_TEST=['Eu não autorizei trocar {h} para {v}.','Consegue me explicar o que significa {h}?',
 'Quem usa {v} como {h} é meu pai.','Caso eu decida depois, talvez use {v} como {h}.']

def build():
    rng=random.Random(77421)
    result={}
    for split,templates in [('train',TRAIN),('calibration',CAL),('test',TEST)]:
        rows=[]
        def add(text,spans,family):
            for a,b,field in spans:assert text[a:b].strip() and field in FIELDS
            rows.append({'text':text,'spans':spans,'family':family})
        for field,name,ref,values in schema:
            choices=values[:5] if split=='train' else values[5:6] if split=='calibration' else values[6:]
            for template in templates:
                for v in choices:
                    h=f'{name} {ref}'.strip()
                    marker='\ufff0VALUE\ufff1';text=template.format(h=h,v=marker)
                    if split=='train' and rng.random()<.3:text=rng.choice(['Na verdade, ','Bom dia! ','Por favor, ','Não, '])+text[0].lower()+text[1:]
                    if split=='train' and rng.random()<.25:text=text.rstrip('.')+rng.choice([', obrigado.','. Pode usar esse dado no currículo.','. Esse é o dado correto.'])
                    a=text.index(marker);text=text.replace(marker,v);add(text,[[a,a+len(v),field]],template)
            if field in IMPLICIT:
                for template in IMPLICIT[field][0 if split=='train' else 1 if split=='calibration' else 2]:
                    for v in choices:
                        marker='\ufff0VALUE\ufff1';text=template.format(v=marker);a=text.index(marker);text=text.replace(marker,v);add(text,[[a,a+len(v),field]],'implicit:'+template)
            for template in NEG_TRAIN if split=='train' else NEG_CAL if split=='calibration' else NEG_TEST:
                for v in choices:
                    text=template.format(h=f'{name} {ref}'.strip(),v=v);add(text,[],template)
        # Joint supervision, with distinct targets, mixed literals and collection references.
        for _ in range(450 if split=='train' else 40 if split=='calibration' else 80):
            a,b=rng.sample(schema,2)
            va=rng.choice(a[3][:5] if split=='train' else a[3][5:6] if split=='calibration' else a[3][6:])
            vb=rng.choice(b[3][:5] if split=='train' else b[3][5:6] if split=='calibration' else b[3][6:])
            ha=f'{a[1]} {a[2]}'.strip();hb=f'{b[1]} {b[2]}'.strip()
            text=f'Para {ha}, use \ufff0A; para {hb}, use \ufff0B.' if split=='train' else f'A informação de {ha} é \ufff0A, e a de {hb} é \ufff0B.' if split=='calibration' else f'Confirme {ha}: \ufff0A; confirme também {hb}: \ufff0B.'
            first=text.index('\ufff0A');text=text.replace('\ufff0A',va);second=text.index('\ufff0B');text=text.replace('\ufff0B',vb)
            add(text,[[first,first+len(va),a[0]],[second,second+len(vb),b[0]]],'multiple:'+split)
        social={'train':['Oi, tudo bem?','Obrigado pela ajuda.','Não sei o que escrever.','Como faço para baixar o currículo?','Meu irmão está procurando trabalho.','Hoje está um dia bonito.','Não quero mudar nada.','Desfazer.'],
          'calibration':['Boa noite, você está bem?','Qual é o preço do download?','Como funciona este aplicativo?'],
          'test':['Valeu pela força!','Me explica o que fazer agora?','O dia amanheceu ensolarado.','Não preencha nenhum dado por enquanto.']}
        for text in social[split]:
            add(text,[],'social')
        rng.shuffle(rows);result[split]=rows
    # Exact messages cannot cross splits, even when finite closed-class literals repeat.
    for a,b in [('train','calibration'),('train','test'),('calibration','test')]:
        assert not {r['text'] for r in result[a]}&{r['text'] for r in result[b]}
    LAB.mkdir(parents=True,exist_ok=True)
    payload=json.dumps(result,ensure_ascii=False,indent=2).encode()
    (LAB/'dataset.json').write_bytes(payload)
    metadata={'seed':77421,'syntheticOnly':True,'fields':FIELDS,'counts':{k:len(v) for k,v in result.items()},'sha256':hashlib.sha256(payload).hexdigest(),'heldoutFamiliesFrozenBeforeTraining':True,'limits':'Synthetic and templated, not user accuracy. Previous v1 test is development/regression. Repeated finite categories are unavoidable.'}
    (LAB/'dataset-manifest.json').write_text(json.dumps(metadata,indent=2),encoding='utf8')
    print(json.dumps(metadata),flush=True)
    return result
if __name__=='__main__':build()
