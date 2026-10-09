# Validação da implementação — 09/10/2026

O motor semântico está ativo para testes, conforme solicitado. O candidato atual é `ptbr-minilm-32768-weights-94478d9af907`, com **40.758.402 bytes** de assets, incluindo modelo, tokenizer, banco e licenças. A API independente continua local. `approved=false` registra que falta validação física completa; não impede execução experimental. O site pode executar o experimento público com os três flags `VITE_VEL_INTENT_SEMANTIC`, `VITE_VEL_INTENT_EXPERIMENTAL` e `VITE_VEL_INTENT_PRODUCTION_TEST` em 1. A correção de “Coloque a idade como 23 anos” também funciona pelas regras, sem download nem DeepSeek.

## Resultado atual: segunda avaliação

O corpus e as famílias de calibração/teste permanecem fixados. Acrescentamos descritores do domínio em `semantic-training.json`; a consulta versão 3 representa o campo, separada do valor literal. O original calibra score **0,55** e margem **0,06**, congelados para todas as versões. Cada frase é executada individualmente.

Original, três candidatos reduzidos e suas versões ONNX/quantizadas reconheceram corretamente **37 das 38 frases positivas**, sem perda de cobertura frente ao original. No conjunto completo de **58 casos**, o motor com suas barreiras de negação/terceiros aceitou **37, todos corretos**, e recusou os **20 negativos críticos**. Precisão observada: 100% em 37 aceitações; cobertura: 97,37% nas 38 positivas. Isso não é garantia universal. O ranking sem essas barreiras produz falsos positivos críticos, registrados separadamente no relatório; as barreiras fazem parte obrigatória da execução.

Uma frase sobre retirar o emprego antigo permaneceu sem evidência suficiente. A integração abre o card quando falta alvo inequívoco, em vez de adivinhar um ID. Não usamos o conjunto de teste para ajustar exemplos ou limiares.

A divergência CPU/WASM foi resolvida mantendo as ativações em float32 e quantizando os pesos MatMul por coluna, além de Gather/embeddings. São 73 matrizes MatMul e 12 camadas preservadas. No Chrome, os 12 casos de paridade tiveram IDs idênticos e diferença máxima de **0,0000000942**, abaixo da tolerância original de 0,002. O worker reproduziu as 37 aceitações corretas.

Último benchmark local: carregamento frio **3,04 s**, recarga com cache **1,36 s**, p95 aquecido **130,9 ms** em 12 consultas. Recuperação após interrupção real do pedido HTTP do ONNX passou no mesmo worker. Medimos o conjunto de processos do Chrome: memória privada comprometida de aproximadamente 295 MB antes do carregamento, 1.043 MB logo após e 606 MB depois das consultas. Esses números incluem navegador, aplicativo e WASM; não representam apenas o modelo, nem memória residente exclusiva.

O painel `/?ui=vel&intentTest=1` mede início da solicitação, chegada dos dados, transferência, preparação, interpretação, inferência, processamento e resposta visível. Avaliações de acerto são manuais e exportáveis sem mensagens ou dados preenchidos. Passaram os testes do painel, exportação, edição semântica real sem DeepSeek e desfazer em viewports 390 e 1440. Android físico, pressão real de memória e voz simultânea no aparelho ainda precisam de medição. O modelo continua ativo durante esses testes.

## Acesso pelo card do desenvolvedor

O botão **Teste de interpretação** agora usa o card existente do modo desenvolvedor. Não exige parâmetro na URL e não cria painel flutuante fora desse card. **Ir para a conversa** mantém a medição até a expiração da sessão, permitindo reabrir o card e avaliar cada pedido. Códigos de seis dígitos, inclusive inválidos, não chegam à IA e não geram avaliações. As duas configurações de autenticação do workspace, ausentes no ambiente de produção anterior, foram adicionadas como segredos de servidor.

Passaram novamente tipos/build, motor, chat, workspace servidor/cliente, checkout, segurança e scanner de segredos, render servidor e contratos de IA. No Chrome com viewports 390 e 1440, passaram card/expiração/exportações e o novo fluxo completo sem `intentTest=1`: preparar WASM real, duas edições semânticas de nome, alteração determinística de idade, avaliação manual e exportação sem valores. Também passaram as suítes das alterações concorrentes de links comerciais, incluindo viewport 360×640, foco, Escape, persistência e preservação dos fluxos pagos/Pix. Autenticação foi simulada nesses testes locais; a publicação deve ser conferida com a sessão real de produção.

A publicação `dpl_DyVRTu9YJ1CHqxpzFGCDRMxb4AN3` foi promovida a `velcurriculo.com.br`, incluindo os 596 arquivos da cópia preparada e todas as alterações atuais de código. O build remoto concluiu sem erros. A verificação posterior usou a entrada real do workspace e confirmou cookie HttpOnly/Secure/SameSite=Strict. As três frases foram repetidas nos dois viewports: seis execuções corretas, quatro semânticas e duas pelas regras, sem chamadas ao DeepSeek e sem `intentTest=1`. Relatórios: `validation/production-workspace-390.json` e `validation/production-workspace-1440.json`.

Na conexão deste desktop, a preparação fria em produção levou 15,91 e 16,95 segundos. O pedido do ONNX começou em 1,29 e 0,87 segundos; os primeiros dados chegaram em 2,71 e 1,09 segundos; a transferência levou 9,72 e 13,48 segundos. Com o modelo pronto, as quatro respostas semânticas apareceram em 221–309 ms; idade, em 124–127 ms. São amostras pequenas dessa conexão, não metas certificadas para Android físico.

## Implementação e compatibilidade

Correção do pedido **“troque o template para classico”**: o resolvedor ignorava aliases dos subcampos, embora `style.template` já catalogasse “template”. Agora essas tags resolvem o descritor pai; um modelo inválido abre o card de visual e o ranking não pode desviá-lo para habilidades. As tags dos 21 subcampos foram verificadas. Os testes de clássico/moderno/minimalista, acentos, declarações, negação, valor desconhecido, habilidade legítima contendo “template”, valor já selecionado e desfazer passaram. O painel também identifica `style` nas edições síncronas. Modelo, banco e limiares semânticos permanecem iguais; a correção está na resolução das tags já catalogadas.

Após essa correção, passaram `typecheck`, `build`, 24 cenários do motor, 33 contratos de chat e a API local. Os testes completos de navegador passaram em 390/1440, incluindo semântica WASM, concorrência e desfazer. A regressão isolada do visual faz quatro edições por viewport, preserva habilidades e confirma ausência de chamadas ao provedor ou downloads do modelo.

Publicada a correção em `dpl_68cddi3BEk1V5fcLGH4c4ih2XRUz`, promovida ao domínio canônico. A regressão foi repetida no domínio de produção: oito edições visuais corretas (quatro por viewport), desfazer aprovado, habilidades preservadas, zero chamadas ao provedor e zero downloads do modelo. Relatórios: `validation/production-template-390.json` e `validation/production-template-1440.json`.

- Catálogo com 19 grupos de campos e 21 descritores de subcampos: aliases, exemplos positivos/negativos, operações, extratores, validadores, limites e cards.
- Idade inteira de 14 a 99, também por extenso. Valores inválidos não truncam nem apagam; remoção exige comando explícito.
- Extração do texto original, referências por ID/posição e recusa de empresas duplicadas. Separação de comandos preserva conjunções e texto entre aspas.
- Grupos dependentes atômicos; validação integral antes da execução. Limites excedidos geram pendência explícita.
- Executor comum para edições locais e geração autorizada. Atualiza etapas, índices por ID e período. Desfazer compara antes/depois/estado atual e preserva valores editados manualmente após o pedido.
- Respostas assíncronas vinculadas à sessão, tentativa e snapshot. Conversa não aplica operações; geração alcança somente resumo ou descrição autorizada.
- API autenticada em `127.0.0.1`, contrato fechado, limite de corpo e requisições. Chaves ficam no servidor. Banco semântico e manifesto têm versão e verificação de hash.
- Sem mudanças em `ResumeData`, IDs existentes, contrato de pagamento ou Whisper. `qrLinks` ausente permanece ausente. Alterações preexistentes e trabalhos concorrentes do workspace foram preservados.

## Testes funcionais executados

| Verificação | Resultado |
|---|---|
| `test:intent-engine` | 21 cenários aprovados, incluindo 86 idades válidas, negação, atomicidade, limites, undo parcial, consulta sem valores e política de ativação experimental |
| `test:intent-api` | autenticação, domínio/catálogo, formato e limite do corpo aprovados |
| `test:intent-browser` | Chrome desktop, viewports 390 e 1440: idade sem chamada à IA, múltiplas edições, índices, desfazer, isolamento da geração, edição manual concorrente e fluxo inicial aprovados |
| `test:vel:chat` | 33 aprovados |
| `test:voice` | 29 aprovados |
| `test:vel:address` | 54 verificações aprovadas |
| `test:vel:target` | 1.825 verificações aprovadas |
| `test:qr:platforms` | 2.424 verificações aprovadas |
| `test:qr` | renderização, densidade e leitura dos QRs aprovadas |
| `test:ai`, `test:checkout-contract`, `test:workspace` | aprovados; provedores, pagamentos e dados externos simulados |
| `test:workspace:browser` | atalhos/código, exportações e sessões aprovados em mobile emulado e desktop |
| `typecheck`, `build`, `git diff --check` | aprovados; servidor do pacote incluído na checagem de tipos |
| `test:canva:server`, `test:canva:import-layout` | 42 verificações do render/export servidor e layouts aprovados |
| `test:canva` legado | falha na asserção de senha fixa `2707`, removida pelo trabalho de workspace já existente; não restauramos a senha no cliente. Acesso novo coberto pelas suítes de workspace |

Os testes de contratos usam provedores simulados. Viewport mobile não certifica Android físico. Recuperação de download interrompido foi testada com o worker real; falta real de memória ainda não foi provocada.

## Teste pelo domínio de produção

O deploy inclui o modelo selecionado e o runtime instalado, sem os outros experimentos. O diagnóstico de tipos DOM no exportador Konva foi resolvido com uma referência explícita à biblioteca DOM, sem mudança na execução do exportador. O build remoto seguinte terminou sem os três erros TS2322 observados no primeiro deploy.

Em `https://velcurriculo.com.br`, os testes com drafts sintéticos passaram em viewports 390 e 1440: regras, edição semântica real sem DeepSeek, desfazer, preservação de edição manual, geração limitada e exportação de medições. APIs de provedor/pagamento foram interceptadas para não enviar dados de teste ao backend real; modelo e demais assets vieram efetivamente da Vercel.

Primeiras medições pela rede: solicitação do ONNX após **2,05 s / 0,73 s**; primeiros dados após **3,31 s / 0,98 s**; transferência do ONNX **8,28 s / 10,75 s**; modelo pronto em **15,05 s / 13,98 s**. Inferência da primeira frase: **220 / 248 ms**. A resposta completa desse primeiro comando incluiu o carregamento e levou aproximadamente **15,41 s / 14,37 s**. São duas sessões Chrome desktop, não aparelhos Android; resultados variam por conexão e máquina.

Uma checagem HTTP encontrou sobreposição das regras de cache: o wildcard também alcançava o manifesto. A regra exata passou a vir depois dele e o cliente usa `cache: no-store`, preservando cache imutável apenas dos assets versionados. A publicação só deve ser registrada como concluída após verificar os headers do domínio final.

Publicação final verificada: `dpl_3d3skZwyW5Wap8cwN995RqQfBJ9a`, promovida para `https://velcurriculo.com.br`. Manifesto e marcador da versão retornam HTTP 200 com `no-store`; ONNX retorna 200 com cache imutável. Motor experimental efetivamente ativo, sem alterar a aprovação física pendente.

O botão “Preparar modelo” foi testado na versão final, seguido de três edições semânticas com o modelo aquecido, todas corretas. Nesta sessão: pedido do ONNX em **1,76 s**, primeiros dados em **1,87 s**, transferência **7,78 s**, pronto em **12,72 s**. Interpretação: **133 / 101 / 91 ms**; resposta visível: **273 / 225 / 222 ms**. Nenhuma chamada DeepSeek para essas edições, nenhum erro de runtime. Fonte completa em `validation/production-warm.json`; identidade e headers em `validation/production-deployment.json`. Essas três avaliações são cenários sintéticos automatizados, separados das futuras avaliações manuais do usuário.

## Preparação reproduzível do modelo

O original foi baixado: `model.safetensors` com 470.641.600 bytes, revisão `e8f8c211226b894fcb81acc59f3b34ba3efd5f42`, licença Apache-2.0. Ambiente Python 3.12 isolado para CPU; dependências e versões completas registradas em `lab/requirements*.txt`.

Corpus: 50 mil documentos da Wikipedia em português, subset `20231101.pt`, revisão fixada `b04c8d1ceb2f5cd4588862100d08de323dccfbaa`, até 2 mil caracteres por documento, complementados por exemplos sintéticos PT-BR. A amostra usa os primeiros documentos não vazios na ordem dos shards; não representa uniformemente temas ou regiões. URLs e atribuição dos autores permanecem no corpus local. Licenças CC-BY-SA-3.0/GFDL.

Foram gerados os vocabulários 32.768, 49.152 e 65.536. Preservadas 12 camadas, dimensão 384, mean pooling com máscara, normalização L2 e limite de 128 tokens. Tokenizer Unigram remapeado junto às linhas de embeddings, tokens especiais e pós-processamento. A quantização ONNX de MatMul/Gather inclui a matriz de embeddings uint8.

Isso é uma redução guiada por português, não uma divisão do modelo em arquivos de idiomas. Caracteres unitários do vocabulário original também são preservados. Nenhuma camada foi retreinada.

## Histórico: primeira avaliação e motivos da reprovação

Os números desta seção são históricos e foram superados pela segunda avaliação descrita acima. O relatório original permanece preservado em `validation/evaluation-report.json`; o atual é `validation/evaluation-v2-report.json`.

48 frases de calibração e 58 frases de teste congeladas: 38 positivas e 20 negativas críticas. Exemplos do catálogo, calibração e teste ficam separados por famílias de frases. O ponto operacional calibrado no original é fixado para todos os estágios: score 0,825, margem 0,02, rejeição por exemplos negativos. Score não é probabilidade.

**Todos os estágios são avaliados com uma frase por chamada**, como no aplicativo. Uma avaliação preliminar em lotes havia produzido uma conclusão mais otimista; foi substituída. Não usamos limiares escolhidos no conjunto de teste para aprovar candidatos.

| Estágio | Acertos aceitos | Cobertura das 38 positivas |
|---|---:|---:|
| Original Python | 7/7 | 18,42% |
| 32.768 Python / ONNX float | 8/8 | 21,05% |
| 49.152 Python / ONNX float | 7/7 | 18,42% |
| 65.536 Python / ONNX float | 7/7 | 18,42% |
| Cada candidato ONNX quantizado | 6/6 | 15,79% |

Precisão observada nos aceitos: 100%; erros críticos: zero. A amostra de seis aceitações é pequena e não sustenta uma garantia universal de 99%. O ranking isolado tem cobertura baixa com esses limiares; as regras locais são avaliadas separadamente.

Os candidatos quantizados perdem **2,63 pontos percentuais de cobertura** frente ao original: um acerto a menos entre 38 positivos. O plano permite no máximo 2 pontos. Os tamanhos dos assets principais são aproximadamente 38,3 MB, 45,7 MB e 53,1 MB. O menor pacote completo de teste, incluindo banco e licenças, tem **38.346.722 bytes**. Isso exclui os arquivos compartilhados JS/WASM do runtime e os outros experimentos locais preservados.

O teste do worker no Chrome carregou o candidato `ptbr-minilm-32768-7e2f63b99d1f` e reproduziu as seis aceitações corretas no conjunto de 58 casos. Tokenizer: IDs idênticos nas 12 frases de paridade. Vetores: diferença máxima **0,0115703**, superior à tolerância de **0,002** adotada na implementação; menor similaridade cosseno **0,997493**. Isso não prova uma edição incorreta, mas reprova a equivalência numérica exigida para usar um banco produzido em outro runtime. Desabilitar otimizações de grafo e um piloto de quantização com sinal/faixa reduzida não resolveram a divergência.

O teste de modelo termina com código 1 por essa reprovação; não foi convertido em sucesso nem houve relaxamento da tolerância. `publish` recusa todos os candidatos atuais. `stage-experimental` prepara arquivos para estudo com aprovação falsa.

## Histórico: desempenho da primeira versão

Neste desktop/Chrome headless, no último teste: carregamento inicial 3,40 s; recarga de worker com cache 1,54 s; p95 aquecido **53,1 ms** em 12 consultas. São medições locais com amostra pequena, não previsão para outros aparelhos.

Heap JS observado: aproximadamente 12,9 MB. Não inclui memória WASM/nativa ou total do processo. Android físico não foi testado. Ainda faltam memória total, recuperação sob falta real de memória, interrupção de download no app, coexistência simultânea com Whisper no aparelho e p95 de até 2 segundos em Android físico.

`approve.py` registra aprovação completa após os critérios físicos. A ativação experimental atual é independente dessa aprovação. Pesos, corpus, ambientes, modelos intermediários e screenshots ficam fora do Git; relatórios pequenos são versionáveis.

## Reproduzir e localizar

Comandos de preparação e API: `README.md`. Exportar relatórios pequenos: `python packages/intent-engine/lab/export_report.py`. Resultados completos em `validation/`; pesos e corpus em `artifacts/intent-engine/`; assets experimentais em `public/models/vel-intent/`.

Fontes consultadas: [modelo original](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2), [estudo de vocabulary trimming](https://aclanthology.org/2023.findings-emnlp.981/), [flags e sessões do ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html). O estudo fundamenta a técnica; os resultados deste modelo foram medidos localmente.
