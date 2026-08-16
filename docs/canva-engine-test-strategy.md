# Estrategia De Testes Do Canva Engine

## Objetivo

Garantir que o Canva Engine seja validado como motor deterministico de preview/export, nao apenas como gerador que "nao quebra" em dados demo.

O teste precisa cobrir:
- fidelidade visual por template;
- limites de texto e render;
- area segura do QR;
- headers com e sem foto;
- skills em pilulas e inline;
- paginação e divisores;
- cenarios vazios, parciais, densos e extremos.

## Por Que O Stress Anterior Falhou

O stress anterior era forte em geometria ampla, mas fraco em invariantes visuais especificas. Ele verificava overflow, colisao com QR e A4, mas nao bloqueava:
- linha indevida no header do Classic;
- contato visualmente colidindo com foto no Modern;
- texto de contato sem folga real de render;
- skill inline terminando encostada ou com bullet solto;
- skill multi-palavra quebrada em linha sendo confundida com perda de conteudo;
- pilulas do Modern sem alinhamento vertical/horizontal garantido.

## Camadas De Teste

### 1. Smoke Do Engine

Comando: `npm run test:canva`

Cobre o contrato basico do engine:
- registry de templates;
- QR;
- paginação;
- serialização;
- export e diagnosticos centrais.

### 2. Regressao Visual Deterministica

Comando: `npm run test:canva:visual`

Cobre casos fixos que ja quebraram visualmente:
- Classic nao pode renderizar linha divisoria entre header e primeira secao;
- Minimalist deve manter a linha do header quando ha conteudo;
- contatos nao podem colidir com foto;
- texto de contato precisa ter folga de render;
- skills inline precisam usar separador com respiro;
- skills inline nao podem terminar linha com bullet solto;
- pilulas do Modern precisam ocupar a mesma caixa do fundo e manter `align=center` + `verticalAlign=middle`.

### 3. Auditoria Extrema

Comando: `npm run test:canva:extreme`

Cobre curriculos propositalmente agressivos:
- textos muito longos;
- muitas experiencias/cursos/idiomas/skills;
- palavras sem espaco;
- QR ligado/desligado;
- template Modern, Classic e Minimalist.

### 4. Auditoria De 5.000 Curriculos

Comando: `npm run test:canva:5000`

Gera 5.000 curriculos determinísticos com combinações de:
- 3 templates;
- 5 modos de QR;
- 12 arquétipos de currículo;
- dados vazios, parciais, densos, longos e mistos.

Bloqueia:
- node fora do A4;
- texto maior que a caixa;
- texto sobreposto;
- colisão com safe zone do QR;
- falta de QR esperado;
- assets ausentes;
- titulo orfao;
- pouco respiro apos divisor;
- contato sem folga de render;
- contato colidindo visualmente com foto;
- Classic com divisor indevido no header;
- skills inline sem folga, bullet solto ou separador apertado;
- pilulas Modern desalinhadas.

## Regras De Aceite Antes De Deploy

Antes de qualquer deploy relacionado ao Canva Engine, rodar:

```bash
npm run test:canva:visual
npm run test:canva
npm run test:canva:extreme
npm run test:canva:5000
npm run test:pdf
npm run test:security
npm run typecheck
npm run build
```

## Limites Conhecidos

Esses testes ainda nao substituem validacao visual real por screenshot/PDF. Eles reduzem muito a chance de regressao, mas ainda devemos comparar manualmente quando mudarmos:
- proporções de template;
- medidas de header;
- QR;
- foto;
- fontes;
- export PDF.

