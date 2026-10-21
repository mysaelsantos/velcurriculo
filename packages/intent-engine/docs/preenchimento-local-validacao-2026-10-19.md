# Preenchimento local: implementação e limites

Registro histórico da primeira implementação. O checkpoint descrito abaixo foi substituído pela [versão 2, ativa como experimento local](preenchimento-local-v2-validacao-2026-10-19.md). Os resultados iniciais foram preservados para comparação.

19/10/2026. Direção escolhida pelo usuário: totalmente local, inclusive o modelo de interpretação. Não há chamada a DeepSeek ou outro provedor no novo caminho de extração. As funcionalidades anteriores de conversa e geração de texto são independentes.

## O que está implementado

`src/extraction.ts` introduz um contrato comum: campo, valor literal, posições na mensagem original, referência a item, sujeito e afirmação/negação/condição/pergunta. A gramática declarativa usa o catálogo para todos os destinos cobertos. O exemplo das imagens resulta em `jobTitle = "analista"`.

O campo explicitamente declarado tem prioridade sobre a etapa aberta e sobre a última edição. Uma frase estruturada desconhecida não é automaticamente consumida como endereço, nome ou empresa pendente. Resumos e descrições continuam aceitando prosa. Ambiguidades solicitam esclarecimento; declarações sobre terceiros não atualizam os dados do usuário.

`compileExtractedValue` converte evidências em operações do executor existente. IDs são resolvidos pelo código a partir dos itens existentes. Datas do mesmo item são compiladas juntas antes da validação. Validações de conteúdo, conflitos, execução atômica e desfazer continuam sendo aplicadas. O contrato não autoriza inventar dados ou reescrever fatos.

`services/velLocalExtraction.ts` e `workers/velExtraction.worker.ts` fornecem a integração para um modelo local aprovado: carregamento sob demanda, WASM com uma thread, assets locais, limite de tokens, alinhamento com UTF-16, validação do manifesto/pesos, cancelamento, descarte de respostas antigas e liberação por inatividade. Não existe fallback para API externa. O checkpoint atual tem `enabled: false`; solicitações continuam pelas regras e pelo esclarecimento, sem baixar seus pesos.

## Auditoria das regras

Mesmas 199 frases sintéticas, repetidas em contextos diferentes: 1.424 execuções. O relatório inicial permanece congelado em `validation/all-fields-audit-baseline-2026-10-19.json`.

| Resultado | Antes | Depois |
| --- | ---: | ---: |
| Currículo final exatamente esperado | 363 | 1.072 |
| Nenhuma alteração, conforme esperado | 346 | 352 |
| Alteração esperada não realizada | 536 | 0 |
| Gravação incorreta | 179 | 0 |

Esta é uma suíte de regressão utilizada durante o desenvolvimento. Não demonstra compreensão de qualquer frase nova nem precisão em usuários reais. São 28 destinos com casos positivos; foto/upload e toda a variedade de QR não são cobertos positivamente nesta bateria.

`test:intent-extraction` verifica adicionalmente evidência literal, Unicode, campos pendentes diferentes, rejeição de valores inventados, terceiros, ambiguidades de listas, prosa e datas atômicas. Os planos fornecidos manualmente nesses testes validam o contrato, não a inteligência do modelo.

No Chrome, o caso das imagens passou em larguras 390 e 1.440: correção após despedida, confirmação com valor extraído, desfazer, prioridade sobre o último nome, ambiguidade e texto desenhado no currículo. Foram bloqueadas saídas externas e observadas zero chamadas a provedores.

## Experimento neural realizado — reprovado

Não foi treinado um modelo de linguagem do zero. Foi adaptado o encoder MiniLM multilíngue já disponível no projeto, com ajuste das quatro últimas camadas e uma cabeça de extração de trechos BIO. Treinamento e inferência foram locais, usando somente exemplos sintéticos.

| Item | Resultado |
| --- | --- |
| Treino / calibração / avaliação | 2.860 / 196 / 397 frases |
| Épocas / seed | 6 / 771 |
| Encoder | `ptbr-slots-532b73cf6a38d65a` |
| Pesos ONNX quantizados | 34.802.658 bytes |
| Cabeça de extração | 2.068.476 bytes |
| Limiar escolhido na calibração | 0,99 |
| Trechos propostos na avaliação quantizada | 54 de 397 mensagens |
| Propostas com trechos incorretos | 8 das 54 |
| Mensagens exatamente classificadas, inclusive recusas | 274 de 397 |
| Alterações positivas omitidas | 115 |
| Estado | Desativado |

A separação usa valores e construções diferentes, mas famílias dessa avaliação já foram inspecionadas nos experimentos anteriores. Portanto, é uma avaliação de desenvolvimento, não um teste cego. A decisão considera extração de trechos; não substitui a avaliação completa de campo/item/valor e currículo final.

Um limiar alto não garantiu correção. A amostra sintética restrita e a baixa cobertura não justificam colocar o checkpoint para preencher currículos. Experimentos anteriores com encoder congelado também não atingiram os critérios.

A paridade CPU/Chrome foi verificada em 40 mensagens, incluindo cinco com extração aceita. Os trechos foram iguais, com zero chamadas externas. O teste também verificou cancelamento durante carregamento e ausência de download dos pesos quando desativado. P95 observado de inferência na última execução: aproximadamente 178 ms no Chrome headless deste computador, excluindo carregamento inicial. Não é medição de memória completa nem validação em Android físico. A habilitação usada pelo teste é uma interceptação isolada do manifesto no navegador; o arquivo do projeto continua desativado.

## Reproduzir

Use o ambiente CPU definido em `lab/requirements.txt` e os checkpoints locais preparados pelo laboratório original. Não há download durante estes scripts de treino/inferência; o ambiente e o modelo-base precisam existir previamente.

```powershell
# Gera corpus determinístico; sem essa opção, executa também o experimento congelado.
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/train_extraction.py --dataset-only
# Ajusta quatro camadas, exporta ONNX, quantiza e avalia; não força aprovação.
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/finetune_extraction.py
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/parity_extraction.py
npm run test:intent-extraction
npm run audit:intent-all-fields -- --strict
# Com servidor Vite local e PLAYWRIGHT_MODULE_PATH configurado:
npm run test:intent-extraction:browser
npm run test:intent-role-corrections:browser
npm run typecheck
npm run build
```

Corpus, relatórios completos e pesos ficam em `artifacts/intent-engine/extraction` e `public/models/vel-intent`, ignorados pelo Git. `validation/local-extraction-2026-10-19.json` registra resultados e hashes no código versionável. O empacotamento de deploy inclui os assets referidos pelo manifesto e verifica hashes; nenhum deploy foi realizado.

## Trabalho necessário para habilitar um modelo

Ampliar a diversidade de frases e contextos anotados, incluindo frases implícitas, negativas, condicionais, múltiplos itens e transcrições de voz. Os exemplos de falhas exportados voluntariamente pelo usuário podem orientar a anotação local; não há coleta ou treinamento automático. Reservar um novo conjunto independente antes do próximo ciclo para medir o currículo completo, cobertura e gravações incorretas. Avaliar também celular físico, memória, carregamento interrompido e latência. O ajuste de limiares não substitui essas validações.
