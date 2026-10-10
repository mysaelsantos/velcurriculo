# Valores de campos qualificados — 10/10/2026

O usuário confirmou que “mude o nome do currículo para Marcos Santos” gravou “do currículo para Marcos Santos” no nome. A falha foi reproduzida no interpretador da publicação e87f85d.

## Causa e correção

O reconhecimento de comandos compactos capturava todo o texto após o alias “nome”, incluindo o qualificador e a preposição da atribuição. Além disso, após reconhecer um alias completo seguido de “para”, continuava procurando aliases menores: “nome completo para Marcos Santos” podia virar “completo para Marcos Santos”.

- Tratar “do currículo”, “do meu currículo”, “no currículo”, “no meu currículo” e “dos dados pessoais” como parte do descritor do campo.
- Compartilhar a captura de atribuições de campos pessoais entre as rotas de interpretação. Atribuições qualificadas explícitas têm precedência sobre os reconhecimentos naturais específicos.
- Depois de reconhecer um alias completo, encaminhar sintaxe de atribuição e referências ao parser correspondente; não tentar capturar o valor usando uma parte menor daquele alias.
- Preservar o valor original após a preposição. Nomes com “e”, acentos, números, URLs e valores entre aspas continuam sendo valores.
- Referências não suportadas, como nome de arquivo/documento, não autorizam alteração do nome pessoal. Um ranking semântico favorável ao nome também não autoriza essa gravação.
- Uma referência ambígua não vira uma pendência de valor pessoal. Responder “Sim” depois de uma referência a arquivo não grava “Sim” no nome.
- Corrigir o campo quando o usuário reenviar a instrução explícita, inclusive se o nome atual contém o fragmento gravado anteriormente. Currículos existentes não são normalizados em segundo plano.

## Validação

O teste do motor acrescenta 216 combinações de 12 descritores, três verbos e seis qualificadores, além de referências a terceiros/arquivos, aliases completos, valores literais, comparação integral do currículo e reparação de um nome previamente incorreto. Há teste de semântica simulada e diálogo após uma referência ambígua.

As regressões incluem 600 mensagens/200 críticas, 39 cenários congelados, 161 casos naturais, 64 casos de QR, auditoria, coleções, API e contratos de chat. Tipos/build e as 301 consultas do banco são conferidos. Catálogo, consulta v4, pesos, tokenizer, banco e runtime permanecem os mesmos.

INTENT_NAME_ONLY=1 no teste de navegador valida a frase do usuário em 390 e 1440 px, currículo completo com apenas nome alterado, alias completo, nome com “e”, confirmação concreta, desfazer e negação. Não chama provedor. O teste de geração mista também é reexecutado para preservar a revisão de texto autorizada.

Os relatórios do navegador e a conferência da publicação ficam em artifacts/intent-engine/scoped-name-* e artifacts/intent-engine/browser/scoped-name-*.json. Os resultados abrangem as amostras verificadas; não certificam compreensão de qualquer frase nem desempenho em Android físico.
