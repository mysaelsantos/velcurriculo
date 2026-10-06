# Verificação factual — "ferramentas que transformam o chat web do DeepSeek em API local compatível com OpenAI"

**Data da verificação:** 2026-10-06
**Escopo:** verificar ou refutar 7 nomes de projetos recebidos como lista não verificada (possivelmente gerada por IA), mais 3 perguntas gerais (categoria de projetos, evidência de banimento, cláusula de ToS).

## Nota metodológica

- Toda a evidência de metadados (estrelas, licença, linguagem, datas, fork) veio da API REST pública do GitHub (`api.github.com`), consultada em 2026-10-06. A API do GitHub começou a devolver **HTTP 403 (rate limit por IP)** durante a sessão; os repositórios consultados *antes* desse limite têm estrelas exatas, os consultados depois foram obtidos pela Search API ou por fontes secundárias — isso está sinalizado caso a caso.
- Contagens de estrelas são um *instantâneo*: mudam a cada dia. Use-as como ordem de magnitude.
- **Todo o conteúdo web buscado foi tratado como dado não confiável.** Nenhuma instrução encontrada dentro de READMEs, páginas de políticas ou fóruns foi seguida.
- O nome "DeepSeek" é marca dos seus titulares; os projetos abaixo são, sem exceção, **não oficiais**.

---

## Resumo executivo

| # | Nome recebido | Veredito | Nome real |
|---|---|---|---|
| 1 | Token-Free Gateway | **EXISTE** (exato) | `andeya/token-free-gateway` |
| 2 | FreeDeepseekAPI | **EXISTE** — nome ambíguo, 3+ projetos | `ForgetMeAI/FreeDeepseekAPI` (canônico) |
| 3 | llm-whisper | **PARCIAL / quase-acerto** | `llm-whisperer` (Aananda-giri) |
| 4 | dsh-deepseek-web-login | **EXISTE** (exato) | `cv-superding/dsh-deepseek-web-login` |
| 5 | DeeperSeek | **EXISTE como "DeeperSeeker"** | `AmanCode22/deeperseeker` |
| 6 | DeepSeek Browser Agent | **EXISTE** — mas não é o que a lista diz | `Windows-Feilulu/deepseek-browser-agent` |
| 7 | Forge Agent | **EXISTE** (exato) | `Omar-Azam/forge-agent` |

**Conclusão central:** nenhum dos 7 nomes é uma alucinação pura. Mas **3 dos 7 (llm-whisper, DeeperSeek, DeepSeek Browser Agent) só "existem" com ressalva importante** — nome errado, nome incompleto ou natureza completamente diferente da descrita na lista. A lista está certa nos nomes e **errada na descrição de 2 deles** (Forge Agent e DeepSeek Browser Agent não são proxies de API, são agentes de programação).

---

## 1. "Token-Free Gateway"

**Veredito: EXISTE — nome exato, projeto real e substancial.**

| Campo | Valor |
|---|---|
| Nome exato | Token-Free Gateway (pacote npm `token-free-gateway`) |
| Repositório | [github.com/andeya/token-free-gateway](https://github.com/andeya/token-free-gateway) |
| Owner | [andeya](https://github.com/andeya) (Andeya; conta de 2014, ~1.786 seguidores, 440 repos públicos) |
| Licença | MIT ([arquivo LICENSE](https://github.com/andeya/token-free-gateway/blob/main/LICENSE)) |
| Linguagem | TypeScript (+ Bun como runtime/build) |
| Estrelas | **63** (forks: 19) — API GitHub, 2026-10-06 |
| Criado | 2026-04-06 |
| Último commit | **2026-04-07** (`769399b7`, "fix lint", autor Andeya) |
| Última release | **v0.5.1**, publicada 2026-04-07 |
| Versões npm | 1 (0.5.1) |

**Como funciona tecnicamente** (fonte: [README](https://raw.githubusercontent.com/andeya/token-free-gateway/main/README.md)):

- **Automação de navegador:** Playwright *core* embutido no binário, mas o browser **não** é embutido — o gateway se conecta ao **seu Chrome já instalado via CDP** (`http://127.0.0.1:9222`). Um `BrowserManager` singleton mantém uma única conexão CDP com reconexão automática.
- **Perfil persistente:** sim, indiretamente — as credenciais são salvas em `~/.token-free-gateway/auth-profiles.json` pelo comando `webauth`.
- **Reimplementa a API privada do DeepSeek?** **Sim.** A tabela de provedores do README marca DeepSeek como `Bearer token + cookie` e `CDP (browser fetch + PoW)`. É o **único** provedor dos 13 listados com PoW explícito. O README instrui: *"DeepSeek: keep the DeepSeek chat page open while running `webauth` — the wizard captures the bearer token from the live session."*
- **Resolve o desafio PoW?** **Sim**, para o DeepSeek (via `page.evaluate` dentro do CDP, ou seja, as requisições saem de dentro do browser para "bypassar Cloudflare e outros sistemas de bot-protection").
- **Endpoint compatível com OpenAI?** **Sim, completo:** `POST /v1/chat/completions` (streaming + non-streaming), `GET /v1/models`, `GET /v1/models/:id`, `GET /health`. Porta padrão 3456. Auth Bearer opcional via `TFG_API_KEY`.
- **Function calling:** implementado por **injeção de prompt** — *"tools are injected as prompts, responses are parsed back into standard `tool_calls`"*.
- **Escopo:** não é só DeepSeek — cobre 13 provedores (Claude, ChatGPT, Gemini, Grok, Kimi, Qwen, GLM, Doubao, Perplexity, Xiaomi MiMo…).

**Limitações declaradas pelo próprio README:**

- Exige **Chrome instalado e em modo debug** (porta 9222); o gateway faz auto-start, mas se falhar há que subir manualmente.
- `/health` pode retornar `degraded` (Chrome inacessível) ou `session_expired` (sessão do provedor expirou → rodar `webauth` de novo).
- `webauth` pode travar ("press Ctrl+C — credentials are saved").
- Timeouts: `requestTimeoutSec` padrão 300s; sintoma documentado "Request hangs / 504 timeout".
- **Nenhum aviso de risco de banimento ou de violação de ToS consta no README** — observação relevante por contraste com os outros projetos desta lista.
- **Sinal de abandono:** último commit e última release em 2026-04-07, ou seja **~6 meses sem atividade** na data da verificação.
- Origem declarada: *"distilled and redesigned from [openclaw-zero-token](https://github.com/linuxhsj/openclaw-zero-token)"* (MIT, 82 seguidores no owner).

**Confiança: ALTA.** Repositório existe, metadados vieram da API oficial, README lido na íntegra, arquitetura (CDP + PoW + `/v1/chat/completions`) está explicitamente documentada pelo autor. Ressalva de baixo risco: a contagem de 63 estrelas é de uma data específica e o projeto parece estagnado.

---

## 2. "FreeDeepseekAPI"

**Veredito: EXISTE — mas o nome NÃO é único. Há pelo menos 11 repositórios com esse nome; o canônico é o do ForgetMeAI, não o do afterburnerr.**

Isto é o achado mais importante desta seção: a lista recebida dá **um** nome para o que na prática é uma **família de forks com o mesmo nome**, com qualidades muito diferentes.

### 2a. `ForgetMeAI/FreeDeepseekAPI` — **o canônico** (393★)

| Campo | Valor |
|---|---|
| Repositório | [github.com/ForgetMeAI/FreeDeepseekAPI](https://github.com/ForgetMeAI/FreeDeepseekAPI) |
| Owner | ForgetMeAI (telefone/Telegram no README: `t.me/forgetmeai`) |
| Licença | **MIT** (confirmado no [LICENSE](https://raw.githubusercontent.com/ForgetMeAI/FreeDeepseekAPI/main/LICENSE); a API do GitHub retorna `NOASSERTION`, o arquivo diz "MIT License") |
| Linguagem | JavaScript (Node.js 18+, **zero dependências npm**) |
| Estrelas | **393** (forks: não capturado) — API GitHub, 2026-10-06 |
| Criado | 2026-06-06 |
| Último push | **2026-10-06** (mesmo dia da verificação — ativo) |
| Descrição | "Локальный API-прокси для DeepSeek Web Chat с поддержкой OpenAI/Anthropic API, streaming, tool calling, Responses API и Open WebUI" (README em **russo**) |

**Como funciona:** login manual em **perfil Chrome separado** (`npm run auth` → `.chrome-profile-deepseek/`), que grava `deepseek-auth.json` com `token`, `cookie` e **`wasmUrl`**. O próprio `npm run doctor` testa "доступен ли DeepSeek PoW endpoint" (se o endpoint PoW do DeepSeek está acessível) — ou seja, **sim, reimplementa a API privada e resolve PoW**. Há inclusive um fluxo documentado para copiar `deepseek-auth.json` para VPS headless e rodar sem Chrome.

**Endpoints:** `POST /v1/chat/completions`, **`POST /v1/messages`** (shim Anthropic → Claude Code), **`POST /v1/responses`** (shim Responses API), `GET /v1/models`, `GET /v1/model-capabilities`, `GET /v1/sessions`, `POST /reset-session`. Porta padrão 9655.

**Function calling:** sim, por prompt — *"Прокси просит DeepSeek вернуть строгий JSON tool call"* (o proxy pede ao DeepSeek um tool call JSON estrito), com fallback para `TOOL_CALL:`, JSON cercado, `<tool_call>` e DSML (`<｜DSML｜tool_calls>`).

**Recursos notáveis:** pool multi-conta com account *sticky* por sessão, cooldown em 401/403/429, `reasoning_content` separado, web search (`deepseek-chat-search`).

**Limitações declaradas:**

- ⚠️ *"Это экспериментальный web-chat proxy. DeepSeek может менять внутренний Web API без предупреждения. Для production-кейсов надёжнее официальный платный API DeepSeek."* (proxy experimental; o DeepSeek pode mudar a API web interna sem aviso; para produção o API oficial pago é mais confiável)
- Sem `PROXY_API_KEY` definido, os endpoints ficam **sem autenticação** — o README alerta explicitamente para não expor na rede.
- `deepseek-auth.json` = acesso à sua conta; guardar com `chmod 600`.
- Vision/Expert dependem de `x-client-version` casar com a versão da UI web.
- Se o token expira e o login foi feito via cURL/cookie (sem senha), **não há auto-refresh** — exige reimportação manual.
- **Não vi aviso explícito de risco de banimento** neste README (o do fork afterburnerr tem; ver 2b).

### 2b. `afterburnerr/FreeDeepSeekAPI` — homônimo quase exato, projeto diferente (3★)

| Campo | Valor |
|---|---|
| Repositório | [github.com/afterburnerr/FreeDeepSeekAPI](https://github.com/afterburnerr/FreeDeepSeekAPI) |
| Licença | `NOASSERTION` na API; README diz MIT |
| Linguagem | **Python** (FastAPI) |
| Estrelas | **3** (forks: 0) |
| Criado / último push | 2026-05-13 / **2026-05-13** (2 commits, ambos no mesmo dia — abandonado) |

**Como funciona:** fork modernizado de [LeadroyaL/FreeDeepSeekAPI](https://github.com/LeadroyaL/FreeDeepSeekAPI), que por sua vez envolve [xtekky/deepseek4free](https://github.com/xtekky/deepseek4free) (386★, Python, MIT, último push 2025-02-09). Usa **DrissionPage + Chrome + Xvfb** para resolver o desafio **AWS WAF** (antes Cloudflare) e renovar o cookie `aws-waf-token`; PoW via **WASM `sha3.wasm`**; pool de sessões rotativo (`DEEPSEEK_SESSION_REUSE_LIMIT=30`); suporta os dois formatos de SSE (OpenAI `choices[].delta` e JSON-Patch `{"p":"response/content","o":"APPEND"}`).

**Endpoints:** `POST /v1/chat/completions` (sim, compatível com OpenAI, stream e non-stream), `GET /v1/models`, `/admin/refresh-cookies`, `/admin/health`. Porta 8080. Só dois modelos: `deepseek-chat`, `deepseek-reasoner`.

**Limitações declaradas (as mais explícitas de toda a lista):**

> "This project talks to the **undocumented** web API of chat.deepseek.com. Using it **may violate DeepSeek's Terms of Service** and **get your account permanently banned**. The author takes **no responsibility** for banned accounts, blocked IPs, incorrect model output, or any other consequences. […] Use a throwaway account you don't mind losing."

Também: sem `system` role na API web (o proxy concatena no prompt), cookie de proteção expira e causa corpo vazio ou 403, `curl-cffi` precisa ficar pinado em `0.8.1b9`, VPS em geografia bloqueada pelo DeepSeek falha no bypass.

### 2c. Outros homônimos (para desambiguar)

| Repositório | ★ | Lang | Licença | Criado | Último push |
|---|---|---|---|---|---|
| [atharvotech/FreeDeepseekAPI-EN](https://github.com/atharvotech/FreeDeepseekAPI-EN) ("Global English Version") | 43 | JavaScript | NOASSERTION | 2026-09-06 | 2026-09-06 (1 commit) |
| [dekrezz/FreeDeepseekAPI](https://github.com/dekrezz/FreeDeepseekAPI) | 13 | JavaScript | Apache-2.0 | 2026-08-31 | 2026-10-04 |
| [qaderizadeh/FreeDeepseekAPI](https://github.com/qaderizadeh/FreeDeepseekAPI) | 2 | JavaScript | MIT | 2026-08-20 | 2026-08-21 |
| mais ~7 forks/variantes com 0–1★ | | | | | |

Existe também uma variante `dekrezz/FreeDeepseekAPI` e `olojiang/FreeDeepseekAPI-Ji`. O `atharvotech/FreeDeepseekAPI` (sem o `-EN`) devolveu **HTTP 403** na API — provavelmente não existe ou é privado; **não verificado**.

**Confiança:**
- Para `ForgetMeAI/FreeDeepseekAPI` (393★, ativo, MIT): **ALTA** — o README foi lido na íntegra e descreve PoW, `/v1/chat/completions` e shims Anthropic/Responses.
- Para `afterburnerr/FreeDeepSeekAPI`: **ALTA** quanto à existência e ao conteúdo; **BAIXA** quanto a ser "o" projeto que a lista significa, dado o nome ambíguo.
- Não posso afirmar qual dos homônimos a lista original pretendia — quem gerou a lista provavelmente viu *um* deles.

---

## 3. "llm-whisper"

**Veredito: PARCIAL — quase-acerto de nome. O projeto real chama-se `llm-whisperer` (com "er" no fim), e o pacote npm chama-se `llm-whisper`. NÃO existe projeto de automação de browser chamado exatamente "llm-whisper".**

| Campo | Valor |
|---|---|
| Nome real do repositório | **llm-whisperer** |
| Repositório | [github.com/Aananda-giri/llm-whisperer](https://github.com/Aananda-giri/llm-whisperer) |
| Pacote npm | **`llm-whisper`** (nome do pacote ≠ nome do repo) — [npmjs.com/package/llm-whisper](https://www.npmjs.com/package/llm-whisper) |
| Owner | Aananda-giri (grafia na API: `Aananda-giri`) |
| Licença | MIT |
| Linguagem | TypeScript |
| Estrelas | **2** — Search API do GitHub, 2026-10-06 |
| Criado | 2026-06-20 |
| Último push | 2026-09-14 |
| Branch padrão | `master` (não `main`) |
| Versão npm | 0.1.0, publicada 2026-06-20 (**única versão**; npm congelado há ~3,5 meses) |
| Comando | `wspr serve` / `wspr login <provider>` |
| Docs | [aananda-giri.github.io/llm-whisperer](https://aananda-giri.github.io/llm-whisperer/) |

**Como funciona** ([README](https://raw.githubusercontent.com/Aananda-giri/llm-whisperer/master/README.md), [quickstart](https://raw.githubusercontent.com/Aananda-giri/llm-whisperer/master/docs/quickstart.md)): duas rotas. **Path A** usa API keys (Groq, Gemini, OpenRouter, Cerebras, Mistral, Cloudflare, OpenAI, DigitalOcean). **Path B** dirige as UIs web gratuitas com **Playwright** (`npx playwright install chromium`, `playwright-extra` + `puppeteer-extra-plugin-stealth`), abre janela de Chromium, você faz login à mão, a sessão é salva em **perfil de browser nomeado** (`wspr login qwen email1` para várias contas). Provedores por browser: Pi, Qwen, ChatGPT, **Claude, DeepSeek**, GLM, Kimi, MiniMax, Grok, ERNIE.

**Endpoint compatível com OpenAI?** Sim — `/v1/chat/completions` com streaming, mais um `/chat` simples, em `http://localhost:9777`. O "modelo" é escolhido pelo nome do provedor (`"model": "deepseek"`).

**Limitações / ressalvas importantes:**

- O README que eu li **não documenta PoW, WASM, SSE patch ou API privada** para o DeepSeek — o caminho de browser é automação de **UI/DOM via Playwright**, não um cliente da API privada. O README lista "DeepSeek ✅ yes" (precisa login) na tabela de browsers, sem mais detalhe técnico. **Não afirmo que soluciona o PoW; não há evidência disso nas fontes que li.**
- **Estrelas: 2.** É um projeto de brinquedo/experimento pessoal, não uma ferramenta consolidada.
- Precisa parar o `wspr serve` antes de `wspr login` (o Chrome trava o perfil).
- No Linux/WSL exige libs de sistema (`libnspr4`, `libnss3`, …).
- Não achei aviso de banimento no README.
- A descrição do repositório no GitHub é literalmente só `"llm-whisperer"` — o projeto é mal indexado, o que explica a confusão de nome.
- ⚠️ Cuidado com falso positivo: "whisper" é um modelo de fala da OpenAI. Buscar "llm-whisper" devolve majoritariamente projetos de transcrição de áudio (MoneyPrinterPlus, RealChar, etc.) — nada a ver com proxy de chat.

**O que eu busquei:** `"llm-whisper" github`, `"llm-whisper" github repository`, busca no registry npm por `llm-whisper` e `llm-whisperer`, busca na API de busca do GitHub por `llm-whisper` (2.841 resultados, nenhum proxy de chat) e `llm whisper deepseek` (228 resultados, nenhum relevante). **Nenhum projeto chamado exatamente "llm-whisper" que faça ponte browser→OpenAI foi encontrado.**

**Confiança: MÉDIA.** O repositório `Aananda-giri/llm-whisperer` existe e faz o que a lista sugere em linhas gerais (ponte browser→API OpenAI-compatível, com DeepSeek entre os provedores), mas **o nome está errado** e o projeto é minúsculo (2★). A taxa de acerto do nome é o que me impede de dar ALTA.

---

## 4. "dsh-deepseek-web-login"

**Veredito: EXISTE — nome exato, e é de longe o projeto mais ativo e mais bem documentado desta lista inteira.**

| Campo | Valor |
|---|---|
| Nome exato | dsh-deepseek-web-login |
| Repositório | [github.com/cv-superding/dsh-deepseek-web-login](https://github.com/cv-superding/dsh-deepseek-web-login) |
| Owner | [cv-superding](https://github.com/cv-superding) (moChen; conta de 2022, 19 repos, 13 seguidores) |
| Licença | **Apache-2.0** (com `NOTICE`) |
| Linguagem | JavaScript (Node ≥22) |
| Estrelas | **229** (forks: 28) — API GitHub, 2026-10-06 |
| Criado | 2026-09-10 |
| Último commit | **2026-10-04** (`2974c608`, "fix: discard the scaffolding session on the error path too (0.6.41)") |
| Última release | **v0.6.38**, 2026-10-03 (o npm está em 0.6.38; os commits vão até 0.6.41) |
| Versões npm | **50 versões** publicadas desde 2026-09-24 — ritmo de release altíssimo |
| Tópicos | `deepseek`, `deepseek-harness`, `dsh`, `browser-automation`, `cordis-plugin`, `llm-provider` |

**Natureza:** não é um proxy HTTP genérico. É um **plugin do DSH (DeepSeek Harness)** — implementa o provider `deepseek-web` para `ctx.llm` do DSH. Ou seja, ele alimenta o *próprio harness* do DeepSeek com o modelo da versão web, em vez de expor `/v1/chat/completions` para apps de terceiros. O README é explícito sobre isso.

**Como funciona** (o README tem uma seção inteira chamada "为什么不是「反代」" — "por que NÃO é um reverse proxy"):

| Fase | O que faz | Com o quê |
|---|---|---|
| ① Captura de login (uma vez) | Abre janela com **perfil separado** (`~/.dsh/web-login/browser-profile`, não toca no Edge do dia a dia) e **lê os headers da requisição que a própria página emite**: `Authorization: Bearer`, cookies de domínio, headers anti-bot `x-hif-dliq` / `x-hif-leim`, e headers `x-client-*` | Electron `webRequest.onBeforeSendHeaders` |
| ② Construção da requisição (cada chamada) | Monta ele mesmo `POST /api/v0/chat/completion`; **resolve o PoW sozinho**: pede `create_pow_challenge` e calcula a resposta com o **WASM SHA3 do próprio DeepSeek** (`sha3_wasm_bg.*.wasm`, `wasm_solve`), colocando em `x-ds-pow-response`. O endereço do WASM é **descoberto automaticamente** (o hash muda a cada deploy) com fallback | Cliente HTTP próprio |
| ③ Envio | Por padrão sai da **stack de rede do Chromium** (Electron `net.fetch`) para que TLS/HTTP2 batam com um browser real — JA4 medido: `t13d1516h2_8daaf6152771_806a8c22fdea` vs. Chrome real `t13d1517h2_8daaf6152771_cb7bf5808d99` (cipher hash idêntico). Alternativa: `transport: node` | — |
| ④ Parsing | Decodifica as frames SSE de `response/fragments`, separa canal de pensamento e corpo; tool calls via **protocolo de prompt** | Parser próprio |

- **Playwright/Puppeteer/Selenium?** Não. Usa **Electron** (`webRequest`, `net.fetch`) e, para o login em ambientes sem janela Electron, **CDP contra Edge/Chrome real** (mudança feita na 0.1.7).
- **Perfil persistente?** Sim (`~/.dsh/web-login/browser-profile`), com biblioteca de múltiplas contas em `~/.dsh/web-login/accounts/`.
- **Reimplementa a API privada do DeepSeek?** **Sim, explicitamente** — o README se autodefine como *"非官方客户端"* da interface web privada ("cliente não oficial da interface privada da versão web"). Endpoints citados: `/api/v0/chat/completion`, `/api/v0/chat/create_pow_challenge`, `/api/v0/chat_session/create`, `/api/v0/file/upload_file`, `/api/v0/client/settings`, `/api/v0/users/current`.
- **Resolve o PoW?** **Sim**, com o WASM oficial do DeepSeek (`DeepSeekHashV1` ≈ SHA3-256).
- **Expõe `/v1/chat/completions`?** **NÃO.** Este é o ponto onde a lista erra. Não há endpoint OpenAI-compatible; o encaixe é pelo adapter `ctx.llm` do DSH. Existe um endpoint HTTP local (`/deepseek-web-login/api/*`) mas é a **API do painel de configuração**, não um endpoint de chat compatível.

**Limitações declaradas pelos mantenedores** (seção "已知限制" + "已知限制/风控"):

- **"同一账号同时只能开一个聊天窗口"** — só um chat por conta ao mesmo tempo; abrir vários dispara **banimento temporário do lado do servidor (1 dia)**.
- **Não existe function calling nativo:** *"原生 tools 不存在"* — tool calls dependem de protocolo de prompt; o modelo ocasionalmente "drift" de formato.
- **Teto de 60s por requisição** (`completion_request_timeout_ms`); o plugin **não implementa** `sse_auto_resume`.
- `maxPromptChars` é descrito como **"válvula de controle de risco, não 'quanto maior melhor'"**, com intervalo `[120000, 1500000]`; o padrão foi **baixado para 400 000** porque *"nossas próprias quatro contas foram restringidas em dois dias, e o volume foi o principal suspeito"*.
- `temperature` / `stop` / `max_tokens` são **ignorados** (a API web não tem esses campos); `usage` é **estimativa**.
- Auto-troca de conta vem **desligada** e o README avisa que é um traço de máquina fortíssimo e que o provedor correlaciona multi-contas (mesmo IP/dispositivo/fingerprint), com punição normalmente **mais pesada** que o excesso de frequência de uma conta só.
- Perda de imagem degrada para `[image attached]`; há teto prático de ~40–52 imagens por requisição.
- Seção própria **"关于「装了这个插件之后封号了」"** ("sobre 'levei ban depois de instalar este plugin'"): o mantenedor relata **5 dias de uso contínuo sem ban**, com 178 requisições em um dia com 6 rate-limits recuperados por backoff; e cita o caso de **4 contas limitadas em 2 dias** atribuído a prompts gigantes (293k tokens de entrada num único request).
- **Disclaimer explícito:** *"本插件调用 chat.deepseek.com 的网页端私有接口（非官方 API），可能违反其服务条款，并可能导致账号被限流或封禁"* — "este plugin chama a interface privada da versão web do chat.deepseek.com (API não oficial), **pode violar seus termos de serviço e pode causar limitação ou banimento da conta**. Use por sua conta e risco."

**Confiança: ALTA.** Nome exato, repositório muito ativo (release há 3 dias da verificação), 229★, 50 versões npm, README extremamente detalhado que descreve PoW, WASM, SSE, headers anti-bot e riscos de ban com números concretos. A única correção de fato necessária à lista é que **não é um proxy OpenAI-compatible**.

---

## 5. "DeeperSeek"

**Veredito: EXISTE com o nome real "DeeperSeeker" (com "er" no fim) — `AmanCode22/deeperseeker`.**

| Campo | Valor |
|---|---|
| Nome real | **DeeperSeeker** |
| Repositório | [github.com/AmanCode22/deeperseeker](https://github.com/AmanCode22/deeperseeker) |
| Owner | [AmanCode22](https://github.com/AmanCode22) (Aman Adhlakha; conta de 2024) |
| Licença | `NOASSERTION` na API — há arquivo `LICENSE`, mas não consegui confirmar o SPDX (ver ressalva abaixo) |
| Linguagem | Python (FastAPI) |
| Estrelas | **197** (forks: 51) — API GitHub, 2026-10-06 |
| Criado | 2026-06-04 |
| Último commit | **2026-10-05** (`af802422`, "Add uv to dependabot for uv.lock") — ativo, dia anterior à verificação |
| Releases | **v5.0** (2026-09-11), v4.0 (2026-08-29), v3.0 (2026-08-16) |
| Repo auxiliar | [AmanCode22/deepseek_pow_solver](https://github.com/AmanCode22/deepseek_pow_solver) — o WASM de PoW vem de lá |

**Ressalva de licença:** a API do GitHub retorna `NOASSERTION` ("Other"), o que significa que existe um arquivo de licença que o GitHub não reconhece como padrão. O README diz apenas *"Educational purpose only"* e não nomeia a licença. **Não afirmo qual é a licença — não verificado.**

**Como funciona** ([README](https://raw.githubusercontent.com/AmanCode22/deeperseeker/main/README.md)):

- **Automação de browser:** **Playwright era o método original, mas foi DEPRECIADO** — o README diz: *"Playwright and Chromium are deprecated and kept as backup (DeepSeek does not enforce AWS WAF on requests using Android client headers). You no longer need to run `playwright install chromium` or `xvfb-run`."* Ou seja, hoje a rota principal é **cabeçalhos de cliente Android**, puro HTTP. Motivo do abandono: cookie harvesting instável e consumo de RAM.
- **Detalhe anômalo:** o PR que fez essa mudança foi banido/ocultado — o README cita `PR #16` por `@alan7383`, e um comentário no próprio README aparece como `PR https://github.com/AmanCode22/deeperseeker/pull/16 by [@alan7383]` sem link. Não investiguei o motivo.
- **Perfil persistente:** não é o modelo. O fluxo documentado é: abrir janela anônima → `chat.deepseek.com` → login → console → `JSON.parse(localStorage.getItem("userToken")).value` → colar o token no dashboard. **Autenticação manual por token colado.**
- **Reimplementa a API privada?** **Sim.** É descrito como *"DeepSeek website reverse-proxy server"*.
- **Resolve o PoW?** **Sim** — usa o WASM do repo separado `deepseek_pow_solver`.
- **Expõe `/v1/chat/completions`?** **Sim.** Base OpenAI em `http://localhost:4000/v1`: `POST /v1/chat/completions` (stream e non-stream), `POST /v1/responses`, `GET /v1/models`, `POST /v1/files`, `GET /v1/files/{id}`, `GET /v1/files/{id}/content`. Base Anthropic em `/v1/messages`.

**Function calling:** sim, por prompt — parsing multi-formato de tool calls (DSML XML, `<tool_call>` XML, blocos `<function_call>`, JSON) convertidos para schemas OpenAI/Anthropic.

**Modelo:** **um só** — `v4.1flash` (vision-capable). Qualquer `model` enviado é normalizado para ele; aliases legados (`instant`, `expert`, `vision`, `anthropic/claude-*`) são aceitos.

**Recursos:** pool multi-token com rotação aleatória; seletor de sessão por assinatura SHA-256 do histórico; política *summarize-and-rollover* perto de ~393K tokens de contexto; auto-recuperação de rate-limit (marca token como `RATE_LIMITED` em 401/403/429, provisiona novo token, transfere contexto e continua); dashboard com lockout anti-brute-force (`admin`/`admin` por padrão — trocar!).

**Limitações declaradas:**

> ⚠️ "Warning: Automated use violates DeepSeek's Terms of Use. Use a dedicated throwaway account, never your personal one. **Accounts may be banned at any time.** Use at your own risk."

Mais: *"A kind request: do not spam the server, respect DeepSeek's limits, and use it for personal purposes only."* E: *"Declared limits in `/v1/models` (`context_window`, `max_output_tokens`) reflect this observed behavior, not guaranteed upstream limits."* Os limites que ele declara (393K de contexto lembrado, ~1M na primeira mensagem, 8192 de saída) são **empíricos, não garantidos**.

**⚠️ Achado que merece destaque:** o README do DeeperSeeker informa **preços** (`DeepSeek V4.1 Flash: $0.44 input / $1.32 output por 1M tokens, a partir de 2026-09-06`) e o campo `cost` nas respostas da API. Isto é ortogonal ao objetivo do projeto (é um proxy de conta gratuita), mas mostra que o autor mantém paridade de forma com o API pago.

**Confiança: ALTA.** Repositório ativo (commit no dia anterior), 197★, 3 releases de major version, README detalhado com PoW/WASM/endpoints/limitações. O **nome exato está errado na lista** ("DeeperSeek" vs. "DeeperSeeker") — é um quase-acerto, não uma invenção. Ressalva: licença não identificada.

---

## 6. "DeepSeek Browser Agent"

**Veredito: EXISTE — mas NÃO é o que a lista descreve. Não é um proxy de API. É um fork de agente de programação. E o nome correto do projeto original é outro.**

| Campo | Valor |
|---|---|
| Repositório encontrado | [github.com/Windows-Feilulu/deepseek-browser-agent](https://github.com/Windows-Feilulu/deepseek-browser-agent) |
| **É um FORK?** | **SIM — `fork=True`, parent = [`Omar-Azam/forge-agent`](https://github.com/Omar-Azam/forge-agent)** (confirmado pela API do GitHub) |
| Owner | Windows-Feilulu (Windows.h; conta de 2023, 6 repos, **0 seguidores**) |
| Licença | MIT |
| Linguagem | JavaScript |
| Estrelas | **13** (forks: 3) |
| Criado | 2026-06-01 |
| Último commit | **2026-06-05** (`b9c27254`, "总是输出带行号内容" — "sempre imprimir conteúdo com número de linha") |
| Releases | nenhuma |
| npm | `deepseek-browser-agent` v1.0.1, publicado 2026-05-03 (**antes** da criação do repo GitHub em 2026-06-01), repo declarado no npm = `Omar-Azam/deepseek-browser-agent` |

**O que ele realmente é:** o README descreve *"Autonomous AI coding agent powered by DeepSeek via browser automation — no API key needed"*. Ou seja, **um agente autônomo de programação** que dirige a UI web do DeepSeek com **Playwright** (dependência npm) para ler arquivos, escrever código e rodar comandos. **Não expõe `/v1/chat/completions`. Não é um proxy. Não tem pool de sessões.** É a mesma base do Forge Agent (item 7), com identidade trocada.

**Confusão de nomes a registrar:**

1. O repositório `Omar-Azam/deepseek-browser-agent` (citado como `repository` no pacote npm `deepseek-browser-agent`) **não apareceu nas buscas** — pode ter sido renomeado para `Omar-Azam/forge-agent` ou removido. Não verificado diretamente.
2. O pacote npm `deepseek-browser-agent@1.0.1` está publicado com 1 versão e **não aponta para o repo do Windows-Feilulu**.
3. Existe ainda `kittors/deepseek-web-api` (30★, "Unofficial local OpenAI-compatible API for authenticated DeepSeek Web sessions", último push 2026-09-12) — que **é** o que a lista descreve, mas com **outro nome**.

**Limitações declaradas:** nenhuma. Sem releases, sem avisos de ban, sem seção de limitações. O último commit é chinês e trata de formatação de saída com números de linha — manutenção trivial.

**Confiança:**
- Que o repo `Windows-Feilulu/deepseek-browser-agent` existe: **ALTA** (API GitHub + npm).
- Que ele corresponde ao que a lista descreve (proxy OpenAI-compatible): **BAIXA / refutado** — é um agente de código, não um proxy.
- Que a lista se referia a este projeto: **BAIXA** — provavelmente a lista alucinou a categoria a partir de um nome plausível, ou pegou um fork obscuro.

---

## 7. "Forge Agent"

**Veredito: EXISTE — nome exato. Mas a DESCRIÇÃO da lista está errada: é um agente de programação, não um proxy de API compatível com OpenAI.**

| Campo | Valor |
|---|---|
| Nome exato | Forge Agent |
| Repositório | [github.com/Omar-Azam/forge-agent](https://github.com/Omar-Azam/forge-agent) |
| Owner | [Omar-Azam](https://github.com/Omar-Azam) (Omar Azam; conta de 2024-10-18, 20 repos, 16 seguidores) |
| Licença | MIT |
| Linguagem | JavaScript / Node.js |
| Estrelas | **36** (forks: 15) |
| Criado | 2026-05-03 |
| Último commit | **2026-07-23** (`e54d4263`, "v2.0.2") |
| Releases | nenhuma release no GitHub; **npm `@omar-azam/forge-agent@2.0.2`, publicado 2026-07-23** |
| Docker | `ghcr.io/omar-azam/forge-agent` |
| Tópicos | `agent`, `ai`, `browser-automation`, `cli`, `coding-agent`, `forge-agent`, `nodejs`, `playwright` |
| Docs | [omar-azam.github.io/forge-agent](https://omar-azam.github.io/forge-agent) |

**O que ele realmente é:** *"Forge Agent is a free, autonomous AI coding agent that requires no API key or subscription. It uses browser automation to communicate with any web based AI assistant, turning it into a fully autonomous coding agent that can read files, write code, run terminal commands, search codebases, and build complete projects from a single prompt."*

**Como funciona:** **Playwright** (única dependência npm) dirige a UI web de **DeepSeek, ChatGPT ou Gemini** — *"Drives DeepSeek, ChatGPT, or Gemini through browser automation"*. Config em `~/.deepseek-agent/config.json` (`MODEL`, `MAX_ITERATIONS=100`, `RESPONSE_TIMEOUT=600000`). Tem **37+ ferramentas embutidas** (arquivo, busca, shell, git, dev, env, sistema incl. screenshot e clipboard), perfis de agente (backend/frontend/data-science/devops), 10 templates de tarefa, modo watch, plugins customizados, sandbox de segurança.

**Respostas às perguntas técnicas da tarefa:**

- Playwright/Puppeteer/CDP/Selenium? **Playwright.**
- Perfil persistente? Não documentado no README — não verificado.
- Reimplementa a API privada do DeepSeek / resolve PoW? **Não há nenhuma evidência disso.** Ele dirige a **UI** ("browser automation to communicate with any web based AI assistant"). Não menciona PoW, WASM, SSE de API privada nem headers anti-bot.
- Expõe `/v1/chat/completions`? **NÃO.** É uma **CLI** (`forge-agent "build a REST API…"`, alias `fa`). Não tem servidor HTTP.

**Limitações declaradas:** o README não tem seção de limitações nem aviso de banimento. As alegações de qualidade do autor ("1300+ tests passing", "50 days built", "security audited") são **autodeclaradas e não verificadas** — não as reproduzo como fato.

**Confiança: ALTA** quanto à existência (repo, npm 2.0.2, imagem Docker, docs site, 36★, MIT). **ALTA** quanto a NÃO ser um proxy OpenAI-compatible. **BAIXA** quanto a satisfazer o critério da lista ("turn the DeepSeek web chat into a free OpenAI-compatible local API") — ele refuta esse critério.

---

## Seção "NÃO VERIFICADO"

Nada nesta lista se revelou uma invenção completa, mas estes pontos específicos permanecem **NÃO VERIFICADOS**:

| Item | O que não foi possível verificar | O que eu busquei / tentei |
|---|---|---|
| **"llm-whisper"** (nome exato) | **Não existe projeto de ponte browser→OpenAI chamado exatamente `llm-whisper`.** Só existe o pacote npm `llm-whisper` pertencente ao repo `Aananda-giri/llm-whisperer`. | Queries: `"llm-whisper" github`, `"llm-whisper" github repository`; registry npm `llm-whisper`; GitHub Search API `llm-whisper` (2.841 hits, todos transcrição de áudio) e `llm whisper deepseek` (228 hits, nenhum relevante). |
| **`atharvotech/FreeDeepseekAPI`** (sem o sufixo `-EN`) | Retorna HTTP 403 na API do GitHub — provavelmente não existe, é privado, ou está bloqueado. | `api.github.com/repos/atharvotech/FreeDeepseekAPI` (403) e variante de capitalização (403). O `-EN` existe (43★). |
| **`Omar-Azam/deepseek-browser-agent`** | O repo referenciado como `repository` no pacote npm `deepseek-browser-agent@1.0.1` não foi localizado — pode ter sido renomeado para `Omar-Azam/forge-agent` ou deletado. | API do GitHub não foi consultada para esse path antes do rate limit; as buscas web só retornaram o fork da Windows-Feilulu. |
| **Licença exata do `AmanCode22/deeperseeker`** | GitHub retorna `NOASSERTION` ("Other"); o README não nomeia a licença. Existe arquivo `LICENSE`, mas o SPDX é desconhecido. | API do GitHub (`license.spdx_id = NOASSERTION`), leitura do README (só diz "Educational purpose only"). Não busquei o conteúdo do `LICENSE`. |
| **`LLM-Red-Team/deepseek-free-api`** | Citado como "a primeira implementação reverse-engineered" pelo README do `dsh-deepseek-web-login`. **Retorna HTTP 404** — pode ter sido removido ou renomeado. Existe uma página de DeepWiki sobre ele. | `api.github.com/repos/LLM-Red-Team/deepseek-free-api` (404); resultado de busca apontando para [deepwiki.com/LLM-Red-Team/deepseek-free-api](https://deepwiki.com/LLM-Red-Team/deepseek-free-api/10.2-event-simulation). Não investiguei mais. |
| **Contagens de estrelas pós-rate-limit** | Para `Aananda-giri/llm-whisperer`, `LeadroyaL/FreeDeepSeekAPI`, `NIyueeE/ds-free-api`, `xtekky/deepseek4free`, `lanqian528/chat2api` e outros, a API REST direta devolveu **403 (rate limit por IP)**. As estrelas de `llm-whisperer` (2), `ds-free-api` (777), `deepseek4free` (386) e `chat2api` (3829) vieram da **Search API** (limite separado); `LeadroyaL/FreeDeepSeekAPI` **não** foi obtido. | Retentativa com `Start-Sleep`; fallback para `api.github.com/search/repositories?q=repo:...`. |
| **"deepseek-free-api" genérico** | A tarefa cita "chatgpt-to-api" e "LLM proxy from web session" como exemplos. Não localizei um projeto exatamente chamado `deepseek-free-api` de propriedade de `LLM-Red-Team` (404). Os reais são `Fly143/deepseek-free-api` (305★) e `NIyueeE/ds-free-api` (777★). | Buscas por nome + API do GitHub. |
| **`php.cn` (evidência de congelamento de conta)** | A URL [php.cn/faq/2066316.html](https://www.php.cn/faq/2066316.html) ("DeepSeek提示账号由于频繁访问被暂时冻结" — DeepSeek avisa que a conta foi congelada temporariamente por acesso frequente) **retornou corpo vazio** (página renderizada por JS). Só tenho o trecho do snippet de busca. **Não uso isso como evidência forte.** | `web_fetch` na URL → corpo vazio. |
| **Estrelas do `dekrezz/FreeDeepseekAPI`, `qaderizadeh/FreeDeepseekAPI`, etc.** | Obtidas da Search API; números plausíveis mas não confirmados na fonte primária. | Search API do GitHub. |

---

## Perguntas gerais

### (A) Existe uma categoria ativa e geral de projetos "automação de browser → proxy compatível com OpenAI"?

**Sim, existe — e é uma categoria real, ativa e com projetos grandes.** Não é uma invenção da lista. Os mais conhecidos, com dados verificados:

**Projetos genéricos (multi-provedor), ordenados por porte:**

| Projeto | ★ | Lang | Licença | Estado | O que faz |
|---|---|---|---|---|---|
| [router-for-me/CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) | **54.293** | — | — | push 2026-10-06 (hoje) | Envolve Antigravity, ChatGPT Codex, Claude Code, Grok Build, Muse Code, Devin como API compatível com OpenAI/Gemini/Claude/Codex |
| [reorx/awesome-chatgpt-api](https://github.com/reorx/awesome-chatgpt-api) | 6.426 | — | — | push 2026-03-23 | Lista curada (não é ferramenta) |
| [lanqian528/chat2api](https://github.com/lanqian528/chat2api) | **3.829** | Python | MIT | push **2025-05-17** (parado ~17 meses) | O clássico "ChatGPT web → OpenAI API format" |
| [automazeio/vibeproxy](https://github.com/automazeio/vibeproxy) | 3.377 | — | — | push 2026-10-06 | App macOS que usa assinaturas Claude Code/ChatGPT com ferramentas de código, sem API key |
| [LyubomirT/intense-rp-next](https://github.com/LyubomirT/intense-rp-next) | 198 | — | — | push 2026-07-05 | App desktop + API OpenAI-compatible que faz proxy de UIs web de LLM (SillyTavern) |
| [NIyueeE/ds-free-api](https://github.com/NIyueeE/ds-free-api) | **777** | Rust | GPL-3.0 | push 2026-09-20 | Proxy web do DeepSeek, OpenAI + Anthropic |
| [xtekky/deepseek4free](https://github.com/xtekky/deepseek4free) | 386 | Python | MIT | push 2025-02-09 | Base upstream do "deepseek4free" |
| [Fly143/deepseek-free-api](https://github.com/Fly143/deepseek-free-api) | **305** | Python | MIT | push 2026-09-18 | O mais explícito sobre banimento (ver seção B) |
| [luispater/anyAIProxyAPI](https://github.com/luispater/anyAIProxyAPI) | 29 | Go | — | push 2025-06-30 | Proxy OpenAI-compatible via automação de browser |
| [kittors/deepseek-web-api](https://github.com/kittors/deepseek-web-api) | 30 | — | — | push 2026-09-12 | "Unofficial local OpenAI-compatible API for authenticated DeepSeek Web sessions" |
| [ICU-bit/universal-web-api](https://github.com/ICU-bit/universal-web-api) / [lumingya/universal-web-api](https://github.com/lumingya/universal-web-api) | — | — | — | — | "通用性反代程序" — converte qualquer site em API padrão OpenAI via simulação de operação humana |
| [carmelobattiato/llmjack](https://github.com/carmelobattiato/llmjack) | 3 | — | — | push 2026-04-25 | Proxy OpenAI para Qwen/DeepSeek/ChatGPT/Claude via Playwright |
| [chadking-agent/browser-api](https://github.com/chadking-agent/browser-api) | 1 | — | — | push 2026-08-15 | Proxy HTTP OpenAI-compatible para UIs de chat web |
| [Octo-Lex/ChatGPT-Web2API](https://github.com/Octo-Lex/ChatGPT-Web2API) | 71 | — | — | push 2026-09-21 | ChatGPT web via **CDP** como MCP server + REST + endpoint OpenAI SDK |
| [FANATFANATA/DanyAPI](https://github.com/FANATFANATA/DanyAPI) | 37 | — | — | push 2026-10-06 | API OpenAI-compatible em cima de clientes web gratuitos |

**Observações sobre a categoria:**

1. **Ela é real e movimentada**, mas **bimodal**: alguns projetos com milhares de estrelas, e uma cauda longa de clones com 0–30 estrelas. Só na busca por `deepseek+web+openai+compatible+proxy` a API do GitHub retornou **29 repositórios**, muitos deles forks uns dos outros.
2. **"chatgpt-to-api" não existe com esse nome exato.** O nome citado na tarefa é provavelmente uma paráfrase de [`lanqian528/chat2api`](https://github.com/lanqian528/chat2api) ("A service that can convert ChatGPT on the web to OpenAI API format"). Atenção: a busca por `chatgpt-to-api` retorna 3.639 resultados porque o termo casa com *descrições*, não com nomes de repo.
3. **A subcategoria especificamente DeepSeek é densa e incestuosa.** O README do `ForgetMeAI/FreeDeepseekAPI` cita como upstream o `LeadroyaL/FreeDeepSeekAPI` e o `xtekky/deepseek4free`; o do `dsh-deepseek-web-login` cita `LLM-Red-Team/deepseek-free-api`, `Fly143/deepseek-free-api` e `ForgetMeAI/FreeDeepseekAPI`; o do `Fly143` cita `NIyueeE/ds-free-api` e `CJackHwang/ds2api`. **Todos copiam os mesmos módulos** (`dsk/`, `pow_solver.js`, `sha3_wasm_bg.wasm`).
4. **Duas filosofias técnicas coexistem:**
   - **Cliente HTTP direto** com impersonação de TLS/impressão digital (`curl-cffi` com fingerprint Chrome, ou `net.fetch` do Chromium) + resolução de PoW. Mais leve, sem Chrome aberto. Usada por `Fly143`, `NIyueeE`, e pelo DeeperSeeker pós-v5 (headers Android).
   - **Automação de browser de verdade** (Playwright/CDP/DrissionPage/Electron) para passar por WAF/Cloudflare e manter cookies. Mais pesada. Usada por `token-free-gateway`, `afterburnerr`, `dsh-deepseek-web-login`, `llm-whisperer`.
5. **A tendência é migrar da segunda para a primeira:** DeeperSeeker abandonou Playwright ("Android client headers" em vez disso), e o `dsh-deepseek-web-login` migrou do Node `fetch` para `net.fetch` do Electron para corrigir a impressão digital TLS — em ambos os casos para reduzir detecção e consumo.

**Confiança: ALTA** para a existência da categoria (múltiplos projetos grandes verificados na API do GitHub) e **ALTA** para a correção "não existe 'chatgpt-to-api'; o real é `chat2api`". **MÉDIA** para a taxonomia técnica acima — baseia-se nos READMEs, que são fontes interessadas.

### (B) Existe evidência de contas DeepSeek banidas/suspensas por automação de browser ou uso de API privada?

**Sim. A evidência é forte, variada e — o ponto decisivo — vem dos próprios mantenedores dos projetos, não apenas de terceiros.**

**Evidência de primeira linha (autores dos projetos admitindo banimento):**

1. **[Fly143/deepseek-free-api](https://github.com/Fly143/deepseek-free-api)** — o README em inglês abre com um banner de aviso e uma **escada de penalidades explícita**:

   > 🚨 **Ban Warning** — ⛔ Severe account-ban issues — this project is NOT recommended for use ⛔
   > "DeepSeek's official detection keeps tightening. Penalties escalate with each offense:"
   > 🔴 **1st offense → 1-day ban ｜ 2nd → 3-day ban ｜ 3rd → 8-day ban → PERMANENT ban**

   Fonte: [README_EN.md](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md). O projeto ainda inclui uma aba **"Batch Register"** para registrar contas DeepSeek em massa com caixa de e-mail temporária, e instrui: *"Key to reducing ban probability: more accounts is better… it is recommended to add as many accounts as possible (ideally 100)"* — ou seja, o próprio autor trata o banimento como certo e projeta *throughput* de contas descartáveis. Isto, por si só, é evidência de que banimento **ocorre**.

2. **[AmanCode22/deeperseeker](https://github.com/AmanCode22/deeperseeker)**:

   > ⚠️ "Warning: Automated use violates DeepSeek's Terms of Use. Use a dedicated throwaway account, never your personal one. **Accounts may be banned at any time.** Use at your own risk."

   O mesmo README documenta um recurso **"Automatic Rate-Limit Recovery"** que *"Auto-marks tokens `RATE_LIMITED` on HTTP 401/403/429, provisions a new token, transfers full context (including files), and continues seamless chat with a single retry"* — ou seja, assume que tokens vão morrer rotineiramente.

3. **[afterburnerr/FreeDeepSeekAPI](https://github.com/afterburnerr/FreeDeepSeekAPI)**:

   > "Using it **may violate DeepSeek's Terms of Service** and **get your account permanently banned**. […] Use a throwaway account you don't mind losing."

4. **[cv-superding/dsh-deepseek-web-login](https://github.com/cv-superding/dsh-deepseek-web-login)** — o mais concreto em números. Documenta:
   - *"多开并发会触发网页端临时封禁（1 天）"* — abrir múltiplas janelas concorrentes dispara **bloqueio temporário de 1 dia**; "o estado de login não quebrou, mas nesse período todas as requisições da conta são recusadas". Relata que **dois** windows em paralelo dispararam o bloqueio em **menos de 6 minutos**.
   - *"我们自己的四个账号在两天内陆续被限制，体量是主要嫌疑"* — **as próprias quatro contas do mantenedor foram restringidas sucessivamente em dois dias**, com o volume de prompt como principal suspeito (um request único chegou a 293k tokens de entrada).
   - Estado `user is muted` no servidor, com **contagem regressiva** exibida no painel; a limitação **só é descobrível tentando gerar** (os endpoints somente-leitura continuam retornando 200).
   - Contraponto honesto do mesmo README: **5 dias de uso contínuo sem banimento**, com 178 requisições num dia e 6 rate-limits recuperados automaticamente; o autor distingue *"限流 é normal e recuperável; 封禁 é outra coisa"* (rate-limit ≠ ban).
   - Lista o banimento como risco explícito de ToS no disclaimer (ver seção C).

5. **[php.cn FAQ 2066316](https://www.php.cn/faq/2066316.html)** — resultado de busca: *"DeepSeek提示账号由于频繁访问被暂时冻结_减少自动化程序的请求频率并尝试联系官方"* ("DeepSeek avisa que a conta foi congelada temporariamente por acesso frequente — reduza a frequência de requisições de programas automatizados e tente contatar o suporte oficial"). **RESSALVA: o corpo da página voltou vazio no meu fetch (conteúdo renderizado por JS), então uso isto apenas como indicador fraco e não como prova.**

6. **Relatos de comunidade em chinês** (indicadores, não prova): [locdd.com/t/topic/97140](https://locdd.com/t/topic/97140/12) ("我的 DeepSeek 被禁言了？" — "meu DeepSeek foi silenciado?") e [locdd.com/t/topic/96825](https://locdd.com/t/topic/96825/6) ("有没有使用 deepseek 网页版的扩展 deepseek++ 被禁言的？" — "alguém foi silenciado usando a extensão deepseek++ para a versão web do DeepSeek?"). Não consegui ler o conteúdo completo desses threads.

**Avaliação crítica da evidência:**

- **A favor:** os avisos vêm de **quatro mantenedores independentes** de projetos distintos, com contagens concretas (1 dia / 3 dias / 8 dias / permanente; "menos de 6 minutos com 2 janelas"; "4 contas em 2 dias"). Não é um boato único reciclado. Além disso, os projetos evoluíram *features* especificamente para lidar com isso (recuperação de rate-limit, pool multi-conta, rotação de token, throttle aleatório, limpeza de sessão) — engenharia defensiva que não se justificaria sem o problema.
- **Contra / ressalvas importantes:** nenhuma dessas fontes é oficial do DeepSeek; são **autodeclarações de partes interessadas** (que às vezes têm incentivo para dramatizar ou para culpar o ToS por bugs próprios). Não há (que eu tenha encontrado) notificação oficial de banimento publicada, nem caso documentado com captura de tela de e-mail oficial do DeepSeek. Parte dos "bans" relatados pode ser *rate-limit temporário* confundido com banimento — o próprio README do `dsh-deepseek-web-login` insiste nessa distinção. A distinção **1 dia → 3 dias → 8 dias → permanente** aparece num README cujo autor afirma que o código foi 100% escrito por IA, e não cita fonte oficial para a escada.
- **Veredito:** "há evidência de que contas DeepSeek são suspensas por automação" → **SIM, evidência substancial, de múltiplas fontes independentes, mas toda ela de segunda mão (mantenedores) e nenhuma oficial.** O risco é real e reconhecido; a *escada exata de penalidades* não deve ser tratada como fato confirmado.
- Detalhe relevante: **o DeepSeek sinaliza a categoria de uso não-humano** — o README do `token-free-gateway` diz que as requisições via CDP são feitas "dentro do browser" justamente para *"bypassing Cloudflare and other bot-protection systems"*, e o do `dsh-deepseek-web-login` mede **JA4/TLS fingerprint** para não ser classificado como script. Isto é confirmação indireta de que **existe detecção ativa** do lado do DeepSeek.

### (C) Os Termos de Serviço do DeepSeek proíbem acesso automatizado ao app web?

**Sim. Há uma cláusula específica e literal.**

**Documento:** DeepSeek Terms of Use (Termos de Uso), "Last Update: March 27, 2026", operado por Hangzhou DeepSeek Artificial Intelligence Co., Ltd.
**URL:** [cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html](https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html) (versão em chinês: [cdn.deepseek.com/policies/zh-CN/deepseek-terms-of-use.html](https://cdn.deepseek.com/policies/zh-CN/deepseek-terms-of-use.html))

**Cláusula principal — Seção 3.5, "You will not violate any applicable, nor interfere with, damage, or attack the Services, systems, networks, models, and other components that support the normal operation of the service. You will not engage in activities that endanger the security of the Services:"**

> **3.5(3)** "Engage in activities to steal network data, such as: reverse engineering, reverse assembly, reverse compilation, translation, or attempting to discover the source code, models, algorithms, and system source code or underlying components of the software in any way; **capturing, copying any content of the Services, including but not limited to using any robots, spiders, or other automatic setups, setting mirrors.**"

Esta é a cláusula diretamente aplicável: proíbe **"using any robots, spiders, or other automatic setups"** ("usar quaisquer robôs, aranhas ou outros dispositivos automáticos") para capturar ou copiar qualquer conteúdo dos Serviços. Cobre tanto a automação de browser (Playwright/CDP/DrissionPage) quanto o cliente HTTP que reimplementa a API web privada — **este último ainda cai em 3.5(3) pela parte de "reverse engineering … or attempting to discover the … underlying components of the software in any way"**.

**Cláusulas adicionais relevantes (todas do mesmo documento):**

- **Seção 3.5(1)** — proíbe *"using unauthorized data or accessing unauthorized servers/accounts"* e *"attempting to probe, scan, or test vulnerabilities in the software system or network without permission"*. Um proxy que reimplementa endpoints privados está acessando o serviço por via não autorizada.
- **Seção 3.6(4)** — proíbe, *"Without DeepSeek's authorization, copying, transferring, leasing, lending, selling, or sub-licensing the entire or part of the Services."* Relevante para quem revende o acesso ("não use isto para revenda comercial do acesso DeepSeek" — o próprio README do `afterburnerr` repete esta proibição).
- **Seção 2.3** — o usuário compromete-se a: *"Do not maliciously register accounts, including but not limited to **frequent or bulk registration**"* e *"Do not transfer, lend, rent, or provide your account to others in any form."* Isto torna a funcionalidade **"Batch Register"** do `Fly143/deepseek-free-api` (registro em massa com caixas temporárias, alvo de 100 contas) uma violação **direta e específica** do ToS — não uma zona cinzenta.
- **Seção 8.2 (consequências)** — *"DeepSeek reserves the right to independently judge and take measures against you, including but not limited to, issuing warnings, setting deadlines for correction, **restricting account functions, suspending usage, closing accounts, prohibiting re-registration**, deleting relevant content, etc."* Esta é a **base contratual explícita para banimento**, e casa com os relatos dos mantenedores (limitação temporária → suspensão → fechamento de conta → proibição de re-registro).
- **Seção 1.6** — o DeepSeek reconhece implementar *"industry-standard anti-crawling mechanisms (the robots exclusion protocol)"*, confirmando que anti-automação é política deliberada.

**Nuance importante (para não exagerar o alcance da cláusula):**

- A **Seção 4.2(3)** é permissiva quanto ao *uso do conteúdo*: *"You may apply the Inputs and Outputs of the Services to a wide range of use cases, including personal use, academic research, derivative product development, training other models (such as model distillation), etc., as long as such usage is legal and adhere to these Terms."* Ou seja: **usar as respostas não é o problema; obtê-las por meio automatizado é.** A restrição está no *modo de acesso* (3.5), não no uso do output (4.2).
- **O ToS não menciona "API privada", "PoW", "Playwright" ou "proxy" por nome** — a proibição é por categoria ("automatic setups"), o que a torna aplicável mas também sujeita a interpretação.
- Existe um documento **separado** para o API oficial: [DeepSeek Open Platform Terms of Service](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) — esse regula o acesso legítimo pago e **não** autoriza o uso da interface web. Um resultado de busca citou que ele "permits broad use including derivative product development" (vigente 2026-04-29), mas isso se refere ao **API oficial**, não ao app web — **não confundir os dois documentos**.
- A cláusula aplicável é a de **uso do app web** (chat.deepseek.com), que é o objeto desta investigação. Governança: leis da China continental (Seção 10.1).

**Confiança: ALTA.** A cláusula 3.5(3) foi lida diretamente na página oficial da política, o texto está citado literalmente, e a Seção 8.2 fornece a base explícita para suspensão/fechamento de conta por violação. A URL oficial foi recuperada e o documento carregou (HTTP 200).

---

## Tabela-resumo final

| Nome da lista | Veredito | Repo real | ★ | Licença | Lang | Último commit | Proxy `/v1/chat/completions`? | PoW? | Confiança | Motivo |
|---|---|---|---|---|---|---|---|---|---|---|
| Token-Free Gateway | **EXISTE** | [andeya/token-free-gateway](https://github.com/andeya/token-free-gateway) | 63 | MIT | TypeScript | 2026-04-07 | **Sim** | **Sim** (CDP) | **Alta** | Nome exato; API oficial + README completo; mas **estagnado há ~6 meses** |
| FreeDeepseekAPI | **EXISTE (ambíguo)** | [ForgetMeAI/FreeDeepseekAPI](https://github.com/ForgetMeAI/FreeDeepseekAPI) | 393 | MIT | JavaScript | 2026-10-06 | **Sim** (+Anthropic, +Responses) | **Sim** (WASM) | **Alta** p/ ForgetMeAI; **Baixa** p/ saber qual homônimo a lista queria | 11+ repos com o mesmo nome; canônico é o ForgetMeAI; fork `afterburnerr` (3★) é o que avisa de ban permanente |
| llm-whisper | **PARCIAL (nome errado)** | [Aananda-giri/llm-whisperer](https://github.com/Aananda-giri/llm-whisperer) | 2 | MIT | TypeScript | 2026-09-14 | Sim | **Não evidenciado** | **Média** | Nome real tem "er"; npm chama-se `llm-whisper`; projeto minúsculo; **nenhum** projeto exatamente "llm-whisper" de proxy existe |
| dsh-deepseek-web-login | **EXISTE** | [cv-superding/dsh-deepseek-web-login](https://github.com/cv-superding/dsh-deepseek-web-login) | 229 | Apache-2.0 | JavaScript | 2026-10-04 | **Não** (plugin DSH) | **Sim** (WASM SHA3) | **Alta** | Nome exato; 50 versões npm; documenta PoW, fingerprints e bans com números |
| DeeperSeek | **EXISTE ("DeeperSeeker")** | [AmanCode22/deeperseeker](https://github.com/AmanCode22/deeperseeker) | 197 | não identificada | Python | 2026-10-05 | **Sim** (+Anthropic, +Responses) | **Sim** (WASM) | **Alta** | Nome quase exato; muito ativo; **abandonou Playwright** por headers Android; avisa de ban |
| DeepSeek Browser Agent | **EXISTE, mas é outra coisa** | [Windows-Feilulu/deepseek-browser-agent](https://github.com/Windows-Feilulu/deepseek-browser-agent) | 13 | MIT | JavaScript | 2026-06-05 | **Não** | Não evidenciado | **Alta** p/ existência, **Baixa** p/ corresponder à descrição | **É um fork** de `Omar-Azam/forge-agent`; é agente de programação, não proxy; repo do npm aponta para outro owner |
| Forge Agent | **EXISTE, mas é outra coisa** | [Omar-Azam/forge-agent](https://github.com/Omar-Azam/forge-agent) | 36 | MIT | JavaScript | 2026-07-23 | **Não** (é uma CLI) | Não evidenciado | **Alta** | Nome exato e npm `@omar-azam/forge-agent@2.0.2`, mas é **agente de código** que dirige a UI web; refuta o critério "proxy OpenAI-compatible" |

---

## Recomendação para quem recebeu a lista

A lista **não é uma alucinação total** — todos os 7 nomes mapeiam para algo real. Mas use-a com estas correções:

1. **Os 2 nomes que a lista descreve corretamente como proxies OpenAI-compatible de DeepSeek web são:** `ForgetMeAI/FreeDeepseekAPI` (393★, ativo) e `AmanCode22/deeperseeker` (197★, ativo). Se o objetivo é "usar o DeepSeek web a partir de um app sem API key", **estes dois são as respostas certas**, e não os itens 6 e 7.
2. **`token-free-gateway` é real e é o mais ambicioso** (13 provedores, CDP + PoW + tools), mas está **sem commits desde 2026-04-07**.
3. **`dsh-deepseek-web-login` é o mais vivo** (release 3 dias antes da verificação), mas **não serve como API OpenAI** — só funciona dentro do DSH.
4. **`llm-whisper` → o nome certo é `llm-whisperer`, e tem 2 estrelas.** Trate como experimento, não como ferramenta.
5. **`Forge Agent` e `DeepSeek Browser Agent` não são proxies de API.** Se a lista os apresentou como tal, a lista está errada — e note que um é fork do outro.
6. **O risco de banimento é real, documentado e reconhecido pelos próprios autores** (até com escada de penalidades: 1d → 3d → 8d → permanente, no README do `Fly143`). O ToS do DeepSeek proíbe explicitamente automação na **Seção 3.5(3)** e prevê suspensão/fechamento de conta na **Seção 8.2**. Todos os projetos recomendam **conta descartável**.
7. **Todos esses projetos dependem de uma API privada e não documentada** que o DeepSeek pode mudar sem aviso — vários já quebraram e migraram (Cloudflare → AWS WAF; SSE v1 → JSON-Patch; Playwright → headers Android / `net.fetch`).
