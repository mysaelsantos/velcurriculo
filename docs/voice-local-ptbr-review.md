# Revisão do motor de voz local em PT-BR

Pesquisa e inspeção realizadas em 10 de outubro de 2026. Base do código: `5d3e79de318c82024d4cc113c95263305ab74370`. As mudanças de pagamento em outras frentes não foram alteradas.

Esta revisão não implementa um novo reconhecedor, não baixa pesos, não treina modelos e não publica mudanças. A sonda executada consulta pequenos arquivos JSON e roda apenas o pré-processador instalado. Os resultados abaixo distinguem observações locais, informações dos autores e propostas ainda não medidas.

## Decisão recomendada

Construir uma camada própria de voz local que permita comparar Whisper Tiny e Base em WebGPU e CPU/WASM, melhorar primeiro a captura/segmentação/fila e adaptar depois o modelo vencedor com áudio brasileiro. A redução de vocabulário deve ser um experimento posterior. Ela não substitui a adaptação acústica nem assegura velocidade durante a fala.

Não há vencedor certificado para o Android do usuário. Um modelo especializado pode melhorar palavras do domínio e ainda piorar nomes inéditos, sotaques, números ou fala livre; esses grupos precisam de avaliações separadas. Modelos e exemplos de terceiros são candidatos, não resultados obtidos no VelCurrículo.

## Evidências do sistema atual

| Evidência no código | Consequência e abordagem proposta |
| --- | --- |
| `services/voice/voiceMode.ts`: servidor é o padrão; modo local verifica um adaptador WebGPU, sem medir transcrição | Existência de GPU não certifica velocidade. Comparar a mesma gravação no navegador e registrar inicialização, fila e inferência separadamente |
| `services/voice/localBackend.ts`: usa `onnx-community/whisper-base`; carregamento é WebGPU; ramo WASM do worker não é selecionado por esse backend | Acrescentar perfis explícitos e versões testadas, em vez de afirmar que o modo atual já adapta o modelo ao processador |
| `DictationSession.maybeRequestPartial`: começa com 0,9 s de áudio, admite nova parcial após avanço de 0,5 s e mantém uma parcial por vez | Cada pedido retranscreve uma fotografia da fala acumulada. Regular frequência pelo custo observado; parciais são apresentação, não autorização de edição |
| `workers/whisperStream.worker.ts`: uma fila serial para todas as inferências | Uma parcial já iniciada pode atrasar o final que chega depois. Invalidar o token oculta o resultado antigo, mas não interrompe seu cálculo. Priorizar finais pendentes, descartar trabalho obsoleto antes de iniciá-lo e medir a inferência em andamento; não presumir cancelamento instantâneo |
| Pré-processador da versão instalada 3.8.1: entradas de 1, 6 e 15 s produziram o mesmo tensor `[1,80,3000]` | O caminho atual preenche a janela acústica para 30 s. Diminuir apenas o intervalo das parciais aumenta trabalho repetido. Alterar a janela exige compatibilidade dos grafos/posições, exportação e avaliação; não basta trocar `chunk_length_s` |
| `DictationSession.cleanup`: termina o worker ao encerrar o ditado | Cache de download não mantém pesos já preparados na GPU. Avaliar retenção curta do motor sem manter o microfone aberto, com limite de memória, expiração e liberação em segundo plano |
| `switchToServer` é chamado se preparação ou transcrição local falhar | Um modo **somente local** precisa proibir fallback de rede. No modo misto, permitir servidor conforme a preferência escolhida e informar a troca |
| Segmentador baseado em energia e detecção de ruído estacionário; pausa padrão de 700 ms | Comparar detector neural com as proteções atuais. Cortar a pausa indiscriminadamente pode executar uma frase antes de sua correção ou negação |

A sonda não mediu inferência, taxa de erro, consumo de bateria nem latência Android. A hipótese de atraso pela fila está sustentada pelo fluxo de execução; seu tamanho ainda precisa ser medido.

## Tamanho dos pesos: correção das estimativas

Soma exata dos arquivos encoder + decoder mesclado, consultada nos metadados das revisões abaixo. MB é decimal, com 1 MB = 1.000.000 bytes. Os valores excluem tokenizer, configuração, JavaScript/WASM e memória de execução.

| Modelo | Perfil de arquivos | Bytes | MB |
| --- | --- | ---: | ---: |
| Tiny | encoder q8 + decoder q8, candidato WASM | 40.844.231 | 40,84 |
| Tiny | encoder fp32 + decoder q4, receita WebGPU atual | 119.618.694 | 119,62 |
| Tiny | encoder fp16 + decoder fp16, candidato GPU | 76.113.088 | 76,11 |
| Base | encoder q8 + decoder q8, candidato WASM | 76.894.629 | 76,89 |
| Base | encoder fp32 + decoder q4, configuração local atual | 206.070.497 | 206,07 |
| Base | encoder fp16 + decoder fp16, candidato GPU | 146.060.430 | 146,06 |

O Base da configuração atual fp32/q4 corresponde a cerca de 196,52 MiB. A referência antiga de aproximadamente “197 MB” misturava unidades. A estimativa de 41 MB para Tiny é válida para aqueles pesos q8, mas não para a receita WebGPU usada hoje. Neste conjunto de arquivos, o decoder q4 é maior que o q8; o rótulo da quantização não determina sozinho o tamanho do pacote.

Os perfis fp16 são candidatos adicionais para GPUs compatíveis, com kernels e precisão ainda por validar no navegador instalado. O Tiny fp16 tem pacote menor que a receita atual Tiny fp32/q4. Isso sustenta incluí-lo no comparador, sem concluir que carregará ou transcreverá melhor em todos os aparelhos.

Revisões: Tiny `ff4177021cc41f7db950912b73ea4fdf7d01d8e7`; Base `1846881b6b3a3024392c1eea3ad983695bc23925`.

Fontes: [arquivos Tiny](https://huggingface.co/onnx-community/whisper-tiny/tree/ff4177021cc41f7db950912b73ea4fdf7d01d8e7/onnx), [arquivos Base](https://huggingface.co/onnx-community/whisper-base/tree/1846881b6b3a3024392c1eea3ad983695bc23925/onnx). Sonda reproduzível em `artifacts/voice-local-review/probe.mjs`, resultado em `artifacts/voice-local-review/report.json`. A hash registrada do pré-processador é da configuração JSON serializada, não dos bytes originais do arquivo remoto.

## Projetos e modelos encontrados

| Candidato | Evidência publicada | Papel recomendado |
| --- | --- | --- |
| [Whisper em Transformers.js 3.8.1](https://huggingface.co/docs/transformers.js/v3.8.1/guides/dtypes) | Quantização por módulo; documentação alerta para sensibilidade do encoder | Primeiro comparador, pois já está integrado. Avaliar cada combinação no aparelho; q8 não é substituição certificada da receita GPU |
| [whisper.cpp / WASM](https://github.com/ggml-org/whisper.cpp/blob/master/examples/whisper.wasm/README.md) | Execução no navegador, SIMD e suporte a Tiny/Base; implementação própria | Comparar CPU com a mesma entrada. O desempenho publicado em CPU moderno não certifica celular. Exige outros artefatos e conversão dos pesos; não reutiliza automaticamente ONNX |
| [Whisper Tiny PT de dominguesm](https://huggingface.co/dominguesm/whisper-tiny-pt) | Ajustado com Common Voice 11; card relata WER de 29,9844% na avaliação; licença declarada CC BY 4.0 | Candidato de laboratório, com documentação incompleta de limitações. Precisamos exportar e comparar no nosso teste |
| [Whisper Tiny português com dados filtrados](https://huggingface.co/yuriyvnv/whisper-tiny-high-mixed-pt/blob/main/README.md) | Autor relata WER 29,33% em Common Voice 17 e 44,18% em MLS; Apache 2.0 | Mostra que especializar Tiny não garante precisão alta. O ganho informado de 1,39 ponto é contra outra configuração ajustada em Common Voice, não contra nosso Base atual |
| [Vosk PT pequeno](https://alphacephei.com/vosk/models) | Download 31 MB; WER publicado 68,92% em CORAA e 32,60% em Common Voice; Apache 2.0 | Comparador de baixo download, sem assumir que atende nomes e fala livre. Avaliar integração WASM separadamente do suporte Android nativo |
| [Moonshine Voice](https://github.com/moonshine-ai/moonshine/blob/main/docs/models/available-models.md) | Modelos de reconhecimento contínuo e biblioteca JavaScript/WASM; lista consultada não inclui STT em português | Referência arquitetural. Suporte a português em síntese de voz não demonstra suporte no reconhecimento. Não é substituto PT-BR pronto nesta revisão |
| [Sherpa-ONNX / WASM](https://k2-fsa.github.io/sherpa/onnx/wasm/hf-spaces.html) | Demonstrações oficiais de reconhecimento contínuo no navegador | Runtime para avaliar se houver modelo PT-BR pequeno compatível; as demonstrações consultadas são de outros idiomas, não validação de português |
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) e [adaptação TAGARELA](https://huggingface.co/alefiury/parakeet-tdt-0.6b-v3-ptBR-TAGARELA-onnx) | Família de 600 milhões de parâmetros, português e adaptação brasileira disponível; a conversão consultada inclui dados externos do encoder de 2,44 GB | Referência de qualidade ou avaliação em máquina forte. O ONNX de 41,8 MB depende daquele arquivo `.data`; não é um motor completo de 41,8 MB |
| [Distil-Whisper Large v3 PT-BR](https://huggingface.co/freds0/distil-whisper-large-v3-ptbr) | 0,8 bilhão de parâmetros e WER declarado 8,221% na validação Common Voice 16 | Possível referência/professor para treinamento, após reprodução. O nome “distil” não significa tamanho adequado ao navegador mobile |

WER é taxa de erro de palavras, não probabilidade de uma edição correta. Números de datasets, splits, normalizações e máquinas diferentes não formam uma classificação comparável. Os resultados da tabela são dos autores, não reproduzidos nesta etapa.

## Como especializar sem perder informação

1. Comparar os modelos originais e os ajustes portugueses existentes antes de treinar. Congelar teste próprio com falantes, sessões e famílias de frases ausentes do treino.
2. Ajustar o vencedor com áudio brasileiro transcrito e revisado: sotaques, voz baixa, microfones mobile, nomes, profissões, endereços, números ditados, correções e negações. Textos e sinônimos sozinhos não ensinam o reconhecedor a ouvir. O [guia de ajuste do Whisper](https://huggingface.co/blog/fine-tune-whisper) descreve treinamento com pares áudio/transcrição.
3. Misturar fala geral ao áudio do domínio e medir ambos. Evitar que o modelo aprenda a completar “Excel, CNH, WhatsApp” quando essas palavras não foram faladas. Dados sintéticos complementam treinamento, mas não substituem gravações reais na aprovação.
4. Considerar distilação se o modelo pequeno não atingir a precisão necessária. Transcrições automáticas de um professor precisam de revisão/filtro; podem propagar erros. Destilar para Tiny/Base diferentes do professor exige validar o treinamento, não apenas executar a conversão de um Distil-Large existente.
5. Comparar modelo ajustado em precisão original, exportado e quantizado. Assim fica claro qual etapa introduziu perda. Ajuste de domínio, por si só, não reduz tamanho ou tempo de inferência.
6. Só depois experimentar tokenizer/vocabulário menor. Whisper utiliza tokenizer BPE; o script Unigram do motor de intenção não é aplicável. Preservar bytes, caracteres, nomes inéditos, termos estrangeiros, tokens de idioma/tarefa/tempo, regras de merges e correspondência entre IDs e pesos. Remover tokens pode alongar a saída e tornar a geração mais lenta. A [pesquisa de tokenização para idiomas indianos](https://arxiv.org/abs/2412.19785) estuda outra técnica e outros idiomas; não certifica simples corte de vocabulário em PT-BR.

[FLEURS](https://huggingface.co/datasets/google/fleurs) pode apoiar uma avaliação externa. Common Voice e corpus brasileiros de fala espontânea complementam sotaques e situações, com versões/origens/atribuições registradas. O [TAGARELA](https://arxiv.org/abs/2603.15326) acrescenta fala de podcasts e rótulos automáticos; não tratá-los como transcrições humanas perfeitas. Não coletar áudio das sessões nem enviar exemplos de usuários automaticamente.

## Pipeline proposto

`AudioWorklet existente → segmentação validada → motor ASR local → transcrição final → motor de intenção → executor existente`

O modo somente local se refere ao reconhecimento do áudio. Conversa, geração ou revisão de texto pelo DeepSeek continuam governadas pelas preferências existentes e pela autorização do pedido; não devem receber áudio por causa de uma falha do reconhecedor. Pagamento e outras funções de rede também continuam independentes.

- Comparar [Silero VAD](https://github.com/snakers4/silero-vad), com referência de integração em [ricky0123/vad](https://github.com/ricky0123/vad), mantendo a captura atual e sem abrir outro microfone. VAD identifica fala, não a identidade ou intenção do usuário: TV e pessoas ao fundo continuam casos de teste.
- Manter pre-roll e fim de fala calibrados. Testar “sim”, “não”, “é 24”, pausas naturais e “mude ... não, espere”. Preservar a montagem atômica das falas longas e os cortes de transporte atuais.
- Separar hipótese parcial de resultado final. Mostrar revisões sem duplicar palavras; nenhuma parcial grava dados. Finais validados seguem diretamente para execução quando o pedido é inequívoco, preservando a correção que retirou confirmações indiscriminadas.
- Medir e regular a frequência das parciais pelo aparelho; uma parcial cara não precisa ser repetida a cada meio segundo. Referências de streaming, como [WhisperStreaming](https://github.com/ufal/whisper_streaming) e [SimulStreaming](https://github.com/ufal/SimulStreaming), descrevem políticas úteis, mas suas implementações Python/GPU não são componentes prontos para nosso navegador. O primeiro já aponta o segundo como sucessor.
- Reutilizar worker/modelo por um período curto dentro do orçamento de memória. Encerrar captura imediatamente, ignorar retornos da sessão antiga e liberar inferência ao ir para segundo plano; reter pesos não autoriza manter o microfone aberto.
- Servir pacote próprio versionado, com revisões, hashes e licença; distinguir download frio, leitura do cache, compilação/inicialização e aquecimento. Preparar quando a pessoa escolher voz local e exibir progresso real. A preparação automática do motor de intenção não implica carregar centenas de MB de voz em toda visita.
- Não baixar todos os perfis para fazer a seleção inicial. Começar por um perfil conservador, medir e permitir mudança explícita; adaptar a cadência imediatamente. Falha do aparelho precisa resultar em aviso claro, sem envio de áudio no modo somente local.
- Compartilhar recursos com o interpretador sem executar cargas/inferências pesadas indiscriminadamente. Separar namespaces dos assets de runtimes diferentes. [ONNX Runtime](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html) exige correspondência entre JS/WASM; multithreading depende também de suporte e isolamento. Não ativar COOP/COEP global sem testar Pix, autenticação e exportação.

## Aprovação antes de substituir o caminho padrão

O comparador deve usar exatamente o mesmo áudio, segmentação e resultado esperado em cada modelo/runtime. Medir frio, cache, aquecido e uma chamada de dez minutos para captar aquecimento e degradação. Resultados de desktop, aparelhos nativos ou microfone simulado não aprovam Chrome no Android físico.

| Grupo | Métrica e condição proposta |
| --- | --- |
| Fala real | Pelo menos 600 falas, incluindo 150 críticas, com diversos falantes e aparelhos. Separar teste e calibração por falante/sessão, não apenas por frase |
| Valores críticos | Nome, grafia soletrada, telefone, idade, datas, negação e alvo corretos. Comparar valores exatos e currículo final, além de WER/CER |
| Fala livre | Resumo/relatos sem completar fatos; medir omissões, repetições e correções da hipótese |
| Sem comando do usuário | Silêncio, ruído estacionário, ventilador, música, TV e voz ao fundo. Zero alteração indevida no conjunto crítico; informar duração e composição do teste, sem prometer garantia universal |
| Desempenho | Primeiro texto provisório, tempo da pausa, fila, inferência final, interpretação e edição visível separados; p50/p95. Meta inicial de p95 até 2 s após a última palavra no Android físico, contando a pausa; meta ainda não alcançada nesta revisão |
| Continuidade | Microfone ativo, frases repetidas de verdade, sequência rápida, silenciar, encerrar/reabrir, aba oculta, troca de currículo, timeout e falha de GPU |
| Rede/memória | Modo somente local sem chamadas à API de transcrição; DeepSeek separado conforme preferência/tipo do pedido; perda de rede após cache; download interrompido; coexistência com modelo de intenção e exportação; memória de pico medida |

Precisão mínima de 99% em pelo menos 300 edições automáticas e nenhum erro de gravação crítico são critérios propostos para a cadeia inteira, não resultados do reconhecedor. Reportar também cobertura e esclarecimentos; evitar atingir a meta simplesmente deixando de executar quase todos os pedidos. Nos pedidos claros e completos, continuar aplicando diretamente. Nos casos realmente ambíguos, esclarecer só o dado faltante.

Ordem de execução recomendada: instrumentação/comparador → fila e segmentação → perfis locais e cache → adaptação PT-BR → quantização → redução opcional de vocabulário. Cada etapa precisa de comparação antes/depois; nenhuma estimativa de tamanho ou velocidade substitui o teste físico.
