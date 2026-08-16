# IA Suggestions Action Plan

Documento vivo para estudar, corrigir e validar o fluxo de sugestoes da IA sem regressao no editor de curriculo.

## Objetivo

Transformar os achados da revisao em etapas pequenas, verificaveis e com impacto calculado antes de mexer no comportamento. Cada etapa deve ser estudada, implementada e validada isoladamente sempre que possivel.

## Escopo

- Fluxo de sugestoes acumuladas da IA em `App.tsx`.
- Revisao completa da etapa 7 via `reviewFullResume`.
- Modal e botao flutuante `AiSuggestionsModal` / `AiSuggestionsButton`.
- Contrato client/API/prompt de `full_review`.
- Aplicacao de sugestoes em `ResumeData`.

## Fora do Escopo Inicial

- Redesenho visual amplo do wizard.
- Alteracoes no motor de PDF/Canva.
- Troca de provedor de IA.
- Reescrita estrutural do `App.tsx` alem do necessario.
- Mudancas no fluxo de pagamento/exportacao, exceto validacoes de nao regressao.

## Arquivos Sensiveis

- `App.tsx`
- `components/AiSuggestionsModal.tsx`
- `components/AiSuggestionsButton.tsx`
- `services/aiTextService.ts`
- `api/enhance-text.ts`
- `server/ai/prompts.ts`
- `components/ResumeForm.tsx`
- `components/StableModalOverlay.tsx`
- `index.css`

## Baseline Atual

- `npm run typecheck`: passou apos a implementacao inicial.
- `npm run build`: passou apos a implementacao inicial.
- Avisos conhecidos do build: `lottie-web` usa `eval`, chunks grandes, tempo relevante em `vite:css`.
- Browser local em `http://127.0.0.1:5173/`: carregou DOM e titulo sem erro de console na checagem inicial.
- Screenshot pelo navegador interno travou em CDP uma vez; usar DOM/console como fallback de validacao quando necessario.
- `npm run test:ai`: passou em 2026-06-17 apos ajuste do contrato fragil de prompt.

## Revisao Critica do Plano - 2026-06-17

Status: registrada antes de implementar novas correcoes.

### Erros ou Premissas Desatualizadas

- `full_review` ja passa `responseFormat: 'json_object'` em `api/enhance-text.ts`.
- `full_review` ja pula `cleanModelText` e o loop de qualidade/cliches em `api/enhance-text.ts`.
- Ja existe `scripts/ai-contract-tests.ts` e o script `npm run test:ai`; a primeira opcao deve ser estender esse contrato, nao criar um script paralelo sem necessidade.
- O projeto ja possui `resumeSnapshotKey` e `currentSnapshotKey` em `App.tsx`; a solucao de review deve reaproveitar esse padrao para cachear a revisao por snapshot.

### Lacunas Tecnicas Encontradas

- O efeito da etapa 7 nao depende de `resumeData`, mas adicionar `resumeData` diretamente nas dependencias pode disparar chamadas repetidas enquanto o usuario edita. A abordagem correta deve usar snapshot/chave de revisao.
- `reviewFullResume(resumeData)` e `resolveAiSuggestionValue(suggestion)` podem trabalhar com dados que mudaram enquanto a chamada IA estava em andamento. A Etapa 2 precisa validar o snapshot usado para gerar/aplicar sugestoes.
- `applied: boolean` mistura dois estados diferentes: sugestao aplicada e sugestao ignorada. Isso dificulta merge futuro, auditoria e UX.
- Sugestao de import usa `suggested: ''` como sentinela de geracao sob demanda. Isso funciona, mas o plano deve considerar um estado explicito como `requiresGeneration` ou `status`.
- O service normaliza strings, mas nao limita quantidade de sugestoes, tamanho de textos, nem descarta campos inaplicaveis por allowlist antes do merge.
- `buildReviewContext` envia `email`, `phone`, `whatsappPhone` e `linkedin`, embora esses campos nao sejam aplicaveis por sugestao. Isso aumenta superficie de privacidade e uso de tokens sem ganho claro.
- A animacao de sucesso em `SuggestionCard` tende a nao aparecer, porque o parent marca a sugestao como aplicada e `activeSuggestions` remove o card no re-render.
- `AiSuggestionsButton` usa `aria-label` baseado em contagem mesmo durante loading com zero sugestoes.
- O botao de sugestoes pode disputar espaco com botoes flutuantes de Dev/Canva Lab; a validacao mobile/desktop precisa cobrir esse estado.

### Ajustes de Prioridade

1. Antes da Etapa 1, registrar baseline tambem com `npm run test:ai`.
2. Na Etapa 1, tratar status de review junto com `reviewedSnapshotKey`.
3. Na Etapa 2, resolver concorrencia de estado tanto na geracao lazy quanto no patch final.
4. Na Etapa 4, incluir caps de quantidade/tamanho.
5. Na Etapa 6, separar "contexto util" de "contexto minimo necessario/privacidade".

### Baseline Vermelho Conhecido - Resolvido

- `npm run test:ai` falhava em `curriculo demo por imagem preserva descricoes, formacao e cursos apos retry semantico`.
- Causa: teste exigia uma frase exata antiga, embora o prompt atual ja tivesse contrato mais forte sobre preservar descricoes.
- Correcao aplicada: teste agora valida os elementos semanticos do contrato: mapeamento de campos, `description` como conteudo abaixo da experiencia e proibicao de resumir/reescrever/omitir.
- Resultado: `npm run test:ai` passou.

## Regras de Trabalho

- Corrigir um ponto por vez.
- Antes de implementar cada etapa, revalidar a hipotese no codigo.
- Depois de cada etapa funcional, rodar `npm run typecheck`.
- Rodar `npm run build` ao fim de cada grupo de etapas ou quando tocar API/servico compartilhado.
- Nao avancar para a proxima etapa se a etapa atual ficar com lacuna critica aberta.
- Registrar decisoes e evidencias neste documento.

## Ordem Recomendada

1. Etapa 0 - Baseline e guard rails.
2. Etapa 1 - Retry e estado da revisao completa da etapa 7.
3. Etapa 2 - Aplicacao de sugestoes sem sobrescrever edicoes.
4. Etapa 3 - Deduplicacao, obsolescencia e prioridade entre fontes.
5. Etapa 4 - Allowlist e validacao de fields vindos da IA.
6. Etapa 5 - UX, acessibilidade e animacoes do modal.
7. Etapa 6 - Contexto e criterios de disparo da revisao completa.
8. Etapa 7 - Testes automatizados e validacao manual final.

---

## Etapa 0 - Baseline e Guard Rails

Status: concluida em 2026-06-17.

### Hipotese

Antes de corrigir, precisamos de uma base confiavel para comparar regressao. O projeto nao tem suite unitaria formal para esse fluxo; portanto a primeira protecao deve ser uma combinacao de typecheck, build e testes manuais/contratuais pequenos.

Revisao: existe suite contratual de IA. Ela estava vermelha em um teste de extracao aparentemente fora do fluxo de sugestoes, mas foi corrigida antes da Etapa 1.

### Pesquisa Local

- `package.json` tem `typecheck`, `build` e scripts `tsx`.
- `package.json` tambem tem `test:ai`, que roda `scripts/ai-contract-tests.ts`.
- Nao ha teste especifico atual para `AiSuggestion`, merge, allowlist ou aplicacao de patch.
- `docs/feedback-header-action-plan.md` usa documento vivo com checklist e evidencias; este plano deve seguir o mesmo padrao.

### Plano

- [x] Registrar estado atual de comandos.
- [x] Rodar e registrar `npm run test:ai` como baseline do contrato IA existente.
- [x] Triar falha atual de `npm run test:ai`.
- [x] Decidir: corrigir falha de extracao antes da Etapa 1 ou isolar como known failure temporario.
- [x] Definir quais testes manuais minimos serao repetidos apos cada etapa.
- [x] Definir quais funcoes puras devem ganhar teste antes/depois de mudanca.

### Validacao Obrigatoria

- [x] `npm run typecheck`.
- [x] `npm run build`.
- [x] `npm run test:ai` verde, ou known failure documentado com justificativa e sem relacao com a etapa alterada.
- [x] Abrir app local e confirmar sem erros de console ou fallback HTTP/logs quando navegador interno estiver bloqueado.

### Impacto Esperado

Nenhum impacto funcional. Esta etapa reduz risco de regressao.

### Riscos

- Gastar tempo demais criando infraestrutura de teste antes de corrigir P1.
- Avancar com baseline vermelho e depois nao conseguir separar falha antiga de regressao nova.

### Decisao Inicial

Usar validacao incremental simples agora. Na Etapa 7, preferir estender `scripts/ai-contract-tests.ts`; criar `scripts/ai-suggestions-contract-tests.ts` somente se a separacao ficar claramente mais legivel.

### Evidencias 2026-06-17

- `scripts/ai-contract-tests.ts` ajustado para validar semanticamente o contrato de mapeamento de experiencias.
- `npm run test:ai`: passou.
- `npm run typecheck`: passou.
- `npm run build`: passou com avisos conhecidos (`lottie-web` eval, chunks grandes, `vite:css`).
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.
- Navegador interno ficou bloqueado por erro de preparacao de caminho do runtime; fallback usado: HTTP + logs do Vite sem erro.

---

## Etapa 1 - Retry e Estado da Revisao Completa da Etapa 7

Status: implementada em 2026-06-17.

### Achado

Se `reviewFullResume` falha, o `finally` marca `hasReviewedAtStep7 = true`. Isso impede nova tentativa na sessao e deixa o usuario sem feedback.

Achado complementar da revisao: o app ja calcula `currentSnapshotKey` com `resumeSnapshotKey(resumeData)`. O estado de revisao deve ser associado ao snapshot revisado, nao apenas a um booleano global da sessao.

Referencias:

- `App.tsx`: efeito de `currentStep === 7`, chamada `reviewFullResume`.
- `App.tsx`: `catch` apenas loga erro.
- `App.tsx`: `finally` seta `hasReviewedAtStep7`.
- `services/aiTextService.ts`: `reviewFullResume` pode falhar por JSON invalido, HTTP error ou erro de rede.

### Causa Raiz

O estado `hasReviewedAtStep7` representa "tentativa feita", mas o comportamento desejado e "revisao concluida ou conscientemente descartada". Falha temporaria nao deve consumir o cache da sessao.

### Opcoes de Solucao

1. Marcar `hasReviewedAtStep7` somente no sucesso.
   - Pro: simples, permite retry automatico ao voltar para etapa 7.
   - Contra: se a API ficar indisponivel, pode tentar de novo varias vezes em navegacoes repetidas.

2. Separar estados: `reviewStatus = idle | loading | success | failed`.
   - Pro: expressa melhor o fluxo; permite botao "Tentar novamente".
   - Contra: mais mudanca no `App.tsx`.

3. Manter `hasReviewedAtStep7`, mas adicionar `reviewFailedAt` e cooldown.
   - Pro: evita loops em falha.
   - Contra: complexidade extra sem demanda imediata.

4. Trocar o booleano por `reviewedSnapshotKey` + status.
   - Pro: evita repetir review para o mesmo curriculo, mas permite nova revisao quando o curriculo muda.
   - Contra: exige cuidado para nao chamar API a cada tecla digitada na etapa 7.

### Abordagem Recomendada

Criar estado explicito e pequeno, ligado ao snapshot:

- `fullReviewStatus: 'idle' | 'loading' | 'success' | 'failed'`.
- `fullReviewError: string | null`.
- `reviewedSnapshotKey: string | null`.
- `reviewInFlightSnapshotKeyRef: string | null`.
- Auto-open apenas em sucesso ou quando loading com modal aberto.
- `hasReviewedAtStep7` deve ser removido ou substituido por `reviewedSnapshotKey === currentSnapshotKey`.
- Nao adicionar `resumeData` diretamente como dependencia sem uma regra de snapshot/debounce; isso pode gerar chamadas repetidas durante edicao.

Se for preferivel mudanca menor, manter `hasReviewedAtStep7`, mas setar `true` apenas no `.then` de sucesso. Ainda assim, registrar essa opcao como temporaria porque ela nao diferencia curriculos alterados na mesma sessao.

### Impactos Calculados

- UX: usuario ganha retry em falha temporaria.
- API: pode haver mais de uma chamada se falhar; aceitavel se houver protecao `inFlight`.
- Estado: reduz ambiguidade.
- Modal: deve poder exibir estado de erro se abriu enquanto carregava.
- Snapshot: permite retry para falha e nova analise somente quando o curriculo mudou de verdade.

### Riscos de Regressao

- Loop de chamadas ao alternar entre etapa 6 e 7.
- Loop de chamadas ao editar campos na etapa 7 se a dependencia for implementada sem snapshot/debounce.
- Modal abrindo vazio em erro.
- Botao flutuante preso em loading.
- Sugestoes antigas continuarem visiveis apos mudanca relevante do curriculo.

### Plano de Validacao

- [ ] Simular `reviewFullResume` rejeitando e confirmar que nova tentativa e possivel.
- [ ] Confirmar que sucesso marca revisao como concluida.
- [ ] Confirmar que voltar da etapa 7 para 6 e retornar nao chama de novo apos sucesso.
- [ ] Confirmar que alterar o curriculo apos sucesso permite nova revisao somente quando o usuario voltar/entrar de novo no criterio definido.
- [ ] Confirmar que sugestoes de snapshot antigo nao sao aplicadas silenciosamente em snapshot novo.
- [ ] Confirmar que `isLoadingReview` sempre volta para `false`.
- [ ] Confirmar sem toast duplicado em falhas repetidas.
- [ ] `npm run typecheck`.

### Criterio de Conclusao

- Falha temporaria nao bloqueia retry.
- Sucesso continua cacheado por sessao.
- Nao ha chamada duplicada em sucesso.

### Implementacao 2026-06-17

- `hasReviewedAtStep7` foi substituido por `reviewedSnapshotKey`.
- Adicionados `fullReviewStatus`, `fullReviewError` e `fullReviewInFlightSnapshotRef`.
- O efeito da etapa 7 captura `resumeData/currentSnapshotKey` ao entrar na etapa e evita colocar `resumeData` nas dependencias para nao chamar IA a cada edicao.
- Em falha, o estado passa para `failed`, o erro e salvo e um toast orienta tentar novamente ao retornar para a etapa.
- Em sucesso, sugestoes vindas da revisao recebem `baseSnapshotKey`.
- `AiSuggestionsModal` passou a receber `reviewError` e exibir um aviso quando a revisao falha.
- Revisao posterior: `AiSuggestionsButton` passou a receber `hasError`; assim, quando a revisao falha com zero sugestoes, o botao continua abrindo o modal de erro em vez de desaparecer apos o toast.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou.
- `npm run build`: passou com avisos conhecidos.
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.
- Varredura local confirmou `hasError`, `Abrir erro da revisao da IA` e texto de modal `Revisao indisponivel no momento`.

---

## Etapa 2 - Aplicacao de Sugestoes Sem Sobrescrever Edicoes

Status: implementada em 2026-06-17.

### Achado

`handleApplyAiSuggestion` calcula `updatedResume` usando `resumeData` do render atual e depois chama `setResumeData(updatedResume)`. Isso pode sobrescrever edicoes feitas entre o inicio da chamada IA e o retorno.

Achado complementar da revisao: `resolveAiSuggestionValue` tambem usa `resumeData` do closure para gerar resumo/descricao sob demanda. Mesmo que o patch final use `prev`, o texto gerado pode ter sido baseado em um curriculo diferente do curriculo atual.

Referencias:

- `App.tsx`: `handleApplyAiSuggestion`.
- `App.tsx`: `applyAiSuggestionToResume`.
- `ResumeForm.tsx`: formulario tambem usa `setData(prev => ...)` em algumas rotas, mas varios handlers constroem dados a partir de `data` atual.

### Causa Raiz

Aplicacao assincrona precisa usar atualizacao funcional e snapshot de contexto. O valor sugerido pode demorar por chamada IA sob demanda; nesse intervalo, o usuario pode editar o curriculo.

### Opcoes de Solucao

1. Trocar para `setResumeData(prev => applyAiSuggestionToResume(prev, suggestion, suggestedValue))`.
   - Pro: evita sobrescrever estado mais novo.
   - Contra: precisa detectar sucesso/falha dentro do callback.

2. Bloquear edicao enquanto aplica sugestao.
   - Pro: mais simples mentalmente.
   - Contra: pior UX e mais risco visual.

3. Aplicar por patch granular com helper `applySuggestionPatch(prev, field, value)`.
   - Pro: testavel e claro.
   - Contra: similar a opcao 1, so mais estruturado.

4. Guardar `baseSnapshotKey` na sugestao ou no momento do clique.
   - Pro: evita aplicar texto gerado para um estado antigo sem aviso.
   - Contra: pode exigir mensagem de "curriculo mudou, gere novamente".

### Abordagem Recomendada

Usar atualizacao funcional, helper puro e conferencia de snapshot:

- `const nextResume = applyAiSuggestionToResume(prev, suggestion, suggestedValue)`.
- Se `nextResume === prev`, registrar falha.
- Atualizar sugestao como aplicada somente depois de confirmar patch valido.
- Para sugestoes com geracao sob demanda, capturar `generationSnapshotKey` antes de chamar IA.
- Antes de aplicar, comparar `generationSnapshotKey` com `resumeSnapshotKey(prev)`.
- Se mudou, nao aplicar automaticamente; pedir nova geracao ou avisar que o curriculo mudou.

Detalhe importante: como `setState` nao retorna valor, usar uma flag local ou helper `canApplyAiSuggestion(prev, suggestion)` antes de chamar.

### Impactos Calculados

- Protege edicoes do usuario e aplicacoes simultaneas.
- Nao altera contrato visual do modal.
- Reduz risco de perder dados em redes lentas.

### Riscos de Regressao

- Toast de sucesso pode aparecer mesmo se patch nao mudou nada.
- Aplicacao dupla pode marcar sugestao como aplicada duas vezes.
- Se sugestao usar field obsoleto, deve falhar de modo claro.
- Bloquear aplicacao por snapshot diferente pode parecer erro para o usuario se a mensagem nao for clara.

### Plano de Validacao

- [ ] Testar aplicar sugestao de summary depois de editar outro campo manualmente.
- [ ] Testar aplicar duas sugestoes rapidamente.
- [ ] Testar field inexistente e confirmar erro sem marcar como aplicado.
- [ ] Testar sugestao import com geracao sob demanda.
- [ ] Testar gerar sugestao import, editar o campo antes do retorno e confirmar que nao aplica texto obsoleto silenciosamente.
- [ ] `npm run typecheck`.

### Criterio de Conclusao

- Nenhuma edicao feita durante a chamada IA e perdida.
- Sugestao so some da lista se o patch foi aplicado.

### Implementacao 2026-06-17

- `AiSuggestion` ganhou `baseSnapshotKey?: string`.
- Revisao posterior: `baseSnapshotKey` foi mantido como evidencia de origem, mas a aplicacao deixou de depender do snapshot completo.
- `AiSuggestion` ganhou `contextFingerprint?: string` para validar somente o campo/contexto relevante.
- Sugestoes importadas recebem snapshot ao entrar na lista via `addAiSuggestions`.
- Sugestoes da revisao completa recebem `baseSnapshotKey` do snapshot revisado.
- `resolveAiSuggestionValue` agora recebe um `sourceResume` explicito, em vez de ler sempre o `resumeData` do closure.
- `handleApplyAiSuggestion` usa `resumeDataRef` para ler o curriculo mais recente apos a chamada IA.
- Sugestoes ja prontas so aplicam se o contexto relevante daquele campo ainda corresponde ao contexto em que foram geradas.
- Sugestoes lazy podem ser geradas a partir do estado atual, mas sao bloqueadas se o contexto relevante mudar durante a geracao.
- O ref `resumeDataRef` e atualizado apos aplicacao bem-sucedida para evitar aplicar patches sobre estado antigo.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou.
- `npm run build`: passou com avisos conhecidos.
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.

---

## Etapa 3 - Deduplicacao, Obsolescencia e Prioridade Entre Fontes

Status: implementada em 2026-06-17.

### Achado

`mergeAiSuggestions` deduplica por `source:field`. Isso permite sugestoes duplicadas para o mesmo campo quando uma vem de import e outra vem da etapa 7.

Achado complementar da revisao: `applied: boolean` tambem e usado quando o usuario ignora a sugestao. O modelo atual nao diferencia "aplicada", "ignorada", "obsoleta" e "pendente".

Referencias:

- `App.tsx`: `getAiSuggestionDedupeKey`.
- `App.tsx`: `mergeAiSuggestions`.
- `App.tsx`: import cria `source: 'import'`.
- `services/aiTextService.ts`: revisao cria `source: 'step7'`.

### Causa Raiz

O usuario pensa em "campo com sugestao", nao em "origem da sugestao". A origem e metadado de prioridade, nao parte da identidade principal.

### Opcoes de Solucao

1. Deduplicar somente por `field`.
   - Pro: simples.
   - Contra: pode descartar uma sugestao melhor da etapa 7.

2. Deduplicar por `field` com prioridade.
   - Pro: mantem a melhor sugestao.
   - Contra: exige regra clara.

3. Permitir duplicatas, mas agrupar no modal.
   - Pro: mostra historico.
   - Contra: complexidade UX e mais confusao.

4. Evoluir `applied` para `status`.
   - Pro: melhora merge, auditoria e UX.
   - Contra: toca tipo compartilhado e todos os consumidores de `AiSuggestion`.

### Abordagem Recomendada

Deduplicar por `field` com prioridade:

- `step7` com `suggested` preenchido substitui `import` sem `suggested`.
- `import` sem `suggested` nao substitui `step7`.
- sugestao ja aplicada nao bloqueia nova sugestao futura, mas sugestao ativa bloqueia duplicata.
- se o valor atual do campo mudou, sugestao antiga pode ser marcada como obsoleta ou substituida.
- Trocar `applied: boolean` por `status: 'pending' | 'applied' | 'dismissed' | 'obsolete'`.
- Decisao aplicada em 2026-06-17: `dismiss` e `apply` agora sao estados distintos.

### Impactos Calculados

- Modal fica mais limpo.
- Menos chamadas sob demanda desnecessarias.
- Reduz chance de aplicar sugestao antiga.

### Riscos de Regressao

- Perder sugestao import que o usuario ainda queria ver.
- Substituir texto visivel enquanto modal esta aberto.
- Badge mudar contagem de forma inesperada.
- Uma migracao parcial de `applied` para `status` pode quebrar filtros do modal se nao for feita de ponta a ponta.

### Plano de Validacao

- [ ] Criar sugestao import para `summary`.
- [ ] Simular step7 retornando `summary` e confirmar uma unica sugestao ativa.
- [ ] Confirmar prioridade para step7 quando houver `suggested`.
- [ ] Confirmar sugestao aplicada nao reaparece por merge posterior na mesma sessao.
- [ ] Confirmar sugestao ignorada nao e tratada como aplicada em mensagens/estado visual.
- [ ] Confirmar badge conta somente ativas.
- [ ] `npm run typecheck`.

### Criterio de Conclusao

- No maximo uma sugestao ativa por field.
- Quando houver conflito, a sugestao com texto pronto e mais recente ganha.

### Implementacao 2026-06-17

- `AiSuggestion.applied` foi substituido por `status: 'pending' | 'applied' | 'dismissed' | 'obsolete'`.
- Sugestao aplicada passa para `status: 'applied'`.
- Sugestao ignorada passa para `status: 'dismissed'`.
- O contador e o modal usam apenas `status === 'pending'`.
- `mergeAiSuggestions` agora deduplica sugestoes ativas por `field`, nao por `source:field`.
- A prioridade favorece sugestoes com `suggested` preenchido e, em empate, sugestoes vindas de `step7`.
- Sugestoes inativas continuam no historico local e nao bloqueiam novas sugestoes futuras para o mesmo campo.
- Removido o estado local de sucesso do card que quase nao renderizava e usava classes inexistentes (`duration-400`, `animate-fade-out`).

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou.
- `npm run build`: passou com avisos conhecidos.
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.

---

## Etapa 4 - Allowlist e Validacao de Fields Vindos da IA

Status: implementada em 2026-06-17.

### Achado

`reviewFullResume` filtra apenas `field` e `suggested`. Fields nao suportados podem aparecer no modal e falhar so no clique de aplicar.

Achado complementar da revisao: a saida tambem nao e limitada por quantidade de sugestoes, tamanho de `label/current/suggested/reason` ou formato de ID antes de chegar ao estado do app.

Referencias:

- `services/aiTextService.ts`: `normalizeSuggestionField`.
- `services/aiTextService.ts`: filtro final de suggestions.
- `App.tsx`: `applyAiSuggestionToResume` suporta subconjunto de fields.
- `server/ai/prompts.ts`: prompt lista fields permitidos, mas prompt nao e garantia.

### Causa Raiz

Contrato da IA e probabilistico. O client precisa validar a saida contra uma allowlist concreta e contra IDs existentes.

### Opcoes de Solucao

1. Validar no service `reviewFullResume`.
   - Pro: modal nunca recebe item invalido.
   - Contra: service precisa conhecer lista de fields aplicaveis.

2. Validar no `App.tsx` antes de mergear.
   - Pro: tem acesso ao estado atual completo.
   - Contra: mais logica no App.

3. Validar em ambos: normalizacao no service, aplicabilidade no App.
   - Pro: defesa em camadas.
   - Contra: alguma duplicacao.

4. Criar parser/normalizador unico de sugestoes.
   - Pro: concentra allowlist, caps e conversao legado.
   - Contra: exige extrair helper e adaptar testes.

### Abordagem Recomendada

Defesa em camadas:

- `aiTextService.ts`: normaliza formato e descarta objetos sem `field/suggested`.
- `App.tsx`: `isAiSuggestionApplicable(resumeData, suggestion)` valida field, ID e tipo.
- `mergeAiSuggestions` recebe apenas sugestoes aplicaveis.
- Limitar no maximo 10 sugestoes ativas por resposta, alinhado ao prompt.
- Aplicar caps de tamanho por campo textual: `label`, `current`, `suggested`, `reason`.
- Validar IDs de experiencia contra IDs existentes e rejeitar IDs vazios, inexistentes ou com formato inesperado.
- Manter conversao legado `experiences[0].description` apenas como tolerancia controlada.

Allowlist inicial:

- `summary`
- `skills`
- `personalInfo.name`
- `personalInfo.jobTitle`
- `personalInfo.address`
- `personalInfo.age`
- `personalInfo.maritalStatus`
- `personalInfo.cnh`
- `experience_jobTitle:<id existente>`
- `experience_description:<id existente>`

### Impactos Calculados

- Menos erro ao aplicar.
- Mais previsibilidade em outputs ruins da IA.
- Possivel descarte silencioso de sugestoes uteis para campos ainda nao suportados.
- Menos risco de UI inflada por resposta longa ou malformada.

### Riscos de Regressao

- Descartar sugestao valida por normalizacao incompleta.
- Permitir ID com caracteres problematicos se regex for frouxo.
- Divergencia entre prompt e allowlist.
- Cortar texto sugerido de modo agressivo e piorar a qualidade da sugestao.

### Plano de Validacao

- [ ] Testar field valido `summary`.
- [ ] Testar field valido `experience_description:<id>`.
- [ ] Testar field invalido `personalInfo.email`.
- [ ] Testar ID inexistente.
- [ ] Testar legado `experiences[0].description` convertendo para ID.
- [ ] Testar resposta com mais de 10 sugestoes.
- [ ] Testar `suggested` muito longo.
- [ ] Testar `label/reason/current` com objeto/array inesperado.
- [ ] `npm run typecheck`.

### Criterio de Conclusao

- Modal nao mostra sugestao inaplicavel.
- Aplicar sugestao nao depende de "descobrir erro" no clique.

### Implementacao 2026-06-17

- `reviewFullResume` agora passa cada sugestao por `normalizeReviewSuggestion`.
- Fields permitidos sao filtrados por allowlist concreta.
- `experience_jobTitle:<id>` e `experience_description:<id>` so passam se o ID existir no contexto revisado.
- Fields legados `experiences[0].description` e `experiences[0].jobTitle` continuam sendo convertidos para ID quando possivel.
- Respostas com mais de 10 sugestoes validas sao cortadas em 10.
- `label`, `current`, `suggested` e `reason` recebem caps de tamanho.
- `summary`, `skills`, campos pessoais e experiencias usam limites coerentes com a aplicacao.
- Adicionado teste `reviewFullResume filtra fields invalidos, converte legado e limita sugestoes` em `scripts/ai-contract-tests.ts`.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou.
- `npm run build`: passou com avisos conhecidos.
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.

---

## Etapa 5 - UX, Acessibilidade e Animacoes do Modal

Status: parcialmente implementada em 2026-06-17.

### Achados

- O modal `AiSuggestionsModal` nao declara `role="dialog"`, `aria-modal` e `aria-labelledby`.
- Resolvido parcialmente em 2026-06-17: as classes mortas `animate-fade-out` e `duration-400` foram removidas junto com o estado local de sucesso do card.
- O botao flutuante usa estilo inline proprio, sem classe CSS registrada como os demais safe-area helpers.
- Resolvido em 2026-06-17: o estado local `isApplied` do card foi removido; o feedback de sucesso fica no toast e no contador.
- O `aria-label` do botao flutuante pode anunciar `0 sugestoes da IA` durante loading.
- O botao pode competir visualmente com os botoes flutuantes Dev/Canva Lab.

Referencias:

- `components/AiSuggestionsModal.tsx`.
- `components/AiSuggestionsButton.tsx`.
- `index.css`: agora possui `.app-safe-floating-bottom` e `.app-safe-floating-suggestions`.
- `tailwind.config.js`: sem extensao de `duration-400`; a classe foi removida do modal.
- `PreviewConversionSheet.tsx` e modais internos do `ResumeForm.tsx` tem exemplo de `role="dialog"`.

### Causa Raiz

O modal novo foi criado rapido e ainda nao herdou todos os contratos de acessibilidade e CSS existentes.

### Opcoes de Solucao

1. Adicionar atributos ARIA e remover classes inexistentes.
   - Pro: pequeno e seguro.
   - Contra: nao resolve animacao de saida.

2. Implementar animacao real com estado local e timeout antes de marcar aplicado.
   - Pro: UX melhor.
   - Contra: mais estado/temporizador.

3. Remover animacao por enquanto e deixar aplicacao imediata.
   - Pro: menos risco.
   - Contra: perde detalhe visual.

### Abordagem Recomendada

Fase 5A:

- Adicionar `role="dialog"`, `aria-modal="true"`, `aria-labelledby`.
- Adicionar `id` ao titulo.
- Manter a remocao de `animate-fade-out` e `duration-400` validada.
- Garantir labels dos botoes.
- Ajustar `aria-label` do botao para loading: "Analisando sugestoes da IA".
- Validar posicao do botao com Dev tools e Canva Lab ativos.

Fase 5B opcional:

- Implementar animacao de saida de verdade usando `exitingSuggestionIds` no parent ou delay antes de marcar `applied`.
- Alternativa conservadora: remover o estado local `isApplied` e deixar a remocao imediata sem classe morta.

### Impactos Calculados

- Acessibilidade melhora sem mexer em fluxo de dados.
- Remover classe inexistente nao altera comportamento funcional.
- Animacao real pode atrasar sumico do card em 300-400ms.

### Riscos de Regressao

- Z-index/overlay pode ser afetado se mexer demais no wrapper.
- Delay de aplicacao pode confundir estado se usuario fechar modal no meio.
- Ajuste de posicao do flutuante pode afetar telas pequenas se nao respeitar safe area.

### Plano de Validacao

- [ ] Confirmar modal abre/fecha.
- [ ] Confirmar foco/scroll lock nao mudou.
- [ ] Confirmar DOM tem `role="dialog"` e `aria-modal`.
- [ ] Confirmar sem classes inexistentes no JSX.
- [ ] Confirmar texto acessivel do botao em loading e com sugestoes.
- [ ] Confirmar mobile nao sobrepoe botao flutuante com dev bar/Canva Lab.
- [ ] `npm run typecheck`.

### Criterio de Conclusao

- Modal semanticamente correto.
- Sem classes mortas conhecidas.
- Sem mudanca negativa no overlay.

### Implementacao 2026-06-17

- `AiSuggestionsModal` recebeu `role="dialog"`, `aria-modal="true"` e `aria-labelledby`.
- Titulo do modal recebeu `id="ai-suggestions-title"`.
- `AiSuggestionsButton` agora usa label acessivel especifico para loading: "Analisando sugestoes da IA".
- Classe `.app-safe-floating-suggestions` foi registrada em `index.css`.
- Estilo inline de posicionamento do botao foi removido; posicionamento passou para CSS com fallback de safe-area.
- Classes mortas `duration-400` e `animate-fade-out` seguem removidas.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou.
- `npm run build`: passou com avisos conhecidos.
- Varredura local confirmou `role`, `aria-modal`, `aria-labelledby`, `ai-suggestions-title` e `.app-safe-floating-suggestions`.
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.
- Pendente: validacao visual real de sobreposicao com Dev bar/Canva Lab em mobile, porque navegador interno segue indisponivel nesta sessao.

---

## Etapa 6 - Contexto e Criterios de Disparo da Revisao Completa

Status: implementada em 2026-06-17.

### Achado

`hasUsefulReviewContext` aceita qualquer `experiences.length > 0`, mesmo se os itens estiverem vazios. Tambem nao considera `jobTitle`, `summary` ou `skills` como contexto util quando nao ha nome/experiencias.

Achado complementar da revisao: `buildReviewContext` envia campos pessoais que nao fazem parte da allowlist de sugestoes (`email`, `phone`, `whatsappPhone`, `linkedin`). Isso deve ser tratado como minimizacao de dados, nao apenas como otimizacao.

Referencias:

- `api/enhance-text.ts`: `hasUsefulReviewContext`.
- `services/aiTextService.ts`: `buildReviewContext`.

### Causa Raiz

A validacao foi minima para liberar o fluxo rapidamente. Ela evita contexto totalmente vazio com nome ausente, mas nao mede qualidade do contexto.

O contexto enviado tambem foi amplo demais para a tarefa. O modelo nao precisa de todos os contatos para sugerir resumo, skills, cargo, endereco, idade, estado civil, CNH ou experiencias.

### Opcoes de Solucao

1. Exigir nome ou experiencia com cargo/empresa/descricao.
   - Pro: simples.
   - Contra: pode bloquear usuario sem nome mas com resumo/cargo/habilidades.

2. Considerar multiplos sinais: nome, cargo desejado, resumo, skills, experiencia preenchida.
   - Pro: mais fiel.
   - Contra: precisa calibrar para nao chamar API com pouco dado.

3. Validar no client antes de chamar e no server antes de processar.
   - Pro: evita chamada inutil e protege API.
   - Contra: duplicacao leve.

4. Separar contexto de revisao em "campos aplicaveis" e "campos auxiliares".
   - Pro: reduz PII e tokens.
   - Contra: pode alterar levemente a classificacao de perfil se remover contexto demais.

### Abordagem Recomendada

Criar helper compartilhado ou duplicacao pequena:

Contexto util se houver pelo menos um:

- `personalInfo.name`
- `personalInfo.jobTitle`
- `summary`
- `skills.length > 0`
- experiencia com `jobTitle`, `company` ou `description`

Opcional: se houver so nome, nao abrir modal automaticamente quando `suggestions` vier vazio.

Minimizacao recomendada para `buildReviewContext`:

- Manter: `personalInfo.name`, `jobTitle`, `address`, `age`, `maritalStatus`, `cnh`.
- Manter: `summary`, `experiences`, `education`, `courses`, `languages`, `skills`, desde que sejam usados para contexto profissional.
- Remover do full review: `email`, `phone`, `whatsappPhone`, `linkedin`.
- Nunca enviar `profilePicture` no contexto de texto.

### Impactos Calculados

- Menos chamadas ruins para IA.
- Melhor cobertura para curriculos sem experiencia.
- Evita erro 400 em alguns perfis validos.
- Menor exposicao de dados pessoais e menor custo de tokens.

### Riscos de Regressao

- Chamar revisao para curriculo pouco preenchido e gerar sugestoes genericas.
- Bloquear revisao para primeiro emprego sem experiencia, se regra ficar severa demais.
- Remover contexto demais e reduzir qualidade de classificacao do perfil.

### Plano de Validacao

- [x] Curriculo apenas com cargo desejado dispara revisao.
- [x] Curriculo apenas com experiencia vazia nao dispara ou retorna aviso controlado.
- [x] Curriculo com skills e sem experiencia e aceito.
- [x] Curriculo totalmente vazio nao chama API.
- [x] Confirmar que `email`, `phone`, `whatsappPhone`, `linkedin` nao sao enviados para `full_review`.
- [x] Confirmar que resumo/skills continuam podendo usar educacao/cursos/idiomas como contexto profissional.
- [x] `npm run typecheck`.

### Criterio de Conclusao

- Revisao completa so chama API quando ha contexto suficiente.
- Primeiro emprego e curriculos sem experiencia continuam suportados.

### Implementacao 2026-06-17

- `api/enhance-text.ts`: `hasUsefulReviewContext` agora considera sinais reais de contexto: `personalInfo.name`, `personalInfo.jobTitle`, `summary`, skills preenchidas ou experiencia com cargo/empresa/descricao.
- `api/enhance-text.ts`: experiencias vazias deixam de liberar chamada de `full_review`.
- `services/aiTextService.ts`: `buildReviewContext` removeu `email`, `phone`, `whatsappPhone`, `linkedin` e continua excluindo `profilePicture` do contexto textual.
- `services/aiTextService.ts`: o contexto de revisao manteve campos profissionais auxiliares (`summary`, experiencias, educacao, cursos, idiomas e skills) para nao degradar a classificacao do perfil.
- `scripts/ai-contract-tests.ts`: teste de `full_review` valida cargo sem experiencia, skills sem experiencia, experiencia vazia, contexto totalmente vazio e ausencia de PII no payload.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou, incluindo os casos novos de contexto da Etapa 6.
- `npm run build`: passou com avisos conhecidos (`lottie-web` eval, chunks grandes, `vite:css`).
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.
- Varredura local confirmou que `buildReviewContext` nao envia `email`, `phone`, `whatsappPhone` ou `linkedin` em `personalInfo`.

---

## Etapa 7 - Testes Automatizados e Validacao Final

Status: implementada parcialmente em 2026-06-17; validacao visual/browser real pendente.

### Objetivo

Criar seguranca minima para os contratos mais perigosos antes de encerrar a rodada.

### Candidatos a Teste

- `applyAiSuggestionToResume`.
- `parseSuggestedSkills`.
- `normalizeSuggestionField`.
- `isAiSuggestionApplicable` se criado.
- `mergeAiSuggestions` com prioridade.

### Abordagem Recomendada

Extrair helpers puros para um modulo pequeno, por exemplo:

- `services/aiSuggestionUtils.ts`

Depois preferir estender o script existente:

- `scripts/ai-contract-tests.ts`
- `npm run test:ai`

Sem instalar framework novo. Usar o harness atual de `scripts/ai-contract-tests.ts`. Criar `scripts/ai-suggestions-contract-tests.ts` somente se os testes especificos ficarem grandes o bastante para justificar separacao.

### Impactos Calculados

- Facilita corrigir pontos sem depender so de browser.
- Pequena reorganizacao de helpers fora do `App.tsx`.
- Pode reduzir tamanho/complexidade do `App.tsx`.
- Reaproveita convencao de teste ja presente no projeto.

### Riscos de Regressao

- Exportar helpers demais e aumentar superficie publica.
- Mover codigo funcional e introduzir erro de import.
- Misturar testes de sugestoes no arquivo atual pode deixar `ai-contract-tests.ts` grande demais.

### Plano de Validacao

- [x] Rodar script de contrato.
- [x] `npm run test:ai`.
- [x] `npm run typecheck`.
- [x] `npm run build`.
- [x] Fallback HTTP local com `id="root"` presente.
- [ ] Browser local real sem erros de console.
- [ ] Teste manual: pular modal import, abrir sugestoes, gerar/aplicar.
- [ ] Teste manual: etapa 7 sucesso, modal auto-open.
- [ ] Teste manual: falha de API permite retry.

### Criterio de Conclusao

- Comandos passam.
- Fluxos principais verificados.
- Documento atualizado com evidencias.

### Implementacao 2026-06-17

- Criado `services/aiSuggestionUtils.ts` para concentrar helpers puros de sugestoes.
- `App.tsx` passou a importar `applyAiSuggestionToResume`, `getAiSuggestionContextFingerprint`, `getExperienceIdFromSuggestionField`, `isAiSuggestionPending` e `mergeAiSuggestions`.
- Mantidos em `App.tsx` apenas helpers ligados a UI/importacao, como `createAiSuggestionId` e `formatExperienceLabel`.
- `scripts/ai-contract-tests.ts` ganhou fixtures de `ResumeData`/`AiSuggestion` e testes diretos para merge, aplicacao, parser de skills e fingerprint.
- Revisao posterior: `commitResumeData` passou a calcular o proximo curriculo a partir de `resumeDataRef.current`, atualizar o ref imediatamente e chamar `setResumeData(next)` sem side effect dentro do updater do React.
- Revisao posterior: `AiSuggestionsButton` agora prioriza o estado de erro somente quando nao ha sugestoes pendentes; com sugestoes pendentes, o botao continua mostrando o contador normal.
- Revisao posterior: `parseSuggestedSkills` aceita `{ "skills": "Excel; Atendimento" }`, rejeita objetos JSON desconhecidos e evita aplicar texto-lixo como skill.
- Revisao posterior: aplicacao de `personalInfo.age` sem digitos deixou de limpar o valor existente.
- Revisao posterior: `AiSuggestionsModal` agora so usa "Revisao indisponivel" como subtitulo principal quando nao ha sugestoes pendentes; com sugestoes, mantem a contagem como informacao principal e mostra o erro como alerta secundario.
- Revisao posterior: durante aplicacao/geracao de sugestao, o botao de ignorar fica desabilitado e o card evita atualizar estado local depois de desmontar.
- Revisao posterior: `parseSuggestedSkills` rejeita strings que parecem JSON (`{...` ou `[...]`) quando o parse falha, evitando aplicar JSON quebrado como habilidade textual.

### Evidencias 2026-06-17

- `npm run typecheck`: passou.
- `npm run test:ai`: passou com novos testes `ai suggestions merge prioriza sugestao acionavel e preserva inativas`, `ai suggestions aplica apenas campos permitidos e normaliza valores`, `ai suggestions fingerprint isola o contexto relevante do campo` e `parseSuggestedSkills aceita JSON e texto simples`.
- `npm run build`: passou com avisos conhecidos (`lottie-web` eval, chunks grandes, `vite:css`).
- Dev server em `http://127.0.0.1:5173/`: HTTP 200 e `id="root"` presente.
- Revisao posterior: `npm run typecheck` inicialmente apontou retorno implicito `any` em `parseSuggestedSkills` por recursao; corrigido com retorno explicito `string[]`.
- Revisao posterior: `npm run typecheck`, `npm run test:ai`, `npm run build` e fallback HTTP passaram novamente.
- Nova revisao posterior: `npm run typecheck`, `npm run test:ai`, `npm run build` e fallback HTTP passaram novamente apos os ajustes do modal e do parser de JSON quebrado.
- Pendente: validacao visual/manual de modal e flutuantes porque o navegador interno nao ficou disponivel nesta sessao.

---

## Checklist Geral

### Preparacao

- [x] Confirmar baseline atual.
- [x] Registrar `npm run test:ai`.
- [x] Definir primeiro ponto a implementar.
- [x] Revalidar linhas/arquivos antes da mudanca.

### Etapa 1 - Retry

- [x] Escolher abordagem final.
- [x] Implementar estado de sucesso/falha por snapshot.
- [x] Validar retry por estrutura de estado e snapshot.
- [x] Validar ausencia de chamadas repetidas durante edicao por dependencia intencional do efeito.
- [x] Registrar evidencias.

### Etapa 2 - Aplicacao Segura

- [x] Trocar aplicacao para usar curriculo mais recente via ref.
- [x] Validar snapshot da geracao sob demanda antes de aplicar.
- [x] Garantir que sugestao so aplica se patch for valido.
- [x] Validar edicoes concorrentes por checagem de snapshot.
- [x] Registrar evidencias.

### Etapa 3 - Deduplicacao

- [x] Redefinir identidade de sugestao ativa.
- [x] Implementar prioridade entre import e step7.
- [x] Decidir se `applied` continua booleano ou vira `status`.
- [x] Validar contagem/badge por `status === 'pending'`.
- [x] Registrar evidencias.

### Etapa 4 - Field Allowlist

- [x] Implementar validacao de aplicabilidade.
- [x] Filtrar sugestoes invalidas antes do modal.
- [x] Limitar quantidade e tamanho das sugestoes.
- [x] Validar legacy index para ID.
- [x] Registrar evidencias.

### Etapa 5 - UX/A11y

- [x] Adicionar atributos de dialog.
- [x] Resolver classes inexistentes.
- [ ] Validar overlay e botao flutuante visualmente em mobile/Dev/Canva Lab.
- [x] Registrar evidencias.

### Etapa 6 - Contexto

- [x] Melhorar `hasUsefulReviewContext`.
- [x] Minimizar PII enviada para `full_review`.
- [x] Validar curriculos sem experiencia.
- [x] Evitar chamadas vazias.
- [x] Registrar evidencias.

### Etapa 7 - Testes

- [x] Extrair helpers se fizer sentido.
- [x] Estender `scripts/ai-contract-tests.ts` ou justificar script separado.
- [x] Rodar `npm run test:ai`.
- [x] Rodar typecheck/build/fallback HTTP.
- [ ] Rodar browser visual real quando o navegador interno estiver disponivel.
- [x] Registrar evidencias finais.

---

## Perguntas de Decisao Antes de Implementar

1. Em falha da etapa 7, queremos toast visivel ou somente estado no modal?
2. Quando step7 traz sugestao para campo ja sugerido pelo import, deve substituir automaticamente ou mostrar "Nova versao"?
3. Ao aplicar uma sugestao, ela deve sumir imediatamente ou mostrar confirmacao por alguns milissegundos?
4. Sugestoes para campos pessoais sensiveis como idade/estado civil/CNH devem ser permitidas ou apenas alertadas?
5. Devemos criar testes de contrato antes da primeira correcao ou depois das P1/P2?

## Registro de Pesquisa Local

- Documentos existentes usam formato de plano vivo com baseline, achados, checklist e evidencias.
- `StableModalOverlay` controla portal/viewport para modais sensiveis; mudancas no wrapper devem ser minimas.
- `PreviewConversionSheet` e modais do `ResumeForm` ja usam `role="dialog"` como referencia de acessibilidade.
- `tailwind.config.js` nao declara `duration-400`.
- `index.css` declara `.app-safe-floating-bottom` e `.app-safe-floating-suggestions`.
- `aiResumeService.withClientIds` garante IDs para experiencias importadas.
- `App.tsx` ainda concentra helpers de sugestao; extrair depois pode reduzir risco e facilitar teste.
- `api/enhance-text.ts` ja usa JSON mode, pula limpeza de texto e pula quality loop para `full_review`.
- `App.tsx` ja calcula `currentSnapshotKey` com `resumeSnapshotKey(resumeData)`.
- `scripts/ai-contract-tests.ts` existe e deve ser o primeiro alvo para testes de contrato de IA.
- `npm run test:ai` em 2026-06-17: passou apos ajuste do teste de contrato de prompt.
- Workspace atual nao expoe `.git`; historico de decisoes desta rodada deve ficar no documento.

## Evidencias a Registrar Durante Execucao

- Comando rodado.
- Resultado resumido.
- Arquivos alterados.
- Fluxo manual testado.
- Qualquer aviso conhecido que nao pertence a mudanca.
