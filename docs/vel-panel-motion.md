# Estabilidade das transições do painel

## Escopo

Preserva os tempos, keyframes, desfoque, navegação, botões e formulários existentes.

- A altura é medida antes da pintura com o conteúdo e a reserva final do rodapé. O padding animado deixa de gerar destinos intermediários de altura.
- Expansões internas e conteúdo assíncrono continuam acompanhados pelo ResizeObserver do conteúdo.
- A conversa e o foco na prévia aguardam a geometria do painel se acomodar, com cancelamento em uma nova navegação ou interação manual.
- O foco revela somente o campo ativo, dentro da rolagem do painel, reservando espaço para o botão fixo. Mudanças de viewport reavaliam esse pedido.
- Pointercancel retorna à posição de repouso sem interpretar um gesto interrompido como toque ou conclusão de arrasto.
- Movimento reduzido também é respeitado nas rolagens programáticas.

## Validação

- `npm run test:vel:panel`: sete testes com relógio controlado (altura, viewport, cancelamento, destinos rápidos, prazo máximo, conclusão única e movimento reduzido).
- `npm run typecheck` e `npm run build`: aprovados.
- Navegador local: entrada, nome, recolher painel, lista de etapas, contato, expandir/recolher WhatsApp, foco seguido de navegação, redes, escolha de plataforma, formulário Telegram, botão dinâmico, retorno e conclusão sem cadastrar rede vazia.
- Medida final observada em Contato: conteúdo 325px + reserva 88px + alça 20px = painel 433px, mantendo transição de altura de 0,5s.

Ainda requer conferência em aparelhos reais: abertura/fechamento do teclado iOS/Android, interrupção de gestos pelo sistema e desempenho em aparelhos mais lentos. Os testes de viewport são simulados; não equivalem a essa conferência.

Importação, pagamento, download e toque em uma região da prévia não foram exercitados de ponta a ponta nesta rodada. Seus fluxos de dados não foram alterados; somente a coordenação comum do painel e da rolagem.
