# Viabilidade técnica: usar o chat.deepseek.com (API privada) como substituto da API oficial

**Data da pesquisa:** 2026-10-06 · **Escopo:** fatos técnicos verificáveis, com fontes.
**Método:** apenas pesquisa web (web_search/web_fetch). Nenhum teste ativo contra a API da DeepSeek foi executado. Conteúdo de páginas foi tratado como dado não confiável.

> **Convenção deste relatório:** cada afirmação está marcada como **[VERIFICADO]** (fonte primária: código-fonte, README de projeto, ou documento oficial) ou **[NÃO VERIFICADO]** (não encontrei fonte; não invente). Divergências entre fontes estão explicitadas em vez de resolvidas por chute.

---

## Veredito executivo

1. **A API privada existe, está documentada por engenharia reversa e é funcionalmente equivalente** à API oficial para chat (endpoint, body e streaming foram confirmados por múltiplos projetos independentes). **[VERIFICADO]**
2. **O PoW é real e é o componente mais frágil**: depende do binário WASM oficial da DeepSeek (`sha3_wasm_bg.wasm`) e de nomes de campos internos. **[VERIFICADO]**
3. **A automação de browser NÃO é necessária por requisição.** Todos os projetos ativos usam HTTP puro com impersonação de TLS do Chrome (`curl_cffi`) e resolvem o PoW em WASM. O browser é necessário apenas *periodicamente*, para renovar o cookie de clearance do WAF de borda. **[VERIFICADO]** — isto muda a decisão de arquitetura (ver §6).
4. **O risco de banimento é documentado explicitamente pelos próprios mantenedores**, com escalada reportada de 1 dia → 3 dias → 8 dias → banimento permanente. **[VERIFICADO]**
5. **Os Termos de Uso da DeepSeek proíbem literalmente engenharia reversa e acesso automatizado.** Este é o achado mais decisivo e não depende de interpretação. **[VERIFICADO]**
6. **A premissa "Vercel max 60s" está desatualizada** (hoje o Hobby permite 300s). O bloqueio de serverless não é o timeout — é a ausência de browser GUI, disco efêmero e cold start, mais a necessidade de um cookie de clearance de vida curta e estado de sessão persistente. **[VERIFICADO]**

**Recomendação factual:** o ganho é evitar créditos de API; o custo é violar os ToS, arriscar a conta, e manter código que quebra sem aviso. Vale notar que um dos próprios repos de engenharia reversa recomenda o contrário: *"官方贼便宜，建议直接走官方"* ("o oficial é muito barato, recomendo ir direto pelo oficial") — [evanoooo/DeepSeek-Free-API](https://github.com/evanoooo/DeepSeek-Free-API).

---

## 1. Forma da API web privada

### 1.1 Endpoint e corpo da requisição — **[VERIFICADO]**

Base: `https://chat.deepseek.com`. Endpoint de completions: `POST /api/v0/chat/completion`, resposta via **SSE** (não há modo não-streaming; quem quer non-streaming precisa bufferizar o SSE).

Corpo da requisição, confirmado de forma independente por Python e por SDK TypeScript:

```json
{
  "chat_session_id": "<uuid>",
  "parent_message_id": null,
  "prompt": "texto do usuário",
  "ref_file_ids": [],
  "thinking_enabled": false,
  "search_enabled": false
}
```

Campos adicionais observados na versão mais recente do protocolo: `"action": null`, `"preempt": false` e `"model_type": "default" | "expert" | "vision"`.

Fontes: [sums001/Deepseek-API — client.py](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py) · [xtekky/deepseek4free — dsk/api.py](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py) · [deepseek-driver (SDK TypeScript) — README](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md) · [springmusk026/DeepSeek-Chat-API-Client (Node.js)](https://raw.githubusercontent.com/springmusk026/DeepSeek-Chat-API-Client/main/README.md)

**Detalhe operacional importante — `parent_message_id`:** a conversa é encadeada por ID de mensagem. As mensagens do usuário usam IDs ímpares e as do assistente, pares ([springmusk026](https://raw.githubusercontent.com/springmusk026/DeepSeek-Chat-API-Client/main/README.md)). Um projeto cunhou um `conversation_id` opaco no formato `"<chat_session_id>:<last_message_id>"` justamente para manter o cliente sem estado ([sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py)).

### 1.2 Outros endpoints do mesmo `/api/v0` — **[VERIFICADO]**

| Endpoint | Uso |
|---|---|
| `POST /api/v0/chat_session/create` | cria a sessão de chat → `id` |
| `POST /api/v0/chat/create_pow_challenge` | obtém o desafio PoW |
| `POST /api/v0/users/login` | login (retorna token) |
| `GET /api/v0/client/settings?did=<uuid>&scope=model` | lista dinâmica de modelos disponíveis |
| `GET /api/v0/users/current` | usuário atual (usado para autodescobrir o token) |
| `POST /api/v0/file/upload_file` + `POST /api/v0/file/fork_file_task` | upload de arquivo / imagem |
| `POST /auth-api/v0/users/create_guest_challenge` | desafio PoW de **registro** |
| `POST /auth-api/v0/users/create_email_verification_code`, `POST /auth-api/v0/users/register` | fluxo de registro |

Fonte: [Fly143/deepseek-free-api — README (diagrama de arquitetura)](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md).

**Envelope de resposta:** `{ code, data: { biz_code, biz_data } }`; `code == 0` indica sucesso. **[VERIFICADO]** para `/api/v0/chat/*` via [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py) e para endpoints de plataforma via [plugin dsh-liquid-glass-balance-card](https://raw.githubusercontent.com/SoDaZilla-zzz/dsh-liquid-glass-balance-card/main/lib/index.js).

**Mudança de contrato já observada:** a forma do retorno de `chat_session/create` difere entre implementações (`data.biz_data.id` em [xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py) vs. `data.biz_data.chat_session.id` em [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py)). Isso é evidência direta de que o contrato muda sem aviso.

### 1.3 Formato do stream SSE — **[VERIFICADO]**

Existem **dois formatos** em uso, e os projetos precisam suportar ambos:

**(a) Formato legado, estilo OpenAI** — linhas `data: ` com `choices[0].delta.content` e `choices[0].delta.type`. Fonte: [xtekky/deepseek4free — dsk/api.py](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py).

**(b) Formato novo, baseado em JSON-Patch** (o que a DeepSeek passou a usar no fim de 2025). Características:

- Um **frame inicial de snapshot**, cujo campo `v` contém o objeto completo da resposta, com `v.response.fragments[]`; cada fragmento tem um `type` (`RESPONSE`, `THINK`, `SEARCH`) e `content`.
- Em seguida, frames de patch com os campos `p` (caminho), `o` (operação: `SET`, `APPEND`, `BATCH`) e `v` (valor). Exemplos citados nas fontes:
  - `{"p":"response/fragments/-1/content","o":"APPEND","v":" texto"}`
  - `{"v":"s"}` — append implícito no último caminho ativo

Fontes: [sums001/Deepseek-API — `_parse_sse`](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py) · [afterburnerr/FreeDeepSeekAPI — README ("Both SSE formats supported", "the newer JSON-Patch operations")](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md) · [deepseek-driver — "SSE stream parser (SET/APPEND/BATCH patches)"](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md)

O SDK TypeScript normaliza esses patches em eventos tipados: `ready`, `thinking`, `response`, `search`, `status`, `title`, `done` ([deepseek-driver](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md)). O `afterburnerr` observa que, se a DeepSeek mudar de novo, apenas uma função (`_iter_parsed`) precisa aprender o novo formato — ou seja, **o parser é um ponto de manutenção recorrente**.

### 1.4 Limitações semânticas relevantes para um app OpenAI-compatible

- O chat web **não tem role `system`**; é preciso pré-injetar as mensagens de sistema no prompt do usuário ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)).
- **Não há function calling nativo.** Os projetos o emulam por *prompt injection* num dialeto próprio ("DSML"): o modelo recebe as definições de ferramentas como texto e a resposta é parseada por heurística. É frágil por construção ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [zengtao227/Deepseek2API](https://raw.githubusercontent.com/zengtao227/Deepseek2API/main/README.en.md)).
- **Sem non-streaming:** requisições "non-streaming" são implementadas bufferizando todo o SSE e remontando ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)).
- Não há endpoints de embeddings/fine-tuning ([idem](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)).

---

## 2. Proof-of-Work / anti-bot

### 2.1 O PoW é real — **[VERIFICADO]**

Sim. O header `x-ds-pow-response` existe e é exigido em `POST /api/v0/chat/completion`. O desafio vem de `POST /api/v0/chat/create_pow_challenge`, com body `{"target_path": "/api/v0/chat/completion"}`. Fontes: [xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py), [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/pow.py), [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md).

### 2.2 Algoritmo — **[VERIFICADO]**, com **divergência entre fontes**

- O identificador do algoritmo é **`DeepSeekHashV1`**, e ele vem dentro do próprio desafio (campo `algorithm`), não é hardcoded. **[VERIFICADO]**
- Campos do objeto `challenge`: `salt`, `expire_at`, `difficulty`, `challenge`, `algorithm`, `signature` (e `target_path`). **[VERIFICADO]**
- O prefixo a ser hasheado é formado como `f"{salt}_{expire_at}_"` e a incógnita é um inteiro (**nonce**). **[VERIFICADO]**
- A resposta (`answer` = nonce encontrado) é montada num JSON com `{algorithm, challenge, salt, answer, signature, target_path}`, serializado sem espaços e **codificado em base64** — esse é o valor do header. **[VERIFICADO]**
- **Solver:** o caminho confiável é **executar o WASM oficial da própria DeepSeek** (`sha3_wasm_bg.wasm`, carregado pelo site via `fe-static.deepseek.com`), que exporta `wasm_solve` retornando um status i32 e um answer f64. Implementações o executam via `wasmtime` (Python), `node` (subprocesso) ou Web Worker (browser). **[VERIFICADO]** — [sums001/pow.py](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/pow.py), [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [deepseek-driver](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md).
- **Dificuldade típica:** `144000` (pior caso 144k hashes; ~metade na média). **[VERIFICADO]** — [boykopovar/aiodeepseek — pow.md](https://raw.githubusercontent.com/boykopovar/aiodeepseek/main/docs/en/pow.md).
- **Custo de tempo:** de **3–15 ms** com extensão C++ multi-thread/AVX2, ou **1–3 s** resolvendo via subprocesso Node.js, ou ~30 s em Python puro. **[VERIFICADO]** — [aiodeepseek](https://raw.githubusercontent.com/boykopovar/aiodeepseek/main/docs/en/pow.md), [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md).

> ⚠️ **Divergência explícita (não resolvida por esta pesquisa).** A primitiva de hash é descrita de duas formas incompatíveis:
> - **SHA3-256** ("essencialmente colisão de hash SHA3-256") — [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md). O nome do arquivo WASM (`sha3_wasm_bg.wasm`) e o nome do algoritmo apontam nessa direção.
> - **Keccak-256 com 23 rodadas** (em vez das 24 padrão) — [aiodeepseek/pow.md](https://raw.githubusercontent.com/boykopovar/aiodeepseek/main/docs/en/pow.md).
>
> Keccak-256 e SHA3-256 compartilham o núcleo mas diferem no padding, e "23 rodadas" é uma variante não-padrão. **Não é possível afirmar qual está correta sem testar.** Na prática isso importa pouco para quem usa o WASM oficial (que é o que todos os projetos ativos fazem) e importa muito para quem tenta reimplementar.

### 2.3 Códigos de status de `create_pow_challenge` — **[PARCIALMENTE NÃO VERIFICADO]**

O que consegui confirmar:

- O envelope é `{ code, data: { biz_code, biz_data } }` e `code == 0` / `biz_code == 0` significa sucesso. **[VERIFICADO]**
- **Códigos `40002` e `40003` significam "sessão expirada"** — porém essa constatação vem dos endpoints privados de dashboard em `platform.deepseek.com`, **não** de `create_pow_challenge`. **[VERIFICADO quanto à fonte, NÃO VERIFICADO quanto a aplicar-se a `create_pow_challenge`]** — [plugin dsh-liquid-glass-balance-card](https://raw.githubusercontent.com/SoDaZilla-zzz/dsh-liquid-glass-balance-card/main/lib/index.js).
- O solver retorna **status `0` do WASM = falha** ("PoW solver returned no answer (challenge expired?)"). **[VERIFICADO]** — [sums001/pow.py](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/pow.py).
- `PowNotSolvedError("PoW not solved within difficulty limit")` quando nenhum nonce é achado. **[VERIFICADO]** — [aiodeepseek](https://raw.githubusercontent.com/boykopovar/aiodeepseek/main/docs/en/pow.md).

**NÃO VERIFICADO:** uma tabela específica de códigos de erro *de `create_pow_challenge`* (ex.: desafio expirado, rate limit de desafio, `target_path` inválido). Não encontrei fonte que os enumere. Desconfie de qualquer lista que apareça sem fonte.

### 2.4 Quão frágil é? — **Alta fragilidade [VERIFICADO por evidência indireta]**

Evidências concretas de mudanças já ocorridas, todas **quebrando clientes existentes**:

- Troca do formato SSE de `choices[].delta` para JSON-Patch (`p`/`o`/`v`) no fim de 2025 ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)).
- Mudança do formato de retorno de `chat_session/create` ([xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py) vs [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py)).
- Migração do WAF de borda: **Cloudflare → AWS WAF**, com o cookie `cf_clearance` sendo substituído por `aws-waf-token` ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)).
- Exigência de que `x-client-version` acompanhe a versão do web UI (o README cita `2.4.2`; outra fonte cita `1.0.0-always` e `2.0.0`), sob pena de erro "Update to the latest version to use Expert/Vision". **[VERIFICADO]** — [Fly143 FAQ](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md).
- O PoW de **registro** usa um header diferente (`x-ds-guest-pow-response`) e endpoint diferente (`/auth-api/v0/...`), mostrando que o mecanismo é replicado por fluxo ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)).

Conclusão: **o sistema depende de um binário WASM proprietário, de nomes de campos internos e de um número de versão de cliente que a DeepSeek controla.** Não existe contrato, SLA ou changelog.

---

## 3. Sessão e autenticação

### 3.1 Onde o browser guarda o token — **[VERIFICADO]**

Chave de `localStorage` do `chat.deepseek.com`: **`userToken`**, um JSON cujo campo `value` é o token. Extração canônica, repetida em várias fontes independentes:

```js
JSON.parse(localStorage.getItem("userToken")).value
```

Fontes: [xtekky/deepseek4free](https://raw.githubusercontent.com/xtekky/deepseek4free/main/README.md) · [afterburnerr/FreeDeepSeekAPI](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md) · [springmusk026/DeepSeek-Chat-API-Client](https://raw.githubusercontent.com/springmusk026/DeepSeek-Chat-API-Client/main/README.md) · [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py).

O token também aparece como **cookie** `userToken` do domínio, e é recuperável via `GET /api/v0/users/current` em contexto same-origin ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [deepseek-driver](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md)).

> **`__deepseek_session`: [NÃO VERIFICADO].** A tarefa citava essa chave como possível. Não encontrei **nenhuma** fonte que a mencione. Posso confirmar apenas `userToken` (localStorage e cookie). Não invente essa chave no código.

### 3.2 Headers exigidos — **[VERIFICADO]**

```
authorization: Bearer <userToken>
content-type: application/json
accept: */*
origin: https://chat.deepseek.com
referer: https://chat.deepseek.com/
user-agent: <UA de Chrome real>
x-app-version: <ex.: 20241129.1 | 2.0.0>
x-client-version: <ex.: 1.0.0-always | 2.0.0 | 2.4.2>
x-client-platform: web
x-client-locale: en_US
x-client-bundle-id: com.deepseek.chat
x-client-timezone-offset: <ex.: 19800>
x-ds-pow-response: <base64 do payload PoW>   # apenas em /chat/completion
```

Fontes: [xtekky — `_get_headers`](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py) · [sums001 — `_base_headers`](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py) · [Fly143 — bloco `headers` do `token.json`](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md).

Variações entre fontes em `x-app-version`/`x-client-version` indicam que esses valores são acompanhados manualmente — mais um ponto de manutenção.

### 3.3 Um script server-side consegue reusar o token sem browser? — **[VERIFICADO: sim, com ressalvas importantes]**

**Sim, para as chamadas de chat.** O consenso dos projetos ativos é HTTP puro com impersonação de fingerprint TLS do Chrome via `curl_cffi` (o [xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py) fixa `impersonate='chrome120'` e chega a exigir `curl-cffi==0.8.1b9`; o [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md) se descreve como *"Pure HTTP Solution — No browser/Playwright/Chrome dependency"*).

**O que quebra quando se faz isso:**

1. **Cookie de clearance do WAF de borda.** Esta é a falha real e recorrente. A DeepSeek distribui um cookie de clearance de vida curta; quando expira, as requisições passam a devolver *"corpo vazio ou uma página de desafio 403"*. Obter/renovar esse cookie exige **um browser real**. O [xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/README.md) instrui a rodar `python -m dsk.bypass`, que *"abre um browser undetected, visita a DeepSeek, resolve o desafio Cloudflare e captura o `cf_clearance`"*. O [afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md) descreve o mesmo para AWS WAF, usando DrissionPage + Chrome + Xvfb. Portanto: **o browser não é eliminável, apenas torna-se um componente periódico de recuperação** — e é exatamente isso que impede uma arquitetura puramente serverless.
2. **Expiração do token em ~24 h.** Retorna `401` ("Invalid or expired authentication token"). O [Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md) contorna isso fazendo **re-login automático com a senha salva** em `POST /api/v0/users/login` — o que implica **armazenar a senha da conta DeepSeek em texto claro** (`_password` no `token.json`, com recomendação de `chmod 600`). Isso transforma um vazamento de arquivo de config em comprometimento total da conta.
3. **Downgrade silencioso.** Com token/sessão inválidos, a DeepSeek não falha: *"silenciosamente faz downgrade das requisições para o modelo default"* ([Fly143 FAQ](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)). Isso é pior que um erro, porque quebra a qualidade sem sinal claro.
4. **Reentrância do solver.** O store do `wasmtime` não é reentrante; o [sums001](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py) precisa de um `threading.Lock` para não corromper o solver sob concorrência.
5. **Timeout:** os clientes desabilitam timeout ou usam valores altos (`httpx.Timeout(120.0, read=300.0)`), incompatível com limites curtos de função.

---

## 4. Implementações públicas

Legenda: **PoW** = resolve o desafio; **Browser** = precisa de browser *por requisição* (não apenas para o cookie de clearance).

| Repositório | Lang | Licença | Última atividade (push) | ★ | PoW | Browser | Aviso de ban no README |
|---|---|---|---|---|---|---|---|
| [Fly143/deepseek-free-api](https://github.com/Fly143/deepseek-free-api) | Python | *não detectada pela API* | 2026-09-18 | 305 | ✔ (WASM Node + fallback Python) | ✘ (HTTP puro) | **Sim — banner de ban** |
| [NIyueeE/ds-free-api](https://github.com/NIyueeE/ds-free-api) | Rust | GPL-3.0 | 2026-09-20 | 777 | ✔ | ✘ | não verificado |
| [snake-aabb-wtf/deepseek-web2api-free](https://github.com/snake-aabb-wtf/deepseek-web2api-free) | Python | Unlicense | 2026-10-03 | 168 | ✔ (automático) | ✘ | não verificado |
| [CJackHwang/ds2api](https://github.com/CJackHwang/ds2api) *(antes `Deepseek2API`)* | Go | *não verificado* | não verificado | — | ✔ (Go puro, ms) | ✘ | Sim (disclaimer) |
| [sums001/Deepseek-API](https://github.com/sums001/Deepseek-API) | Python | MIT | 2026-06-30 | 300 | ✔ (WASM via `wasmtime`) | ✘ | não |
| [zengtao227/Deepseek2API](https://github.com/zengtao227/Deepseek2API) | Go | AGPL-3.0 | 2026-09-21 | 12 | ✔ (Go puro) | ✘ | Sim (disclaimer) |
| [afterburnerr/FreeDeepSeekAPI](https://github.com/afterburnerr/FreeDeepSeekAPI) | Python | MIT | não verificado | — | ✔ (WASM) | **✔ para o cookie (Chrome+Xvfb)** | **Sim — "permanent ban", conta descartável** |
| [boykopovar/aiodeepseek](https://github.com/boykopovar/aiodeepseek) | Python | MIT | 2026-05-22 | 9 | ✔ (C++/AVX2) | ✘ | não |
| [deepseek-driver](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md) (npm) | TypeScript | MIT | 0.1.0 | — | ✔ (WASM em Web Worker) | **✔ (é browser-side por design)** | Sim ("do not violate ToS") |
| [springmusk026/DeepSeek-Chat-API-Client](https://github.com/springmusk026/DeepSeek-Chat-API-Client) | Node.js | MIT | não verificado | — | ✔ (WASM) | ✘ | Sim ("educational purposes only") |
| [xtekky/deepseek4free](https://github.com/xtekky/deepseek4free) | Python | MIT | **2025-02-09 (abandonado)** | 386 | ✔ (WASM) | ✔ para o cookie | Sim (seção Cloudflare) |
| [Fundiman/dskpp](https://github.com/Fundiman/dskpp) | Python | Apache-2.0 | 2026-07-30 | 5 | ✔ (porta do anterior) | ✔ para o cookie | não |
| [GomerDoGo/free-DeepSeek-API](https://github.com/GomerDoGo/free-DeepSeek-API) | Python | MIT | 2025-04-28 | 12 | ✔ | ✔ | não |
| **`LLM-Red-Team/deepseek-free-api`** | — | — | **404 — removido/inexistente** | — | — | — | — |

**Notas:**

- Datas de push, estrelas e licenças obtidas de `https://api.github.com/repos/<owner>/<repo>` em 2026-10-06.
- **[VERIFICADO] O repositório `LLM-Red-Team/deepseek-free-api` retorna HTTP 404.** Foi um dos projetos de referência mais citados do ecossistema (a documentação de terceiros em [DeepWiki](https://deepwiki.com/LLM-Red-Team/deepseek-free-api/10.2-event-simulation) ainda existia no momento da busca, mas retornou HTTP 429 ao ser acessada). **A causa da remoção (DMCA, exclusão voluntária ou renomeação) é [NÃO VERIFICADO].**
- **[VERIFICADO] `CJackHwang/Deepseek2API` foi renomeado para [`CJackHwang/ds2api`](https://github.com/CJackHwang/ds2api)**, e a descrição pública foi reescrita de forma genérica/evasiva ("A technical exploration project in Go… reference implementation for converting diverse web protocols into standardized formats"), abandonando qualquer menção a DeepSeek. O `Fly143` referencia o nome antigo.
- Só um projeto tem atividade **em outubro de 2026** (o `snake-aabb-wtf`), e vários estão parados desde 2025 — o que é compatível com a tese de que a manutenção é custosa.
- `Fly143` lista como projetos de referência também `NIyueeE/ds-free-api` (Rust) e `CJackHwang/ds2api`, e menciona que o fork `no-tools` foi **descontinuado**.
- **A API GitHub entrou em rate-limit (HTTP 403) durante a pesquisa**, por isso algumas células estão como "não verificado" em vez de preenchidas com um palpite.

---

## 5. Confiabilidade e risco

### 5.1 Termos de Uso da DeepSeek — **[VERIFICADO] (fonte oficial, citação literal)**

Última atualização: **27 de março de 2026** — [DeepSeek Terms of Use](https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html). As cláusulas abaixo tornam o projeto, na prática, uma violação contratual explícita:

> **§3.5(3)** — "Engage in activities to steal network data, such as: **reverse engineering, reverse assembly, reverse compilation, translation, or attempting to discover the source code, models, algorithms, and system source code or underlying components of the software in any way; capturing, copying any content of the Services, including but not limited to using any robots, spiders, or other automatic setups, setting mirrors**."

> **§3.6(4)** — "**Without DeepSeek's authorization, copying, transferring, leasing, lending, selling, or sub-licensing the entire or part of the Services.**"

> **§2.3** — o usuário deve "**not maliciously register accounts, including but not limited to frequent or bulk registration**" e "**not transfer, lend, rent, or provide your account to others in any form**."

> **§8.2** — "DeepSeek reserves the right to independently judge and take measures against you, including but not limited to, issuing warnings, setting deadlines for correction, **restricting account functions, suspending usage, closing accounts, prohibiting re-registration**, deleting relevant content, etc."

Leitura direta: **os três pilares da alternativa proposta (engenharia reversa da API privada, uso de cliente automatizado, e pool de múltiplas contas) são individualmente vedados.** O §8.2 dá à DeepSeek base contratual para encerrar a conta e proibir recadastro.

Não encontrei nenhum comunicado oficial da DeepSeek comentando especificamente clientes de terceiros para o chat web — a manifestação oficial relevante é o próprio ToS acima. **[NÃO VERIFICADO quanto a um comunicado dedicado.]**

### 5.2 Banimentos: reportado pelos próprios mantenedores — **[VERIFICADO]**

O achado mais forte é o banner de alerta no topo do README do [Fly143/deepseek-free-api](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md):

> "🚨 **Ban Warning** … ⛔ Severe account-ban issues — this project is NOT recommended for use ⛔ — DeepSeek's official detection keeps tightening. Penalties escalate with each offense: 🔴 **1st offense → 1-day ban ｜ 2nd → 3-day ban ｜ 3rd → 8-day ban → PERMANENT ban**"

Ou seja: quem mantém um dos projetos mais ativos (305★) **desaconselha o uso do próprio projeto** por risco de banimento com escalada.

O [afterburnerr/FreeDeepSeekAPI](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md) é igualmente explícito:

> "Using it **may violate DeepSeek's Terms of Service** and **get your account permanently banned**. … Use a **throwaway DeepSeek account** you don't mind losing."

> "Do not use this for commercial resale of DeepSeek access, spam, disinformation, or anything illegal in your jurisdiction."

O [zengtao227/Deepseek2API](https://raw.githubusercontent.com/zengtao227/Deepseek2API/main/README.en.md) também isenta o autor de responsabilidade por "account suspension".

**Evidência secundária (título de página, não corpo — peso baixo):** existe um artigo cujo título é exatamente a mensagem de erro relatada — *"DeepSeek提示账号由于频繁访问被暂时冻结 — 减少自动化程序的请求频率并尝试联系官方"* ("DeepSeek avisa que a conta foi temporariamente congelada por acesso frequente — reduza a frequência de requisições de programas automatizados e tente contatar o suporte oficial") — [php.cn/faq/2066316](https://www.php.cn/faq/2066316.html). O corpo da página não retornou conteúdo, então trato isso como **indício não confirmado [NÃO VERIFICADO como fonte primária]**, ainda que o título seja consistente com o padrão de escalada acima.

### 5.3 Anti-bot, fingerprinting e limites de taxa — **[VERIFICADO]**

| Mecanismo | Evidência |
|---|---|
| **Cloudflare (histórico)** | Desafio "Just a moment...", cookie `cf_clearance`, browser "undetected" necessário para resolver ([xtekky](https://raw.githubusercontent.com/xtekky/deepseek4free/main/README.md)) |
| **AWS WAF (atual)** | "DeepSeek's edge protection (**was Cloudflare, now AWS WAF**) hands out a short-lived clearance cookie. When it expires, every completion starts returning an empty body or a 403 challenge page." Cookie `aws-waf-token` substituiu `cf_clearance` ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)) |
| **Fingerprint de dispositivo/cliente** | O registro em lote precisa de "**random iOS client fingerprint** (UA/version/timezone/rangers-id/device_id randomized each time) to bypass the AWS WAF interception triggered by **Web** traffic" ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)) |
| **TLS fingerprinting** | Requer `curl_cffi` com `impersonate='chrome120'` e versão fixada `0.8.1b9`; versões novas "sometimes fail" ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)) |
| **Concorrência** | "DeepSeek free tier limits **~2 concurrent requests per account**"; o `Deepseek2API` usa `DeepSeek2API_ACCOUNT_MAX_INFLIGHT` default = 2 ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [zengtao227](https://raw.githubusercontent.com/zengtao227/Deepseek2API/main/README.en.md)) |
| **Rate limit de IP no registro** | "A single IP can register at most **~30 accounts** in a short period"; `EMAIL_REQUEST_TOO_FREQUENT`; `REGISTER_FROM_MAINLAND` para IPs da China continental ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)) |
| **Invalidação de sessão** | Token ~24 h; `401`; a resposta recomendada do ecossistema é **mais contas** — "it is recommended to add as many accounts as possible (ideally **100**)" ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)). Isso agrava simultaneamente o risco (§5.1 §2.3) e a operação. |
| **Taxa de erro upstream** | `429 upstream_empty_output` é tratado com retry compensatório e troca de conta ([zengtao227](https://raw.githubusercontent.com/zengtao227/Deepseek2API/main/README.en.md)) |

Para contraste, a API oficial documenta seus próprios limites de forma pública e estável: [DeepSeek API Docs — Rate Limit & Isolation](https://api-docs.deepseek.com/quick_start/rate_limit/).

---

## 6. Incompatibilidade com serverless

### 6.1 Correção da premissa — **[VERIFICADO]**

A premissa "Vercel functions, max 60s" está **desatualizada**. A documentação atual ([Vercel — Configuring Maximum Duration, atualizada em 2026-08-24](https://vercel.com/docs/functions/configuring-functions/duration)) informa, com fluid compute habilitado por padrão:

| Plano | Default | Máximo | Máximo estendido |
|---|---|---|---|
| Hobby | 300s (5 min) | **300s (5 min)** | — |
| Pro | 300s (5 min) | 800s | 1800s (30 min) *Beta* |
| Enterprise | 300s (5 min) | 800s | 1800s (30 min) *Beta* |

O valor de 60s corresponde a uma política antiga do Hobby (a própria Vercel mantém um changelog "Vercel Functions for Hobby can now run up to 60 seconds", posteriormente ampliado). Portanto, **timeout não é o bloqueio principal** — embora continue relevante porque os clientes usam `read=300s` e SSE de longa duração.

### 6.2 Os bloqueios reais — **[VERIFICADO, exceto onde marcado]**

1. **Sem browser GUI.** As plataformas serverless modernas executam apenas o runtime da linguagem; não há Chromium nem display. O único projeto que faz refresh automático de cookie empacota **Chrome + Xvfb + DrissionPage numa imagem Docker** e exige `--shm-size=512m` (recomendando `1g`), pois *"Chrome crashes in Docker"* sem isso ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)). Isso é, na prática, um contêiner persistente, não uma função.
2. **Cookie de clearance de vida curta e por IP.** O `aws-waf-token`/`cf_clearance` precisa ser renovado por um browser periodicamente. Em serverless, cada invocação pode cair em IP diferente → o cookie capturado em um IP não se aplica a outro, e a renovação dispararia um browser dentro da função.
3. **Estado de sessão persistente.** É preciso manter: token (~24 h), `chat_session_id`s, o pool de sessões e o arquivo de cookies. O ecossistema persiste isso em `token.json`/`cookies.json` ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)).
4. **Disco efêmero.** O sistema de arquivos de funções serverless é somente-leitura fora de `/tmp`, e `/tmp` não é compartilhado nem durável entre invocações/instâncias. Sem volume persistente (ou blob store externo), o token e os cookies se perdem a cada cold start.
5. **Cold start.** Cada cold start teria de carregar o WASM do PoW e, no pior caso, inicializar um browser — somando segundos de latência sobre o custo do PoW (1–3 s via Node).
6. **Processo filho.** O solver do `Fly143` invoca `node pow_solver.js` como **subprocesso**. Ambientes serverless restringem ou desencorajam spawn de processos; o harness DSH, inclusive, documenta que spawns com `stdio: 'pipe'` falham sob confinamento — um sintoma da mesma classe de restrição.
7. **Persistência de credencial sensível.** O refresh automático exige guardar a **senha** da conta DeepSeek (`_password`) em claro no `token.json`. Armazenar isso em variáveis de ambiente de um deploy serverless amplia a superfície de vazamento.
8. **[NÃO VERIFICADO]** Números específicos de RAM e tamanho de imagem para um Chromium headless. Não encontrei fonte que os quantifique; não vou estimar. O dado verificável é apenas o requisito de `--shm-size` citado acima.

### 6.3 O que seria necessário para hospedar um browser headless persistente

Pelos próprios artefatos dos projetos ([afterburnerr](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)):

- **Contêiner always-on ou VM** (VPS, Fly.io, Railway, Render, Docker em servidor próprio) — não uma função serverless.
- **Imagem com Chromium + Xvfb** (ou `xvfb-run`) e a stack de automação (Playwright/Puppeteer/DrissionPage).
- **`shm_size` adequado** (`--shm-size=1g` recomendado) e **volume persistente** para cookies/sessão.
- **IP residencial/estável e não bloqueado geograficamente** — nota explícita de que VPS em região bloqueada pela DeepSeek faz o bypass falhar ("try a different region").
- **Processo Node.js disponível** para o solver WASM.
- **Endpoint administrativo de auto-recuperação** (`POST /admin/refresh-cookies`) e monitoramento de "cookie freshness" (`GET /admin/health`), pois a falha se manifesta como **respostas vazias**, não como erro explícito.

Alternativa intermediária: os projetos "HTTP puro" ([Fly143](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md), [NIyueeE](https://github.com/NIyueeE/ds-free-api)) **eliminam o browser do caminho por requisição**, mas continuam exigindo (a) processo Node para o PoW, (b) `curl_cffi` com fingerprint Chrome, (c) arquivo de token/cookies persistente, (d) re-login com senha salva. Isso torna o deploy viável num contêiner pequeno sempre-ligado — mas **não** numa função serverless pura, e não elimina o risco de ban.

---

## 7. Resumo: verificado vs. não verificado

### ✅ Verificado com fonte
- Endpoint `POST /api/v0/chat/completion`, SSE, e o corpo com `chat_session_id`, `parent_message_id`, `prompt`, `ref_file_ids`, `thinking_enabled`, `search_enabled` (+ `action`, `preempt`, `model_type`).
- Envelope `{ code, data: { biz_code, biz_data } }`.
- Dois formatos de SSE: legado `choices[].delta` e JSON-Patch `{p,o,v}` com snapshot em `v.response.fragments[]` (tipos `RESPONSE`/`THINK`/`SEARCH`).
- PoW real; header `x-ds-pow-response`; `POST /api/v0/chat/create_pow_challenge`; algoritmo `DeepSeekHashV1`; campos `salt`, `expire_at`, `difficulty`, `challenge`, `algorithm`, `signature`; prefixo `"{salt}_{expire_at}_"`; resposta = nonce em base64; WASM oficial `sha3_wasm_bg.wasm`; dificuldade típica 144000; 3–15 ms (C++) a 1–3 s (Node).
- Token em `localStorage.userToken` (campo `value`) e cookie de mesmo nome.
- Lista de headers `authorization`, `x-client-*`, `x-app-version`, `origin`, `referer`, `user-agent`.
- Token ~24 h, `401`, re-login com senha salva; downgrade silencioso de modelo.
- Necessidade de browser apenas para o cookie de clearance (Cloudflare → AWS WAF); HTTP puro resolve o chat.
- Proibições literais no ToS (§2.3, §3.5(3), §3.6(4), §8.2), atualizado em 2026-03-27.
- Escalada de banimento 1d → 3d → 8d → permanente, reportada pelo mantenedor do Fly143; avisos equivalentes no afterburnerr e zengtao227.
- Limite de ~2 requisições concorrentes por conta; ~30 registros por IP.
- Vercel: Hobby 300s default/máximo; Pro/Enterprise 800s, 1800s em beta.
- `LLM-Red-Team/deepseek-free-api` = HTTP 404; `CJackHwang/Deepseek2API` renomeado para `ds2api` com descrição reescrita.

### ⚠️ Divergente entre fontes
- **Primitiva de hash do PoW:** SHA3-256 (Fly143) vs. Keccak-256 de 23 rodadas (aiodeepseek). Não resolvido.

### ❌ NÃO VERIFICADO
- A chave `localStorage["__deepseek_session"]` — **nenhuma fonte encontrada**; use apenas `userToken`.
- Tabela específica de códigos de erro de `create_pow_challenge` (os códigos `40002`/`40003` que encontrei referem-se aos endpoints de dashboard de `platform.deepseek.com`).
- Confirmação independente de que `40002`/`40003` também significam sessão expirada em `/api/v0/chat/*`.
- Motivo da remoção de `LLM-Red-Team/deepseek-free-api` (DMCA vs. exclusão voluntária vs. renomeação).
- Licença, data de última atividade/estrelas de `CJackHwang/ds2api` e `afterburnerr/FreeDeepSeekAPI` (a API GitHub entrou em rate-limit 403 no momento da consulta).
- Comunicado oficial da DeepSeek dedicado a clientes de terceiros do chat web.
- Requisitos quantitativos de RAM/tamanho de imagem para Chromium headless.
- Qualquer teste empírico próprio: **este relatório é exclusivamente bibliográfico.**

---

## Anexo: índice de fontes

**Código e documentação de terceiros (fontes primárias dos detalhes de protocolo)**
- [sums001/Deepseek-API — `deepseek/pow.py`](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/pow.py)
- [sums001/Deepseek-API — `deepseek/client.py`](https://raw.githubusercontent.com/sums001/Deepseek-API/main/deepseek/client.py)
- [sums001/Deepseek-API — repositório](https://github.com/sums001/Deepseek-API)
- [xtekky/deepseek4free — `dsk/api.py`](https://raw.githubusercontent.com/xtekky/deepseek4free/main/dsk/api.py)
- [xtekky/deepseek4free — README](https://raw.githubusercontent.com/xtekky/deepseek4free/main/README.md)
- [boykopovar/aiodeepseek — `docs/en/pow.md`](https://raw.githubusercontent.com/boykopovar/aiodeepseek/main/docs/en/pow.md)
- [Fly143/deepseek-free-api — README_EN.md](https://raw.githubusercontent.com/Fly143/deepseek-free-api/main/README_EN.md)
- [afterburnerr/FreeDeepSeekAPI — README](https://raw.githubusercontent.com/afterburnerr/FreeDeepSeekAPI/main/README.md)
- [zengtao227/Deepseek2API — README.en.md](https://raw.githubusercontent.com/zengtao227/Deepseek2API/main/README.en.md)
- [deepseek-driver (npm, TypeScript) — README](https://cdn.jsdelivr.net/npm/deepseek-driver@0.1.0/README.en.md)
- [springmusk026/DeepSeek-Chat-API-Client — README](https://raw.githubusercontent.com/springmusk026/DeepSeek-Chat-API-Client/main/README.md)
- [snake-aabb-wtf/deepseek-web2api-free](https://github.com/snake-aabb-wtf/deepseek-web2api-free)
- [NIyueeE/ds-free-api](https://github.com/NIyueeE/ds-free-api)
- [CJackHwang/ds2api](https://github.com/CJackHwang/ds2api)
- [afterburnerr/FreeDeepSeekAPI — repositório](https://github.com/afterburnerr/FreeDeepSeekAPI)
- [evanoooo/DeepSeek-Free-API](https://github.com/evanoooo/DeepSeek-Free-API)
- [plugin dsh-liquid-glass-balance-card — `lib/index.js` (envelope e códigos 40002/40003)](https://raw.githubusercontent.com/SoDaZilla-zzz/dsh-liquid-glass-balance-card/main/lib/index.js)
- [DeepWiki — LLM-Red-Team/deepseek-free-api (HTTP 429 no acesso)](https://deepwiki.com/LLM-Red-Team/deepseek-free-api/10.2-event-simulation)

**Documentos oficiais**
- [DeepSeek Terms of Use (EN, atualizado 2026-03-27)](https://cdn.deepseek.com/policies/en-US/deepseek-terms-of-use.html)
- [DeepSeek API Docs — Rate Limit & Isolation](https://api-docs.deepseek.com/quick_start/rate_limit/)
- [Vercel — Configuring Maximum Duration for Vercel Functions](https://vercel.com/docs/functions/configuring-functions/duration)
- [Vercel — Functions Limits](https://vercel.com/docs/functions/limitations)

**Indícios secundários (peso baixo)**
- [php.cn/faq/2066316 — "conta temporariamente congelada por acesso frequente" (apenas título)](https://www.php.cn/faq/2066316.html)
