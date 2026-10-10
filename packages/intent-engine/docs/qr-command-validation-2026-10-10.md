# Revisão do comando de QR — 10/10/2026

O pedido da imagem, **“Desativa o QR Code do WhatsApp.”**, ainda falhava na publicação `1a388ff`. A falha foi reproduzida tanto no interpretador quanto no editor publicado antes da correção. O atalho separado aceitava “Desative”; o interpretador compartilhado retornava conversa para ambas as formas. “Ativa” tinha a mesma lacuna.

## Correção

- Ativação e desativação dos QRs de contato passam pelo interpretador compartilhado, utilizado também pelo atalho síncrono e pela API. Não dependem de DeepSeek, embeddings ou download do modelo.
- Reconhecer formas revisadas como ativa/ative, desativa/desative, liga/ligue, desliga/desligue e oculta/oculte, além dos infinitivos e demais variantes cobertas pelos testes.
- Identificar o subcampo `style.showQRCode` ou `style.showLinkedinQr`, preservando o alvo no contexto e no desfazer por campo.
- Desativar somente a exibição solicitada. Preservar telefone, WhatsApp, LinkedIn, QRs adicionais e a diferença entre `qrLinks` ausente e vazio.
- Ativação sem contato abre o card de contato. O executor continua validando o limite de quatro QRs antes de aplicar a alteração.
- Negação e condição passam pela análise comum. Uma instrução negativa coordenada não vira parte do nome. Comandos positivos coordenados preservam a separação de campos e o texto entre aspas.
- A resposta vem da execução: “Desativei o QR Code do WhatsApp.”, “Ativei o QR Code do LinkedIn.” ou ausência de mudança. Cor/modelo continuam recebendo sua própria confirmação.

## Validação

`npm run test:intent-qr`: 64 casos com a frase exata da imagem, variantes, paridade síncrona/assíncrona, negações, condição, perguntas, terceiros, vários campos, ativação sem contato, limite de QR, confirmação, dados preservados e desfazer.

`npm run test:intent-qr:browser`: editor real em 390 e 1440 px, frase exata, botão de desfazer, desfazer apenas o QR do WhatsApp após desativar ambos os QRs, ativação, negação e edição coordenada. Autenticação é simulada; IA desligada e arquivos do modelo indisponíveis deliberadamente. Comparar o currículo completo e contar chamadas ao provedor.

Reexecutar tipos/build e as regressões de motor, auditoria, 600 mensagens/200 críticas, 39 cenários congelados, 161 casos complementares, API, coleções, bloqueio de IA, preparação, chat, voz, plataformas QR, endereço, seleção, contratos de IA, checkout, workspace e níveis de idioma. Conferir os navegadores da auditoria e do motor na cópia integral antes de publicar.

As 301 consultas do banco/calibração/teste continuam idênticas à versão anterior. Consulta v4, catálogo, pesos, tokenizer, runtime e URLs dos assets não foram alterados.

O resultado de publicação, commit e conferência do domínio fica em `artifacts/intent-engine/qr-production-validation.md`. Android físico, microfone e pressão de memória continuam sendo validação de aparelho, distinta destes testes no Chrome desktop.
