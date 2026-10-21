# Auditoria de cobertura de vagas — 19/10/2026

Os 92 envios iniciais eram anúncios Jobicy tecnicamente completos para a Indexing API. Nunca foram uma contagem nacional, nem comprovação de indexação. A auditoria encontrou cortes reais na coleta e no processamento.

## Medição e correções

| Item | Antes | Após a ampliação real |
| --- | --- | --- |
| Jooble | 30 resultados em cada uma de 5 buscas, 143 após deduplicação | 100 por busca, 480 após deduplicação; continuam 5 consultas por atualização |
| Jobicy | 92 anúncios | 92 já conhecidos; segunda busca pública conferida até o fim, 2 páginas/91 resultados atuais, todos já conhecidos |
| We Work Remotely | Sem integração | RSS público com 91 registros; 19 importados e 72 excluídos por geografia, conflito de localização ou anúncio que exige revisão |
| Seleção atual | 235 anúncios | 591 anúncios: 480 Jooble + 92 Jobicy + 19 WWR |
| Páginas tecnicamente elegíveis | 92 | 111 |
| Fila Google | No máximo 20 tentativas por execução; sem controle diário persistente e sem exclusão entre operadores | Até 200 tentativas por dia do Pacífico, orçamento persistente, 4 requisições simultâneas e trava de trabalhador |

O registro histórico contém 596 anúncios, pois preserva 5 registros Jooble que saíram da seleção corrente. A seleção do aplicativo e o histórico público podem, portanto, ter contagens distintas. Não somamos `totalCount` de buscas sobrepostas como se fossem vagas únicas nacionais. Jooble retornou 68.077 correspondências para administrativo, 80.606 para atendimento, 30.148 para logística, 2.334 para desenvolvedor e 6.391 para remoto. Isso demonstra que nossa coleta cobre uma parte da fonte.

## Fontes e permissões

- [Jooble REST](https://jooblehelpcenter.freshdesk.com/en/support/solutions/articles/60001448238-rest-api-documentation): os 480 anúncios ainda contêm somente resumo e data de atualização. Não recebem publicação original ou descrição inventada. A franquia gratuita é de **500 consultas totais por chave**. Paginar dezenas de milhares de anúncios diariamente esgotaria essa franquia; nenhuma compra ou assinatura foi feita.
- [Jobicy API](https://jobicy.com/jobs-rss-feed): feed de sete dias, com cursor e descrição completa. Sua busca pública documentada no [repositório oficial MCP](https://github.com/Jobicy/remote-jobs-mcp-server) foi conferida até o fim; não revelou registros adicionais nesta amostra. Vagas que saem da janela continuam no registro e podem ser mantidas por confirmação `active` no endpoint de status. A importação usa somente elegibilidade declarada para BR/LATAM/Anywhere.
- [We Work Remotely RSS](https://weworkremotely.com/remote-job-rss-feed): autoriza uso do feed com atribuição. A integração preserva o endereço WWR de candidatura e inclui crédito no aplicativo e nas páginas públicas. A lista específica de países prevalece sobre o rótulo genérico “Anywhere in the World”. Restrições contraditórias detectadas no texto exigem revisão e ficam fora da importação automática; a checagem é conservadora e pode excluir vagas válidas. Sair do RSS não é prova de encerramento: após 48 horas sem confirmação, a página passa a `noindex` e sai do sitemap.
- Remote OK foi avaliado em consulta pública, mas não integrado nesta entrega. Localização vazia ou somente “Remote” não autoriza assumir contratação no Brasil.

## Operação Google

A [cota padrão oficial](https://developers.google.com/search/apis/indexing-api/v3/quota-pricing?hl=pt-br) é de 200 publicações/dia/projeto, somando atualizações e remoções, com virada no horário do Pacífico. As reservas locais contam também falhas e timeouts de forma conservadora. Na migração do histórico antigo, os 92 envios sem data são debitados uma única vez do orçamento atual. Outros clientes do mesmo projeto podem consumir parte da cota externa; o contador local registra somente nossa aplicação.

A sincronização diária às 06h UTC continua existindo. Uma segunda rotina autenticada, `/api/jobs/indexing`, às 08h UTC, processa apenas a fila, evitando que a coleta e as consultas de disponibilidade consumam todo o tempo de execução dos envios. Ambas compartilham orçamento e trava. O [agendamento diário é compatível com Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing); as funções continuam sujeitas aos limites de uso do projeto. Uma resposta HTTP 200 da Indexing API registra aceitação da notificação, **sem garantir rastreamento, indexação ou exibição no Google Empregos**.

Uma interrupção abrupta do processo pode deixar `jobs/publications/google-indexing-worker.json` bloqueado. A aplicação prefere parar a fila a sobrescrever o histórico simultaneamente. O operador deve confirmar que não há trabalhador em execução antes de remover esse objeto privado. Há persistência após cada lote; uma interrupção entre a aceitação externa e essa gravação ainda pode ocasionar reenvio de até um lote. Não há garantia de entrega exatamente uma vez.

## Lacunas que continuam abertas

1. A fonte de descrições completas ainda é de vagas remotas; a cobertura de presenciais e híbridas precisa de feeds completos de empresas/ATS, não de uma ampliação da cota Google. [Ashby tem feed de parceiros com adesão dos empregadores](https://developers.ashbyhq.com/docs/dedicated-partner-job-feeds). Gupy também precisa de acesso de parceiro; nenhum e-mail foi enviado e nenhuma autorização foi presumida apenas por existir endpoint público.
2. Jooble continua sendo amostra de cinco buscas e primeira página, mesmo com retorno maior. A busca do aplicativo filtra a seleção carregada. Uma busca nacional completa requer acesso com volume e paginação adequados, além de campos completos para publicação Google.
3. Jobicy possui orçamento de 14 segundos/5 páginas por sincronização. O catálogo atual terminou em uma página. Se atingir esse orçamento, `complete:false` passa a ser exposto na cobertura da API; ainda será necessário adicionar continuação persistente para uma travessia maior.
4. Não existe cadastro novo de vaga por empregador nesta frente: a revisão administrativa atual só complementa/encerra anúncios já existentes.
5. A API Search Console permanece desativada no projeto. Sitemap e robots estão publicados, mas a inscrição automática do sitemap e a medição de indexação por URL ainda não foram confirmadas por essa API.
6. Não há deduplicação aproximada entre fontes. IDs repetidos dentro de cada fonte são deduplicados; títulos parecidos não são mesclados automaticamente, pois podem ser vagas distintas.

## Evidência e validação

`artifacts/jobs-expansion-audit.json` guarda a ampliação real sem credenciais; `artifacts/jobicy-discovery-audit.json`, a travessia independente de descoberta. Os contratos WWR, Jooble, Jobicy, registro, publicação e fila Google usam simulações sem consumir provedores reais. A fila foi verificada com 205 anúncios: 200 envios no dia, 5 pendentes, nenhum reenvio dos mesmos, exclusão simultânea de trabalhadores, reserva de falhas e reset no Pacífico. O teste HTTP de produção verifica páginas elegíveis, dados da fonte, canonical, atribuição, schema e presença no sitemap.
