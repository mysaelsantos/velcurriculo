# Revisão da preparação automática — 09/10/2026

A revisão cobre o agendamento da preparação, ciclo de vida do serviço/worker, falhas e recuperação de cache. Pesos, catálogo, limiares, estrutura do currículo, política de IA externa e modelo de voz não foram alterados.

## Problemas reproduzidos antes da correção

| Caso | Falha observada | Correção |
| --- | --- | --- |
| Banco válido entregue depois de 6 s | O timeout de 5 s rejeitava a preparação | Um limite de 30 s para carregar e validar manifesto/banco, com AbortController compartilhado |
| Manifesto entregue após encerrar o motor | Estado voltava a loading apesar do encerramento | Abort do fetch e validação do ciclo após cada await; respostas antigas não publicam estado |
| Encerrar e preparar novamente | Medições permaneciam ready e mantinham o gatilho antigo | Encerramento normal reinicia medições de carga, preservando os pedidos do chat |
| Construtor do Worker lança erro | Estado permanecia loading | Erro explícito e nova preparação disponível |
| Mensagem de um worker anterior | Podia marcar a preparação atual como ready | Mensagens e erros aceitos apenas do worker e ciclo atuais |
| Erro de entrada num modelo pronto | Pedido inválido tornava todo o motor indisponível | Worker distingue erro de entrada de falhas fatais de inicialização/inferência |
| ONNX inválido salvo em CacheStorage | Tentativas seguintes reutilizavam o arquivo ruim | Remove apenas os arquivos do modelo que falhou; cache da voz é preservado |
| Condições mudam entre idle e a microtask | Preparação iniciava sem a condição originalmente exigida | Nova checagem imediatamente antes de preparar, conservando a assinatura para reagendar |

O teste real do ONNX demonstrou ainda que excluir o cache não recupera uma primeira sessão WASM rejeitada no mesmo worker. A implementação instalada de Transformers.js 3.8.1 guarda `wasmInitPromise`; após uma rejeição, novas sessões aguardam essa mesma promessa. O serviço encerra o worker em falhas fatais, para que uma preparação explícita use um runtime novo. Falhas de inferência também encerram o worker, pois `webInferenceChain` pode permanecer rejeitada. Uma entrada acima de 128 tokens não reinicia o runtime nem apaga seu cache.

Falhas não iniciam loops de tentativas automáticas. Regras e cards continuam disponíveis. O diagnóstico preserva os tempos e o motivo em falhas; um encerramento normal limpa somente as medições de carga. O próximo carregamento recebe seu próprio gatilho e cronômetro.

## Evidências e execução

`artifacts/intent-engine/lifecycle-before.json`, `cache-before.json` e `scheduler-review-before.log` registram as reproduções na implementação anterior. Os resultados da versão corrigida são gravados por:

- `npm run test:intent-preload`: regras do agendamento, condição que muda antes da microtask e cancelamento.
- `npm run test:intent-lifecycle`: serviço real servido pelo Vite, fetch/worker controlados, incluindo postMessage, timeout, mensagens tardias e nova instância após erro fatal. Requer um dev server; `INTENT_LIFECYCLE_ORIGIN` permite configurar a origem (padrão 127.0.0.1:3018).
- `npm run test:intent-cache`: Transformers.js/ONNX reais, arquivo corrompido, nova tentativa, preservação do cache de voz e entrada excessiva seguida de inferência válida. Usa preview/produção; `INTENT_TEST_ORIGIN` configura a origem.
- `npm run test:intent-preload:browser`, `test:intent-browser` e `test:intent-diagnostics`: integração, cache, regras durante download, edição/desfazer e controle de IA externa.

Os testes usam dados sintéticos e interceptam as APIs externas. Os relatórios versionados ficam em `validation/preparation-review.json`. Testes com viewport de celular não representam validação em Android físico.

Referências: [Worker.terminate](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate), [API de cache do Transformers.js](https://huggingface.co/docs/transformers.js/v3.0.0/en/api/env). O comportamento das promessas de WASM foi conferido no código da versão instalada, em `node_modules/@huggingface/transformers/src/backends/onnx.js`; a limpeza utiliza o cache e os caminhos usados em `src/utils/hub.js` dessa mesma versão.
