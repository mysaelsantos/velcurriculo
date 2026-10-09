# Painel de uso e preferência da sessão

O card Teste de interpretação usa os mesmos componentes OptionCard e Toggle das etapas do currículo. No modo desenvolvedor, continua à direita quando o card inferior é fechado. A URL `?ui=vel&intentTest=1` também mantém o acesso ao teste.

As duas barras indicam a participação em até 100 pedidos medidos no chat desta aba. A barra IA externa conta pedidos que chegaram ao transporte do provedor; a barra Motor local conta regras ou interpretação semântica. Um pedido misto pode contar nas duas barras. Os percentuais não são confiança, precisão ou progresso de download. A precisão observada depende das avaliações manuais Acertou/Errou. Os tempos técnicos ficam em Ver tempos e detalhes.

O toggle IA externa nesta sessão guarda a preferência em sessionStorage. Ele bloqueia chat, geração/revisão de textos, sugestões de habilidades e importação com IA antes de chamar os endpoints. Desligar também aborta chamadas pendentes; uma revisão da preferência impede aplicar respostas antigas mesmo se a chamada ignorar o cancelamento ou se o toggle for religado. O modelo semântico no aparelho, as regras locais, os cards, o pagamento e a voz continuam com seus fluxos existentes. Uma chamada já recebida pelo servidor pode terminar no provedor, mas seu resultado cancelado não é aplicado.

A versão 2 do relatório exporta contagens, tempos, campos identificados e avaliações. Não inclui mensagens nem valores do currículo. As barras medem pedidos no chat; chamadas iniciadas diretamente em cards não são classificadas como novos pedidos do chat. O indicador Aguardando IA acompanha todas as operações externas pendentes.

Validação reproduzível:

- `npm run test:intent-ai-session`: bloqueio antes do transporte, operações permitidas, cancelamento, revisão após desligar/religar, limpeza e contagem de pedidos mistos.
- `npm run test:intent-diagnostics`: Chrome com dados sintéticos em 390 e 1440 px, duas barras, bloqueio sem rede externa, modelo WASM real com IA desligada, contagem de chamadas, respostas atrasadas, preferência após recarregar e relatório sem dados pessoais.

As APIs de IA nos testes de navegador são simuladas. O modelo local e os assets servidos pela aplicação são reais. As capturas, medições e logs ficam em artifacts/intent-engine e não entram no Git.
