# Navegação por gestos

Currículo, Conversa e Vagas se deslocam juntos enquanto o dedo arrasta. O indicador das abas interpola as medidas reais dos botões, sem contador de mensagens, em um seletor de 264 pixels. O estado da tela só muda depois de um gesto confirmado e da acomodação da animação.

Uma tentativa curta, o retorno do dedo, `touchcancel`, múltiplos dedos ou mudança do currículo cancelam a troca. A confirmação usa 30% da largura, limitada entre 64 e 120 pixels; segurar o gesto por mais de um segundo não o invalida. Não há confirmação baseada apenas em velocidade. A opção de movimento reduzido preserva o acompanhamento do dedo e elimina a animação ao soltar.

O menu lateral abre com um arraste para a direita iniciado entre 8 e 36 pixels da borda esquerda. Quando aberto, pode ser arrastado para a esquerda para fechar. O deslocamento, a sombra e o fundo acompanham o progresso; uma tentativa incompleta volta ao estado anterior. Os primeiros 8 pixels ficam disponíveis aos gestos do navegador/sistema.

Rolagem vertical, zoom com dois dedos, seleção de texto, campos, sliders, dropdowns, confirmações e o arraste vertical do editor mantêm seus gestos próprios. O currículo com várias páginas continua priorizando a troca de páginas dentro da folha; somente seu limite delega o movimento à navegação entre telas. Abrir ou fechar o menu não altera a aba selecionada.

A pinça sobre a folha amplia apenas seu conteúdo de 1× a 4×, ancorada no ponto entre os dedos. O bloco A4 mantém tamanho, cantos, recorte e sombra; o canvas permanece montado. A folha ampliada pode ser arrastada com um dedo ou mouse, sem deixar áreas vazias nas bordas. Soltar um dos dedos da pinça continua o arraste sem salto. Pinçar para dentro ou usar Ajustar restaura o enquadramento. Ctrl + roda do mouse e a pinça do trackpad também ampliam a folha.

O botão Ajustar anima a escala e o deslocamento de volta ao enquadramento por 280 ms, com desaceleração. Um novo gesto assume a posição visual atual sem salto; mudar de página ou tamanho da tela cancela o retorno. Movimento reduzido restaura a folha imediatamente.

Enquanto a folha está ampliada, os gestos nela não trocam páginas, abas nem abrem o menu, e não acionam edição ou o aviso de toque longo. Os botões de paginação continuam disponíveis; mudar de página, de currículo ou de orientação restaura o enquadramento. No tamanho normal, tocar para editar e deslizar para navegar continuam funcionando. Cancelar um gesto mantém a última posição válida; um terceiro dedo interrompe a sequência até todos serem soltos.

A barra inferior é uma única instância de `VelPanelSurface`, ancorada fora das telas que deslizam. Currículo e Conversa usam o modo de edição; Vagas usa busca, filtros e detalhes no mesmo painel. O textarea e o microfone permanecem montados. Mensagem e busca guardam rascunhos separados; pesquisar nunca envia um comando ao currículo. O card de edição expandido é preservado ao consultar vagas.

Somente os controles da barra mudam: etapas dá lugar a filtros; enviar/chamada dá lugar a buscar. Opacidade e deslocamento de quatro pixels acompanham o progresso entre Conversa e Vagas; textos saem e entram em sequência para evitar sobreposição. Tentativas curtas, inversões e cancelamentos revertem o efeito. As funções, rótulos acessíveis e foco só mudam ao confirmar a aba. `--vel-bar-position` fica restrita à barra, ao botão de chamada e ao grupo de ações do cabeçalho, sem invalidar estilos do aplicativo inteiro. A animação ao soltar usa a duração/curva da navegação e respeita movimento reduzido. Mudar de modo cancela o ditado anterior e ignora sua resposta atrasada.

O cabeçalho usa a mesma posição animada da barra inferior: em Vagas, Salvos substitui o download no mesmo espaço, com opacidade e deslocamento sincronizados. O controle alterna a lista de vagas salvas; ao voltar ao currículo ou à conversa, o download reaparece. O título Oportunidades permanece centralizado, inclusive durante buscas e no filtro de salvos, com o contexto informado no subtítulo.

As transformações são aplicadas diretamente aos elementos animados, agrupadas por `requestAnimationFrame`, sem propagar variáveis CSS pelo aplicativo inteiro ou reconstruir o chat e o documento a cada movimento. As medidas dos botões e do menu ficam em cache e são atualizadas por `ResizeObserver` e mudanças de layout do React. Não há observador de mutações de texto em toda a árvore. O desfoque do menu permanece fixo; somente sua opacidade acompanha o gesto.

As cores dos textos usam a posição visual das telas, sem esperar a atualização de `aria-pressed`. Durante o arraste, respondem imediatamente; ao soltar ou tocar numa aba, usam a mesma duração e curva do indicador. Interromper uma animação preserva essa sincronização. A folha e as mensagens permanecem montadas. Vagas carrega seu código após a fase de edição e monta sua tela na primeira aproximação; depois, preserva seu conteúdo ao navegar.

Referências consultadas em 21/10/2026: o [Pager do Android](https://developer.android.com/develop/ui/compose/layouts/pager) distingue deslocamento, destino e página acomodada; a [documentação de touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action) orienta a convivência de gestos próprios com rolagem e zoom nativos.

Validação: `npx tsx scripts/vel-navigation-gesture-tests.ts`, `node --import tsx scripts/vel-navigation-progress-browser.mjs` e `node scripts/vel-view-swipe-browser.mjs`. Os testes de navegador usam apenas servidor local e dados controlados, com eventos de toque reais via CDP.

`npm run test:vel:preview-zoom` verifica pinça real, ponto de foco, arraste durante e após a pinça, limites, cancelamento, preservação do bloco e canvas, restauração, edição, paginação, orientação e mouse em 320, 390 e 1440 pixels, com várias páginas e movimento reduzido.

`npm run test:vel:shared-dock` verifica identidade DOM da superfície, barra, textarea e microfone, unicidade, posição durante o swipe, progresso dos controles, cancelamento, rascunhos, busca, filtros, detalhes, retorno ao card expandido e roteamento correto em 320, 390 e 1440 pixels, além de movimento reduzido. `node scripts/vel-jobs-ui-browser.mjs` cobre também gestos verticais, título fixo, dropdown, vagas salvas, retentativa de detalhes e link de candidatura.

O teste de progresso também compara a cor calculada dos três textos com o deslocamento real das telas durante o arraste, o retorno, a interrupção e a troca direta entre abas não adjacentes. `node --import tsx scripts/vel-navigation-performance-browser.mjs` registra métricas CDP em `artifacts/vel-navigation/performance-<PERF_LABEL>.json`, com CPU limitada a 4× e 40 movimentos. Na comparação local da correção, o recálculo de estilos caiu de 8.833 ms para 339 ms e os intervalos de quadro acima de 25 ms caíram de 46 para 8. Esses valores descrevem esse ensaio controlado, sem garantir o mesmo desempenho em todos os aparelhos.
