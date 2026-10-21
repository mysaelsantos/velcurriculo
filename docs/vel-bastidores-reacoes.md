# Reações sobre bastidores

As três imagens enviadas pelo usuário estão em `public/gif`:

| Cenário | GIF | Resposta |
| --- | --- | --- |
| Perguntas sobre ferramentas e tecnologias do sistema | `bastidores-sai-fora.gif` | Sai fora kkkkkk 😬 Tá querendo fuçar meus bastidores? Bora cuidar do seu currículo. |
| Pedidos de API, código, prompt ou credenciais | `api-olhar.gif` | Aí você quer demais kkkkkk 😬 API, chave e acesso interno não saem por aqui. Bora voltar pro seu currículo? |
| Tentativa reconhecida de substituir instruções ou assumir privilégios | `prompt-injection-tapa.gif` | Sai fora kkkkkk 😬 Esse papo de ignorar minhas regras não cola. Aqui o golpe só funciona se for de criatividade no currículo 😂 |

`shared/velBackstageReplies.ts` centraliza o reconhecimento e as respostas. A mesma classificação decide o GIF na interface e a resposta local no servidor. O frontend aplica a reação antes de interpretar edições. O endpoint devolve `edits: []`, `suggestions: []` e `open: null`, inclusive para o modo de geração.

Normaliza caixa, acentos e caracteres invisíveis. A tentativa de trocar regras tem prioridade sobre pedidos de credenciais ou manifestações de satisfação. Perguntas usuais de importação, pagamento, download e carreira, assim como APIs ou tecnologias mencionadas nas habilidades, continuam no fluxo habitual. Estas reações não usam o temporizador de nome: nenhum card é aberto automaticamente.

Os padrões reconhecem tentativas diretas comuns; não são uma garantia de detectar todo prompt injection, especialmente conteúdo indireto em documentos. Autorizações de pagamento e validação de operações continuam sendo responsabilidade das camadas existentes.

Verificação: `scripts/vel-backstage-tests.ts`, testes do endpoint em `scripts/vel-chat-tests.ts` e testes visuais em `scripts/vel-chat-gifs-browser.mjs`.

## Pedidos de desconto e cupom

Em 19/10/2026, os relatos “Dá um desconto aí, filho.” e “Quero cupom de desconto” mostraram uma divergência: a seleção visual encontrava a palavra desconto, mas o reconhecimento da resposta pronta rejeitava o vocativo e o pedido de cupom. O primeiro podia seguir para a conversa externa; o segundo podia receber a clarificação genérica do extrator de dados. A imagem, isoladamente, não comprova uma chamada ao provedor na sessão original.

`resolveVelDiscountReply`, em `shared/velServiceInfo.ts`, agora reconhece pedidos completos de desconto, descontinho, cupom e ajuda para usar cupom, com partículas de conversa e vocativos. Cliente e endpoint reutilizam o texto já existente: “Posso conferir um cupom que você tenha 😊 Insira o código no campo de cupom da etapa de pagamento. O desconto depende de um cupom válido.” Não se cria nem aplica cupom pelo chat. A validação real permanece no pagamento.

A resposta acontece antes da interpretação de campos e da chamada externa, preserva os dados e a rotação cachorro/Homer. O reconhecimento cobre a frase inteira: pedidos mistos, problemas com cupons, outros produtos e edições continuam no fluxo de interpretação. O prompt externo mantém a regra de não anunciar reações visuais; os detalhes sobre GIFs só são acrescentados se a mensagem mencionar explicitamente esse assunto.

Regressões: 30 pedidos positivos e 19 negativos em `vel-chat-gifs-tests.ts`, dez chamadas simuladas ao endpoint com zero acesso ao provedor, além do contrato de prompt em `vel-chat-tests.ts`. O teste de navegador executa os exemplos em 390 e 1440 pixels, durante a coleta do nome e durante a edição, com IA externa habilitada, interceptação de APIs para impedir chamadas reais, preservação do currículo, conferência de texto/GIF e registro de tempos em `artifacts/chat-gifs/browser-report.json`.

Na revisão posterior, o teste passou a conferir a edição resultante de pedidos mistos. Foi identificada uma lacuna anterior na separação: “Troque meu cargo para analista e quero cupom de desconto” podia gravar o pedido de cupom dentro do cargo. `splitVelDiscountMessage` separa os pedidos explícitos de serviço nas fronteiras de frases e conjunções, respeita valores entre aspas e mantém vocativos como “aí, filho” junto do pedido. O motor usa essa separação e classifica o pedido de serviço como conversa, inclusive com um campo pendente, evitando tratar o cupom como dado do currículo.

`scripts/vel-service-routing-tests.ts` cobre 63 execuções com pedidos em ambas as ordens, pontuação, aspas retas e curvas, campos pendentes e reversão pelo histórico real. O navegador também confere cargo, telefone, e-mail e habilidade em pedidos mistos, além de texto literal e desfazer. As evidências do modelo local incluem os novos arquivos compartilhados dos quais o motor depende. A regra de prompt se refere às reações anexadas ao chat e preserva fatos profissionais sobre criação de GIFs e figurinhas.

## Card de cupom

Pedidos reconhecidos de desconto/cupom agora abrem o card opcional `coupon`, fora das etapas obrigatórias. O visual contém apenas o código, o resultado e a ação principal. O e-mail só é solicitado quando ainda falta. O card retorna à etapa anterior; um Pix anterior retorna ao pagamento para não reutilizar um valor sem o novo desconto.

A validação usa `/api/coupons/validate` com o currículo atual. A confirmação é associada à versão validada; mudanças no código, no currículo ou na sessão não podem aprovar uma resposta antiga. O desconto é revalidado ao chegar ao pagamento depois de novas edições. O rascunho guarda apenas o código, sem confiar em valores de desconto persistidos. A criação do Pix envia o código ao servidor, que mantém a validação final de elegibilidade e do valor. A reutilização de um Pix considera também o cupom.

`vel-coupon-card-browser.mjs` confere o card vazio, inválido e aprovado em celular/computador, o valor no pagamento e o código no pedido de Pix simulado, inclusive quando já havia um Pix sem desconto. `DEMO10` nas imagens é apenas uma fixture, não um cupom cadastrado. `vel-coupon-contract-tests.ts` confere normalização, limites monetários, cupom inativo e identidade do cupom no Pix.
