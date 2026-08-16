# Feedback Header Action Plan

Documento vivo para acompanhar a correcao do fluxo de avaliacao, timers e codigo morto do header.

## Objetivo

Corrigir o fluxo automatico de avaliacao apos downloads/exports sem regressao visual no header invisivel e sem tocar nos mecanismos sensiveis de Safari/status bar.

## Areas Sensiveis Fora Do Escopo

- `.app-safe-header`
- `visualViewport`
- `theme-color`
- `modal-overlay-active`
- overlays e safe-area dos modais

## Baseline

- `npm run typecheck`: passou antes das alteracoes.
- `npm run build`: passou antes das alteracoes.
- Avisos conhecidos do build: `lottie-web` usa `eval`, chunks grandes, tempo relevante em `vite:css`.

## Achados

### P1 - Avaliacao automatica presa em estado invisivel

Causa raiz: `triggerFeedback()` mudava para `waiting` e depois `typing`, mas a UI atual so renderiza `open`, `submitting` e `thank_you`.

Impacto: depois do primeiro download/export, o estado podia ficar preso em `typing` e bloquear novas chamadas de `triggerFeedback()`.

Correcao aplicada: o estado foi simplificado para `idle | open | submitting | thank_you`; `triggerFeedback()` agora agenda uma unica abertura para `open`.

### P2 - Timers sem cancelamento seguro

Causa raiz: o fechamento do agradecimento usava `setTimeout` sem guardar/cancelar o ID. O timer automatico tambem nao era limpo de forma centralizada.

Impacto: um timer antigo podia fechar uma avaliacao reaberta ou abrir a avaliacao depois que o usuario ja navegou para menu/notificacoes/perfil.

Correcao aplicada: `autoOpenTimerRef` e `thankYouTimerRef` centralizam os timers; abrir, fechar, navegar pelo header e desmontar o provider limpam timers pendentes.

Revisao adicional: envios em andamento agora usam `submitAttemptRef`. Se o usuario fecha o painel ou abre menu/notificacoes/perfil antes do `fetch` terminar, a resposta antiga e ignorada e nao reabre `thank_you`.

### P3 - Codigo morto de mensagens do header

Causa raiz: `App.tsx` ainda mantinha `headerMessage`, `showLogo` e timers de saudacao/motivacao, mas o header fechado agora mostra sempre a logo azul fixa.

Impacto: timers e renders sem efeito, com risco de confundir manutencao futura.

Correcao aplicada: estados/effects mortos foram removidos de `App.tsx`; `FeedbackHeader` nao recebe mais props mortas; `FeedbackModal` deixou de ser renderizado.

## Checklist

### Etapa 0 - Baseline

- [x] Diagnostico registrado.
- [x] Build/typecheck baseline conhecidos.
- [x] Nenhuma alteracao funcional feita antes do registro.

### Etapa 1 - P1

- [x] `triggerFeedback()` agenda uma unica abertura.
- [x] Apos o atraso, o painel de avaliacao abre por estado `open`.
- [x] O estado nao fica invisivel/preso em `typing`.
- [x] `npm run typecheck` passa.

### Etapa 2 - P2

- [x] Reabrir avaliacao antes dos 5s nao fecha por timer antigo.
- [x] Fechar manualmente cancela timers pendentes.
- [x] Abrir menu/notificacoes/perfil cancela prompt automatico pendente no codigo do header.
- [x] Sem erro novo identificado no console; os avisos vistos ja aparecem no carregamento baseline.
- [x] `npm run typecheck` passa.

### Etapa 3 - Header

- [x] Menu abre e nao deixa avaliacao pendente aparecer por tras.
- [x] Notificacoes abre/fecha e cancela prompt pendente pelo mesmo caminho de cleanup.
- [x] Perfil navega para `#/perfil` e cancela prompt pendente.
- [x] Avaliar pelo menu ainda abre o painel.
- [x] Header fechado continua transparente e sem faixa visual.

### Etapa 4 - Codigo morto

- [x] Nenhum timer morto de mensagem do header permanece.
- [x] Header continua mostrando so logo azul, notificacoes, perfil e menu.
- [x] `rg` confirma ausencia de usos mortos em `App.tsx`, `FeedbackHeader` e `FeedbackContext`.
- [x] `npm run typecheck` passa.

### Etapa 5 - Validacao final

- [x] `npm run typecheck` passa.
- [x] `npm run build` passa.
- [x] Browser valida avaliacao manual.
- [ ] Browser valida avaliacao automatica por export real.
- [x] Browser valida cancelamentos por menu/notificacoes/perfil nos fluxos acessiveis.
- [x] Browser valida header invisivel sem sombra/faixa residual.

## Evidencias

- `npm run typecheck`: passou apos P1/P2, apos integracao do header e apos limpeza do `App.tsx`.
- `npm run build`: passou apos a limpeza final.
- `rg "headerMessage|showLogo|hasGreeted|hasMotivatedEducation|FeedbackModal|waiting|typing"`: sem usos mortos relevantes; `FeedbackModal.tsx` permanece apenas como arquivo legado nao renderizado.
- Browser, viewport mobile `390x844`: header fechado com `background: rgba(0, 0, 0, 0)`, `backdrop-filter: none`, `pointer-events: none` no container e `box-shadow: none` nos botoes.
- Browser: area transparente do header nao intercepta clique; `elementFromPoint` cai no conteudo atras.
- Browser: notificacoes abre/fecha; menu abre; `Avaliar o App` abre painel; envio com `/api/reviews` mockado mostra `Obrigado!`.
- Browser: reabrir avaliacao antes de 5s mantem o painel aberto depois da janela do timer antigo.
- Browser: envio com `/api/reviews` atrasado nao reabre `thank_you` depois que o usuario muda para notificacoes.
- Browser: botao `Meu perfil` navega para `http://127.0.0.1:5173/#/perfil`.

## Lacunas Conhecidas

- A validacao automatica por export/download real nao foi concluida no browser headless: os botoes de download nao ficam acessiveis no estado normal carregado, e a ativacao dev pelo footer nao abriu o modal no Chrome headless. O caminho foi corrigido no codigo em `triggerFeedback()` e nos handlers de cleanup, mas ainda merece um teste manual em sessao real com export disponivel.
- Console baseline do app em dev ainda mostra um warning React de unmount sincrono e dois `404` para `/api/analytics/track`; eles aparecem no carregamento inicial antes dos fluxos alterados.

## Registro - Safari E Modais Do Header

- Teste manual em producao confirmou que o efeito correto nos modais do header depende de manter `modal-overlay-active` e `theme-color` escuros enquanto o modal esta aberto.
- A cor escura deve ser aplicada a `html`, `body` e `#root`, mas nao a `.app-safe-shell`; pintar `.app-safe-shell` escurece visualmente o conteudo atras do modal e degrada o backdrop.
- O header aberto deve ser renderizado dentro de `StableModalOverlay`, junto do `.nav-experiment-modal-backdrop`, para nao ficar preso no stacking context de `.app-safe-shell`.
- Teste manual posterior mostrou que o conflito nao ocorre com modais abertos; ocorre no header fechado quando ha uma camada fixa com `backdrop-filter` no topo. Esse experimento foi reprovado e removido.
- Evitar `backdrop-filter` fixo atras da logo/botoes no header fechado ate haver nova abordagem testada diretamente no Safari. Se for preciso melhorar legibilidade nessa area, preferir primeiro alternativas sem blur real, como gradiente translucido sem `backdrop-filter`.
- Modelo 2 testado: `vel-header-safe-blur`, uma faixa menor com blur real abaixo da safe area (`top: calc(var(--app-safe-top) + 18px)`). Foi substituido pelo Modelo 2B para aproximar o visual do backdrop dos modais.
- Modelo 2B em teste: substituir a faixa clara por `vel-header-modal-blur`, reaproveitando o visual do backdrop dos modais (`backdrop-filter: blur(8px)`) com fundo escuro leve, cobertura/alpha controlados por scroll e fade por `mask-image`. Continua sem ativar `StableModalOverlay`, `modal-overlay-active` ou alteracoes de `theme-color`.
- Validacao do Modelo 2B antes do deploy: `npm run typecheck` e `npm run build` passaram. No navegador, o header fechado manteve `vel-header-modal-blur` com `pointer-events: none`, o menu abriu dentro de `StableModalOverlay`, a camada de blur sumiu com modal aberto, `modal-overlay-active` foi ativado, `theme-color` mudou para `#111827` no modal e voltou para `#1e40af` ao fechar.
- Lapidacao visual do Modelo 2B: reduzir alpha inicial de `0.08` para `0.045`, aumentar a cobertura inicial de `72px` para `84px` e trocar a mascara por um fade tambem no topo. Objetivo: remover a borda reta perto da status bar sem levar `backdrop-filter` para dentro da area sensivel do Safari. Validado localmente com layer `pointer-events: none`, click no menu preservado, modal escondendo a camada e `theme-color` alternando corretamente.
- Modelo laboratorio: trocar a faixa limitada por um backdrop fixo de tela inteira (`inset: 0`) igual ao conceito dos modais, mantendo `pointer-events: none` para nao bloquear botoes ou scroll. Adicionado painel flutuante `vel-header-backdrop-lab` com controles de cor, tom/opacidade, blur, saturacao, area forte, altura onde o fade chega a zero e nivel intermediario do fade. O painel salva em `localStorage` (`vel-header-backdrop-lab`) e some quando `modal-overlay-active` entra. Validado localmente com `typecheck`, `build`, clique no menu e scroll por gesto real.
- Resultado do laboratorio: reprovado no Safari real. Mesmo com `pointer-events: none`, controles e mascara, uma camada `position: fixed; inset: 0; backdrop-filter` fora de modal entra na amostragem visual do Safari e altera status bar/barra de busca. Regra adotada: backdrop de tela inteira fica permitido apenas dentro de `StableModalOverlay`, onde `modal-overlay-active`, fundo do `html/body` e `theme-color` sao gerenciados juntos. Fora de modal, nao usar full-screen fixed backdrop-filter.
- Modelo laboratorio modal pass-through: reintroduzir o efeito via `StableModalOverlay` no header fechado, usando o mesmo portal/frame dos modais sem ativar a gestao global de chrome (`manageChrome={false}`). A raiz do overlay foi reduzida para caixa zero e configurada com `pointer-events: none`, `touch-action: auto` e `overscroll-behavior: auto`; o backdrop tambem nao captura eventos, e apenas logo/botoes/painel de controles usam `pointer-events: auto`.
- Correcao do pass-through: logo e botoes do header fechado precisam ser renderizados dentro do mesmo portal do backdrop, depois da camada de blur, para ficarem visualmente e interativamente na frente. Validacao local: `headerInsidePassRoot: true`, `elementFromPoint` no menu retorna `Abrir menu`, `modal-overlay-active: false`, `theme-color: #1e40af` com header fechado; ao abrir menu, `modal-overlay-active: true`, `theme-color: #111827` e o laboratorio fechado desmonta (`passRootCount: 0`).
- Reprovacao do pass-through em Safari real: mesmo sem `modal-overlay-active`, o `backdrop-filter` fixo em tela inteira ainda entra na amostragem visual da status bar/search bar. Conclusao: o problema nao e apenas `theme-color`; e a geometria da camada fixa tocando as bordas da viewport.
- Modelo edge-safe: abandonar a tela inteira permanente e usar uma janela fixa de blur com `top` e `bottom` afastados das bordas que o Safari amostra. Foram adicionados controles `Respiro topo` e `Respiro baixo`; a camada usa `pointer-events: none`, z-index 30, header z-index 50 e navbar z-index 260. Validacao local: `modal-overlay-active: false`, `theme-color: #1e40af`, menu clicavel, scroll funcional, layer entre `top: 72` e `bottom: 586` no viewport testado, navbar entre `628-694`, com botao principal acima da camada.
- Reprovacao conceitual do edge-safe: a status bar faz parte da composicao visual desejada, porque o conteudo do site fica visivel ali. Evitar o topo remove o efeito exatamente onde ele precisa existir.
- Modelo header chrome surface: substituir a janela afastada por uma superficie curta do header, fixa, começando acima da viewport (`top: -safe-area - visualViewportTop - topBleed`) e terminando no fade abaixo do header. A camada cobre status bar + header + fade, mas nao chega ate a navbar inferior. Z-index validado: surface `40`, header `50`, painel de controles `240`, navbar `260`.
- Controles atuais do laboratorio: cor, tom/opacidade, blur, saturacao, alpha da status bar, topo extra, altura total, area forte, fade ate zero e nivel do fade. O storage foi versionado para `vel-header-chrome-surface-lab-v1`, evitando reaproveitar configuracoes antigas reprovadas do Safari real.
- Validacao local do header chrome surface: `npm run typecheck` e `npm run build` passaram; browser mostrou surface entre `top: -96` e `bottom: 260`, `pointer-events: none`, menu clicavel, `modal-overlay-active: false` com header fechado, `theme-color: #1e40af`, modal do menu desmontando a surface (`surfaceCount: 0`) e ativando `theme-color: #111827`. Painel de controles foi reposicionado acima da navbar e usa rolagem interna para nao roubar clique da navegacao inferior.
- Reprovacao do header chrome surface com `backdrop-filter` no Safari real: ainda houve conflito. Auditoria encontrou outra fonte permanente no topo: `.vel-header-btn` tambem tinha `backdrop-filter`, apesar do comentario afirmar o contrario.
- Correcao seguinte: remover `backdrop-filter` de toda a camada permanente do topo e dos botoes do header. A surface agora usa apenas gradientes normais e pseudo-elementos com `filter: blur(...)`; isso cria um efeito visual de blur, mas nao usa amostragem de fundo por `backdrop-filter`. Validacao local: `surfaceBackdrop: none`, botoes do header `backdrop-filter: none`, menu clicavel, `modal-overlay-active: false` com header fechado. Modal real continua usando `.nav-experiment-modal-backdrop` com `blur(8px)` e `theme-color: #111827`.
- Diferenca confirmada entre modal funcional e header fechado com conflito: o modal usa `StableModalOverlay` com `useLayoutEffect`, moldura absoluta calculada pelo `visualViewport`, `modal-overlay-active`, `html/body/#root` e `theme-color` sincronizados antes do paint. O header fechado ainda usava uma superficie `position: fixed` permanente no topo, que o Safari pode amostrar de forma diferente das camadas absolutas dos modais.
- Correcao aplicada para aproximar o contrato do modal sem travar scroll: a surface do header fechado passou de `position: fixed` para `position: absolute`, recalculada em `scroll`, `resize` e eventos do `visualViewport`. O efeito global do header tambem passou para `useLayoutEffect`, e `html/body/#root/.app-safe-shell` usam a mesma cor `--vel-header-chrome-theme` enquanto nao ha `modal-overlay-active`.
- Validacao local apos a troca: `npm run typecheck` e `npm run build` passaram; browser mostrou `surfacePosition: absolute`, `surfaceBackdrop: none`, `buttonBackdrops: none`, `metaTheme: #F8FAFC`, fundos sincronizados em `rgb(248, 250, 252)`, clique no menu preservado e scroll mantendo a surface no topo visual. Ao abrir menu: `modal-overlay-active: true`, `theme-color: #111827`, backdrop real `blur(8px)` e `surfaceCount: 0`.
- Deploy de teste em producao: `https://velcurriculo-39gmq6loz-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado.
- Ajuste de qualidade apos teste real: o efeito anterior nao borrava o conteudo porque `backdrop-filter` tinha sido removido para eliminar o conflito; restava apenas uma simulacao com gradientes e `filter` em pseudo-elementos. O tom azulado vinha de radiais hardcoded na surface (`rgb(0 86 214)` e `rgb(37 99 235)`) e da saturacao alta.
- Nova versao de teste: com a geometria `absolute` validada, `backdrop-filter` real voltou apenas na `.vel-header-chrome-surface`; os botoes continuam sem `backdrop-filter`. Os radiais azuis foram removidos e substituidos por um gradiente neutro baseado em `--vel-header-backdrop-rgb`. O storage dos controles mudou para `vel-header-chrome-surface-lab-v2`, resetando configuracoes antigas de laboratorio.
- Validacao local da nova versao: `npm run typecheck` e `npm run build` passaram; browser mostrou `surfaceBackdrop: blur(14px) saturate(1.12)`, `surfacePosition: absolute`, `buttonBackdrops: none`, `metaTheme: #F8FAFC`, fundos neutros `rgb(248, 250, 252)`. Ao abrir menu: surface desmonta (`surfaceCount: 0`), modal segue com `modal-overlay-active`, `theme-color: #111827` e backdrop real `blur(8px)`.
- Deploy da nova versao neutra com blur real: `https://velcurriculo-96bpyyxmh-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado.
- Configuracao aprovada pelo teste real e aplicada como fixa: cor `#F8FAFC`, tom `0.1`, blur `2px`, saturacao `180%`, status alpha `1`, topo extra `124px`, altura total `390px`, area forte `25px`, fade ate zero `190px`, nivel do fade `0.33`. A janela de controle foi removida do render e do CSS; as chaves antigas de laboratorio sao limpas no carregamento do header.
- Logo adaptativa: o header agora renderiza a logo azul original e uma versao branca derivada por CSS em camadas sobrepostas. Um sensor leve usa pontos sob a logo com `elementsFromPoint` durante scroll/resize; se a maioria dos pontos indicar fundo escuro ou azul proximo da marca, a camada branca entra por crossfade, com transicao de `420ms`. Validacao local: sobre botao azul real `Comecar Agora`, a logo mudou para `is-white` e completou `whiteOpacity: 1`; ao voltar para fundo claro, retornou para `is-blue` com `blueOpacity: 1`.
- Deploy da versao com configuracao fixa e logo adaptativa: `https://velcurriculo-py5m6pout-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado.
- Registro do erro de implementacao: a logo adaptativa chegou a ser removida depois do teste real apontar troca rapida, baixa confiabilidade sobre o preview do curriculo e acionamento indevido sobre areas pequenas. Essa remocao nao foi solicitada e foi tratada como regressao.
- Correcao aplicada: a funcao adaptativa foi restaurada com duas camadas de logo (`.vel-header-logo-blue` e `.vel-header-logo-white`), crossfade de `900ms`, histerese por tempo antes de trocar cor, cancelamento de timers/frames e reset para azul quando um modal/painel do header esta aberto. A deteccao agora ignora elementos interativos pequenos (`button`, `a`, `input`, `textarea`, `select`) e so considera fundos estruturais ou areas largas o bastante para realmente estarem atras da logo.
- Legibilidade permanente da logo: a logo azul e a branca mantem `filter: drop-shadow(...)`. O arquivo `public/logo-azul.png` foi verificado com `hasAlpha: true` e 4 canais, entao o `drop-shadow` usa o canal alfa da imagem e acompanha a silhueta da logo, diferente de `box-shadow`, que criaria uma sombra retangular na caixa do elemento.
- Validacao local da correcao: `npm run typecheck` e `npm run build` passaram; browser mostrou `.vel-header-logo-stack is-blue`, camadas azul/branca presentes, transicao `opacity 0.9s`, filtro com `drop-shadow(...)`, controles removidos, surface do header preservada com `blur(2px) saturate(1.8)`, botoes do header com `backdrop-filter: none`. Ao alinhar a logo sobre o botao azul pequeno `Comecar Agora`, a logo permaneceu azul, evitando o acionamento indevido por areas pequenas. Ao abrir o menu, a logo e a surface desmontaram, `modal-overlay-active` entrou, `theme-color` ficou `#111827` e o backdrop do modal continuou com `blur(8px)`.
- Deploy da correcao da regressao: `https://velcurriculo-k558h8cox-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado no alias de producao.
- Ajuste apos teste real: a funcao ainda nao disparava em alguns cenarios porque a leitura aceitava cedo demais uma camada clara/translucida e tambem dependia de scroll no `window`. A deteccao foi alterada para decidir por ponto, varrendo a pilha de elementos atras da logo e priorizando cores diretas antes de cores herdadas; o listener tambem passou a observar scroll capturado no `document` e na `.app-safe-shell`. A sombra branca foi removida: a logo azul agora usa apenas `drop-shadow` escuro/azul sutil, e a camada branca usa sombra escura/azul sem halo branco. Validacao local: `npm run typecheck` e `npm run build` passaram; browser confirmou filtros sem branco na logo azul, transicao `900ms`, botoes sem `backdrop-filter`, controles removidos e botao azul pequeno ainda sem acionar troca indevida.
- Deploy do ajuste: `https://velcurriculo-7ttj56its-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado no alias de producao.
- Ajuste de cobertura da logo adaptativa: teste real apontou falhas no preview do curriculo e em algumas areas azuis. A leitura foi ampliada para aceitar sintaxes modernas de cor (`rgb(0 86 214 / .9)`), hex direto, gradients com `rgb(...)`, cor de texto/borda/fill/stroke quando o elemento e visualmente relevante, e botoes/links grandes o suficiente para ficarem realmente atras da logo. O preview do curriculo ganhou heuristica propria: quando a logo cruza a faixa superior ou elementos de destaque (`#resume-name`, `#contact-info`, `#profile-pic-container`, `.section-title`), a decisao considera a cor tema `--theme-color`/`--theme-section-title-color`, pois o wrapper do preview pode ser branco/transparente mesmo quando a area visivel e azul. Validacao local: `npm run typecheck` e `npm run build` passaram.
- Deploy do ajuste de cobertura: `https://velcurriculo-q5zl9b5jp-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado no alias de producao.
- Ajuste visual da sombra: a sombra foi removida da camada azul (`.vel-header-logo`) e mantida apenas na camada branca (`.vel-header-logo-white`). Resultado esperado: logo azul sem sombra; sombra visivel somente durante/apos a troca para branco.
- Validacao do ajuste visual da sombra: `npm run typecheck` e `npm run build` passaram; browser confirmou `.vel-header-logo-blue` com `filter: none` e `.vel-header-logo-white` com `drop-shadow(...)`.
- Deploy do ajuste visual da sombra: `https://velcurriculo-550lz6za5-marcos-mj-santos-projects.vercel.app`, alias `https://velcurriculo.com.br`, HTTP 200 confirmado no alias de producao.
- Ajuste do menu do header: o painel de menu passou a usar altura responsiva (`min(690px, calc(...))`) e compactacao por altura de viewport para manter opcoes e contatos visiveis quando houver espaco. O contato Instagram voltou a usar o icone `Instagram` do `lucide-react`.
- Correcao de interpretacao: os botoes flutuantes de Notificacoes e Perfil pertencem a barra do cabecalho e foram restaurados. O pedido de remocao se aplicava aos itens equivalentes dentro do menu; portanto `Notificacoes` e `Meu Perfil` foram removidos do painel de menu, mantendo acesso por seus botoes flutuantes.
