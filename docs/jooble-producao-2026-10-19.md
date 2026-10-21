# Jooble em produção

Publicado em 19/10/2026, horário de São Paulo.

Deploy: `dpl_HNja3y7q8ZTPmh81djLZ7AUwmgcW`.
Domínio: https://velcurriculo.com.br.
Endpoint público: https://velcurriculo.com.br/api/jobs.

## Resultado verificado

HTTP 200 no domínio oficial, com 143 vagas reais distintas, incluindo 20 explicitamente remotas. Página inicial HTTP 200 com a entrada do aplicativo atualizado. Credencial ausente da resposta pública e do build local. Evidência em `artifacts/jobs-api-access/production-verification.json`.

O snapshot anterior era `dpl_26VfrQ8pcHJrd5d3VL6Jf3nBUjpg`; metadados preservados em `artifacts/jooble-previous-production.json`. Snapshot publicado em `artifacts/intent-deploy-1792457954385`, fingerprint `b1e17634b0730cbab9482ee44aaa1d05f7fd7601bfb29f7fc3d6668edfd18dc5`.

## Fluxo

`/api/jobs` é reescrito para a rota `jobs-feed` do servidor existente, mantendo o total de 12 funções. O servidor consulta Jooble Brasil com a chave configurada como Secret na Vercel, somente em Production. Nenhuma chave é enviada ao navegador.

O catálogo é compartilhado em arquivo privado no bucket já existente (`jobs/jooble-br/catalog-v1.json`). Um objeto de lock diário, criado com `upsert:false`, evita que instâncias simultâneas gastem consultas duplicadas. Há também proteção de requisições existente, cache de memória e cache HTTP. Não houve migração de banco ou alteração de permissões.

Na atualização, são feitas até cinco consultas: administrativo, atendimento, logística, desenvolvedor e remoto, primeira página, até 30 itens por consulta. A seleção é deduplicada pelo ID exato do link da fonte, preservando inteiros de 64 bits. O cache é renovado sob demanda após 24 horas. Se uma atualização falhar, a versão anterior pode ser servida por até 48 horas; depois retorna indisponibilidade em vez de mostrar um catálogo indefinidamente antigo. Não é uma importação de todas as vagas do Brasil.

Abrir a aba, filtrar e favoritar não chama diretamente o Jooble. Os filtros trabalham sobre o catálogo carregado. O saldo gratuito informado pelo fornecedor é de 500 consultas totais, e não mensais: é necessário ampliar a quota antes de esgotá-la. Não há compra, assinatura ou aumento de plano configurado.

## Interface

`VelJobsView` usa `fetchVelJobs` em `services/jobsApi.ts`. O catálogo vazio de `/api/portal/jobs` deixa de ser a fonte desta nova tela. O portal de conta continua com o endpoint anterior, preservando seus favoritos e candidaturas vinculados ao banco.

São exibidos fonte Jooble, link de candidatura e informação de que a descrição é um resumo. Data de consulta não é apresentada como data de publicação. Modalidade não informada não é inferida como presencial. Os links fornecidos pelo Jooble são preservados.

A prévia em `http://127.0.0.1:5189/scripts/vel-jobs-preview.html` passa a abrir vagas reais por padrão. Os estados de demonstração continuam opcionais somente na prévia local.

## Validação

- `npm run typecheck` e `npm run build`: passaram.
- `scripts/jooble-integration-tests.ts`: normalização, URLs, IDs, deduplicação, cache, lock, falhas, limite de idade e concorrência.
- `scripts/vel-jobs-tests.ts`: filtros, favoritos e navegação.
- `scripts/portal-api-tests.ts` e `scripts/local-api-routing-tests.ts`: passaram.
- Endpoint local e endpoint público retornaram o mesmo catálogo de 143 vagas.
- Build remoto passou e a Vercel confirmou o alias de produção.
- A navegação automatizada local permanecia indisponível; a verificação em produção foi feita por HTTP e pelos artefatos publicados, sem afirmar um novo teste visual completo.
