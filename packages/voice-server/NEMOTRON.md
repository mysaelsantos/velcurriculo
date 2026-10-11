# Teste Nemotron no notebook

Laboratório isolado de transcrição PT-BR, sem alterar o currículo nem chamar o Groq.
O servidor Whisper anterior e o padrão Groq continuam disponíveis. Não é um deploy de produção.

Modelo NVIDIA Nemotron 3.5 ASR Streaming 0.6B Q8_0 (742 MB), revisão
`ea30d66debe3740a08b573244286791d423d6b3e`, SHA-256
`3fc991d3badad7277c11030a7519832cddaf2057aafed6d4b25147e953a070b1`.
Runtime oficial NeMo-Speech.cpp **0.2.0**, binários Windows x86_64 CPU e Vulkan,
verificados contra os checksums do release. Modelo OpenMDW-1.1; código Apache-2.0.
Arquivos grandes, token, relatórios e logs ficam em `artifacts/voice-nemotron`, ignorado pelo Git.

```powershell
npm run voice:nemotron:install
npm run voice:nemotron:cpu
npm run voice:nemotron:vulkan
npm run voice:nemotron:site
```

Abra **http://localhost:3020/?ui=vel**, envie **270725** na conversa e escolha
**Teste de voz → Nemotron 3.5 → Testar microfone com Nemotron**.
CPU é a opção inicial; Vulkan é selecionável para comparar a GPU AMD.
O card mostra resultados finais, uma prévia parcial e o tempo após o fim da fala.
As parciais do protocolo podem ser refinadas; o texto final é a referência de avaliação.
Fechar o card, cancelar preparação, expirar o acesso ou ocultar a aba encerra a captura.
Cada captura termina em 90 segundos. Os últimos 20 resultados ficam só na memória do card.

O microfone envia PCM16 mono 16 kHz pelo WebSocket, enquanto a pessoa fala.
Idioma fixo `pt-BR`, contexto de streaming de 320 ms, oito threads CPU.
O segmentador local valida a fala e fecha o turno após 700 ms de silêncio.
O resultado final exige um commit desse turno: uma resposta espontânea ou duplicada
do servidor não pode gerar uma frase. Trechos de ruído são descartados.
Não há correção automática de nomes nem execução de comandos neste laboratório.

Portas privadas: CPU `127.0.0.1:8775`, Vulkan `127.0.0.1:8776`.
O site do laboratório escuta somente loopback e usa um proxy restrito à origem
e à rota de transcrição; o token é adicionado no servidor e não aparece no JS.
O recurso é condicionado a DEV + `VITE_VEL_NEMOTRON_LAB=1`; preparar um build de produção
normal não ativa o laboratório. Os scripts não param processos existentes.
O runtime Vulkan pode demorar mais no primeiro aquecimento/compilação de shaders.
Consulte `/ready` antes de testar; processo iniciado não significa modelo pronto.

## Validação em 11/10/2026

Notebook Ryzen 7 5700U, 32 GB, AMD Radeon integrada, Windows.
Três áudios **sintéticos Microsoft Maria PT-BR**, enviados em blocos com ritmo real de captura.
Não são testes de voz espontânea, Android ou capacidade de usuários simultâneos.

| Frase | CPU após fim da fala | Vulkan após fim da fala |
|---|---:|---:|
| Mude o nome para Marcos Santos | 1,66 s | 2,17 s |
| Coloque a idade como 23 anos | 1,02 s | 1,02 s |
| Remova a habilidade Photoshop | 1,13 s | 1,10 s |

Ambos reconheceram o conteúdo das três frases. A idade saiu por extenso
(`vinte e três`), sem normalização de números no Windows. Silêncio de três segundos
não produziu parcial nem final. Não foram chamadas APIs pagas.
O teste anterior com Whisper CPU levou cerca de 10 s por frase; essa comparação
tem etapas de captura/finalização distintas e não é um benchmark universal.
CPU ficou como padrão pela ausência de ganho consistente de Vulkan nesta amostra pequena.

```powershell
npm run test:voice:nemotron
node scripts/voice-nemotron-browser.mjs
$env:NEMOTRON_TEST_BACKENDS='vulkan'
node scripts/voice-nemotron-browser.mjs
node scripts/voice-nemotron-panel-browser.mjs
```

Os testes unitários cobrem silêncio, configuração, commits, repetição de finais,
cancelamento, respostas tardias e pressão na fila. O teste de navegador mede o transporte
e a inferência real. Ainda faltam gravações espontâneas, ruído, sotaques, nomes incomuns,
concorrência e desempenho Android antes de propor uma integração à conversa de produção.

Fontes: [modelo](https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b),
[runtime](https://github.com/NVIDIA/NeMo-Speech.cpp/releases/tag/v0.2.0),
[protocolo fixado](https://github.com/NVIDIA/NeMo-Speech.cpp/blob/v0.2.0/docs/api.md).
