# Microfone e texto progressivo

Pesquisa e implementação: 8 de outubro de 2026.

## Diagnóstico do projeto

O chat usa `vword`: cada palavra aparece com opacidade, desfoque de 8 px e deslocamento vertical de 10 px, em 600 ms. O intervalo entre palavras é de até 55 ms, com no máximo um segundo de espera acumulada.

O ditado tem dois caminhos:

- Padrão: `RemoteBackend` envia cada frase fechada ao endpoint existente, que usa Whisper no Groq. O texto chega depois da pausa. Não existe stream de transcrição nessa integração.
- Opcional: `LocalBackend`, com Whisper no aparelho, entrega hipóteses parciais e resultados finais. A qualidade e a velocidade dependem do aparelho.

Animação e transporte são independentes: uma animação suave não transforma uma resposta por frase em reconhecimento durante a fala.

## Referências atuais

| Referência | Mecanismo documentado | Aplicação para a Vel |
| --- | --- | --- |
| [OpenAI: Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription) | Texto incremental com eventos `delta` e confirmação `completed`, identificados por item; conexão WebRTC no navegador | Caminho para receber palavras enquanto a pessoa fala e reconciliar a versão final |
| [AI SDK: smoothStream](https://ai-sdk.dev/docs/reference/ai-sdk-core/smooth-stream) | Buffer e liberação por palavras ou linhas, com atraso configurável | Separar entrega dos dados e ritmo visual; evitar rajadas de texto |
| [GitHub: ricky0123/vad](https://github.com/ricky0123/vad) | Silero VAD executado no navegador com ONNX e eventos de início/fim de fala | Candidato para comparar com o segmentador atual baseado em energia em ambientes com ruído |
| [GitHub: amerani/react-text-stream](https://github.com/amerani/react-text-stream) | Componente e hook para consumo incremental de SSE com armazenamento externo | Referência de isolamento da atualização do texto; não é um serviço de reconhecimento de voz |
| [MDN: prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion) | Preferência de acessibilidade do sistema para reduzir movimento | Mostrar o campo diretamente quando essa preferência estiver ativa |

Essas fontes descrevem APIs e projetos abertos. Elas não estabelecem o código interno nem os tempos exatos da interface do ChatGPT. O efeito implementado reutiliza o chat da própria Vel.

## Implementado

- Mesmo `vword` e ritmo do chat na mensagem, resumo e descrição da experiência.
- Apenas a região alterada ganha animação. Texto anterior e posterior ao cursor continuam visíveis; novas parciais preservam as animações em andamento.
- O textarea recebe imediatamente o texto completo. A animação é um espelho visual com `aria-hidden`, sem simular teclas ou atrasar o valor enviado.
- Fonte, dimensões, quebra de linhas e rolagem acompanham o campo original. O espelho termina em até 1,65 s após a última atualização.
- Toque, teclado, composição e edição devolvem imediatamente a apresentação nativa. Movimento reduzido desativa o efeito.
- O botão de microfone preserva o foco do campo para respeitar a seleção inicial. O cursor acompanha o fim do trecho ditado quando o campo está em foco.
- Frases cuja transcrição termina fora de ordem aguardam as anteriores. Cancelamento e timeout impedem resultados antigos de alterar a barra ou a sessão seguinte.
- Nenhuma nova dependência de produção ou troca de provedor foi necessária.

## Evolução recomendada

1. Para texto durante a fala no modo servidor, adicionar uma sessão de transcrição Realtime e manter o endpoint atual como fallback. A documentação consultada recomenda `gpt-live-transcribe`, com WebRTC no navegador. A escolha depende da disponibilidade na conta e da configuração do backend.
2. Ordenar eventos por identidade do item/turno, acumular os deltas e substituir a hipótese pelo resultado final correspondente. Deduplicar eventos e ignorar sessões encerradas.
3. Avaliar Silero VAD com gravações reais em português: início de palavra, respostas curtas, ventilador, TV e pausas longas. Comparar latência, falsos acionamentos e peso no aparelho antes de substituir o segmentador atual.
4. Medir tempo até a primeira palavra, tempo de finalização após a pausa e frequência de correções. Esses indicadores permitem ajustar a experiência com evidências.

No modelo `gpt-live-transcribe`, a documentação atual exige `turn_detection` ausente ou `null` e fechamento do turno pelo cliente. Não aplicar `semantic_vad` indiscriminadamente: o suporte depende do modelo e do tipo de sessão.

## Verificação

- `npm run test:voice`: 29 testes, incluindo respostas invertidas, cancelamento e timeout, sem chamadas reais a provedores.
- `npm run typecheck` e `npm run build`.
- `node scripts/voice-presentation-browser.mjs`: Chrome em viewport mobile, valor completo, efeito incremental, preservação das animações, cursor, layout, rolagem, Unicode, edição, movimento reduzido e integração com o hook. A sessão de voz é simulada; não testa a qualidade de reconhecimento do microfone real.
- A suíte de navegador precisa de Vite em execução. Aceita `VOICE_TEST_ORIGIN` (padrão `http://127.0.0.1:3001`) e `PLAYWRIGHT_MODULE_PATH` para usar uma instalação externa de Playwright. Captura em `../artifacts/voice-presentation/`.

Ainda falta validação com fala real em aparelhos físicos, especialmente Safari/iPhone e Android de entrada.
