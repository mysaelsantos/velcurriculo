# Expansão das vagas e descoberta pelo Google — 20/10/2026

## Publicação verificada

Produção: https://velcurriculo.com.br/vagas.

Deployment `dpl_B8e2s3H2dXLVttAZ3rJDNVyESPvb`, estado READY, domínio de produção associado. As 44 definições de cron do projeto estão habilitadas e vinculadas a essa versão. Nenhum serviço pago adicional foi contratado.

Às 14:35 UTC, o catálogo tinha 12.746 vagas abertas e páginas no sitemap geral. Dessas, 893 atendiam aos critérios locais de JobPosting e estavam no sitemap específico para Google Vagas. Esses números mudam com importações e encerramentos; não representam páginas indexadas pelo Google.

## O que mudou

- Integração direta de Wildlife Studios, SumUp e Brex pelo Greenhouse, e de CI&T e Flash pelo Lever: cinco novas empresas, totalizando onze fontes diretas configuradas. Foram incorporadas 124 vagas adicionais com dados completos e publicação original conferida. As demais três vagas acrescentadas na última sincronização vieram das fontes já integradas.
- Lever exige vínculo entre a vaga da API e o anúncio original do empregador, com título, empresa e data conferidos no JobPosting original. O horário de criação na API, sozinho, não libera publicação estruturada.
- As importações parciais continuam automaticamente em lotes, com espera após falhas, preservando os anúncios já validados. Confirmações de disponibilidade com mais de um dia têm prioridade; em seguida vêm importações incompletas.
- Link público para `/vagas` no site, links de categorias e paginação com saltos intermediários. No teste com 526 páginas, todas foram alcançadas em até oito passos.
- Cada anúncio apresenta até seis oportunidades relacionadas, selecionadas entre vagas abertas. A página continua emitindo apenas o JobPosting da própria vaga.
- Páginas de listagem fora do intervalo retornam 404 e não criam uma sequência infinita de links.
- A auditoria não encontrou duplicatas exatas considerando URL de candidatura, título, empresa, localização e descrição. Isso não prova ausência de toda duplicidade entre agregadores.

## Google: evidência e limites

O Search Console não apontou ações manuais nem problemas de segurança. O relatório geral de cobertura disponível na interface estava atualizado somente até 11/10/2026; ele antecede esta expansão e não mede os resultados atuais.

Foram feitos testes ao vivo e pedidos de indexação para `/vagas` e para a vaga de planejamento e performance da QuintoAndar. A página individual apresentou um JobPosting válido, com avisos não críticos. Em ambos os casos, a interface confirmou inclusão na fila de rastreamento prioritário.

A API de inspeção tinha medido 339 páginas de vagas: nenhuma estava confirmada como indexada. Não foi comprovada uma aparição do VelCurrículo no Google Vagas nesta entrega. Os relatórios de desempenho finalizados iam até 17/10, com zero impressões de vagas; não permitem concluir o resultado das mudanças feitas hoje.

A Indexing API registrava 311 URLs com notificações aceitas no histórico, 584 operações pendentes e 200 tentativas consumidas no dia. A automação respeita o limite configurado de 200/dia e retoma a fila nos dias seguintes. Aceitação da notificação não comprova indexação nem exibição.

O Google decide o rastreamento e a inclusão nos resultados. Repetir o pedido para a mesma página não aumenta sua prioridade: https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl.

## Pendências com mecanismo de continuidade

- CI&T: 37 vagas importadas; 115 candidatas ainda aguardam verificação. Houve indisponibilidade temporária do feed, com nova tentativa permitida a partir de 15:24:55 UTC. A automação continuará respeitando esse prazo e os limites da origem.
- Onze páginas já importadas de empregadores ainda precisam completar os dados de elegibilidade; permanecem sem JobPosting.
- Empregando Brasil: os 5.000 registros têm `published` igual a `created`, sem comprovação independente da data original do empregador. A investigação e o pedido de dados estão em `qualificacao-empregando-brasil-2026-10-20.md` e `pedido-dados-originais-empregando-brasil.md`. O pedido está preparado e não foi enviado. As páginas continuam no sitemap geral; não foram liberadas em massa para Google Vagas por uma alteração artificial da data ou do texto.

## Verificação

Typecheck, build e testes de Lever, empregadores, descoberta, publicação, registro, automação, fila de indexação e cobertura passaram.

O teste em produção conferiu as 780 páginas de empregadores: todas acessíveis, presentes no sitemap e pesquisáveis por ID; 769 com JobPosting correspondente e 11 aguardando dados. Também verificou canonical, origem, data, título e empresa. A rota privada de qualificação continuou protegida.

Após a publicação final, foram conferidos HTTP 200 para robots e os três sitemaps: índice com três entradas, sitemap geral com 12.746 URLs e sitemap de Google Vagas com 893 URLs. A sincronização privada retornou 200, preservou a espera da CI&T e não excedeu o limite diário de envios ao Google.

Evidências locais:

- `artifacts/jobs-next-front-production-proof.json`
- `artifacts/jobs-employer-live-production.json`
- `artifacts/jobs-discovery-production.json`
- `artifacts/jobs-production-indexing-coverage.json`
- `artifacts/jobs-production-automation-coverage.json`
- `artifacts/search-console-indexing-requested-quintoandar.png`
- `artifacts/search-console-indexing-requested-directory.png`
- `artifacts/search-console-manual-actions-clear.png`
- `artifacts/search-console-security-clear.png`
- `artifacts/jobs-related-production.png`

Referências oficiais: https://developers.google.com/search/docs/appearance/structured-data/job-posting, https://developers.google.com/search/apis/indexing-api/v3/quota-pricing, https://github.com/lever/postings-api e https://docs.greenhouse.io/job-board.html.
