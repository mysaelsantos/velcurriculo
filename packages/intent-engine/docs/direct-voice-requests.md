# Pedidos diretos na chamada

Correção em 10 de outubro de 2026.

A chamada já encaminha a fala concluída para o mesmo `handleText` do chat. Não havia um bloqueio geral de aprovação na captura. A reprodução encontrou lacunas na interpretação: “coloca minha idade como 23 anos” e “altera a idade para 23” viravam escolha de campo; “eu quero que você mude meu nome” e “eu gostaria que você removesse a habilidade Photoshop” viravam conversa. Esse desvio permitia que o provedor respondesse perguntando novamente pela edição.

O analisador agora reconhece introduções de pedidos e formas verbais revisadas somente na posição da ação. Não usa aproximação textual para autorizar valores ou modificar nomes. Pedidos completos viram operações diretas; revisão do resumo continua indo ao DeepSeek com escopo limitado ao resumo. O prompt explicita que o pedido já autoriza a execução e que não deve pedir outra confirmação. Essa instrução não garante sozinha o comportamento de um provedor real: o roteamento e a validação das operações continuam sendo feitos pela aplicação.

O separador de comandos reutiliza as introduções e formas de fala para pedidos coordenados. Expressões de cortesia não são enviadas separadamente à IA. Tags finais fora de aspas, como “, pode ser?”, não entram no nome. Verbos dentro de valores sem um novo campo não abrem outro comando, preservando “Rua Muda e Altera” e “Organização e Melhora contínua”.

Negação, condição, valores inválidos, idioma sem nível e itens duplicados continuam impedindo uma gravação indevida. O esclarecimento pede o dado ou item ausente. Desfazer, concorrência, revisão do currículo e sessão permanecem no executor existente. Não foram alterados captura, segmentação, Whisper ou os bloqueios de silêncio e ruído.

Validação:

- `npx tsx scripts/intent-direct-requests-tests.ts`: 608 casos sintéticos, com comparação de currículo completo, roteamento de geração, preservação de valores e rejeições.
- `test:voice:conversation`: mobile e desktop, quatro edições diretas reais pela fila da chamada, resposta com Desfazer sem aprovação, nenhuma chamada ao provedor nessas edições; geração do resumo por endpoint simulado, sem reiniciar a captura. Também conserva os testes de fila, encerramento, contexto e apresentação.
- `test:voice:silence`: silêncio, zumbido, estática e offset geram zero requisições e mensagens nos dois viewports; duas falas iguais reais geram dois pedidos.
- `test:voice`, `test:intent-engine`, `test:intent-robustness`, `test:intent-natural`, `test:intent-reported`, `test:intent-regression39`, `test:intent-collections`, `test:intent-api`, `test:vel:chat` e checagem de tipos.

Transcrição e provedor são simulados nos testes de interface. Microfone físico e reconhecimento no Android continuam sendo a validação do usuário.
