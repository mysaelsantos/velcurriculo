# Conversa contínua por voz

Implementação: 9 de outubro de 2026.

A barra mantém dois modos: o microfone dita no campo sem enviar, e o botão com ondas inicia a chamada contínua. Quando o campo contém texto além de espaços, esse segundo botão vira enviar. A pausa de 700 ms fecha a fala da chamada; a transcrição final entra automaticamente no mesmo `handleText` das mensagens digitadas. A captura permanece aberta durante a interpretação, execução, resposta e abertura de cards. Os microfones dos campos de resumo e experiência continuam como ditado e ficam indisponíveis durante a chamada para evitar duas capturas da mesma fala.

## Fluxo e animação

`capture → Segmenter → DictationSession.onUtterance → useVoiceConversation → handleText`

- O áudio continua pelo AudioWorklet. O servidor transcreve cada segmento pelo endpoint existente; o modo local opcional também fornece hipóteses parciais.
- Os cortes técnicos de 15 s pertencem à mesma fala até a pausa. Nenhum fragmento isolado autoriza uma ação. Se qualquer fragmento falhar ou vier vazio, a fala inteira é descartada.
- A sessão entrega as falas uma única vez, em ordem, e remove os segmentos entregues para não acumular o histórico inteiro em memória. Falas idênticas em momentos diferentes continuam sendo pedidos diferentes.
- A fila envia uma fala por vez e aguarda tanto a Promise da execução como o indicador `typing`, incluindo respostas agendadas. Cada envio usa os callbacks e o contexto atualizados após o commit do React.
- `handleText` também possui trava síncrona contra chamadas concorrentes, inclusive durante a interpretação local anterior à IA externa. Informa à fila quando não aceitou um pedido para que ele aguarde a disponibilidade.
- Ao iniciar a chamada, a barra desce e desaparece em 420 ms; surgem os controles de silenciar e encerrar. Ao encerrar, a barra retorna. Se uma ação abrir um card, os controles ficam acima dele. O campo recolhido fica `inert` e fora da árvore de acessibilidade.
- O brilho `VoiceBeam` acompanha o volume usando o medidor existente, sem abrir outro microfone. A geometria `pill` acompanha os controles da chamada; a versão instalada 0.3.0 usa o getter `motion` para reunir e mover o brilho durante o processamento, cedendo à reação quando a pessoa fala. Estados e avisos são anunciados para leitores de tela, sem badges nem balões visuais. CSS e a biblioteca respeitam movimento reduzido; preparação usa indicador giratório.
- O estado de volume fica no componente do microfone. O restante da tela recebe apenas mudanças de sessão e um ref para o brilho, evitando redesenhar o currículo a cada bloco de áudio.

## Encerramento e falhas

Silenciar desativa a trilha de áudio sem fechar o dispositivo, zera o envelope e descarta a fala ainda incompleta. Falas já concluídas continuam na fila. Retomar usa a mesma captura e inicia uma nova fala; não concatena o áudio anterior ao silêncio.

Encerrar libera o microfone imediatamente, aborta transcrições de rede e descarta pedidos que ainda não foram enviados. Uma ação já aceita termina normalmente. Resultados de sessões antigas não entram na próxima sessão. É possível reiniciar enquanto a ação anterior termina; a nova fila aguarda sua conclusão.

Ao trocar de currículo, abrir a conta, entrar na área interna, desmontar a tela ou colocar a aba em segundo plano, a sessão é encerrada. Desconectar o dispositivo também encerra e avisa. A fila de transcrição tem limite de oito segmentos e a de ações, doze falas; sobrecarga encerra com aviso. O orçamento total de rede é 28 s, com 25 s para o provedor. Somente HTTP 5xx concluído admite uma repetição dentro do mesmo orçamento; timeout ou falha de conexão não repetem automaticamente. Encerrar aborta todas as requisições. Transcrição local tem timeout de 25 s e usa o fallback para servidor existente. Falha de execução não repete automaticamente um pedido que pode já ter produzido efeito.

As respostas continuam usando o chat atual. Reprodução de áudio e interrupção da resposta falada não fazem parte desta implementação.

## Silêncio e transcrições inventadas

Correção de 10 de outubro de 2026: a frase repetida reportada ("Excel, atendimento ao cliente, notas fiscais, CNH, LinkedIn, WhatsApp") coincidia com a lista de vocabulário enviada no prompt padrão do Whisper. O servidor agora omite esse prompt; `language=pt`, temperatura e modelo permanecem iguais. A rota pública ignora prompts de clientes. Chamadores internos ainda podem fornecer uma dica explícita. A [documentação oficial do Groq](https://console.groq.com/docs/speech-to-text) descreve o prompt como opcional e as métricas de qualidade em `verbose_json`; a identificação do eco da lista nesta ocorrência é uma inferência baseada no código e na imagem, não uma captura do áudio do aparelho.

O segmentador mede a energia acústica sem o offset DC e não reconhece buffers travados ou não finitos como fala. Uma janela de pelo menos três segundos com envelope praticamente constante (variação inferior a 8%) recalibra o fundo e descarta zumbido/estática antes de abrir novas requisições periódicas. A análise WAV do servidor também bloqueia sinais contínuos estacionários antes de chamar o provedor. São heurísticas conservadoras de energia; não certificam toda combinação de ruído, música ou vozes de terceiros. Não há download de detector adicional nem mudança nos pesos do Whisper.

Silêncio não abre uma entrada na fila e não reaproveita o texto anterior. Ruído identificado depois de um corte de transporte invalida o comando incompleto inteiro. A proteção não proíbe frases pelo conteúdo e não deduplica texto: dizer "Sim" duas vezes de verdade continua entregando duas falas. Gravações com palavras curtas, falas longas e fundo estático continuam cobertas pela regressão.

A sonda de comparação gerou três segmentos para 45 segundos de zumbido na versão anterior e zero na versão corrigida. O áudio do laboratório `pt-curriculo-maria.wav` preservou os três segmentos, sem ser marcado como ruído estacionário. O teste não equivale à validação com o microfone físico do Android.

## Validação

- `npm run test:voice`: segmentação, áudio, transcrição, falas curtas/longas, ordem invertida, falha parcial, entrega única, silenciar/retomar, cancelamento, sobrecarga, desconexão e timeouts de rede/worker.
- `node scripts/voice-presentation-browser.mjs`: regressão do ditado e da apresentação dos campos.
- `node scripts/voice-conversation-browser.mjs`: mobile e desktop no app, ditado sem envio automático, troca chamada/enviar, ações reais sobre dados sintéticos, transição da barra, silenciar/retomar, captura contínua, ausência de badges/balões, movimento reduzido e controles no card; fixture do hook cobre espera da resposta, recusa temporária, stop/restart, troca de contexto, preparação e sobrecarga.
- `npm run test:voice:silence`: PCM injetado pelo caminho real de segmentação, backend, hook, fila e chat em mobile/desktop. Silêncio, zumbido, estática e offset não fazem solicitações nem alteram mensagens/dados. Duas falas iguais após a espera fazem exatamente duas solicitações, na mesma captura.
- `npm run typecheck` e `npm run build`.

As suítes de navegador precisam de Vite e Playwright (`VOICE_TEST_ORIGIN`, `PLAYWRIGHT_MODULE_PATH`). Captura e provedor são simulados; qualidade de reconhecimento, ruído e comportamento em aparelhos físicos ainda precisam de teste com microfone real.
