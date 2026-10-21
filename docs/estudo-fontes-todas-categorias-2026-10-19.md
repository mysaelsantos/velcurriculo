# Fontes para várias categorias e cobertura nacional

Estudo de 19/10/2026, com consultas de leitura e análise local. Nenhum anúncio deste estudo foi publicado e nenhum fornecedor foi contatado. A produção anterior não foi alterada.

## Descobertas medidas

### Jooble: uma consulta sem cargo funciona

A requisição com `keywords:""`, `location:"Brasil"`, `page:1` e `ResultOnPage:100` retornou HTTP 200, **290.152 correspondências informadas e 100 anúncios**. Portanto, os 68.077 anteriores eram correspondências da busca “administrativo”, enquanto o recorte sem cargo é maior. Esses totais são informados pelo fornecedor, não representam anúncios armazenados por nós, não devem ser somados e não comprovam ausência de duplicatas ou disponibilidade de todas as páginas.

A consulta sem cargo foi uma chamada adicional da chave existente. Não contorna a franquia: permanecem as [500 chamadas totais da chave gratuita](https://jooblehelpcenter.freshdesk.com/en/support/solutions/articles/60001448238-rest-api-documentation). Com o tamanho de 100 validado, 290.152 registros demandariam pelo menos 2.902 chamadas em uma travessia ideal. A API continua oferecendo resumo e atualização, sem garantir descrição integral e publicação original. A seleção de cinco termos no nosso código é uma limitação da estratégia atual, não uma restrição a cinco profissões imposta pelo fornecedor.

Evidência: `artifacts/jobs-api-access/jooble-countrywide-probe.json`, com resposta de diagnóstico em arquivo separado ignorado pelo Git.

### Empregando Brasil: feed de saída efetivamente disponível

A [página de parceiros](https://empregandobrasil.com.br/parceiros/) declara que outros sites podem integrar suas vagas. Publica um XML de saída, atualizado a cada 12 horas e descrito como anúncios ativos dos últimos 30 dias. Diferentemente de documentos que apenas explicam como enviar anúncios a um agregador, este endereço entrega anúncios do fornecedor.

Endpoint público consultado uma vez, sem credencial:

`https://empregandobrasil.com.br/feeds/partners/jobs.xml`

Resultado real:

| Medida | Resultado |
| --- | --- |
| Resposta | HTTP 200; XML completo de 13.994.519 bytes |
| Anúncios / IDs / URLs distintos dentro do feed | 5.000 / 5.000 / 5.000 |
| Rótulos distintos de empresa | 1.154, incluindo rótulos de anonimização |
| Nomes distintos de empregadores identificados | 1.152; nomes diferentes não equivalem a CNPJs únicos |
| Anúncios com empregador não identificado/confidencial | 1.478 |
| Localidades cidade + UF distintas | 679, conforme campos fornecidos |
| Unidades federativas na amostra | 26, incluindo DF; Acre não apareceu |
| Descrições não vazias | 5.000; mediana de 1.699 caracteres de texto |
| Faixa de datas de publicação fornecidas | 15 a 19/10/2026 |

Foram encontrados cargos administrativos, atendimento, vendas, logística, tecnologia, saúde, indústria, construção, alimentação, limpeza, educação, financeiro, RH, agro, jurídico, estágio e aprendizagem. Os agrupamentos por palavras no relatório são exemplos exploratórios e se sobrepõem; não são uma classificação oficial de todos os anúncios. O portal também possui uma [página própria de áreas profissionais](https://empregandobrasil.com.br/categorias/), que organiza seu catálogo em 21 áreas.

O feed inclui ID, título, empresa, cidade, UF, datas e descrição em HTML, com link da página no Empregando Brasil. Há dois formatos de URL válidos: `/vagas/.../` e `/empresas-contratando/empresa/vaga/`. Não devemos descartar o segundo como URL inválida.

Uma amostra de três páginas — produto, vendas e armazém — respondeu HTTP 200. Os títulos, datas do feed e localidades estavam coerentes com o JobPosting das respectivas páginas. Isso não é uma validação de todas as candidaturas. Os [termos do serviço](https://empregandobrasil.com.br/termos/) informam que o destino externo de candidatura pode exigir autenticação na plataforma. O link da fonte deve ser mantido.

### Limites da conclusão sobre esse feed

- Exatamente 5.000 registros e uma faixa real de aproximadamente quatro dias sugerem possível corte de quantidade. É uma inferência, não um limite documentado. Não foi confirmada paginação, exportação histórica ou disponibilidade de todo o catálogo. Não usamos os aliases como se fossem outras fontes ou novos anúncios.
- Os campos `published` e `created` coincidem nas amostras; as datas também coincidem com o schema do portal. Ainda não confirmamos se representam a primeira publicação pelo empregador ou a publicação/importação no agregador. Não são automaticamente prova suficiente para enviar tudo ao Google.
- Não foi confirmado um status em lote para anúncios que saem do feed. Sair da janela não prova encerramento. Antes de retenção prolongada, definir confirmação de disponibilidade, expiração e comportamento para dados que ficam sem verificação.
- Empregador confidencial deve continuar confidencial. Não atribuir um empregador inventado. O relatório conta esses casos como qualidade a tratar, sem afirmar que todo anúncio anônimo é inválido.
- Não foi feita deduplicação entre esse feed e nossa seleção Jooble/Jobicy/WWR. Não anunciar uma soma como quantidade de oportunidades únicas.
- O feed foi acessado como distribuição de vagas, sem acessar ou coletar bases de candidatos, currículos ou dados protegidos por login.

Evidências: `artifacts/national-job-feeds-study.json`, `artifacts/national-feed-page-sample.json` e cópia local do XML ignorada pelo Git. `scripts/study-national-job-feeds.ts` repete a análise sobre os arquivos locais sem novas requisições.

## Outras opções verificadas

| Fonte | Opção real | Dependência ou limitação |
| --- | --- | --- |
| [Adzuna](https://developer.adzuna.com/overview) | API para publicar anúncios; filtros e categorias | Conta/chave ainda não obtidas. [Franquia padrão](https://developer.adzuna.com/docs/terms_of_service) de 250 chamadas/dia, 1.000/semana e 2.500/mês; volume e campos efetivos precisam de teste autenticado. Publicação requer atribuição. |
| [Careerjet Brasil](https://www.careerjet.com.br/partners/api/) | API oficial de publishers, pesquisa nacional e contratos/jornada | Requer chave própria. Retorno documentado em páginas de até 100, profundidade de 1 a 10, com resumo. Requisições devem ser originadas por ações reais do usuário, com IP, user-agent e Referer corretos; não é licença presumida para coletor de exportação em massa. |
| [WhatJobs publishers](https://www.whatjobs.com/info/help-and-faq/whatjobs-publisher-program-terms/) | Distribuição API/XML em volume e modelo comercial para publishers | Aprovação e acordo. O contrato restringe envio ao Google For Jobs sem consentimento escrito e exige rotina de atualização; não ativado. Não confundir com a API ATS de envio de vagas para o WhatJobs. |
| [Gupy job boards](https://developers.gupy.io/docs/integra%C3%A7%C3%A3o-com-job-boards-parceiros) | Canal de distribuição de empresas brasileiras para parceiros | Depende de parceria, seleção de vagas para o canal e credenciais próprias. Não oferece automaticamente todo o catálogo Gupy. |
| [Ashby partner feed](https://developers.ashbyhq.com/docs/dedicated-partner-job-feeds) | Feed dedicado JSON/XML de empregadores que aderirem ao canal | Exige parceria e adesão dos empregadores. Ajuda a trazer anúncios completos, sem representar toda a oferta nacional. |
| [Bons Empregos](https://www.bonsempregos.com/parceiros) | JSON/XML público documentado e testado | Recebeu 500 anúncios; localizações da amostra eram majoritariamente portuguesas. Cobertura brasileira não validada; não importar como Brasil. |

Dados regionais do Sine podem ser complementares, mas esta etapa não validou uma API pública nacional com anúncios ativos, campos completos e sincronização disponíveis ao nosso portal. Bases de contratações/CAGED e estatísticas não devem ser apresentadas como vagas abertas.

## Frente recomendada

1. **Primeiro coletor nacional de várias áreas:** preparar importação Empregando Brasil, em lotes com validação e origem preservada, começando pela amostra de 5.000. Ela evita depender da franquia Jooble para cada página. A possibilidade de obter mais de 5.000 no mesmo ciclo permanece não confirmada.
2. **Busca do aplicativo:** retirar a dependência dos cinco termos fixos, adotar paginação no servidor e pesquisa por cargo, localização e categoria. Uma taxonomia de áreas e tipos de contrato não pode limitar a importação aos exemplos usados na pesquisa. Modalidade e contrato devem refletir o anúncio, mantendo desconhecido quando ausentes.
3. **Armazenamento:** substituir os JSONs integrais e a renderização de todos os cards por uma base pesquisável e respostas paginadas antes de liberar milhares de anúncios no aplicativo. O código atual não foi projetado para baixar e renderizar centenas de milhares de descrições por visita.
4. **Expansão de fontes:** Adzuna/Careerjet para busca de maior abrangência; Gupy/Ashby/feeds de empresas para dados completos e confirmação de encerramento. Coleta e elegibilidade para o Google precisam de controles separados por fonte.
5. **Crescimento mensurável:** acompanhar fonte, atualização, quantidade conhecida, quantidade ativa, qualidade dos dados e cobertura por área/UF. Não prometer “todas as vagas do Brasil”, pois nenhuma das fontes testadas demonstra completude nacional.

O estudo encontrou um acesso de distribuição expressamente publicado e demonstrou a consulta Jooble sem cargo. Não criou contas adicionais, não alternou IPs/chaves para contornar franquias, não burlou bloqueios e não contratou serviços. A solicitação do usuário nesta etapa foi estudo; a nova integração de produção ainda precisa ser implementada e validada.
