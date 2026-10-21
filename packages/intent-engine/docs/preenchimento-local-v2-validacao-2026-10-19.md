# Extrator local v2 ativo

19/10/2026. A pedido do usuário, o modelo está **ativo no projeto local**, como experimento com validação antes de gravar. Não houve deploy. O preenchimento não chama DeepSeek ou outro provedor, mesmo com a opção de IA externa desligada.

A [revisão posterior do motor](revisao-motor-local-2026-10-19.md) mantém estes pesos e documenta as correções de integração, referências, Unicode e recuperação. Consulte-a para os comandos atuais de revalidação; a seção de treino abaixo registra o experimento original.

## O que mudou e por quê

O primeiro modelo procurava apenas os limites do valor, usando três rótulos BIO. Podia fragmentar nomes de instituições e cargos. Também havia um erro no gerador: `text.index(value)` confundia valores curtos como a CNH “A” com um artigo no início da frase. O corpus novo usa marcadores de posição para evitar essa ambiguidade.

O novo treino adapta as quatro últimas camadas do encoder local e aprende 57 rótulos: fora de valor e início/continuação de cada um de 28 destinos. Usa 6.518 exemplos sintéticos, quatro épocas e seed 77422. O corpus separa 276 mensagens de calibração e 774 de avaliação. Inclui pedidos antes e depois do valor, correções, múltiplos campos, frases de identidade/contato e casos sem autorização para alterar dados.

A decodificação separa a decisão sobre limites da decisão sobre o tipo do campo: agrega probabilidades BIO e combina os tipos ao longo do trecho. Um tipo pouco confiável pode ser resolvido por um campo declarado literalmente; sem declaração, é necessário um tipo neural confiável. Divergências fortes entre tipo e campo explícito são recusadas. Isso não é uma medida garantida de certeza.

Trechos contíguos compatíveis podem ser unidos quando só existe espaço entre eles. Pedaços de palavras, conteúdo inventado, campos fora do catálogo, intervalos inválidos, sujeitos de terceiros, perguntas, negações e condições não autorizam preenchimento. Pedidos com outro campo omitido são mantidos pendentes. A compilação resolve IDs existentes e valida o currículo inteiro, mantendo o desfazer.

A revisão também fechou caminhos antigos que podiam gravar uma frase inteira antes de consultar o modelo: respostas estruturadas durante outra pendência, perguntas consumidas como resumo, invocações sobre terceiros e correções de um curso existente interpretadas como criação de outro curso. A conjunção “e” em valores como “Engenheiro de Segurança do Trabalho e Meio Ambiente” continua sendo literal.

O funcionamento de classificação e alinhamento de subtokens se apoia no [guia oficial de classificação de tokens do Transformers](https://huggingface.co/docs/transformers/tasks/token_classification). A decisão de execução e as proteções descritas aqui são código específico do projeto.

## Resultado observado e cobertura

O modelo quantizado é `ptbr-slots-4e03ecbdb6f6ea45`, com 34.802.658 bytes de encoder e 2.189.203 bytes na cabeça ativa. Os pesos ficam nos assets locais, com nomes derivados de hashes, manifesto e licenças. O limiar BIO 0,8 foi escolhido pela calibração do currículo final; o tipo implícito usa limiar 0,7. Esses valores são critérios de aceitação, não promessas de precisão.

Cada uma das 774 frases foi executada sem pendência, com endereço pendente e com resumo pendente: **2.322 execuções**. Há 530 frases que realmente exigem mudança, 16 pedidos cujo valor já estava no currículo e 228 frases negativas/conversacionais. Os números abaixo são por contexto, dividindo por três os totais registrados.

| Caminho | Mudanças completas corretas / 530 | Gravações incorretas observadas | Mudanças não realizadas |
| --- | ---: | ---: | ---: |
| Regras após a revisão | 116 | 0 | 414 |
| Modelo com validadores, isoladamente | 114 | 0 | 416 |
| Regras e modelo no fluxo combinado | 184 | 0 | 346 |

O modelo acrescentou **68 casos** ao caminho de regras revisadas. O fluxo combinado cobre aproximadamente **34,7%** das mudanças necessárias nesta amostra de construções novas e difíceis; nos demais casos, o currículo fica intacto e a conversa pode pedir esclarecimento. Zero gravações incorretas nesta amostra não significa compreensão universal ou precisão de 100% em produção. A cobertura ainda é baixa e precisa melhorar.

As famílias de avaliação foram escritas antes do treino e não entraram nos pesos. Porém, os validadores e regras foram refinados durante a análise desses exemplos. Portanto, este é um resultado de desenvolvimento, não uma avaliação cega de generalização. Nenhum dado real de usuário foi coletado ou enviado para treinamento.

A regressão anterior de 199 frases / 1.424 execuções continua com 1.072 preenchimentos exatos, 352 recusas esperadas e zero gravações incorretas. Ela é uma bateria conhecida durante o desenvolvimento e está separada dos números acima.

No Chrome headless, 60 mensagens tiveram os mesmos trechos e tipos que a CPU quantizada. Cancelamento durante carregamento e a política de manifesto desativado também foram verificados. P95 de inferência na execução original de laboratório: aproximadamente 232 ms, excluindo download/preparação inicial; medições posteriores ficam no relatório versionável. Não há validação em Android físico nem medição completa de memória.

O chat real foi testado em larguras de 390 e 1.440 pixels, com o manifesto efetivamente ativo e a IA externa desligada. Com o card de endereço aberto, “Quem quiser me telefonar deve ligar para 71999887766.” atualizou o telefone e preservou o endereço. Desfazer restaurou o telefone anterior; uma correção em frase atualizou o endereço; uma negação preservou o nome. Pelo menos uma edição visível foi marcada como semântica em cada largura, sem chamadas ao provedor e sem erros de página.

## Reproduzir

Reutiliza o ambiente CPU de `lab/requirements.txt` e o checkpoint-base já preparado em `artifacts/intent-engine/candidate-32768`. Os scripts usam arquivos locais e modo offline.

```powershell
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/extraction_corpus_v2.py
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/finetune_extraction_v2.py
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/predict_extraction_v2.py --split calibration --grid
Get-ChildItem artifacts/intent-engine/extraction/v2 -Directory -Filter calibration-t* | ForEach-Object {
  node --import tsx scripts/intent-extraction-evaluate.ts $_.FullName
}
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/select_extraction_v2.py
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/predict_extraction_v2.py --split test --threshold 0.8
node --import tsx scripts/intent-extraction-evaluate.ts artifacts/intent-engine/extraction/v2 --predictions artifacts/intent-engine/extraction/v2/test-predictions.json --strict --compare-rules
# Com Vite ativo e PLAYWRIGHT_MODULE_PATH definido:
$env:INTENT_EXTRACTION_MANIFEST='artifacts/intent-engine/extraction/v2/candidate-manifest.json'
npm run test:intent-extraction:browser
Remove-Item Env:INTENT_EXTRACTION_MANIFEST
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/activate_extraction_v2.py
npm run test:intent-extraction:flow
npm run test:intent-extraction
npm run audit:intent-all-fields -- --strict
npm run typecheck
npm run build
```

`activate_extraction_v2.py` verifica os hashes, a avaliação do currículo final, a paridade no navegador e a cobertura mínima observada. Define `enabled: true` e mantém `experimental: true` e `physicalAndroidValidated: false`. Não altera o serviço de conversa ou geração e não publica o site.

Os relatórios completos estão em `artifacts/intent-engine/extraction/v2`. O resumo versionável, incluindo hashes e denominadores, fica em `validation/local-extraction-v2-2026-10-19.json`. A avaliação crua inicial do decodificador de 57 classes permanece em `report.json`; a política efetivamente usada é registrada em `calibration-selection.json` e `execution-report.json`.
