# Teste de Whisper Tiny FP16

O teste usa `onnx-community/whisper-tiny`, revisão `ff4177021cc41f7db950912b73ea4fdf7d01d8e7`, encoder e decoder mesclado FP16, Transformers.js 3.8.1 e os arquivos JS/WASM correspondentes já instalados. Pesos: 76.113.088 bytes; tokenizer, configurações e runtime acrescentam download e memória.

## Usar no site

- `?ui=vel&voz=local&vozModelo=tiny-fp16`: somente reconhecimento local. Falta de WebGPU/`shader-f16`, erro de download, timeout ou falha de execução não enviam o áudio ao Groq.
- `?ui=vel&voz=misto&vozModelo=tiny-fp16`: começa com Tiny; incompatibilidade ou falha podem usar o backend Groq existente, com aviso visível.
- `?ui=vel&voz=servidor`: Groq. O servidor continua sendo o padrão para visitas sem escolha anterior.

A escolha é lembrada no navegador. Envie `270725` no chat e abra **Modo desenvolvedor → Teste de voz**: o card oferece as três opções e tempos de preparação e última transcrição. Ele fica dentro do painel existente, sem aparecer automaticamente sobre a conversa, inclusive com `voz=local` na URL. Abrir o card não liga o microfone nem baixa pesos. O acesso depende da sessão autorizada de desenvolvedor; ao expirar, os controles são bloqueados.

Trocar a opção encerra captura e invalida resultados pendentes. Clique em **Voltar à conversa para testar** e ligue novamente o microfone; depois reabra as ferramentas para conferir os tempos, que permanecem nesta aba. A troca não recarrega o site nem altera o currículo. O painel observa a chamada existente, sem criar outra sessão de captura.

O download começa ao ligar o microfone no modo local/misto com GPU compatível. O cache dos arquivos é reutilizado; a preparação do modelo em memória ainda acontece em cada sessão. No teste Tiny, parciais estão desabilitadas: a transcrição de cada fala fechada pela pausa segue pelo fluxo atual de comandos, sem confirmação genérica adicional. Isso elimina competição com retranscrições da janela acumulada durante a fala. Captura, segmentação, negações e cancelamento permanecem cobertos pela regressão existente.

Preparação conta carregamento e inicialização do backend. Transcrição final conta o pedido ao backend, incluindo espera na fila e inferência/rede. Esses tempos não incluem a pausa que fecha a fala, o interpretador ou a edição visível. São medições da aba, limitadas a 100 registros, sem áudio, frases nem dados do currículo; não são enviadas automaticamente. Groq e Tiny são identificados separadamente.

As rotas, credenciais, modelo Groq, validação acústica e política de requisições do servidor não foram modificados. DeepSeek para geração/conversa é independente da preferência de reconhecimento de áudio. Misto significa fallback de transcrição, sem mandar cada áudio aos dois motores para comparar.

O perfil legado Base GPU também pode ser selecionado por `vozModelo=base`; o seletor do card volta ao Tiny ao trocar um modo. Não há seleção arbitrária de repositórios via URL.

## Validação

- `npx tsx scripts/voice-tiny-tests.ts`: 19 casos de preferências, armazenamento bloqueado, FP16/GPU ausente, cancelamento, configuração do worker, falhas locais sem rede, fallback misto e estado compartilhado do diagnóstico.
- `node scripts/voice-tiny-browser.mjs`: painel em 390 e 1440 px, troca com chamada ativa, aviso de incompatibilidade e ausência de chamadas externas na fixture simulada.
- `node scripts/voice-tiny-browser.mjs --real`: adicionalmente carrega os ONNX FP16 reais e transcreve três WAVs PT-BR locais em `artifacts/voice-tiny/{name,age,skill}.wav`. Usa `VOICE_TEST_ORIGIN` e `PLAYWRIGHT_MODULE_PATH` quando necessários. A máquina precisa de WebGPU FP16 real; o script não simula o suporte nesta etapa.
- Reexecutar `test:voice`, `test:voice:conversation`, `test:voice:silence`, `test:voice:browser`, tipos e build.

Primeira execução real em 10/10/2026, Chrome desktop / AMD RDNA-2: preparação 30,52 s, três inferências 4,55 s, 0,95 s e 0,93 s. Áudio sintético produzido localmente com System.Speech / Microsoft Maria Desktop, 16 kHz mono. Saídas brutas: “Múdio o nome para Marcos Santos.”; “Coloque a idade como 23 anos.”; “Remove a habilidade foto-shop.” Dois dos três alvos literais foram reconhecidos. A execução inicial que exigia todos os alvos literais falhou, como deveria; essa falha está documentada. O smoke de carregamento/transcrição é separado da avaliação de qualidade e relata diferenças sem aprová-las como acertos.

Esse pequeno teste demonstra funcionamento dos grafos e revela erros para investigação. Não certifica qualidade do português brasileiro, precisão de edição, silêncio com microfone físico ou desempenho Android. O relatório bruto fica em `artifacts/voice-tiny/real-report.json`; preserve comparações por gravação e transcrição antes de adaptar o modelo ou normalizar palavras. O teste opt-in permanece disponível para avaliar essas limitações no aparelho.

Uma segunda execução com navegador de teste novo mediu preparação 25,67 s e inferências 1,44 s, 0,55 s e 0,57 s. As saídas brutas permaneceram iguais. No interpretador com dados sintéticos, a idade foi alterada corretamente; nome e remoção de Photoshop não foram aplicados. Nenhuma das três gravações causou gravação errada, mas somente uma concluiu a edição pretendida. A palavra “Marcos Santos” presente na transcrição não significa que o comando foi compreendido. Esses resultados reforçam a necessidade de comparar tarefas concluídas, além de palavras e tempos.
