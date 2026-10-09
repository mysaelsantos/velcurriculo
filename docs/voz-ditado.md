# Ditado por voz (Vel) e áudios do WhatsApp

Última verificação: 07/10/2026. Medições e decisões vêm do laboratório `whisper-lab/` (ignorado pelo git;
relatório em `whisper-lab/VERIFICACAO-2026-10-07.md`).

## O que existe

| Onde | O quê |
|---|---|
| Barra de texto da Vel (`features/vel/VelApp.tsx`) | botão de microfone entre o campo e "Enviar" |
| Resumo e descrição da experiência (`features/vel/VelSteps.tsx`) | microfone ao lado do contador de caracteres |
| WhatsApp (projeto `automacao-whatsapp`) | áudio do cliente vira texto e segue o mesmo caminho de uma mensagem digitada |

Toque no microfone para ditar, toque de novo para parar. O texto entra **no cursor** (ou no fim, se o campo não
está em foco) e vai crescendo conforme cada frase fecha. Se a pessoa digitar, apagar ou enviar durante o
ditado, ele para e o que ela fez é respeitado. Ao ir para segundo plano, o ditado encerra (o navegador corta o
microfone de qualquer jeito).

## Dois modos

| | **servidor** (padrão) | **local** (opt-in) |
|---|---|---|
| Quem transcreve | Whisper `large-v3-turbo` no Groq | Whisper `base` na GPU do aparelho (WebGPU) |
| Texto parcial ao vivo | não — cada frase aparece ~1–2 s depois da pausa | sim (cauda instável, nunca encolhe) |
| O áudio sai do aparelho | sim, frase a frase (WAV 16 kHz) | não |
| Peso no aparelho | nenhum | download único de ~197 MB + GPU |
| Funciona em | qualquer navegador com microfone e HTTPS | só com WebGPU (senão cai para o servidor) |

**Por que o servidor é o padrão** (medido): sem COOP/COEP o WASM roda em 1 thread e o `whisper-base` não produziu texto
a tempo; `tiny`/`base` escrevem "corrículo"; o `large-v3-turbo` acerta e custa ~US$ 0,04 por hora de áudio.

Ativar o local: abra o site com `?voz=local` (a escolha fica salva no aparelho); `?voz=servidor` volta ao padrão.
Se o modelo local não carregar (rede, memória, GPU) ou falhar numa frase, a sessão **cai sozinha para o servidor** e
avisa. No `npm run dev`, `ortAssetsPlugin` serve os dois assets do ONNX sem transformação, inclusive quando
o import dinâmico acrescenta `?import`. O modelo ainda depende de download, memória e suporte do aparelho.

## Peças

```
shared/voiceSegmenter.ts   fala → frases (VAD por energia, tempo contado em amostras; testável sem navegador)
shared/voiceText.ts        compor o texto na barra, anti-pisca do parcial, "currículo", créditos de legenda
shared/voiceWav.ts         WAV PCM16, base64 e medição de energia (barra silêncio antes de pagar)
shared/voiceResample.ts    reamostrador contínuo (quando o navegador não aceita AudioContext a 16 kHz)
services/voice/            capture (microfone+worklet), dictationSession, backends local/remoto, voiceMode
workers/whisperStream.worker.ts   Whisper local no Web Worker
hooks/useVoiceDictation.ts        liga a sessão a um campo controlado
features/vel/VoiceInput.tsx       o botão (estado próprio: o nível do microfone não re-renderiza a Vel)
server/ai/transcribe.ts           Groq; tarefa `transcribe_audio` dentro de `api/enhance-text`
public/pcm-worklet.js             AudioWorklet de captura
scripts/copy-ort.mjs              copia o runtime WASM (21 MB) para public/ort/ (predev/prebuild; não vai ao git)
scripts/voice-dictation-tests.ts  `npm run test:voice`
```

A transcrição por servidor mora **dentro de `api/enhance-text`** porque o plano da Vercel já está nas 12 funções.
O corpo máximo é 4,5 MB: uma frase de até 15 s em WAV 16 kHz vai em ~640 KB de base64.

## Configuração

| Variável | Onde | Para quê |
|---|---|---|
| `GROQ_API_KEY` | Vercel (projeto do site) e `.env.local` | sem ela o modo servidor responde 503 ("transcrição indisponível") |
| `GROQ_STT_MODEL` | opcional | padrão `whisper-large-v3-turbo` |
| `TRANSCRIBE_RATE_LIMIT_PER_HOUR` | opcional | frases por hora por IP (padrão 240; `0` desliga) |

Nunca coloque a chave no frontend nem no repositório.

## Decisões e armadilhas (todas vieram de erro real)

- **O Groq inventa texto em silêncio** ("E aí") e devolve `no_speech_prob = 0`; a métrica dele não protege. O silêncio é
  barrado **antes** de enviar: no navegador (segmentador) e no servidor (`wavStats`), sem pagar a chamada.
- **Frase curta** ("Sim.", "Não.") valia nada no streamer antigo (exigia 1 s de janela). O segmentador novo usa o
  **tempo de fala** detectado (mínimo 250 ms) e descarta ruído curto de forma explícita.
- **Texto parcial piscava** ("Olá, meu nome é Maria da Silva." → "Olá," → …). `holdPartial` não deixa o texto mostrado
  encolher no meio de uma passada.
- **"currículo"** é corrigido (`fixDomainWords`: até 2 letras de diferença; não mexe em "círculo"/"curriculum").
- Falha ao carregar o modelo local era **silenciosa** (tela em "carregando" para sempre). Agora vira erro e cai para o servidor.
- Sem COOP/COEP no site (quebraria os tiles do OpenStreetMap): WASM multithread não existe aqui — por isso o local exige WebGPU.
- A barra da Vel tem captura de ponteiro (arrastar abre o painel) só depois de 12 px na vertical: o toque no microfone funciona.
- `tailwind.config.js` não varre `features/`: a UI nova usa estilo inline, como o resto da Vel.

## Privacidade (LGPD)

No modo servidor o áudio de cada frase vai ao Groq (EUA) e **não é gravado por nós**: passa pela memória e volta como texto.
O Groq informa não reter dados por padrão e proíbe treino com dados de clientes em contrato; confirme no contrato e cite o
provedor na política de privacidade. O modo local não envia áudio.

## O que ainda não foi verificado

- Aparelho real: tudo foi medido em Chrome 154 (desktop). Teste num celular Android intermediário e num iPhone.
- Firefox/Safari com `AudioContext({ sampleRate: 16000 })` (há reamostragem de reserva, não exercitada).
- Ruído real de ambiente (os testes usam voz sintética em silêncio limpo).
