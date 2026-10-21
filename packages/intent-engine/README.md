# Motor de interpretação PT-BR

O núcleo de ranking (`src/index.ts`) independe do React. O adaptador `src/vel.ts` usa o contrato fechado do VelCurrículo. Regras locais funcionam sem download, DeepSeek ou servidor. O modelo opcional reconhece intenções; valores continuam sujeitos a extração literal e validação.

A [revisão transversal de preenchimento](docs/estudo-preenchimento-semantico-2026-10-19.md) registra limitações de extração e contexto em frases naturais, a auditoria reproduzível de 199 frases/1.424 execuções e a arquitetura proposta. `npm run audit:intent-all-fields` gera diagnóstico; acrescente `-- --strict` para terminar com erro enquanto houver preenchimentos não realizados ou gravações incorretas. A bateria é exploratória, sem embeddings ou provedor, e não mede a taxa de erro dos usuários.

## Uso

O preenchimento possui uma [camada comum de extração local](docs/preenchimento-local-validacao-2026-10-19.md), com prioridade do campo explícito, evidência literal e proteção de pendências. A [versão 2 do extrator está ativa como experimento local](docs/preenchimento-local-v2-validacao-2026-10-19.md): aprende campo e valor, usa validadores antes de preencher e pede esclarecimento quando não consegue interpretar. O primeiro checkpoint foi substituído. Preenchimento e novo extrator não dependem de DeepSeek.

A [revisão do motor local](docs/revisao-motor-local-2026-10-19.md) valida preservação de pedidos mistos, referências entre subcampos, completude das frases, Unicode e recuperação de falhas. O serviço consulta o extrator nas partes ainda não entendidas e preserva operações já reconhecidas. A ativação verifica se os relatórios correspondem ao código e aos pesos atuais.

Pedidos de reversão aceitam “Reverta a última alteração”, “Volte como estava”, “Volte atrás”, “Desfaz isso” e formas educadas como “Pode reverter meu telefone?”. Pedidos por campo ou item usam o mesmo histórico e a mesma proteção contra edições manuais posteriores do botão Desfazer. Com uma edição ainda pendente, “Volte como estava” cancela esse pedido; “Reverta a última alteração” desfaz uma edição já aplicada. O histórico interno guarda até 20 pedidos na sessão, em memória. Negação, condições, referências ambíguas e frases escritas explicitamente como conteúdo de um campo não executam reversão. Validação: `npm run test:intent-undo` e `npm run test:intent-undo:browser`.

```ts
import { interpret, VEL_CATALOG_VERSION } from './src/vel.js';
const result = await interpret({ message, domain: 'vel.resume', context: resume, catalogVersion: VEL_CATALOG_VERSION });
```

Cada segmento retorna `kind`, `target`, `operations`, `evidence`, `reason` e, quando usado, `similarity`. Este score não é uma probabilidade. Grupos dependentes são atômicos em `executeVelGroups`; grupos independentes têm rejeições explícitas. O motor não inventa valores nem resolve IDs duplicados por palpite. O catálogo inclui aliases e descritores dos subcampos em `velEditableFields`.

## Laboratório local

Na raiz do aplicativo, crie um ambiente Python 3.12 em `artifacts/intent-engine/venv`. Ative-o e execute:

```powershell
python -m pip install --no-cache-dir torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
python -m pip install --no-cache-dir -r packages/intent-engine/lab/requirements.txt
python packages/intent-engine/lab/prepare.py --stage download
python packages/intent-engine/lab/prepare.py --stage corpus --documents 50000
python packages/intent-engine/lab/prepare.py --stage trim
python packages/intent-engine/lab/prepare.py --stage evaluate
python packages/intent-engine/lab/prepare.py --stage publish
```

`prepare.py --stage all` executa as etapas em sequência. Pesos originais: Apache-2.0, revisão fixada no script. Corpus: `wikimedia/wikipedia`, subset `20231101.pt`, revisão e URLs registradas; licença CC-BY-SA-3.0/GFDL, contribuição dos autores da Wikipedia. O corpus não é exclusivamente brasileiro; o vocabulário é complementado com exemplos PT-BR do domínio. Nenhum dado de cliente entra na preparação.

O fluxo acima registra a primeira avaliação histórica. O modelo ativo usa quantização somente dos pesos: Gather e 73 matrizes MatMul em uint8, ativações em float32. Depois de preparar os candidatos, execute `lab/weight_quantization.py --size 32768` (também 49152 e 65536), `lab/evaluate_v2.py`, `lab/publish_v2.py` e `lab/parity.py`. A segunda avaliação usa `semantic-training.json` separado da calibração e do teste congelado; consultas versão 3 da avaliação histórica removem o valor literal antes dos embeddings. O catálogo v2 usa consulta v4; execute `lab/publish_catalog_v2.py` para gerar somente o banco novo com os pesos atuais, comparando o modelo original e o reduzido na mesma política. Execute o build, sirva o preview e rode `node scripts/intent-model-browser-tests.mjs` com `INTENT_TEST_ORIGIN` e `PLAYWRIGHT_MODULE_PATH` definidos. Falhas terminam com código diferente de zero; os critérios não são relaxados para esconder reprovações.

O script preserva 12 camadas, dimensão 384, scores Unigram e normalização; remapeia tokens especiais, embeddings e pós-processamento conjuntamente. O limite semântico é 128 tokens. Exporta ONNX opset 17, quantiza MatMul/Gather e verifica embeddings uint8. Os três candidatos são 32768, 49152 e 65536 tokens. O banco de exemplos é reconstruído para cada modelo.

Artefatos grandes ficam em `artifacts/intent-engine` e `public/models/vel-intent`, ignorados pelo Git. `source-manifest.json`, `corpus-manifest.json`, `trim-manifest.json` e `evaluation-report.json` registram proveniência e resultados. Não distribua um modelo sem incluir seu manifesto e licenças.

`evaluation.json` mantém famílias distintas para calibração e teste. A avaliação semântica de recuperação é separada dos testes de execução do motor (`npm run test:intent-engine`); reporte as duas, com tamanho da amostra. Quantização é uma transformação com perda. Até 60 MB e as metas de precisão/latência são critérios, não promessas.

## Navegador

Assets próprios em `/models/vel-intent/`, manifestos versionados e worker WASM com uma thread. Transformers.js permanece em 3.8.1; `/ort/` é copiado da versão instalada pelo prebuild. Nunca misture JS/WASM de builds diferentes.

O motor está ativo para testes. `VITE_VEL_INTENT_SEMANTIC=1` habilita modelos aprovados. Para executar o modelo experimental, use também `VITE_VEL_INTENT_EXPERIMENTAL=1`: hosts locais são permitidos; o teste público autorizado usa adicionalmente `VITE_VEL_INTENT_PRODUCTION_TEST=1`. Essa ativação é independente de `manifest.approved=false`, que continua registrando a falta da validação física completa. Um viewport emulado não comprova desempenho Android. Em falhas, permanecem regras e cards; respostas antigas não podem aplicar alterações tardias.

No chat, envie o código do modo desenvolvedor e abra **Teste de interpretação → Preparar modelo** no card existente. Esse acesso não exige `intentTest=1`. A sessão é autenticada no servidor com `INTERNAL_WORKSPACE_CODE_HASH` e `INTERNAL_WORKSPACE_SESSION_SECRET`; ambos são segredos de servidor, configurados também em produção. Os controles respeitam a expiração do acesso. **Ir para a conversa** fecha o card e mantém as medições na aba até o prazo da sessão; reabra por **Menu → Modo desenvolvedor** para conferir, avaliar ou desligar a IA mesmo durante uma chamada. Códigos de seis dígitos não entram nas mensagens, na IA nem nas medições. O diagnóstico fica dentro do card desenvolvedor. O parâmetro histórico `intentTest=1` habilita medições locais, sem conceder permissões de servidor.

A preparação começa automaticamente após a renderização da tela ativa, respeitando aba visível, conexão e a preferência Save-Data quando disponível. O botão “Preparar modelo” continua disponível para carregar sob demanda ou tentar novamente. O painel informa a origem da preparação e mede espera até solicitar o ONNX, receber dados, concluir sua transferência e preparar a sessão. “Modelo no aparelho” significa execução no navegador, inclusive no domínio de produção. Os tempos de transferência referem-se ao ONNX; preparação total também inclui catálogo, tokenizer e WASM. Cache é informado quando este worker não faz fetch do modelo. O primeiro carregamento admite até 120 segundos; com o modelo pronto, a interpretação espera no máximo dois segundos. Um pedido durante o download retorna regras/cards e nunca é aplicado depois do carregamento; pedidos resolvidos pelas regras não esperam o modelo. “Acertou”/“Errou” são avaliações manuais, independentes do score semântico. Exportação inclui apenas tempos, campos, tipos de intenção e avaliações; não contém mensagens ou valores do currículo. Dados ficam na aba e nenhum endpoint novo de coleta é criado. Consulte [preparação automática](docs/automatic-preparation.md) para detalhes e validações.

`node scripts/prepare-intent-deploy.mjs` produz uma cópia para deploy em `artifacts`, sem credenciais locais e com o modelo selecionado, bancos novos e assets legados imutáveis, verificando seus hashes e o conjunto integral de arquivos. `node scripts/validate-intent-snapshot.mjs` rejeita mudanças de origem depois da preparação e alterações na cópia, incluindo o metadado gerado `intent-release.json`. Links de arquivo que escapam do diretório são rejeitados. `npm run test:intent-snapshot` verifica a rejeição de arquivos adulterados apenas na cópia descartável e restaura os bytes originais. Não apaga os experimentos anteriores. O manifesto usa `no-store`; arquivos com identificador de versão têm cache imutável. Transformers.js e o runtime de voz permanecem nas versões instaladas.

## API própria

Defina `INTENT_API_KEY` (pelo menos 24 caracteres) no ambiente do servidor e execute `npm run intent:serve`. O serviço escuta `127.0.0.1:4319` por padrão. POST `/v2/interpret` com catálogo `vel-resume-2`, header `Authorization: Bearer <key>`, corpo igual a `interpret(request)` acima. O protocolo v2 recebe diálogo opcional e devolve grupos atômicos, escolhas e pendências. `/v1/interpret` mantém `vel-resume-1` e seu formato legado; grupos com operações ou níveis incompatíveis viram pendência integral. A API não executa as operações, não aceita catálogos/código do cliente e não registra mensagens. A chave nunca pertence ao frontend.

Para ativar embeddings na API local, use `INTENT_SEMANTIC=1` e `INTENT_EXPERIMENTAL=1`. A preparação semântica ocorre em segundo plano: uma falha não impede atender pelas regras. O mesmo catálogo e banco são usados no navegador e no Node; runtimes diferentes requerem teste de paridade. A API independente permanece em localhost e não é exposta pelo deploy do site.

Use `contextForIntentApi(resume)` para enviar uma cópia sem o base64 da foto, mantendo o corpo abaixo de 64 KB. Essa cópia é somente para transporte: aplique as operações ao currículo original. Nunca persista a cópia nem exponha a chave da API no navegador.

## Aprovação

`lab/approve.py --android-report <arquivo>` registra aprovação completa, sem impedir testes experimentais ativos. O relatório físico deve identificar `model`, `physicalDevice`, `p95Ms`, `criticalErrors`, `tokenizerParityPassed` e `numericParityPassed`. Ambos os relatórios precisam de `totalMemoryMeasured=true` e `failureRecoveryPassed=true`. O teste desktop agora mede o conjunto de processos do Chrome e recuperação após download interrompido; falta real de memória e Android físico continuam pendentes. Os assets usam um identificador derivado dos hashes do modelo, tokenizer, catálogo, treinamento e implementação da consulta para impedir combinações incompatíveis.

## Compatibilidade

Consulte [a revisão de operações naturais](docs/natural-completion-validation.md) para seleção de seção implícita, respostas curtas, negações, escolhas por período e métricas de conclusão. `issue`, `continued`, `focus` e o identificador opcional de tarefa ampliam o protocolo v2; a versão v1 mantém seu formato legado. A amostra FLEURS é somente para testes de recusa e não treina o modelo.

Não acrescentar metadados do motor a `ResumeData`: isso alteraria o hash de versões pagas. Manter `qrLinks` ausente quando vazio. Conversa com DeepSeek usa `mode=conversation` e descarta operações; geração usa `mode=generate`, limitada a resumo ou descrição de uma experiência existente. Chamadas antigas sem `mode` preservam o protocolo existente.

## Conversa, execução e regressão v2

`analysis.ts` compartilha a interpretação estrutural com atalhos, semântica e preenchimento inicial. Aproximações não revisadas de ação/campo oferecem escolhas; nomes, números e URLs não recebem correção automática. `natural.ts` preserva subcampos e IDs, distingue renomear de substituir, resolve referências, cópias, exceções e datas relativas em São Paulo. Idiomas novos exigem nível explícito, inclusive no seletor.

Slots ficam em memória, fora do currículo e do rascunho: sessão, revisão, seleção, último alvo, preferência de tratamento e pendências. Referências/pedidos expiram após cinco minutos. Alvos alterados manualmente são revalidados; campos independentes não apagam dados já fornecidos. Botões de esclarecimento pertencem ao pedido/sessão; botões de desfazer continuam disponíveis pelo ID do histórico.

`ResumeJournal` registra diferenças de até 20 pedidos, com origem por campo/item, grupos dependentes e ordem. Desfazer projeta a restauração e valida capacidade, IDs, datas e QR antes de gravar. Edições manuais posteriores, inclusive com o mesmo valor, são preservadas. A origem anterior é restaurada para desfazer em sequência. Todas as gravações no fluxo passam pelo gateway; respostas de importação, geração ou interpretação antigas não sobrescrevem outro currículo.

O card registra resultado, pendências, conflitos e versões. “Errou” permite guardar voluntariamente frase, resultado esperado e categoria, somente nesta aba. Esses exemplos têm exportação própria e são apagados ao limpar o teste ou vencer o acesso. Nenhuma coleta externa ou treinamento automático ocorre. As barras representam participação nos pedidos, nunca certeza semântica.

Regressão: `test:intent-regression39`, `test:intent-robustness` (600 mensagens, 200 críticas, comparação do currículo completo), `test:intent-api`, `test:intent-languages`, `test:intent-languages:browser`, `test:intent-visible` (100 respostas visíveis aquecidas). O conjunto congelado de classificação permanece separado; `INTENT_CATALOG_V2=1` valida a consulta v4 em `intent-model-browser-tests.mjs`, e a execução sem essa variável preserva a avaliação histórica. Relatórios incluem denominadores e cobertura: precisão observada não garante resultados fora da amostra. Android físico, pressão real de memória e voz simultânea dependem de validação no aparelho.
