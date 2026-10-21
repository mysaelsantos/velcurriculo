# Páginas públicas de vagas e Google

Atualização: uma segunda fonte, Jobicy, foi integrada com dados completos. O detalhe está em [jobicy-integracao-2026-10-19.md](jobicy-integracao-2026-10-19.md). As limitações do resumo Jooble abaixo continuam válidas para os anúncios dessa fonte, não para todo o catálogo combinado.

As vagas da seleção Jooble possuem página própria em `/vagas/<uuid>/<titulo>`, com HTML gerado no servidor e links acessíveis em `/vagas`. O modal da aplicação também aponta para essa página. O endereço canônico permanece em velcurriculo.com.br. Alterações de título de publicações elegíveis redirecionam para o endereço atual.

## O que pode aparecer no Google Jobs

Somente vagas com descrição completa confirmada, data original de publicação, empregador, candidatura e localização precisa (ou países elegíveis para trabalho remoto) recebem `JobPosting`. Os dados estruturados são os mesmos exibidos na página. A importação não substitui a data original.

O feed atual do Jooble fornece resumo, não descrição completa nem data original. Esses anúncios possuem página pública `noindex,follow`, permanecem disponíveis aos usuários e não recebem marcação nem notificação de publicação. Isso evita apresentar resumos como anúncios completos. A quantidade elegível atualmente pode ser zero mesmo com vagas na seleção.

Revisões podem ser feitas por proprietário/administrador autenticado em `POST /api/admin/job-publication` ou pelo utilitário privado abaixo. Leitores não podem publicar. Campos permitidos são validados no servidor; o revisor, o horário e a URL de evidência são guardados. Não há geração artificial dos dados faltantes.

Exemplo de revisão, somente depois de conferir a descrição original e autorização de reprodução:

```json
{
  "jobId": "UUID existente no catálogo",
  "action": "publish",
  "sourceConfirmed": true,
  "permissionConfirmed": true,
  "evidenceUrl": "https://empresa.example/carreiras/vaga",
  "company": "Empresa contratante",
  "description": "Texto completo confirmado: responsabilidades, requisitos e demais informações da vaga.",
  "publishedAt": "2026-10-18T12:00:00Z",
  "locationDetails": {"addressLocality":"Belo Horizonte","addressRegion":"MG","addressCountry":"BR"}
}
```

Para uma vaga integralmente remota, usar `workMode: "Remoto"` e `applicantCountries: ["BR"]` apenas quando confirmado na fonte. `validThrough` é opcional e deve refletir o prazo verdadeiro. Para encerrar, enviar `action: "close"`, `jobId`, `sourceConfirmed: true` e `evidenceUrl`.

## Atualização e encerramento

O catálogo mantém a proteção anterior: cache de 24 horas, uma atualização por dia, cinco consultas Jooble e limite de 48 horas para usar a seleção anterior em falhas. O plano gratuito Jooble tem 500 consultas totais; este código não remove esse limite nem oferece busca nacional completa.

O registro persistente mantém URLs conhecidas quando uma vaga deixa a amostra. Isso não significa encerramento. Confirmações vencidas desativam a candidatura na página e geram `noindex`. Prazo vencido, encerramento por administrador ou resposta 404/410 na fonte encerram a página com HTTP 410. Respostas 403/429, falhas e bloqueios não são prova de encerramento.

Favoritos antigos que não estão na seleção atual levam à página pública para nova consulta de disponibilidade. Eles não reutilizam diretamente um link externo de candidatura guardado no aparelho.

A tarefa diária `/api/jobs/maintenance` está prevista para 06:00 UTC (03:00 em São Paulo), protegida por `CRON_SECRET` independente, com trava persistente por dia. Ela atualiza o catálogo, verifica até 80 links por execução, começando pelos menos recentes, e processa a fila do Google dentro do tempo disponível. A verificação é gradual e não comprova em tempo real a disponibilidade de todo anúncio. Ausência de prazo de validade exige acompanhamento da fonte. Falhas e notificações pendentes são retomadas na execução posterior.

O relatório distingue tentativas, verificações conclusivas e resultados inconclusivos. Uma tentativa bloqueada também entra na rotação, sem se tornar confirmação de disponibilidade ou encerramento. A primeira execução real teve zero verificações conclusivas dos links Jooble; isso não foi interpretado como encerramento.

## Sitemaps e Indexing API

- `/sitemap.xml`: índice dos sitemaps.
- `/sitemap-paginas.xml`: páginas institucionais e diretório de vagas.
- `/sitemap-vagas.xml`: apenas anúncios elegíveis, abertos e completos.

O robô encontra o sitemap principal em `robots.txt`. O sitemap antigo estático foi substituído pelas rotas do servidor.

Configuração externa necessária:

1. Ativar **Web Search Indexing API / Indexing API** no projeto Google Cloud.
2. Criar conta de serviço, sem papéis IAM opcionais no projeto.
3. Verificar o domínio no Search Console e adicionar o `client_email` da conta como proprietário delegado.
4. Gerar uma chave JSON e armazenar o conteúdo somente no segredo de servidor `GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON`, localmente e na Vercel Production. Nunca usar prefixo `VITE_`, incluir no Git ou colar a chave em mensagens.
5. Informar o sitemap principal no Search Console.

O servidor obtém OAuth por JWT RS256 com escopo `https://www.googleapis.com/auth/indexing`. A fila envia `URL_UPDATED` somente para vagas elegíveis novas/alteradas e `URL_DELETED` para anúncios antes notificados que passaram a noindex/410. Restringe URLs ao próprio domínio e mantém registro persistente e tentativas. Resposta aceita não confirma indexação, posição ou exibição no Google Jobs.

## Operação e validação

```powershell
node --env-file=.env.local --import tsx scripts/jobs-admin.ts status
node --env-file=.env.local --import tsx scripts/jobs-admin.ts review .secrets/revisao-vaga.json
node --env-file=.env.local --import tsx scripts/jobs-admin.ts maintain
node node_modules/tsx/dist/cli.mjs scripts/jobs-publication-tests.ts
node node_modules/tsx/dist/cli.mjs scripts/jobs-registry-tests.ts
npm run typecheck
npm run build
```

`maintain` também respeita a trava diária. Arquivos de revisão privados devem ficar em `.secrets/`, já ignorada pelo Git. O utilitário usa acesso privado do servidor e deve ser executado somente pelo operador autorizado.

Fontes oficiais: [JobPosting](https://developers.google.com/search/docs/appearance/structured-data/job-posting?hl=pt-br), [pré-requisitos da Indexing API](https://developers.google.com/search/apis/indexing-api/v3/prereqs?hl=pt-br), [notificações](https://developers.google.com/search/apis/indexing-api/v3/using-api?hl=pt-br).
