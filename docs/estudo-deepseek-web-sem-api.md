# Estudo: DeepSeek Web como provedor, sem API paga

Documento de estudo. **Nada foi implementado, nada foi ligado em produção, nada foi testado contra a
DeepSeek.** O objetivo e responder, com evidencia do proprio repositorio e fontes externas
verificadas, se faz sentido alimentar o VelCurriculo (ou um agente local) usando o *chat web* do
DeepSeek no lugar da API paga que o app ja usa.

- Data: 2026-10-06. Baseline: `master` em `4ec1fe3`, arvore limpa.
- Anexos (fontes, citacoes e nivel de confianca de cada afirmacao):
  [`anexos/relatorio-deepseek-web-api-ptbr.md`](anexos/relatorio-deepseek-web-api-ptbr.md) (protocolo, PoW,
  sessao, ToS, serverless) e
  [`anexos/verificacao-ferramentas-deepseek-web-api.md`](anexos/verificacao-ferramentas-deepseek-web-api.md)
  (ferramenta por ferramenta).

## 1. Veredito curto

| Pergunta | Resposta |
| :--- | :--- |
| As ferramentas citadas no texto original existem? | **Todas as sete existem**, mas o texto erra o nome de duas e coloca outras duas na categoria errada (secao 8). |
| Da para plugar um provedor alternativo no app sem reescrever nada? | **Sim.** Ha um unico ponto de chamada (`generateTextWithAI`) e o endpoint ja e configuravel por `DEEPSEEK_BASE_URL`. |
| Esse provedor seria "DeepSeek Web dirigido por navegador"? | **Nao exatamente.** Os projetos ativos usam **HTTP puro** (impersonacao de TLS do Chrome + solver PoW em WASM). Navegador entra para capturar cookie/login e renovar o WAF. |
| Funciona **em producao**, servindo usuario pagante? | **Nao.** Por cinco impedimentos (secao 6); o decisivo e contratual. |
| Funciona **fora de producao** (dev, laboratorio, agente local)? | **Sim, e e a unica forma que eu recomendo estudar.** Ja existem dois plugins de DSH prontos para isso. |
| O app ja tem as pecas do lado "navegador"? | **Sim**, ha um cliente CDP proprio nos scripts de auditoria (secao 4). |
| Vale a pena trocar para economizar? | **Provavelmente nao.** Medir o custo real por import antes (secao 11). Um dos proprios repos de engenharia reversa recomenda o contrario: *"o oficial e muito barato, va direto pelo oficial"*. |

## 2. Cuidado com a pergunta: sao duas coisas diferentes

O texto que originou este estudo mistura dois objetivos com riscos e respostas opostas:

- **(A) Alimentar um agente/ferramenta local** com uma sessao web logada, para uso proprio em
  desenvolvimento. Risco: a sua conta, o seu IP, nenhum cliente envolvido.
- **(B) Substituir o provedor pago do VelCurriculo em producao**, servindo quem paga (Pix, Mercado
  Pago). Risco: a conta, o produto, o dado de terceiros e a relacao comercial.

O risco descrito naquele texto ("instabilidade", "risco de bloqueio") e aceitavel em (A) e inaceitavel
em (B). O resto do documento separa as duas rotas o tempo todo.

## 3. Como o VelCurriculo consome IA hoje (mapa verificado no repositorio)

Ponto unico de saida de texto:

- `server/ai/client.ts:120` — `generateTextWithAI()` faz `POST {DEEPSEEK_BASE_URL}/chat/completions`
  com `Authorization: Bearer DEEPSEEK_API_KEY`, `model: DEEPSEEK_MODEL` (default `deepseek-v4-pro`),
  `temperature`, `top_p`, `max_tokens`, `response_format: json_object` (opcional),
  `thinking: { type: 'disabled' | 'enabled' }`, `stream: false` e `AbortSignal.timeout(...)`.
- `server/ai/client.ts:33` — `DEEPSEEK_BASE_URL` vem do ambiente. **Este e o encaixe**: um proxy local
  OpenAI-compativel entra por uma variavel, sem tocar em nenhum handler.

Quem chama:

| Consumidor | Chamadas ao provedor por acao do usuario | Observacao |
| :--- | :--- | :--- |
| `api/analyze-resume-pdf.ts:252` (importacao) | 1 a 3 extracoes x 1 a 3 tentativas HTTP = **ate 9** | JSON mode obrigatorio |
| `api/enhance-text.ts:93` | 1 a 3 (loop anti-cliche) | — |
| `server/ai/velChat.ts:121` | 1 a 2 (JSON mode com fallback texto) | recurso conversacional |
| `api/suggest-skills.ts:21` | 1 a 3 (ate completar 8 skills) | — |
| `services/aiTextService.ts:56` (lote de experiencias) | **loop sequencial, ate 10 experiencias** | cada uma com retry proprio |

Orcamentos de tempo ja escritos no codigo:

- `api/analyze-resume-pdf.ts:244` — `ANALYZE_TIME_BUDGET_MS = 45_000`; o comentario registra
  **26s medidos em producao para um unico import**.
- `server/ai/client.ts:68` — `AI_REQUEST_TIMEOUT_MS = 30_000` por chamada.
- `vercel.json:7` — `maxDuration: 60` (escolha do projeto; ver 6.1).

Limites por IP ja implementados: `ANALYZE_RATE_LIMIT_PER_HOUR` default 20,
`VEL_CHAT_RATE_LIMIT_PER_HOUR` default 60 (`server/ai/velChat.ts:19`), contador em Supabase
(`supabase/migrations/202610050001_api_rate_limits.sql`).

Visao/OCR: `generateVisionWithGemini` (`server/ai/client.ts:175`) cobre imagem e PDF escaneado.
**A rota DeepSeek Web nao cobre isso** — OCR continuaria no Gemini de qualquer forma.

## 4. O app ja tem automacao de navegador (isso muda o custo do estudo)

Nao seria preciso introduzir Playwright nem Puppeteer. Ja existe um cliente CDP caseiro:

- `scripts/canva-docx-visual-smoke.ts:344` — sobe Edge/Chrome com `--remote-debugging-port` e
  `--user-data-dir` proprio, acha a aba via `http://127.0.0.1:<porta>/json/list` e fala CDP por
  WebSocket cru (`CdpClient`, `Runtime.evaluate`).
- Mesmo padrao em `scripts/canva-real-text-audit.ts:148` e `scripts/canva-real-text-stress.ts:144`.
- `node_modules` **nao** tem `playwright`, `puppeteer`, `selenium-webdriver` nem `ws`; o `WebSocket`
  usado e o global do Node 22+.

Ambiente local: Node `v24.19.0` (engines pede 22.x), Edge em `Program Files (x86)` e Chrome em
`Program Files`. A peca "abrir navegador e conversar com a pagina" ja esta paga.

## 5. O encaixe e barato; o contrato nao e

Trocar de provedor custa uma linha de ambiente. O problema e que o app depende de comportamentos que
a interface web **nao expoe**:

| Requisito do app | Onde e usado | API paga | Chat web (HTTP ou browser) |
| :--- | :--- | :--- | :--- |
| Multiplas mensagens `system` + `user` + historico | todos os fluxos | sim | **nao existe role `system`** — tem de ser pre-injetado no prompt do usuario |
| `response_format: json_object` | extracao, `full_review`, vel chat | sim | **nao existe**; so instrucao em texto (o app ja tem parser tolerante + retry, o que ajuda) |
| `temperature` / `top_p` / `max_tokens` | todos | sim | **nao** expostos — o plugin de DSH mais maduro da lista simplesmente os **ignora** |
| `thinking: disabled` | todos | sim | so toggle de UI |
| Latencia previsivel | orcamento de 45s no import | sim | o mesmo plugin impoe **60s por requisicao** e nao tem retomada de SSE |
| 3 tentativas com backoff (2s, 4s) dentro do prazo | `client.ts:152` | sim | cada tentativa e uma conversa nova na sessao |
| N usuarios simultaneos | producao | sim | **1 janela por conta**; ~2 requisicoes concorrentes ja disparam bloqueio (6.2) |
| Visao/OCR | importacao de imagem/PDF | Gemini | fora de escopo |
| Disponibilidade / SLA | produto pago | contrato | nenhum |

Consequencia pratica: os fluxos de **importacao** (ate 9 chamadas sequenciais em 45s) e **lote de
experiencias** (ate 10 chamadas sequenciais em um clique) nao cabem em nenhuma estimativa realista
dessa rota. E o pior caso verificado e silencioso: com sessao invalida, a DeepSeek **nao devolve erro,
devolve corpo vazio ou faz downgrade de modelo** (secao 7).

## 6. Onde a coisa realmente trava em producao

### 6.1 Correcao de premissa: o timeout da Vercel nao e o bloqueio

O repo assume 60s (`vercel.json`), mas isso e configuracao do projeto, nao limite da plataforma. Com
Fluid Compute (padrao desde 2025-04-23), o **Hobby roda 300s por default e 300s de maximo**, e
Pro/Enterprise vao a 800s (1800s em beta) — [Vercel, duracao de funcoes](https://vercel.com/docs/functions/configuring-functions/duration).
Ou seja: se dependesse so de tempo, daria para subir `maxDuration`. Nao e por ai que a rota morre.

### 6.2 Os cinco impedimentos reais

1. **Nao ha browser nem estado persistente na funcao.** Serverless executa so o runtime; nao ha
   Chromium nem display. O projeto que renova cookie automaticamente empacota **Chrome + Xvfb +
   DrissionPage em Docker** com `--shm-size` — ou seja, um conteiner always-on, nao uma funcao.
2. **O cookie de clearance do WAF dura pouco e e por IP.** Cloudflare antes, AWS WAF agora; quando
   expira, as respostas viram corpo vazio ou 403, e renovar exige browser real. Em serverless cada
   invocacao pode sair de um IP diferente — o cookie capturado num IP nao vale no outro.
3. **Uma conta, ~1-2 requisicoes concorrentes.** O plugin [`dsh-deepseek-web-login`](https://github.com/cv-superding/dsh-deepseek-web-login)
   (o mais maduro da lista, 229 estrelas) documenta: **apenas uma janela de chat por conta**, e duas
   janelas simultaneas renderam **ban temporario de 1 dia em menos de 6 minutos**. O mesmo mantenedor
   relata que **quatro contas proprias foram progressivamente restringidas em dois dias**, com volume
   de prompt como principal suspeita.
4. **Acoplamento a uma superficie privada, sem contrato.** Mudancas ja quebradas em clientes
   existentes: troca do formato SSE no fim de 2025, mudanca no retorno de `chat_session/create`,
   migracao Cloudflare -> AWS WAF, exigencia de `x-client-version` acompanhar a versao do site, e o
   PoW dependendo de um WASM proprietario da propria DeepSeek.
5. **Contrato e dado de terceiros.** Ver 6.3.

### 6.3 O impedimento decisivo e contratual, e esta na fonte oficial

Termos de Uso da DeepSeek, atualizados em **27/03/2026**
([fonte oficial](https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html)), citacoes
literais conferidas por mim na pagina:

- **§3.5(3)** — proibe "reverse engineering, reverse assembly, reverse compilation … or attempting to
  discover the source code, models, algorithms … **capturing, copying any content of the Services,
  including but not limited to using any robots, spiders, or other automatic setups**".
- **§2.3** — veda registrar contas de forma massiva/frequente e "transfer, lend, rent, or provide your
  account to others in any form".
- **§3.6(4)** — veda copiar, transferir, arrendar, vender ou sublicenciar o Servico sem autorizacao.
- **§8.2** — a DeepSeek pode "restricting account functions, suspending usage, **closing accounts,
  prohibiting re-registration**".

Leitura correta do escopo: a restricao e sobre o **modo de acesso** (§3.5/§3.6), nao sobre usar a
saida — §4.2(3) e permissivo quanto a aplicar Inputs/Outputs. Isso nao ajuda aqui, porque o problema
e exatamente o modo de acesso. E §2.3 torna "registrar varias contas para sobreviver a bans" — a
estrategia recomendada pelo ecossistema — uma violacao direta, nao uma zona cinzenta.

Rigor sobre a evidencia de banimento: ela vem de **mantenedores** (partes interessadas), nao de
comunicado oficial, e parte pode ser rate-limit confundido com ban. A escada precisa
"1 dia -> 3 dias -> 8 dias -> permanente" e repetida por um repo cujo autor admite que o codigo foi
escrito por IA. Trate a **existencia do fenomeno** como bem evidenciada (quatro projetos independentes
relatam) e a **escada exata** como indicio, nao fato.

Em (A), nada disso desaparece, mas o dano fica limitado a uma conta pessoal e a nenhum cliente. Em (B),
curriculos reais (nome, telefone, e-mail, as vezes CPF) passariam por uma sessao pessoal fora de
qualquer contrato de API — risco de LGPD somado ao de ban.

### 6.4 Por que em dev isso nao se aplica

O processo do Vite e longo e local (`server/dev/viteLocalApiPlugin.ts` roda os mesmos handlers dentro
do Node), nao ha usuario pagante e o dado pode ser sintetico. E por isso que (A) e viavel e (B) nao.

## 7. Como a coisa funciona, conforme verificado

Resumo; detalhes, fontes e divergencias nos [anexos](anexos/relatorio-deepseek-web-api-ptbr.md).

- **Endpoint privado:** `POST https://chat.deepseek.com/api/v0/chat/completion`, resposta **sempre
  SSE** (nao ha non-streaming nativo). Body com `chat_session_id`, `parent_message_id`, `prompt`,
  `ref_file_ids`, `thinking_enabled`, `search_enabled` (+ `action`, `preempt`, `model_type`).
  Envelope `{ code, data: { biz_code, biz_data } }`.
- **Dois formatos de SSE convivem**: o legado `choices[].delta` e o novo por JSON-Patch (`{p,o,v}`
  com `o` em SET/APPEND/BATCH) com frame inicial de snapshot. A DeepSeek trocou no fim de 2025 —
  quem escreve o parser, mantem o parser.
- **PoW real:** header `x-ds-pow-response`, desafio em `POST /api/v0/chat/create_pow_challenge`,
  algoritmo `DeepSeekHashV1`, dificuldade tipica ~144000, resolvido executando o **WASM da propria
  DeepSeek** (`sha3_wasm_bg.wasm`). Custo: 3-15 ms (C++/AVX2) a 1-3 s (Node).
  *(Divergencia nao resolvida entre fontes: SHA3-256 vs Keccak-256 de 23 rodadas. Irrelevante para
  quem usa o WASM oficial.)*
- **Sessao:** token em `localStorage["userToken"]` (campo `value`) e cookie de mesmo nome; headers
  `authorization`, `x-app-version`, `x-client-version`, `x-client-platform`, `x-client-bundle-id`,
  `origin`, `referer`, UA de Chrome real. Token expira em ~24 h -> re-login automatico com **senha
  salva em texto claro**, que e o que os projetos fazem.
- **A chave `__deepseek_session`, citada como possibilidade no texto original, nao existe em nenhuma
  fonte encontrada.** Nao use esse nome no codigo.
- **Volatilidade do ecossistema:** `LLM-Red-Team/deepseek-free-api`, um dos projetos mais citados,
  **retorna 404 hoje**; `CJackHwang/Deepseek2API` virou `ds2api` com a descricao reescrita sem
  mencionar DeepSeek.

## 8. As ferramentas citadas: todas existem, mas o texto erra nome e categoria

Verificacao uma a uma (estrelas/datas conforme a API do GitHub em 2026-10-06; a API entrou em
rate-limit no meio da coleta, o que esta sinalizado no [anexo](anexos/verificacao-ferramentas-deepseek-web-api.md)).

| Citada no texto | Veredito | Projeto real | O que e, de fato |
| :--- | :--- | :--- | :--- |
| **Token-Free Gateway** | existe, nome exato | [andeya/token-free-gateway](https://github.com/andeya/token-free-gateway) — 63★, MIT, TypeScript | Proxy real com `/v1/chat/completions` e `/v1/models`, 13 provedores, function calling por prompt. Usa **CDP** no seu Chrome (`:9222`), nao navegador embutido. Parado desde 2026-04-07. |
| **FreeDeepseekAPI** | existe, nome **ambiguo** (11+ homonimos) | [ForgetMeAI/FreeDeepseekAPI](https://github.com/ForgetMeAI/FreeDeepseekAPI) — 393★, ativo em 2026-10-06, zero dependencias | `/v1/chat/completions` + `/v1/messages` (Anthropic) + `/v1/responses`, pool de contas com cooldown. Perfil de Chrome separado; README em russo. O homonimo [afterburnerr/FreeDeepSeekAPI](https://github.com/afterburnerr/FreeDeepSeekAPI) (3★, abandonado) e o que traz o aviso de ban mais forte. |
| **llm-whisper** | **nome errado** | [Aananda-giri/llm-whisperer](https://github.com/Aananda-giri/llm-whisperer) — 2★, MIT (pacote npm chama-se `llm-whisper`) | Playwright + stealth com perfis persistentes, `/v1/chat/completions` em `:9777`. Sem evidencia de PoW/API privada: e automacao de DOM. Experimental. |
| **dsh-deepseek-web-login** | existe, e o mais maduro | [cv-superding/dsh-deepseek-web-login](https://github.com/cv-superding/dsh-deepseek-web-login) — 229★, Apache-2.0, 50 versoes desde 2026-09-24 | **Nao e um proxy OpenAI**: e um plugin de DSH que implementa um provider `ctx.llm`. Captura headers via Electron, chama `/api/v0/chat/completion` e resolve o PoW. Sem tools nativas, `temperature`/`max_tokens` ignorados, 60s por requisicao. |
| **DeeperSeek** | existe, nome provavelmente errado | [AmanCode22/deeperseeker](https://github.com/AmanCode22/deeperseeker) — 197★, licenca nao identificada | FastAPI com `/v1/chat/completions` + `/v1/responses` + `/v1/messages`, PoW via repo irmao. **Deprecou Playwright na v5** (hoje HTTP puro com headers de cliente Android). Aviso explicito: use conta descartavel. O nome `DeeperSeek` puro corresponde a um wrapper Python da API **oficial**. |
| **DeepSeek Browser Agent** | existe, **categoria errada** | [Windows-Feilulu/deepseek-browser-agent](https://github.com/Windows-Feilulu/deepseek-browser-agent) — 13★, MIT | Nao e proxy: e um **fork do Forge Agent**, agente de codificacao Playwright. Sem `/v1/*`, sem pool de sessao, sem PoW. O proxy que o texto descrevia seria outro projeto (ex.: [kittors/deepseek-web-api](https://github.com/kittors/deepseek-web-api)). |
| **Forge Agent** | existe, **categoria errada** | [Omar-Azam/forge-agent](https://github.com/Omar-Azam/forge-agent) — 36★, MIT | CLI de agente autonomo com 37+ ferramentas que dirige as UIs web do DeepSeek/ChatGPT/Gemini. **Nao tem servidor HTTP nem `/v1/chat/completions`.** |

Impacto pratico desse acerto: para a rota (A) neste ambiente, o item util da lista e o
**`dsh-deepseek-web-login`** (plugin de DSH, um comando liga `chat.deepseek.com` como provider do
harness) ou o [zgrajdnhj7806-svg/dsh-deepseek-web](https://github.com/zgrajdnhj7806-svg/dsh-deepseek-web)
(Node puro, MIT). Para a rota (B), os proxies seriam `ForgetMeAI/FreeDeepseekAPI`,
`andeya/token-free-gateway` ou `kittors/deepseek-web-api`.

### 8.1 A categoria existe e e ativa

Proxies "sessao web -> API compativel com OpenAI" sao um genero real, com projetos de milhares de
estrelas: [`router-for-me/CLIProxyAPI`](https://github.com/router-for-me/CLIProxyAPI) (o mais popular
do genero), [`lanqian528/chat2api`](https://github.com/lanqian528/chat2api) (3.8 mil, parado desde
2025-05), [`automazeio/vibeproxy`](https://github.com/automazeio/vibeproxy),
[`NIyueeE/ds-free-api`](https://github.com/NIyueeE/ds-free-api) (Rust) e
[`Fly143/deepseek-free-api`](https://github.com/Fly143/deepseek-free-api).
*(Correcao: `chatgpt-to-api` nao existe com esse nome; o real e `chat2api`.)*
Duas filosofias convivem: **HTTP puro com fingerprint de TLS** (mais leve e menos detectavel, e para
onde o ecossistema esta migrando) e **automacao de navegador real** (Playwright/CDP/Electron, para
passar o WAF e segurar cookie).

## 9. O que o texto original erra ou exagera

| Afirmacao do texto | Situacao |
| :--- | :--- |
| Que essas ferramentas resolveriam o problema "para um agente ou site" | Parcialmente falso: `Forge Agent` e `DeepSeek Browser Agent` **nao expoem API**; sao agentes de codificacao. |
| "llm-whisper" e "DeeperSeek" | Nomes imprecisos: `llm-whisperer` e `deeperseeker`. O nome `DeeperSeek` existe, mas e outra coisa (wrapper da API oficial). |
| "FreeDeepseekAPI" | Nome ambiguo: 11+ repos; o canonico e `ForgetMeAI/FreeDeepseekAPI`, nao o que tem o aviso de ban. |
| "Vercel corta as funcoes em 60s" (premissa do repo) | **Desatualizada**: hoje o Hobby permite 300s. Nao salva a rota — o bloqueio e browser/estado/cookie (secao 6). |
| "automatizar um navegador real para conversar com a interface" | **Impreciso**: os projetos ativos sao HTTP puro com TLS impersonado; o navegador entra para login/cookie. |
| "resolvendo ate o desafio PoW para evitar deteccao" | O PoW existe, mas e **exigencia do servico**, nao mecanismo de evasao. |
| "podendo levar ao bloqueio da sua conta" | **Subestimado**: ha relatos de ban temporario em minutos e de contas restringidas em dois dias, comunicados pelos proprios mantenedores. |
| "para um site em producao ... a API oficial e a opcao muito mais segura" | **Correto**, e vale acrescentar: tambem e mais **barata** que manter conteiner com navegador. |
| chave de sessao `__deepseek_session` | **Nao existe** em nenhuma fonte. A real e `userToken`. |
| "function calling injetado como texto no prompt" | **Correto**, e e fragil por construcao (o plugin de DSH diz explicitamente que tools nativas nao existem). |

## 10. Riscos fora da engenharia

- **Conta:** perda de acesso a uma conta pessoal, com relatos de escalada.
- **Produto:** a promessa comercial e "importe seu curriculo agora". Fila, vazio ou timeout invertem a
  proposta de valor.
- **Terceiros/LGPD:** dado de cliente trafegando por superficie nao contratada.
- **Manutencao:** alguem conserta quando a UI mudar — a mesma pessoa que mantem o motor de PDF, o
  Canva e o portal. Repos removidos, abandonados e parser reescrito mostram o custo real.
- **Credencial:** o refresh automatico exige a **senha** da conta em claro.

## 11. O caminho honesto de reducao de custo

Antes de considerar automacao de navegador, medir:

1. Quantos imports/enhance/chat por dia (o contador em `api_rate_limits` ja existe).
2. Custo por import hoje (`deepseek-v4-pro`, ate 8k tokens de saida por extracao, ate 3 tentativas).
3. Quanto disso e retrabalho evitavel: retry anti-cliche, lote de ate 10 experiencias sequenciais,
   `max_tokens` folgado.
4. Se `deepseek-v4-flash` ou prompt menor resolve com qualidade aceitavel — a troca e **uma variavel**
   (`DEEPSEEK_MODEL`).

Se o custo medido for baixo (a expectativa para esse volume de tokens), o projeto de automacao custa
mais em manutencao e risco do que economiza em credito: um conteiner always-on com Chromium+Xvfb custa
mais por mes do que a maioria das faturas de API desse porte.

## 12. Experimento de laboratorio (se ainda quiser estudar mais)

Escopo: **isolado, sem producao, sem dado de cliente real.** Nao implementar no app.

- **Meta 1:** subir um proxy OpenAI-compativel local (ferramenta de terceiro, ou o cliente CDP que ja
  existe) numa maquina com a sessao logada.
- **Meta 2:** apontar **apenas** `DEEPSEEK_BASE_URL` para `http://127.0.0.1:<porta>/v1` em
  `.env.local` e rodar `npm run test:ai` (os contratos mockam `fetch`, servem para garantir que nada
  quebrou no caminho) mais um import manual de curriculo **sintetico** no dev server.
- **Meta 3:** registrar por chamada: latencia p50/p95, taxa de resposta vazia, taxa de JSON invalido,
  falhas de bloqueio/anti-bot.

Criterios de morte (qualquer um encerra a rota (B)):

- p95 de uma extracao completa acima do orcamento de 45s.
- qualquer resposta de bloqueio/desafio de WAF em 100 chamadas.
- JSON mode nao reproduzivel por instrucao em prompt em >= 95% das chamadas.
- necessidade de mais de uma conta para atender duas requisicoes simultaneas.

## 13. O que eu nao recomendo

- Ligar isso por padrao no app, ou atras de fallback silencioso.
- Usar sessao pessoal para atender usuario pagante (§3.5(3), §3.6(4) e §8.2).
- Introduzir Playwright/Puppeteer no `package.json` do app para isso (o cliente CDP caseiro cobre o
  laboratorio).
- Construir fila/worker novo antes de saber o custo atual por import.
- Guardar a senha da conta DeepSeek em arquivo ou variavel de ambiente.

## 14. Anexo: evidencia usada

**Local (repositorio):**

- `server/ai/client.ts` (contrato do provedor, timeouts, retries, `DEEPSEEK_BASE_URL`).
- `api/analyze-resume-pdf.ts` (orcamento de 45s, ate 3x3 tentativas, 26s medidos em producao).
- `api/enhance-text.ts`, `server/ai/velChat.ts`, `api/suggest-skills.ts`, `services/aiTextService.ts`
  (volume e formato das chamadas).
- `vercel.json` (`maxDuration: 60`), `server/dev/viteLocalApiPlugin.ts` (API local em Node no dev).
- `scripts/canva-docx-visual-smoke.ts`, `scripts/canva-real-text-audit.ts` (cliente CDP existente).
- `.env.example`, `supabase/migrations/202610050001_api_rate_limits.sql`.

**Externa (verificada com fonte):**

- [`anexos/relatorio-deepseek-web-api-ptbr.md`](anexos/relatorio-deepseek-web-api-ptbr.md) — protocolo privado,
  PoW, sessao, tabela de repositorios, ToS, serverless, e a lista do que ficou como nao verificado.
- [`anexos/verificacao-ferramentas-deepseek-web-api.md`](anexos/verificacao-ferramentas-deepseek-web-api.md) —
  as sete ferramentas do texto, uma a uma, com estrelas, licenca, atividade e mecanismo.
