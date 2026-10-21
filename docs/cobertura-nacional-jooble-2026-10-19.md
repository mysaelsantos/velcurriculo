# Como ampliar a cobertura Jooble

## O que medimos

68.077 é o `totalCount` da busca por **administrativo** no Brasil, não o tamanho da nossa base nem o total nacional de vagas únicas. A API trabalha com pesquisas e páginas; esse número não é uma promessa de exportação integral de registros estáveis. Novas vagas, encerramentos e mudanças na ordenação podem afetar uma travessia.

Em três consultas reais adicionais, sem alterar o catálogo em produção:

| Tamanho solicitado | Página | Retorno |
| --- | --- | --- |
| 1.000 | 1 | 30 |
| 200 | 1 | 30 |
| 100 | 2 | 100 |

A página 2 contém 100 IDs distintos, dos quais 95 não estavam na seleção atual. Isso confirma que há mais páginas úteis; não confirma que a última página dessa busca estará acessível. Tamanhos acima de 100 testados caíram para 30, em vez de ampliar a resposta. A documentação não declara um tamanho máximo, portanto usamos 100 como tamanho validado, sem afirmar que investigamos todos os tamanhos possíveis.

Com 100 resultados por chamada, uma travessia ideal de 68.077 correspondências exigiria pelo menos **681 chamadas**, antes de repetição, erro ou atualização. A [documentação Jooble](https://jooblehelpcenter.freshdesk.com/en/support/solutions/articles/60001448238-rest-api-documentation) estabelece **500 chamadas totais por chave gratuita**, não mensais. Não consultamos um saldo restante verificável da conta. Logo, a chave gratuita não é base sustentável para uma carga dessa dimensão com o tamanho validado. Nenhuma compra, contratação, nova conta ou troca de chave para contornar limites foi realizada.

## Duas implementações possíveis

**Busca na fonte, com paginação e cache compartilhado — caminho inicial recomendado.** O usuário informa cargo e localização; o servidor consulta essa pesquisa no Jooble e devolve uma página de cards, com botão de próxima página. Resultados equivalentes usam o mesmo cache. A interface mostra a contagem de correspondências informada pela fonte separadamente da quantidade efetivamente carregada. Isso permite pesquisar um universo maior sem baixar todo o universo antecipadamente. Não garante acesso irrestrito a cada resultado, e continua consumindo a franquia nas consultas não atendidas pelo cache. Antes de liberar amplamente para visitantes, é preciso confirmar volume suficiente e política de armazenamento com o fornecedor. A busca atual do VelCurrículo ainda filtra o catálogo local: esta mudança não foi implantada nesta investigação.

**Base própria de grande volume.** Exige autorização e capacidade de acesso recorrente: ampliação formal da franquia ou fornecimento de dados em lote, se o fornecedor oferecer. A existência de especificações XML para enviar vagas **ao Jooble** não prova que exista um feed para exportar a base **do Jooble**. Também precisa de armazenamento pesquisável, paginação no servidor, importação com continuação persistente, atualização incremental, expiração e monitoramento. O formato atual de catálogos/registro em JSON integral e renderização de todos os cards deve ser substituído para essa escala. Aumentar um número no importador não resolve essas condições.

Para páginas individuais elegíveis ao Google, o acesso ampliado à API de resumos ainda não resolve a ausência de descrição integral, data original e localização precisa. Esses dados precisam chegar por uma fonte que os forneça e autorize republicação; não devem ser reconstruídos com a data de importação ou texto inventado.

## Pedido preparado ao Jooble — não enviado

Assunto: Ampliação de acesso à REST API Brasil — VelCurrículo

Olá, equipe Jooble.

Somos responsáveis pelo VelCurrículo, https://velcurriculo.com.br, e já utilizamos a REST API do domínio brasileiro, com identificação da fonte e encaminhamento da candidatura ao link recebido. Queremos ampliar a busca para cargos e localidades em todo o Brasil, com cards próprios, paginação, cache compartilhado e atualização das vagas.

A documentação informa 500 requisições totais por chave gratuita. Uma pesquisa de nossa amostra retornou 68.077 correspondências. Poderiam informar:

1. Condições para acesso contínuo com maior volume, limites por minuto/dia/mês, custos e eventual modelo de parceria para publishers.
2. Tamanho máximo de página, limite de profundidade/total recuperável por pesquisa e estabilidade da paginação. Nos testes, pedidos de 100 retornaram 100 itens, enquanto 200 e 1.000 retornaram 30.
3. Disponibilidade de atualização incremental, exportação autorizada em lote ou feed de saída para publishers, caso exista.
4. Permissões e prazos para cache e armazenamento, atribuição, manutenção de links, atualização e encerramento de anúncios.
5. Possibilidade de receber descrição integral, data original de publicação, prazo de validade e geografia estruturada; condições para publicar páginas individuais no VelCurrículo com JobPosting e descoberta pelo Google.

Podemos fornecer o identificador da integração por canal privado indicado por vocês. Não incluímos a chave nesta solicitação.

Obrigado,
Equipe VelCurrículo

O pedido está preparado para revisão. Não foi enviado a fornecedores e não implica contratação. O [portal oficial de publishers](https://jooble.org/partner/for-publishers) e o [acesso REST Brasil](https://br.jooble.org/api/about) são referências para o encaminhamento; contato e condições de alto volume ainda precisam ser confirmados.

## Evidência local

Os relatórios sem credenciais ficam em `artifacts/jobs-api-access/jooble-page-size-*-probe.json` e `artifacts/jobs-api-access/jooble-pagination-audit.json`. Os resultados completos das consultas são amostras de diagnóstico ignoradas pelo Git, sem publicação automática. A produção continua com a seleção anteriormente validada.
