# Qualificação na origem e prioridade por município

Implementado em 20/10/2026, sem contratação de serviços adicionais.

## Fonte direta: Economart / Recrut.ai

- Portal vinculado pelo próprio empregador: https://economart.com.br/trabalhe-conosco/ → https://economart.jobs.recrut.ai/.
- Integração usa exatamente a lista pública consumida pelo JavaScript desse portal: `/company/public-jobs/*/*/*/*/?search=`.
- Lista completa observada: **110 anúncios**; **109 externos importados e elegíveis**, **1 `[INTERNA]` excluído**. Três anúncios externos são de Nova Serrana. Quantidades são fotografias do momento, não garantia de estoque nacional ou de oportunidades únicas entre fontes.
- Confere contagem de seções, unicidade dos códigos, cidade/UF e formatos de cards e tabelas. Lista incompleta nunca encerra anúncios por omissão.
- Cada detalhe é vinculado pelo código no formulário ativo, título visível, empresa/UUID do empregador no JSON-LD, descrição completa visível, data original não futura e endereço compatível com o feed.
- No máximo 20 detalhes por passagem, quatro em paralelo, timeout de seis segundos, sem redirecionamentos e com tamanho limitado. Continuação persistente nas passagens seguintes.
- Lista é confirmada a cada seis horas; detalhes entram novamente em revisão após 24 horas, com retomada se o lote exceder o tempo disponível. Confirmação de detalhes e tentativas falhas têm registros separados. A versão do mapeamento invalida o cache de detalhes quando novos campos passam a ser aproveitados.
- Anúncios omitidos da lista completa são encerrados; 404/410 no original encerram o código. Erros de transporte conservam a confirmação anterior; nunca fabricam uma nova confirmação. Depois de 48 horas sem confirmação, o anúncio deixa de ser servido como aberto.
- Uma página pública completa sem data original pode entrar apenas como anúncio comum, sem `JobPosting`. Vagas internas e bancos de talentos são excluídos.
- Os 16 portais de empregadores configurados compartilham o sincronizador, a trava distribuída e a publicação já existentes. Nenhuma chamada à fonte é feita por visitante.

## Resolução de origem do Jooble

- Worker integrado à sincronização: até oito links públicos por passagem, com prioridade municipal e registro privado compacto de até 2.000 resultados.
- Só segue a evidência do redirecionamento HTTP do link de saída. Nunca busca um destino arbitrário. Hosts, caminhos e identificadores de ATS são validados; IPs, portas, credenciais, esquemas inseguros e redirecionadores embrulhados são recusados.
- Um URL original exato pode ser associado a um anúncio já integrado do empregador. Um portal ainda não integrado fica registrado como descoberta para integração. Título/empresa/cidade parecidos nunca transformam um resumo em anúncio verificado.
- Um bloqueio 401/403/429 pausa a fonte inteira, respeitando `Retry-After`; o bloqueio 403 observado em produção pausou o resolvedor por 24 horas. Não há tentativa de contornar CAPTCHA, login ou proteção de acesso.
- **Limite externo atual:** os links de saída testados do Jooble retornaram 403. O worker registra isso; não tornou os resumos elegíveis. Integrações diretas ampliam a cobertura independentemente desse acesso.
- Comandos privados: `node --env-file=.env.local --import tsx scripts/jobs-admin.ts origins` e `resolve-origins`. Nenhuma credencial deve ser incluída em logs ou na interface pública.

## Fila e medição do Google

- Remoções precedem todos os envios. O restante intercala 25% para municípios prioritários, 50% para alterações recentes e 25% para o estoque mais antigo; filas vazias cedem seus espaços. Rotação entre fonte/cidade reduz concentração numa fonte grande.
- Primeira entrada na fila é persistida e não muda a cada execução. Tentativas falhas usam espera e `Retry-After`. A reserva diária é persistida antes da chamada externa, preservando o teto de 200 operações por dia do projeto, com reinício no horário do Pacífico.
- `JOB_PRIORITY_LOCATIONS` permite configurar até 20 municípios no formato `Nova Serrana|MG;Outra Cidade|UF`. Padrão: Nova Serrana/MG. Isso não depende de gravar dados de navegação dos usuários.
- As inspeções também antecipam vagas elegíveis dos municípios prioritários dentro da rotação por fonte, mantendo o intervalo diário/semanal de reinspeção e o limite próprio da auditoria.
- `/api/jobs/automation` autenticado informa separadamente anúncios, elegíveis, avisos aceitos, atualizações pendentes, inspeções e páginas confirmadas no índice por município, além dos bloqueios da resolução de origem.
- Sitemap comum e sitemap de vagas elegíveis continuam automáticos. Notificação aceita, página indexada e exibição no Google Vagas permanecem métricas diferentes.

## Solicitações manuais verificadas

O Search Console confirmou **“Indexação solicitada”** para:

- https://velcurriculo.com.br/vagas/8c9f2908-cecb-531e-a260-fb2ee8d293c7/auxiliar-de-cozinha-pcd
- https://velcurriculo.com.br/vagas/0b1b7db3-50ff-5f3e-a546-ff7129efb132/auxiliar-de-cozinha-nova-serrana-12x36

Comprovantes em `artifacts/nova-serrana-google-request-pcd.png` e `artifacts/nova-serrana-google-request-12x36.png`. Confirmação da solicitação não é confirmação de indexação nem de exibição em Google Vagas.

Às 18:05 UTC, a auditoria e depois a interface do Search Console confirmaram a primeira dessas páginas **indexada**, com **uma oferta de emprego válida**. Prova: `artifacts/nova-serrana-google-indexed-valid-job.png`. A consulta pública ao painel Google Vagas ainda não confirmou exibição do VelCurrículo.

A inspeção identificou quatro avisos opcionais: `baseSalary`, `employmentType`, `streetAddress` e `postalCode`. O mapeamento foi ampliado para aproveitar jornada explícita, CEP e rua da própria vaga quando informados, sempre exibidos também na página. Sólides divulga o teto salarial dessa vaga, mas não uma unidade temporal explícita: o teto passa a ser exibido sem inventar `MONTH`. A rua não está informada no original dessa vaga. Esses campos não impedem a validade já confirmada.

## Validação

Testes controlados de Recrut.ai, resolvedor, prioridade da fila, limite diário, empregadores, registro, publicação, auditoria e descoberta. Os testes não consomem APIs reais. A importação inicial e a verificação de produção têm relatórios próprios em `artifacts/`.

Referências oficiais: [JobPosting](https://developers.google.com/search/docs/appearance/structured-data/job-posting), [cota gratuita de 200 operações/dia](https://developers.google.com/search/apis/indexing-api/v3/quota-pricing).
