# Cobertura de vagas no Google — 20/10/2026

## Diagnóstico antes desta alteração

A consulta privada à produção registrou 12.102 vagas abertas, 237 aptas ao
JobPosting e 237 notificações aceitas pela Indexing API. A auditoria havia
inspecionado apenas 20 URLs, nenhuma confirmada no índice. Não havia medição
confiável do catálogo inteiro e não se podia afirmar quantas vagas apareciam
no Google Vagas a partir dos envios aceitos.

O relatório de qualificação identificou 11.027 anúncios sem confirmação da
data original do empregador, 827 resumos do Jooble sem descrição e data
completas e 6.027 anúncios sujeitos à restrição de distribuição de sua fonte.
Os motivos se sobrepõem. As páginas disponíveis já estavam liberadas para
pesquisa comum e no sitemap geral.

## Correções

- Três empregadores adicionais com feeds públicos originais: Stone, C6 Bank e
  Wellhub. São seis quadros de empregadores, incluindo QuintoAndar, VTEX e
  EBANX. Só importamos registros completos, com primeira publicação original,
  candidatura do próprio quadro e localização brasileira confirmada.
- Endereços explícitos cidade/estado/Brasil não dependem mais de uma lista de
  12 cidades. Estados são validados; endereços estrangeiros ou múltiplos
  ambíguos não viram um endereço inventado. Vários escritórios não permitem
  escolher arbitrariamente o escritório de uma vaga.
- Atualização começa pelos quadros consultados há mais tempo, evitando que
  os últimos empregadores fiquem sem atualização por limite de execução.
- Auditoria cobre todas as páginas indexáveis, com rotação entre fontes e
  prioridade reservada para Google Vagas. São 24 agendamentos diários,
  até 60 inspeções por execução e teto persistente de 1.600/dia, abaixo dos
  2.000/dia da propriedade. A cota de inspeção não envia páginas ao índice.
- Resultados distinguem URLs ainda não medidas, indexadas, excluídas e
  desconhecidas. Guardam estado de robots, busca da página e canonical do
  Google. O status não devolve o histórico inteiro nem extrapola a amostra.
- Consulta diária de Search Analytics para impressões e cliques reais de
  JOB_LISTING e JOB_DETAILS. Janela de 28 dias finalizados, encerrada três
  dias antes da consulta. Resultado vazio não mede o dia atual nem prova que
  nenhuma URL está indexada. Impressões não são uma contagem de vagas únicas.
- Sitemap específico `/sitemap-vagas-google.xml`, registrado automaticamente
  e incluído no índice de sitemaps. O sitemap geral continua cobrindo todas as
  páginas, inclusive as que não têm JobPosting. URLs duplicadas entre os dois
  arquivos não são somadas como novas vagas nem novos envios.
- Páginas HTML e sitemaps leem o registro sincronizado; não acionam atualização
  de feeds a cada acesso. Leituras concorrentes no mesmo processo compartilham
  uma carga do catálogo. Invalidação durante uma carga impede guardar cache
  ultrapassado.
- Cache público de até cinco minutos para páginas de vaga e sitemap, e um
  minuto para listagens. O prazo diminui antes do vencimento ou fim da
  confirmação de disponibilidade. Sem stale-while-revalidate; páginas
  encerradas, desconhecidas e erros continuam sem cache.

## Limites e validação

Notificação aceita, página com marcação válida, página indexada e aparição em
Google Vagas são quatro eventos diferentes. Google decide a indexação e a
exibição, que podem levar vários dias. Sitemap não tem o teto de 200 avisos
diários da Indexing API. O trabalhador mantém esse teto e prioriza remoções.

Os testes cobrem rotação de fontes, revisitas, limites, marcação e sitemap,
endereços reais, encerramento, quota de avisos, API de performance simulada,
cache antes do vencimento, leituras concorrentes e ausência de chamadas a
feeds na renderização pública. Typecheck e build também são necessários.

Referências oficiais:

- https://developers.google.com/search/docs/appearance/structured-data/job-posting
- https://developers.google.com/search/apis/indexing-api/v3/quota-pricing
- https://developers.google.com/webmaster-tools/limits
- https://developers.google.com/webmaster-tools/v1/searchanalytics/query
- https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data
- https://support.google.com/webmasters/answer/17011259?hl=pt-BR
- https://docs.greenhouse.io/job-board.html

Os resultados reais da verificação de produção ficam em `artifacts/`, sem
credenciais. O relatório final distingue o total apto, os avisos aceitos e as
inspeções realizadas.

## Produção verificada às 10:59 UTC

Deploy READY: `dpl_9b3fWcvzSn3fbPHx9fbz2DuQCZvi`, domínio
https://velcurriculo.com.br. Os 44 agendamentos estão ativos nessa versão,
incluindo 24 auditorias. Snapshot validado:
`9e1e7115f4c9423ba97516ebdafb826b6b9fc8c217e2d13f0f7b6e4b303fcb10`.

- 12.631 vagas abertas e presentes no sitemap geral.
- 767 vagas aptas ao JobPosting, presentes no sitemap específico registrado.
- 311 URLs com notificação aceita no histórico e 456 na fila. O orçamento de
  200 tentativas de hoje foi consumido; a fila continua nos próximos ciclos.
- 656 páginas de empregadores verificadas em HTTP real: 645 com marcação
  correspondente aos dados originais e 11 sem marcação enquanto falta evidência.
- 99 URLs inspecionadas, cobrindo as sete fontes: zero confirmadas indexadas;
  47 descobertas mas ainda não indexadas e 52 desconhecidas pelo Google.
  As outras 12.532 ainda não foram medidas. Não extrapolamos essa amostra.
- Google Search também não retornou documentos na consulta
  `site:velcurriculo.com.br/vagas/` nesta verificação. Essa busca isolada não
  substitui o relatório de cobertura nem comprova uma quantidade total.
- Search Analytics não reportou impressões de vagas na janela finalizada até
  17/10. Esse dado não descreve as publicações de hoje.
- Um erro transitório isolado interrompeu a primeira auditoria. Corrigimos a
  política: falhas de URL aguardam 15 minutos sem bloquear as demais, enquanto
  erros de autorização/cota pausam o trabalhador. O teste de produção seguinte
  completou 60 inspeções em uma execução, sem erros e sem fila de falhas.
- Cache de uma página real passou de MISS para HIT, mantendo robots e marcação.

Artefatos principais: `jobs-production-automation-coverage.json`,
`jobs-production-audit-google-verify-coverage.json`,
`jobs-employer-live-production.json`, `jobs-sitemaps-production-coverage.json`,
`jobs-cron-production-coverage.json`, `jobs-production-crawl-cache.json` e
`google-search-coverage-2026-10-20.png`.

Não foi confirmada exibição no Google Vagas. A implementação e os envios estão
em produção; indexação e exibição seguem pendentes de processamento pelo Google
e da qualificação dos anúncios restantes.
