# Remoção de seções completas

A frase “Apague todos os cursos complementares” antes retornava `open`, pois apenas remoções por ID/referência eram suportadas. Agora comandos explícitos de remoção reconhecem seções completas e geram `collection_clear` para cursos, idiomas, habilidades, formações ou experiências. A operação esvazia apenas a coleção solicitada. Uma lista com mais de 12 itens continua sendo uma única operação atômica; não passa pela expansão de um comando por item nem perde itens pelo limite de operações.

O reconhecimento aceita verbos como apague, remova, exclua, retire, tire e limpe, seus infinitivos e variantes brasileiras informais. O escopo pode vir de “todos os meus”, “minhas”, “lista de” ou de uma seção no plural. Formas singulares de formação/experiência exigem escopo explícito de seção inteira; referências a um item continuam usando ID. “Apague todos os cursos, idiomas e habilidades” é um grupo dependente validado inteiro. Pedidos com outro verbo após “e” são segmentados, incluindo negações. A vírgula após “por favor” pertence ao mesmo pedido.

Perguntas, negações, terceiros, filtros e exceções não viram uma remoção integral. Pedidos como “apague todos os cursos exceto Excel” continuam pelos cards, sem interpretar o filtro como autorização para esvaziar tudo. Curso específico/posição mantém a resolução existente; nomes duplicados exigem escolha. Lista já vazia é uma operação sem efeito, sem confirmação de exclusão realizada.

O executor existente atualiza as etapas e os índices; experiências vazias passam a `bin=no`. O desfazer restaura IDs e dados anteriores, preservando alterações manuais posteriores. Habilidades possuem merge de três versões também para listas de strings, para restaurar as removidas sem apagar novas habilidades.

O catálogo declara a nova operação. IDs, aliases e exemplos usados no banco semântico permanecem os mesmos; pesos, tokenizer, banco, limiares e versão de consulta não mudaram. Esse reconhecimento é determinístico e funciona com IA externa desligada, sem baixar o modelo.

`npm run test:intent-collections` cobre frases positivas/negativas, lista de 20 cursos, escopos coordenados, referência única/duplicada, desfazer, alterações posteriores e etapas. O teste de navegador usa currículo sintético, bloqueia APIs e verifica a frase reportada, exclusão integral, desfazer e ausência de download do modelo.
