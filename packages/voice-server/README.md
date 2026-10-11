# Whisper no notebook

Teste separado da produção: Whisper Large V3 Turbo, CTranslate2, CPU INT8.
O Groq continua sendo o padrão quando `VEL_STT_PROVIDER` não é informado.

Em produção, o card desenvolvedor permite escolher **Servidor de voz → Notebook · Whisper Turbo**.
A escolha vale somente nesta aba e cada pedido exige a sessão HttpOnly do desenvolvedor
(15 minutos). Pedidos comuns continuam usando Groq. O áudio passa pelo servidor da aplicação,
que autentica a chamada ao notebook; a URL privada e o token nunca são enviados ao navegador.
Uma falha no notebook não autoriza fallback pago para Groq.

Para disponibilizar o motor para esse teste, execute
`powershell -NoProfile -ExecutionPolicy Bypass -File packages/voice-server/share-engine.ps1`.
O script expõe somente o serviço autenticado de voz, grava a URL em
`artifacts/voice-server/engine-url.txt` e mantém Vite fora desse túnel.
Configure `VEL_STT_NOTEBOOK_URL` e `VEL_STT_NOTEBOOK_TOKEN` como segredos do servidor na Vercel,
preservando `VEL_STT_PROVIDER=groq` (ou ausente) e sem `VITE_VEL_VOICE_SERVER=notebook` no build
de produção. O notebook precisa permanecer ligado; o túnel temporário muda de URL ao reiniciar.
Esse arranjo é um teste em produção, não hospedagem permanente do modelo.
O modelo fica carregado entre pedidos. Áudios recebidos não são gravados.

## Instalar e iniciar

Na raiz do repositório, usando PowerShell:

```powershell
npm run voice:notebook:install
npm run voice:notebook:start
```

Abra `http://localhost:3000/?ui=vel&voz=servidor`. O contexto localhost permite
microfone; um endereço HTTP da rede local não garante essa permissão no Android.
O teste usa a mesma captura, segmentação e interpretação do site.
O card desenvolvedor mostra “Notebook · Whisper Turbo” neste site de teste.

Para Android, depois de iniciar o site, execute:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File packages/voice-server/share.ps1
```

Esse script exige o executável oficial `cloudflared.exe` em
`artifacts/voice-server/`. Ele publica um endereço HTTPS temporário e salva a URL
em `test-url.txt`. O gateway serve somente o build e encaminha somente a tarefa
de transcrição; pagamento, importação e conversa com IA não funcionam nesse
endereço de teste. Edições do motor local continuam disponíveis.
O túnel dura enquanto seus processos e o notebook estiverem ligados.
Use `npm run voice:notebook:stop` para encerrar os processos deste teste.

Pesos, ambiente Python, token, logs e relatórios ficam em
`artifacts/voice-server/`, fora do Git. O modelo de origem está fixado em
`prepare.py`; `model-manifest.json` registra hashes, revisão e dependências.

O serviço privado escuta somente `127.0.0.1:8765`, exige um token e aceita WAV
PCM16 mono, 16 kHz, até 30 segundos. O token fica somente no servidor.
Não exponha o servidor de desenvolvimento do Vite à internet.

## Medir

```powershell
& './artifacts/voice-server/venv/Scripts/python.exe' packages/voice-server/benchmark.py
```

O benchmark usa três áudios sintéticos existentes e rajadas de 1, 2, 4 e 8
pedidos. Registra texto, tempo de fila, inferência, resposta e memória.
Essas amostras não certificam precisão em vozes reais nem capacidade sustentada.
Compare gravações reais com o Groq antes de escolher uma rota de produção.

Na primeira medição neste Ryzen 7 5700U, a configuração de um worker e oito
threads levou aproximadamente 10 segundos por frase sintética de 3–4 segundos.
Dois workers com quatro threads completaram dois pedidos simultâneos em cerca
de 16 segundos; rajadas maiores chegaram a ultrapassar o orçamento HTTP de
25 segundos. Isso não aprovou a rota como alternativa mais rápida ao Groq.
Uma experiência com contexto menor do encoder reduziu tempo, mas repetiu
palavras; foi rejeitada e não faz parte do serviço. A execução permanece com
o contexto original. Novas medições de carga devem ser feitas fora do uso real.

Por padrão há uma inferência ativa e quatro lugares na fila. Pedidos que esperam
mais de doze segundos não iniciam inferência. Fila cheia retorna 503.
`VOICE_CPU_THREADS` e `VOICE_INFERENCE_WORKERS` permitem comparar configurações;
mais workers podem aumentar a latência por disputa da CPU.

Não configure `VEL_STT_PROVIDER=notebook` na Vercel com uma URL de localhost:
esse endereço apontaria para a própria função, não para este notebook.

Referências: [modelo](https://huggingface.co/openai/whisper-large-v3-turbo),
[faster-whisper](https://github.com/SYSTRAN/faster-whisper).
