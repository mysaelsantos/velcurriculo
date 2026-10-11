# Valores completos em pedidos de voz — 11/10/2026

## Problemas reproduzidos

- “Troca o template para a Moderna.” chegava ao campo correto, mas rejeitava a flexão feminina de Moderno.
- “Adicione idade, 23 anos.” abria o card: a vírgula junto ao nome do campo não era uma atribuição reconhecida.
- Também falhavam “Mude a cor, azul”, “Mude o nome, Marcos Santos”, “Adicione a idade de 23 anos”, “Tenho 23 anos de idade” e “Coloque 23 anos na idade”.

## Correção

Clássico/clássica e moderno/moderna identificam os mesmos modelos existentes. A normalização se limita ao catálogo fechado do visual; não altera nomes próprios ou valores livres.

O parser de campos exatos reconhece vírgula, dois-pontos, igual e travessão/hífen com espaços entre campo e valor. A primeira fronteira do campo é separada do conteúdo; vírgulas posteriores em nomes, cargos, endereços e resumos são preservadas. As proteções de terceiros examinam o cabeçalho, evitando recusar um endereço como “Rua do meu irmão, 10”. Perguntas, negações, condições e instruções de grafia continuam passando pelos controles existentes antes da atribuição.

Idade admite “de/com 23 anos”, “23 anos de idade” e valor antes do campo explicitamente identificado. O valor inteiro continua sendo validado antes de qualquer sanitização: decimal, negativo, ano de nascimento, duração, alternativas e valores fora de 14–99 não são gravados. Nenhuma mudança transforma um valor inválido em remoção.

Pedidos coordenados aceitam a mesma pontuação nos campos subsequentes. A aplicação, IDs, limites, desfazer e contratos de grupos usam o executor existente.

## Evidências

- `test:intent-spoken-values`: 696 casos sintéticos, comparando o currículo final inteiro e o atalho síncrono. Inclui flexões femininas, verbos falados, pontuação, idade por extenso, vários campos, valores literais, pendência anterior, correção de visual e ranking adversarial para casos que não podem gravar.
- Regressões: coordenação (219), pedidos próximos (728), pedidos simples (542), robustez (600, incluindo 200 críticos), motor, coleções, 39 exemplos congelados, comandos reportados (221), operações naturais, chat e voz.
- API v1 e v2: as duas frases das imagens retornam operações compatíveis, sem mudar catálogo, autenticação ou protocolo.
- Interface em 390/1440 px: frases reportadas editam diretamente sem abrir o card; desfazer restaura a idade anterior; comandos coordenados e endereços são preservados; decimais, negações e condições não gravam. Provedor indisponível e IA da sessão desligada nessa suíte.
- Tipos, imports das rotas e build.

Pesos, tokenizer, banco semântico, URLs do modelo e Groq foram preservados. As frases de voz são transcrições sintéticas: estes resultados não medem a qualidade da captura/transcrição no Android físico nem garantem entendimento de qualquer frase.
