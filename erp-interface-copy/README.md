# Artefact Ink

Matriz oficial Artefact Ink para operacao, atendimento e replicas seguras por cliente.

## Desenvolvimento

```powershell
npm install
npm run dev
```

API local:

```powershell
npm run api:dev
```

## Validacao

```powershell
npx tsc --noEmit
npm run build
npm run replica:audit
npm run replica:doctor
```

Smokes operacionais do fluxo Artefact Ink:

```powershell
npm run tattoo:quote-smoke
npm run tattoo:operational-smoke
npm run tattoo:fiscal-smoke
npm run tattoo:staging-preflight
```

Smoke fiscal real em homologacao, protegido por preflight de credenciais/configuracao:

```powershell
npm run tattoo:fiscal-configure-homologation
npm run tattoo:fiscal-real-preflight
$env:TATTOO_FISCAL_REAL_SMOKE='1'; npm run tattoo:fiscal-real-smoke
```

Use somente com `fiscal_settings`, `invoice_emitters` e provedor fiscal em homologacao configurados. Runbook: `docs/fiscal-homologacao.md`.

## Planejamento

Plano vivo de fechamento, revisao de fluxos, layout e redesenho do produto:

```powershell
docs/plano-revisao-fechamento-produto.md
docs/checklist-fechamento-produto.md
docs/plano-acao-homologacao-release.md
docs/plano-validacao-staging-fluxos-publicados.md
docs/fiscal-homologacao.md
docs/validacao-contabil.md
docs/release-staging-producao.md
```

## Replicacao

Leia o runbook antes de criar um novo cliente:

```powershell
docs/REPLICACAO_TEMPLATE_ERP.md
```

Fluxo curto:

```powershell
npm run replica:init
npm run replica:preflight
npm run replica:prepare -- --config replica.config.json --skip-install
npm run replica:verify -- --url https://seu-projeto.vercel.app --strict
```

Arquivos locais com segredos, como `.env.local` e `replica.config.json`, nao devem ser commitados.
