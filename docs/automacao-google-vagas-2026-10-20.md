# Publicação e atualização automática de vagas — 20/10/2026

Esta revisão substitui as orientações de `noindex` para páginas ativas do documento anterior sobre fontes gratuitas. O proprietário autorizou a indexação comum das páginas públicas, ciente das restrições das fontes. A autorização do proprietário não altera as condições contratuais dos fornecedores. Não foram reescritos anúncios para disfarçar a origem, inventadas datas ou declaradas permissões inexistentes.

## Cobertura e significado dos números

O catálogo validado nesta revisão contém 11.987 anúncios disponíveis, com URLs próprias e inclusão no sitemap de vagas. Isso representa páginas liberadas para rastreamento pela busca comum, não páginas comprovadamente indexadas. São anúncios distintos por ID da fonte; pode haver a mesma oportunidade em fornecedores diferentes.

A geração de `JobPosting` e o envio à Indexing API continuam limitados a vagas com descrição completa, data original e localização confirmadas, respeitando a restrição por fonte. A referência inicial é 111 elegíveis; esse número varia com as fontes. Himalayas e Remotive não recebem `JobPosting` nem entram nessa fila. Anúncios incompletos tampouco recebem dados estruturados inventados. Editar texto não torna uma vaga elegível nem garante aceitação no Google.

## Rotinas publicadas

- Cada página avalia disponibilidade e vencimento ao responder. Prazo vencido, encerramento informado ou ausência de confirmação nas últimas 48 horas removem a vaga do sitemap e desativam sua indexação. Encerramentos confirmados retornam página de vaga encerrada; disponibilidade incerta não é anunciada como ativa.
- O sitemap é gerado do catálogo atual e informado pelo `robots.txt`. Seu `lastmod` representa mudança real no conteúdo; uma consulta que apenas confirmou o mesmo anúncio não simula atualização editorial.
- Seis crons diários verificam Jobicy, We Work Remotely e a fila Google, em intervalos nominais de quatro horas. Os feeds dessas fontes têm cache de seis horas. Empregando Brasil mantém sua sincronização diária e as fontes remotas mantêm doze lotes diários de retomada. Jooble mantém seu orçamento conservador existente; a chave gratuita tem limite vitalício.
- A fila Google deduplica o conteúdo, prioriza retiradas, respeita o limite local de 200 tentativas/dia no fuso do Google e persiste reservas antes das chamadas. Notificação aceita não comprova indexação. Não há promessa de atualização instantânea dos resultados de pesquisa.
- Travas abandonadas são recuperadas automaticamente após dez minutos. Dados imutáveis de descrição usam cache limitado; disponibilidade e confirmações continuam sendo lidas do estado mutável.
- Quatro crons diários inspecionam até 30 URLs elegíveis por execução, com intervalo mínimo de 24 horas entre inspeções da mesma URL e limite conservador de 500 tentativas/dia. Essa é uma medição de páginas canônicas indexadas na busca comum, em um subconjunto do catálogo; não comprova exibição no Google Empregos.
- Após inspeções bem-sucedidas, a rotina registra o sitemap raiz no Search Console e renova esse registro semanalmente. A leitura usa escopo somente de consulta; o registro usa token separado com escopo de gerenciamento.

Os crons usam funções existentes, sem acrescentar serviço pago. Continuam sujeitos às franquias da hospedagem, armazenamento, fontes e APIs; não há garantia de gratuidade para tráfego ilimitado. O plano Hobby pode executar o cron em qualquer momento dentro da hora agendada.

## Ativação e diagnóstico

A primeira chamada real de inspeção retornou `403 SERVICE_DISABLED`. Após o proprietário ativar a Search Console API no projeto `vel-512201`, o registro do sitemap retornou HTTP 204 e as primeiras oito inspeções foram concluídas: sete URLs detectadas, mas ainda não indexadas, e uma URL ainda não reconhecida. Isso não representa o total indexado do catálogo nem uma medição de exibição no Google Empregos. Uma consulta posterior confirmou o download do índice de sitemaps pelo Google, sem erros nem avisos.

A primeira inspeção bem-sucedida demorou 6,4 segundos, ultrapassando o limite anterior de seis segundos. O tempo máximo foi ajustado para vinte segundos por chamada, com reserva explícita para OAuth, gravação e liberação da trava dentro do prazo da função. O registro do sitemap passou a ser independente do resultado de uma inspeção de URL. A Indexing API, que recebe avisos, continua sendo um serviço distinto da Search Console API, que permite essa medição.

Ativação: https://console.cloud.google.com/apis/library/searchconsole.googleapis.com?project=vel-512201

Com o ambiente privado existente:

```powershell
node --env-file=.env.local --import tsx scripts/jobs-admin.ts automation-status
node --env-file=.env.local --import tsx scripts/jobs-admin.ts synchronize
node --env-file=.env.local --import tsx scripts/jobs-admin.ts inspect 1 --activation-confirmed
```

O último comando deve ser usado após ativação; ele permite ignorar apenas a espera causada pela API desativada. Não aumenta as cotas. As rotas operacionais exigem `CRON_SECRET`; credenciais não são incluídas no código nem no pacote de publicação.

## Verificações

Os testes cobrem paginação sem perda ou repetição, sitemap completo, HTML canônico, atribuição, igualdade de dados estruturados e fontes, exclusão de expiradas, conteúdo sem alteração com `lastmod` estável, recuperação concorrente de travas, reabertura após retirada pendente, isolamento dos tokens OAuth e ausência de alegações de indexação sem inspeção.

Referências oficiais: [vagas no Google](https://developers.google.com/search/docs/appearance/structured-data/job-posting), [cota da Indexing API](https://developers.google.com/search/apis/indexing-api/v3/quota-pricing), [inspeção de URL](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect), [registro de sitemap](https://developers.google.com/webmaster-tools/v1/sitemaps/submit), [crons Vercel](https://vercel.com/docs/cron-jobs/usage-and-pricing).
