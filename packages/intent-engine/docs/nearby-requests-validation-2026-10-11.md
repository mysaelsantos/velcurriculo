# Revisão de comandos próximos — 11/10/2026

A revisão reproduziu uma troca indevida entre subcampos: “Mude o modelo para azul” alterava a cor e “Mude a cor para clássico” alterava o modelo. Também encontrou pedidos completos que abriam cards: artigos antes dos modelos, layout sem conector, idade declarada com “estou com”, número do WhatsApp e alteração de proficiência de um idioma existente. Cumprimentos dirigidos à Vel, agradecimentos e saudações antes de declarações tinham caminhos inconsistentes.

A interpretação de visual agora é compartilhada pelos atalhos síncronos e pelo motor assíncrono. Cor e modelo mantêm sua identidade; valores incompatíveis geram esclarecimento sem escrita ou redirecionamento semântico. Valores fechados aceitam somente a paleta, hexadecimal de seis dígitos e os três modelos existentes. Trocas de/para e correções posteriores mantêm o mesmo subcampo. Texto livre que menciona template nas habilidades continua literal.

Idade, estado civil e telefone reconhecem a gramática acrescentada sem transformar nomes, endereços ou URLs. Declarações explícitas prevalecem sobre pendências de nome/cargo e preenchimento inicial. Perguntas, condições, negações, terceiros e números inválidos não autorizam escrita. Referências a parentes no cabeçalho não criam pendências para o nome do titular; menções a parentes dentro de valores livres permanecem intactas.

Alterar o nível de um idioma exige um único item existente. Ausência ou duplicidade exige esclarecimento, e o ID existente é preservado. A inclusão de um idioma continua exigindo o nível. Cumprimentos e agradecimentos completos recebem resposta local; não consomem pendências nem chamam o provedor. Saudações antes de comandos não criam uma tarefa extra de conversa.

Validação realizada:

- `test:intent-nearby`: 728 casos sintéticos com comparação do currículo final completo, variantes de modelos, correções, valores incompatíveis, gramática, fluxo inicial e pendências. Inclui ranking simulado favorável para verificar que semântica não contorna a rejeição do campo.
- Regressões: 542 verificações de comandos simples; 600 casos de robustez, incluindo 200 críticos e 400 pedidos automáticos; motor, comandos relatados, operações naturais, API e chat.
- Navegador em 390 e 1440 px: execução real, persistência, respostas, correção de modelo, desfazer que preserva a cor, ausência de cards para instruções completas e ausência de chamadas ao provedor. Diálogos naturais, seleção e conflitos também passaram.
- Conversa por voz: comandos diretos de idade, estado civil e layout, além dos cenários existentes de fila, cancelamento e geração. Captura e transcrições são simuladas; isso valida o fluxo, sem certificar reconhecimento do Groq ou Android físico.
- Checagem de tipos e build de produção.

Não houve mudança de pesos, tokenizer, runtime, exemplos semânticos ou URLs imutáveis. Os casos sintéticos não representam uma garantia de precisão em todas as frases. Comandos com informação ausente, valor incompatível ou alvo ambíguo continuam pedindo somente o esclarecimento necessário.
