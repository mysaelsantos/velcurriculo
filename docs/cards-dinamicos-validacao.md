# Redimensionamento dos cards

A superfície externa de `VelPanelSurface` já animava a altura durante 500 ms. O corpo interno, porém, recebia imediatamente a altura de destino em pixels. O rodapé era absoluto em relação a esse corpo: ao crescer ou encolher, seu ponto de ancoragem saltava antes de a superfície terminar o movimento.

A correção mantém uma única altura de referência. O contêiner interno preenche a superfície com `position: absolute; inset: 0`, e a área de rolagem usa `height: 100%`. Conteúdo, rolagem e rodapé acompanham a altura realmente exibida. O botão continua ancorado à borda inferior; a reserva de espaço no conteúdo permite alcançar o último campo sem sobreposição.

A reprodução com o componente real apresentou deslocamento de 220 pixels no botão antes da correção. Depois, o mesmo cenário apresentou zero deslocamento. O teste acompanha cada quadro durante crescimento, redução e mudanças sucessivas de destino, em 320, 390 e 1440 pixels e com movimento reduzido. Também verifica a rolagem até o último campo e o funcionamento da ação.

Os cenários do aplicativo incluem mostrar e remover o campo de WhatsApp, resposta assíncrona de cupom inválido e válido, limpar o feedback e alternar entre o card curto do cupom e as regras mais longas. O fluxo de Vagas cobre filtros, carregamento e retentativa de detalhes, rolagem e arraste vertical do mesmo painel.

Validação: `npm run test:vel:panel-layout` e `node scripts/vel-jobs-ui-browser.mjs`. Os testes usam servidor local, dados fictícios e respostas controladas, sem criar cobranças ou chamar provedores de IA. Os registros por quadro ficam em `artifacts/vel-panel-layout/`.
