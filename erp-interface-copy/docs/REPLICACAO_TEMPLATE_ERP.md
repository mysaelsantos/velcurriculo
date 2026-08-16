# Replicacao de Producao do Template ERP VINNX

O projeto matriz oficial e o **Artefact Ink**. Use este repo para criar replicas reais de producao com Supabase, GitHub, Vercel, URLs e segredos separados por cliente.

## 0. Preflight da matriz

Antes de criar uma replica real:

```powershell
git status --short
npx tsc --noEmit
npm run build
npm run replica:audit
npm run replica:doctor
npm audit --audit-level=high
```

O `replica:doctor` e um alias operacional do `replica:preflight`. Ele classifica achados em `OK`, `INFO`, `WARN` e `FAIL`.

Avisos operacionais conhecidos:

- `replica.config.json ausente`: normal na matriz; crie um config temporario por cliente.
- Warning de build do `lottie-web`: operacional quando o build termina com sucesso.
- Node Vercel divergente: alinhe a versao no projeto Vercel antes do deploy final.

## 1. Recursos externos obrigatorios

Crie manualmente os recursos do novo cliente antes do fluxo de producao:

- Supabase novo, na organizacao correta.
- GitHub repo vazio, sem template, README, gitignore ou license.
- Vercel project novo ou importado do GitHub.
- Usuario diagnostico do cliente, para smoke test de login.

No Supabase, anote:

- `projectRef`: subdominio da URL Supabase. Exemplo: em `https://abc.supabase.co`, o ref e `abc`.
- `SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL`: use Session Pooler quando estiver em rede IPv4.
- `DIRECT_URL`: use Direct Connection quando disponivel para `pg_dump` e migrations.

Se a senha tiver caracteres especiais, use URL encoded na connection string. O modo `production` recusa connection string sem senha.

## 2. Baseline Supabase

Com `DIRECT_URL` ou `DATABASE_URL` da matriz preenchido:

```powershell
npm run replica:snapshot
```

O padrao e schema-only. Nao copie dados reais da matriz. Use dados/seeds apenas quando houver decisao explicita para isso.

## 3. Config temporario de producao

Crie o config fora da matriz e fora da replica, por exemplo:

```powershell
C:\Users\User\Documents\Vinnx\Aplicativos Saas\_replica-production\<slug-do-cliente>.config.json
```

Campos obrigatorios para producao:

- `verification.profile`: `production`
- `client.name`, `client.slug`, `client.displayName`, `client.shortName`
- `targetPath`
- `copy.mode`: `manifest`
- `github.repoUrl`
- `supabase.projectRef`, `url`, `anonKey`, `serviceRoleKey`, `databaseUrl`, `directUrl`
- `supabase.linkProject`: `true`
- `supabase.pushDatabase`: `true`
- `supabase.includeSeed`: `false`, salvo decisao explicita
- `vercel.project`, `scope`, `projectId`, `teamId` quando houver time
- `vercel.token` ou `VERCEL_TOKEN` no ambiente
- `vercel.linkProject`: `true`
- `vercel.setEnv`: `true`
- `vercel.deployProduction`: `true`
- `env.CRON_SECRET`, `PUSH_API_SECRET`, `INTERNAL_API_SECRET`
- `env.VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
- `verification.url`, `diagnosticEmail`, `diagnosticPassword`

O config pode conter segredos reais e nunca deve ser commitado.

## 4. Preparar replica real

Na matriz:

```powershell
npm run replica:prepare -- --config "C:\Users\User\Documents\Vinnx\Aplicativos Saas\_replica-production\<slug-do-cliente>.config.json"
```

O script:

- recusa criar a replica dentro do repo atual;
- recusa usar pasta destino preenchida, salvo `--allow-non-empty-target` explicito;
- copia apenas os arquivos permitidos por `replica.copy-manifest.json`;
- gera `.env.local` no destino;
- nao copia `.env*`, `.vercel`, `replica.config.json`, `node_modules`, `dist`, `test-results`, `playwright-report` ou `supabase/.temp`;
- valida que `verification.profile=production` nao usa placeholders;
- roda auditoria pos-copia;
- instala dependencias;
- roda `supabase link` e `supabase db push`;
- sincroniza env vars na Vercel;
- faz deploy de producao quando `vercel.deployProduction=true`.

## 5. GitHub

Depois de revisar a replica e antes do commit:

```powershell
git init
git branch -M main
git add .
git status --short
npm run replica:audit
```

Confirme que nao entrou:

- `.env.local`
- `replica.config.json`
- token Supabase
- service role
- senha de banco
- token Vercel
- token GitHub
- connection string com senha

Depois:

```powershell
git commit -m "feat: initial production replica"
git remote add origin <URL_DO_REPO_GITHUB_NOVO>
git push -u origin main
```

## 6. Validacao final de producao

Contra a URL final:

```powershell
npm run replica:verify -- --url <URL_FINAL_VERCEL> --profile production
npm run replica:browser-smoke -- --url <URL_FINAL_VERCEL> --strict
```

O perfil `production` exige:

- build;
- typecheck;
- auditoria;
- teste Supabase;
- URL real;
- usuario diagnostico;
- manifests publicos;
- rotas protegidas sem segredo retornando `401`;
- `/api/billing-health` com segredo retornando `200`;
- rotas internas com segredo valido passando auth e retornando erro controlado quando payload e invalido;
- navegador sem `403` em `/rest/v1/` apos login.

## 7. Prompt oficial para novo chat

```text
Quero criar uma replica REAL DE PRODUCAO a partir da matriz oficial Artefact Ink.

MATRIZ OFICIAL:
C:\Users\User\Documents\Vinnx\Aplicativos Saas\Artefact

DESTINO DA NOVA REPLICA:
<COLE_AQUI_O_CAMINHO_DA_NOVA_PASTA>

CONFIG TEMPORARIO:
C:\Users\User\Documents\Vinnx\Aplicativos Saas\_replica-production\<slug-do-cliente>.config.json

Objetivo:
Criar uma replica real pronta para producao, com Supabase novo, GitHub novo, Vercel novo, env vars reais, schema aplicado, usuario diagnostico criado, commit/push no GitHub e deploy real na Vercel.

Regras obrigatorias:
- O workspace inicial deve ser a matriz Artefact Ink.
- Nao usar segredos ficticios em producao.
- Nao copiar dados reais da matriz.
- Nao configurar dominio personalizado.
- Nao rodar cron real manualmente.
- Nao disparar nota fiscal real.
- Nao disparar e-mail fiscal real.
- Nao disparar push real para clientes.
- Nao apagar pasta de destino se ela ja existir com conteudo; parar e avisar.
- Nao reverter mudancas existentes sem autorizacao.
- Nao commitar segredos.
- Nao commitar .env.local.
- Nao commitar replica.config.json.
- Se encontrar falha no kit, corrigir na matriz, rodar validacoes novamente e explicar.

Dados do novo projeto:
- client.name: <NOME_COMPLETO_DO_CLIENTE>
- client.slug: <slug-do-cliente>
- client.displayName: <Nome de Exibicao>
- client.shortName: <Nome Curto>
- targetPath: <CAMINHO_DA_NOVA_REPLICA>
- github.repoUrl: <URL_DO_REPO_GITHUB_NOVO>
- supabase.projectRef: <PROJECT_REF>
- supabase.url: <SUPABASE_URL>
- supabase.anonKey: <VITE_SUPABASE_ANON_KEY>
- supabase.serviceRoleKey: <SUPABASE_SERVICE_ROLE_KEY>
- supabase.databaseUrl: <SESSION_POOLER_DATABASE_URL_COM_SENHA_URL_ENCODED>
- supabase.directUrl: <DIRECT_URL_COM_SENHA_URL_ENCODED>
- vercel.project: <NOME_DO_PROJETO_VERCEL>
- vercel.scope: <USUARIO_OU_TIME_VERCEL>
- vercel.projectId: <VERCEL_PROJECT_ID>
- vercel.teamId: <VERCEL_TEAM_ID_SE_HOUVER>
- vercel.token: <VERCEL_TOKEN>
- verification.url: <URL_FINAL_VERCEL>
- verification.diagnosticEmail: <EMAIL_DIAGNOSTICO>
- verification.diagnosticPassword: <SENHA_DIAGNOSTICO>

Segredos reais de producao a gerar ou preencher:
- CRON_SECRET
- PUSH_API_SECRET
- INTERNAL_API_SECRET
- VAPID_PUBLIC_KEY
- VAPID_PRIVATE_KEY
- FISCAL_EMAIL_FROM, se aplicavel
- FISCAL_EMAIL_FROM_NAME
- RESEND_API_KEY ou SENDGRID_API_KEY, se aplicavel
- FOCUSNFE_API_KEY, se aplicavel
- FOCUSNFE_WEBHOOK_SECRET, se aplicavel
- ASAAS_API_KEY, se aplicavel
- ASAAS_ENVIRONMENT, se aplicavel

Etapa 1: Validar matriz

Na matriz, rode:

git status --short
npx tsc --noEmit
npm run build
npm run replica:audit
npm run replica:doctor
npm audit --audit-level=high

Se algo falhar, corrigir antes de criar a replica.

Etapa 2: Criar config de producao

Criar o arquivo temporario:

C:\Users\User\Documents\Vinnx\Aplicativos Saas\_replica-production\<slug-do-cliente>.config.json

Usar:
- copy.mode: manifest
- verification.profile: production
- supabase.linkProject: true
- supabase.pushDatabase: true
- supabase.includeSeed: false
- vercel.linkProject: true
- vercel.setEnv: true
- vercel.deployProduction: true
- installDependencies: true

Nunca colocar esse config dentro da replica final se ele tiver segredos.

Etapa 3: Preparar replica

Na matriz, rodar:

npm run replica:prepare -- --config "C:\Users\User\Documents\Vinnx\Aplicativos Saas\_replica-production\<slug-do-cliente>.config.json"

Confirmar:
- replica criada fora da matriz;
- .env.local criado;
- replica.config.json nao copiado;
- .env* rastreaveis nao copiados;
- .vercel, node_modules da matriz, dist, test-results, playwright-report, supabase/.temp nao copiados;
- sem URLs antigas;
- sem Supabase antigo;
- sem placeholders;
- sem JWT/service-role/connection string em arquivo rastreavel;
- npm run replica:audit passa dentro da replica.

Etapa 4: GitHub

Dentro da replica:

git init
git branch -M main
git add .
git status --short
npm run replica:audit

Antes de commitar, confirmar que nao entrou:
- .env.local
- replica.config.json
- token Supabase
- service role
- senha de banco
- token Vercel
- token GitHub
- connection string com senha

Depois:

git commit -m "feat: initial production replica"
git remote add origin <URL_DO_REPO_GITHUB_NOVO>
git push -u origin main

Etapa 5: Validacao final

Contra a URL final:

npm run replica:verify -- --url <URL_FINAL_VERCEL> --profile production
npm run replica:browser-smoke -- --url <URL_FINAL_VERCEL> --strict

Validar no navegador:
- login diagnostico funciona;
- dashboard abre;
- nao ha 403 nas tabelas esperadas apos login;
- nao ha erro critico de console;
- PWA/manifest responde.

Etapa 6: Relatorio final

Entregar:
- URL GitHub;
- URL Vercel;
- Supabase projectRef;
- commit enviado;
- deploy validado;
- checks que passaram;
- falhas corrigidas;
- avisos operacionais;
- confirmacao de que nenhum segredo foi commitado;
- confirmacao de que a producao esta pronta sem dominio personalizado.
```

## 8. Rotacao de segredos

Rotacione qualquer token, service role, senha de banco, token Supabase, GitHub ou Vercel que tenha sido colado em chat, print, arquivo temporario ou terminal compartilhado.

Nunca commit:

- `.env.local`
- `replica.config.json`
- connection string com senha
- service role
- `SUPABASE_ACCESS_TOKEN`
- tokens Vercel/GitHub
