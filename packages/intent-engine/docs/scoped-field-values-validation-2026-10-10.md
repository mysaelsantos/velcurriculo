# Valores de campos qualificados — 10/10/2026

O usuário confirmou que “mude o nome do currículo para Marcos Santos” gravou “do currículo para Marcos Santos” no nome. A falha foi reproduzida no interpretador da publicação e87f85d.

## Causa e correção

O reconhecimento de comandos compactos capturava todo o texto após o alias “nome”, incluindo o qualificador e a preposição da atribuição. Além disso, após reconhecer um alias completo seguido de “para”, continuava procurando aliases menores: “nome completo para Marcos Santos” podia virar “completo para Marcos Santos”.

- Tratar “do currículo”, “do meu currículo”, “no currículo”, “no meu currículo”, “dos dados pessoais”, “neste/nesse currículo” e “que aparece/está no currículo” como parte do descritor do campo.
- Compartilhar a captura de atribuições de campos pessoais entre as rotas de interpretação. Atribuições qualificadas explícitas têm precedência sobre os reconhecimentos naturais específicos.
- Depois de reconhecer um alias completo, encaminhar sintaxe de atribuição e referências ao parser correspondente; não tentar capturar o valor usando uma parte menor daquele alias.
- Delimitadores de atribuição fora de aspas impedem captura compacta. Cabeçalhos que começam por um alias e acrescentam uma referência desconhecida exigem esclarecimento, em vez de gravar o cabeçalho ou recortar um nome próprio. Valores literais entre aspas continuam sendo capturados completos.
- Preservar o valor original após a preposição. Nomes com “e”, acentos, números, URLs e valores entre aspas continuam sendo valores.
- Referências não suportadas, como nome de arquivo/documento, não autorizam alteração do nome pessoal. Um ranking semântico favorável ao nome também não autoriza essa gravação.
- Uma referência ambígua não vira uma pendência de valor pessoal. Responder “Sim” depois de uma referência a arquivo não grava “Sim” no nome.
- Corrigir o campo quando o usuário reenviar a instrução explícita, inclusive se o nome atual contém o fragmento gravado anteriormente. Currículos existentes não são normalizados em segundo plano.
- Reconhecer orientações de grafia no valor do nome (letras, letras repetidas, acento e soletração). “Troque o nome para Gleice Kelly com Gleice com Y e S” foi reproduzido gravando a instrução inteira. Essas orientações passam a pedir o nome completo com a grafia exata, sem tentar deduzir a posição de Y e S. A pendência aceita o nome fornecido na resposta e revalida mudanças manuais do campo. Letras entre aspas isoladas continuam sendo instruções; um valor inteiro entre aspas autoriza o literal.
- Aplicar a mesma proteção no preenchimento inicial, correções e respostas a uma pendência. Uma edição independente de idade pode concluir enquanto o nome aguarda esclarecimento; não é enviada ao provedor para adivinhar a grafia.

## Validação

O teste do motor acrescenta 360 combinações de 12 descritores, três verbos e dez qualificadores, além de referências a terceiros/arquivos, aliases completos, valores literais, comparação integral do currículo e reparação de um nome previamente incorreto. Há teste de semântica simulada e diálogo após uma referência ambígua. A expansão encontrou “nome que aparece no currículo” ainda capturado incorretamente; o parser de atribuição passou a ter precedência geral sobre a captura compacta.

Também há 42 combinações de orientações de grafia e três formas de atribuição, nomes válidos com conjunções/letras, literal entre quatro tipos de aspas, pergunta/resposta completa, repetição de instruções, semântica simulada, campos independentes, edição manual concorrente, cancelamento e expiração. O nome de exemplo “Gleysy Kelly” é uma resposta digitada no teste, não uma grafia deduzida da mensagem do usuário.

As regressões incluem 600 mensagens/200 críticas, 39 cenários congelados, 161 casos naturais, 64 casos de QR, auditoria, coleções, API e contratos de chat. Tipos/build e as 301 consultas do banco são conferidos. Catálogo, consulta v4, pesos, tokenizer, banco e runtime permanecem os mesmos.

INTENT_NAME_ONLY=1 no teste de navegador passou em 390 e 1440 px: cinco frases qualificadas, currículo completo com apenas nome alterado, nome com “e”, confirmação concreta, pergunta de grafia, repetição de instruções sem gravação, resposta literal, desfazer e negação. Não chama provedor. A suíte completa passou nesses dois viewports com WASM real, geração mista e edição manual concorrente. O fluxo inicial passou separadamente com INTENT_INITIAL_ONLY=1: mantém o nome vazio durante o esclarecimento e conclui nome/cargo depois das respostas. Sua verificação inicial consulta a interface porque ainda não existe um rascunho persistido antes da primeira etapa concluída.

Os relatórios do navegador e a conferência da publicação ficam em artifacts/intent-engine/scoped-name-* e artifacts/intent-engine/browser/scoped-name-*.json. Os resultados abrangem as amostras verificadas; não certificam compreensão de qualquer frase nem desempenho em Android físico.
