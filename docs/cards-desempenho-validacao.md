# Fluidez dos cards sem alterar efeitos

Durante o arrasto vertical, `useVelPanelDrag` atualizava o estado do componente `VelScreen` a cada movimento. Isso voltava a executar o fluxo de negócio, reconstruir os elementos do formulário, histórico, prévia e vagas e sincronizar as medições da navegação, embora só a geometria do painel tivesse mudado.

O gesto agora mantém a posição atual em uma fonte de movimento compartilhada. Apenas a superfície, o desfoque, o fundo inferior e a reserva de espaço da conversa assinam essa posição com `useSyncExternalStore`. As notificações são agrupadas por `requestAnimationFrame`, usando sempre a posição mais recente. O início e o fim do gesto continuam atualizando o estado da tela; os critérios de abertura, fechamento, cancelamento e toque permanecem os mesmos. A fonte cancela o quadro pendente ao terminar o gesto ou desmontar.

Os elementos dos formulários, da prévia, do histórico, dos botões e da barra continuam montados. Nenhuma camada de desfoque, sombra, máscara, animação, duração, curva ou mecânica foi removida ou reduzida. Os novos componentes de geometria retornam os mesmos elementos HTML, sem acrescentar contêineres ao layout. A ação inferior continua ancorada ao painel durante as mudanças de tamanho.

## Medição

O teste usa Chrome local, viewport de 390 × 844, CPU limitada a 4×, uma conversa fictícia de 24 mensagens e três execuções por versão, sem outros testes ou builds concorrentes. Compara a versão compilada anterior com o novo build. Cada execução expande e reduz o contato e faz 40 movimentos verticais, incluindo reversão e soltura. As chamadas externas são interceptadas.

| Cenário | JavaScript antes, mediana | Depois, mediana | Redução observada |
| --- | ---: | ---: | ---: |
| Arrasto vertical | 752,490 ms | 288,109 ms | 61,7% |
| Mostrar/remover campo de WhatsApp | 162,474 ms | 134,623 ms | 17,1% |

Esses números medem o trabalho de JavaScript durante o cenário completo, não a duração da animação ou uma garantia de FPS em qualquer aparelho. As animações continuam com seus tempos originais. A redução de custo de layout e dos quadros atrasados foi mais clara no servidor de desenvolvimento; os valores acima usam o build de produção, evitando atribuir esse ganho adicional ao produto publicado.

O teste também captura o card aberto e um arrasto mantido antes de soltar. A comparação exige igualdade nas posições e dimensões do painel e rodapé, opacidades, cinco filtros e máscaras do desfoque, sombra, tempos de transição, espaço inferior da conversa e fundo inferior. As capturas apresentaram menos de 0,06% de canais de cor diferentes, dentro da tolerância de rasterização de 0,1%; os estilos e a geometria comparados foram iguais.

Reprodução: executar `npm run test:vel:panel-performance` em cada build local com `SWIPE_TEST_ORIGIN`, `PERF_LABEL` e `PLAYWRIGHT_MODULE_PATH` configurados; depois executar `node scripts/vel-panel-performance-compare.mjs`. Os rótulos padrão da comparação são `production-before` e `production-after`; podem ser alterados com `PANEL_PERF_BEFORE` e `PANEL_PERF_AFTER`. Dados e capturas ficam em `artifacts/vel-panel-performance/`.

## Verificação funcional

- Cards em 320, 390, 768 e 1440 pixels: filtros, detalhes, retentativa assíncrona, rolagem, título fixo, salvar e reabrir pelo gesto da barra.
- Arrasto nativo por toque nos três modos: altura, conteúdo e desfoque acompanham o dedo antes de soltar; mesmos valores visuais em posições equivalentes.
- Crescimento, redução e mudanças rápidas de conteúdo: rodapé fixo, reserva de rolagem e ação funcionando, inclusive com movimento reduzido.
- Formulários reais: campo extra de WhatsApp, erro e sucesso de cupom, limpar e alternar cards curtos e longos.
- Barra única em 320, 390 e 1440 pixels e com movimento reduzido: identidade dos componentes, rascunhos, transição/cancelamento, filtros, detalhes e isolamento de ditado entre modos.
- Zoom da prévia no build de produção em 390 pixels: pinça, arraste, limites, interrupção, animação de ajustar, edição e mudança de orientação.

Validações: `test:vel:panel-layout`, `vel-jobs-ui-browser.mjs`, `vel-shared-dock-browser.mjs`, `test:vel:preview-zoom`, `typecheck`, `build` e `test:security:secrets`.
