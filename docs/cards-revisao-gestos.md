# Revisão da otimização dos cards

A revisão focou a geometria isolada por quadro, o ciclo de vida dos gestos e a troca entre os modos do painel compartilhado. A atualização visual no StrictMode funcionou sem reconstruir o formulário a cada movimento. A revisão encontrou falhas nas interrupções e na identificação do ponteiro, algumas anteriores à otimização.

## Problemas corrigidos

- A alça aceitava clique direito e ponteiros secundários. Agora apenas o botão principal do ponteiro primário inicia o gesto, e só o identificador que o iniciou pode mover, concluir ou cancelar esse gesto.
- A perda da captura, a perda de foco da janela e a ocultação do documento podiam deixar o painel em estado de arrasto. Esses eventos agora cancelam e restauram o estado normal, sem confirmar abertura ou fechamento.
- Um toque inicial na barra podia continuar pendente depois de solto fora dela ou depois de o card abrir por outra ação. A terminação no documento e as mudanças externas de abertura/disponibilidade limpam também esse toque pendente.
- A soltura usava somente a posição do último evento de movimento. Agora considera a coordenada final da soltura, inclusive quando o próximo quadro ainda está pendente, e confirma uma única vez.
- Um gesto do currículo podia permanecer ativo durante a troca para Vagas. O modo inativo agora invalida o gesto e solta sua captura; a soltura posterior não altera o card do outro modo.

Durante a correção, o teste integrado detectou uma diferença importante: o campo de texto recebe captura implícita em telas de toque. O início do arrasto transfere essa captura para o painel. O cancelamento de `lostpointercapture` verifica o elemento que perdeu a captura para permitir essa transferência normal. Há um teste com toque nativo cobrindo a passagem do campo para o painel.

Nenhum efeito, desfoque, sombra, curva, duração ou gesto válido foi removido. O cancelamento devolve o painel ao repouso usando as transições existentes.

## Lacunas dos testes corrigidas

O teste isolado de redimensionamento ainda usava o caminho que atualizava o estado da tela a cada movimento. Ele agora usa a fonte isolada de movimento e o StrictMode, como o aplicativo. A suíte da barra compartilhada passa a mudar de modo durante um arrasto e verifica o cancelamento do ponteiro antigo e a preservação do card do currículo.

`npm run test:vel:panel-gestures` cobre 14 cenários: atualização por quadro sem reconstruir o formulário, clique secundário, transferência nativa de captura, segundo ponteiro, cancelamento secundário, soltura rápida, soltura fora da barra, abertura externa com toque pendente, perda de captura, bloqueio durante o gesto, perda de foco, documento oculto, toque estático no título e desmontagem com quadro pendente. A reprodução inicial e a execução corrigida ficam em `artifacts/vel-panel-audit/`.

Os testes usam Chromium local, dados fictícios e respostas controladas. Não substituem a conferência física em Safari/iOS e Android; os comportamentos de captura e teclado nesses navegadores ainda não foram medidos nesta revisão.

## Resultado da validação

Os 14 cenários específicos passaram. A suíte do painel compartilhado passou em 320, 390 e 1440 pixels e com movimento reduzido em 390 pixels, incluindo a troca para Vagas com o botão do mouse ainda pressionado. Os testes de redimensionamento passaram em 320, 390 e 1440 pixels com e sem movimento reduzido, além dos formulários reais de contato e cupom em 390 e 1440 pixels. O fluxo integrado de Vagas passou com toque nativo, retentativa de detalhes, título fixo, salvar e reabrir pela barra.

No build de produção revisado, a mediana de JavaScript durante o arrasto foi 324,551 ms, comparada a 752,490 ms na versão anterior à otimização: redução observada de 56,9%, em três execuções com CPU limitada a 4×. Os valores variam entre execuções e não representam a duração da animação nem uma promessa de FPS. A comparação do card aberto e durante o gesto manteve geometria e estilos idênticos; as diferenças de rasterização ficaram abaixo da tolerância de 0,1%. Os arquivos da rodada revisada usam o rótulo `review-after` em `artifacts/vel-panel-performance/`.

Typecheck e build passaram. Nenhuma etapa usa cobranças reais ou provedores de IA.
