# Canva Engine Finalization Plan

Plano novo para fechar o motor deterministico do Canva Lab antes de qualquer comparacao final com o legado ou promocao para producao.

## Resumo

O QR ja tem boa cobertura automatizada no modelo, contrato, diagnostico e export. A revisao final mostrou que ainda nao podemos dizer que o motor esta pronto, porque faltam validacoes visuais reais, ha uma falha de rota na fixture com query string, e a paridade com o legado ainda nao foi medida com evidencia objetiva.

Regra de decisao: nada sai como "pronto" sem evidencia registrada. HTTP 200 da SPA nao conta como validacao visual.

## Decisoes

| Decisao | Status | Motivo |
| --- | --- | --- |
| O preenchimento do usuario nao muda | mantido | Formulario atual continua gerando `ResumeData` |
| Producao continua no legado | mantido | Canva Engine ainda esta em validacao |
| O Lab segue em `teste.velcurriculo.com.br/#/canva-lab` | mantido | Ambiente isolado |
| Fixture quebrada deve ser acessivel por rota real | obrigatorio | Query string precisa chegar no componente |
| Evidencia visual precisa virar artefato | obrigatorio | Screenshot/export devem ficar em `artifacts/` |
| Comparacao com legado e gate de promocao | obrigatorio | Sem isso, nao ha criterio para substituir o motor |
| Modo teste no fluxo principal | concluido local | `teste.velcurriculo.com.br` pode usar Canva Engine no editor real sem alterar producao |

## Achados

| ID | Prioridade | Achado | Validacao atual | Acao |
| --- | --- | --- | --- | --- |
| F-01 | P0 | `#/canva-lab?qrFixture=missing-assets` nao batia na condicao exata de rota em `App.tsx` | Corrigido com `currentRoutePath`; coberto por `npm run test:canva` | Concluido |
| F-02 | P0 | Fixture quebrada nao tinha screenshot/export visual registrado | Concluido: screenshot, PNG e PDF registrados | Concluido |
| F-03 | P0 | Export mobile podia mudar quebras/paginacao quando o documento nascia antes das fontes | Corrigido: Lab espera `waitForResumeFonts()` antes de criar `CanvasDocument`; validado no build local com desktop/mobile/DPR/iOS | Concluido |
| F-04 | P0 | Comparacao manual com legado ainda nao aconteceu | Concluido local: baseline lado a lado gerado em `artifacts/canva-legacy-baseline-final/` | Concluido |
| F-05 | P1 | Paridade visual fina ainda nao tem metrica | Concluido inicial: diff por pagina e revisao visual de header, corpo, QR, cursos, idiomas e skills | Manter como metrica auxiliar nas proximas rodadas |
| F-06 | P1 | Export PDF Canva ainda nao tinha arquivo validado atual | Concluido para demo normal e fixture: PDFs validos com 2 paginas | Continuar validacao visual manual se necessario |
| F-07 | P1 | Testes de dados extremos ainda eram estreitos | Corrigido: smoke cobre experiencia longa, cursos longos, skills/idiomas, sem foto e sem QR | Concluido automatizado |
| F-08 | P1 | Paginacao v1 precisava de mais casos anti-orfaos | Corrigido: smoke cobre paginas de continuacao sem header, primeiro item alto e preservacao de texto | Concluido automatizado |
| F-09 | P1 | QR avoidance precisava ser validado por regiao visual | Corrigido: smoke cobre conteudo ao lado do QR, ausencia de colisao e separadores antes da safe zone | Concluido automatizado |
| F-10 | P2 | Documento QR antigo estava otimista em alguns status | Corrigido parcialmente | Rebaixar status quando faltar evidencia visual |
| F-11 | P2 | `skipQrHydration` existe no schema como flag tecnica | Funciona para fixture | Documentar como flag de teste, nao dado de usuario |
| F-12 | P2 | Deploys foram feitos, mas doc local muda apos deploy | Recorrente | Registrar quando doc nao estiver incluido no deploy ou redeployar |
| F-13 | P0 | Editor principal do host de teste ainda usava preview/download legado | Corrigido local: flag `isCanvaTestEngineEnabled`, preview read-only e export Canva no fluxo principal | Deployar e validar publico |
| F-14 | P0 | Conversor Canva tinha titulos duplicados com mojibake em secoes | Corrigido: secoes usam `SECTION_TITLES`; smoke cobre marcador de mojibake | Concluido automatizado |
| F-15 | P1 | Integrar Canva no `App.tsx` poderia aumentar o bundle de producao | Corrigido: preview e services do Canva sao carregados com `React.lazy`/`import()` | Concluido build |
| F-16 | P0 | Preview/export ainda podia colar titulo de secao no texto anterior quando a altura real do canvas divergisse da medicao | Corrigido: altura textual tem margem de seguranca e smoke cobre respiracao entre secoes | Concluido local |

## Plano De Execucao

| Etapa | Status | Entrega | Criterio de aceite |
| --- | --- | --- | --- |
| 1. Corrigir rota do Lab com query | concluido automatizado | `App.tsx` aceita `#/canva-lab?qrFixture=missing-assets` | Router usa `currentRoutePath`; `npm run test:canva` |
| 2. Validar fixture visual | concluido automatizado | Screenshot/export da fixture em `artifacts/` | Screenshot, PNG e PDF registrados |
| 3. Validar export normal atual | concluido automatizado | PNG/PDF normal em `artifacts/` | A4 `1588x2246`, PDFs validos, canto inferior direito branco |
| 4. Validar mobile | concluido automatizado | Evidencia mobile normal e fixture | PNG normal e fixture iguais ao desktop entre viewport desktop, mobile, DPR 1/3 e UA iOS |
| 5. Expandir fixtures automatizadas | concluido automatizado | `test:canva` cobre dados extremos | Nenhum overflow, texto preservado, QR sem colisao |
| 6. Validar paginacao e QR avoidance visual | concluido automatizado | Casos especificos de cursos/idiomas/skills perto do QR | Conteudo ocupa esquerda do QR sem invadir safe zone |
| 7. Comparar com legado | concluido local | Baseline legado vs Canva com demo | Artefatos `artifacts/canva-legacy-baseline-final/`; 2 paginas em ambos |
| 8. Corrigir paridade visual restante | em andamento | Ajustes em spec/layout | Corrigidos: cursos ao lado do QR, titulo de secao em continuacao, skills em pilulas, idiomas segmentados |
| 9. Rodada final | pendente | `test:canva`, `typecheck`, `build`, screenshots, exports | Sem regressao conhecida |
| 10. Decisao de promocao | pendente | Relatorio "candidato ou nao" | Producao so muda se aceite manual aprovar |
| 11. Modo teste no fluxo principal | concluido local | Editor principal em `teste.velcurriculo.com.br` usa Canva no preview/download | Hook `__velCanvaMainExportForTest`, PNG/PDF A4, sem assets faltantes |

## Matriz De Validacao

| Area | Desktop | Mobile | PNG | PDF | Automatizado | Manual |
| --- | --- | --- | --- | --- | --- | --- |
| Lab normal | concluido visual local | concluido local | concluido PNG | concluido PDF | parcial | pendente comparacao legado |
| Fixture QR quebrado | concluido desktop | concluido local | concluido PNG | concluido PDF | parcial | pendente comparacao legado |
| QR 0/1/2 itens | parcial | pendente | pendente | pendente | concluido modelo | pendente visual |
| Conteudo ao lado do QR | concluido local | concluido local | concluido PNG | pendente | concluido automatizado | pendente legado |
| Paginacao longa | concluido automatizado | pendente visual | pendente | pendente | concluido automatizado | pendente legado |
| Paridade legado | concluido local | pendente dispositivo real | concluido PNG local | pendente PDF comparativo | parcial | em andamento |
| Fluxo principal teste | concluido local | concluido local | concluido PNG | concluido PDF | parcial | pendente publico apos deploy |

## Checklist Detalhado

- [x] Corrigir rota hash/query do Canva Lab.
- [x] Confirmar visualmente que a fixture quebrada abre no Lab.
- [x] Exportar PNG da fixture e registrar diagnostico.
- [x] Exportar PDF da fixture e verificar fallback/diagnostico.
- [x] Exportar PNG normal e validar dimensoes.
- [x] Exportar PDF normal e validar pagina cheia.
- [x] Validar canto inferior direito branco no PNG normal.
- [x] Validar canto inferior direito branco no PDF rasterizado.
- [x] Validar que Transformer/selecao nao aparecem no export.
- [x] Validar desktop normal.
- [x] Validar desktop fixture.
- [x] Validar mobile normal.
- [x] Validar mobile fixture.
- [x] Adicionar fixture automatizada de experiencia longa.
- [x] Adicionar fixture automatizada de cursos longos perto do QR.
- [x] Adicionar fixture automatizada de skills/idiomas longos.
- [x] Adicionar fixture automatizada sem foto.
- [x] Adicionar fixture automatizada sem QR.
- [x] Validar pagina 2 sem header grande.
- [x] Validar titulo de secao com primeiro item alto.
- [x] Validar linhas/separadores cortados antes do QR.
- [x] Gerar baseline visual legado demo.
- [x] Gerar baseline visual Canva demo.
- [x] Comparar regioes: header, foto, contatos, secoes, datas, QR.
- [x] Documentar diferencas restantes e severidade.
- [x] Corrigir divergencias P0/P1 encontradas nesta rodada: pagina ao lado do QR, continuacao de secao, skills e idiomas.
- [x] Criar flag runtime do Canva Engine apenas para `teste.velcurriculo.com.br`.
- [x] Criar preview principal read-only separado do Canva Lab.
- [x] Substituir download do editor principal no host de teste pelo export Canva.
- [x] Manter hook legado `__velLegacyExportForTest`.
- [x] Adicionar hook `__velCanvaMainExportForTest`.
- [x] Validar que `127.0.0.1`/producao-like nao ativa Canva Engine principal.
- [x] Validar que `#/canva-lab` nao recebe hook do fluxo principal.
- [x] Corrigir mojibake de titulos no conversor Canva.
- [x] Validar PNG desktop/mobile do fluxo principal com dimensoes `1588x2246`.
- [x] Validar canto inferior direito branco e export identico entre desktop/mobile.
- [x] Corrigir colisao visual entre texto anterior e titulo de secao.
- [x] Adicionar teste de respiracao minima entre secoes.

Itens de fechamento final, para rodar novamente depois da comparacao com o legado:

- [x] Rodar `npm run test:canva`.
- [x] Rodar `npm run typecheck`.
- [x] Rodar `npm run build`.
- [ ] Deploy em `teste.velcurriculo.com.br`.
- [x] Registrar evidencias finais no documento.

## Criterios De Saida

O motor so vira candidato quando todos estes pontos forem verdadeiros:

- Lab normal e fixture abrem em rotas reais.
- PNG e PDF normais ocupam A4 inteiro, sem fundo preto e sem handles.
- Fixture quebrada mostra fallback e diagnostico claro sem quebrar export.
- Mobile nao altera layout interno nem export.
- Dados longos nao perdem texto e nao invadem QR.
- Comparacao com legado tem diferencas conhecidas e aceitas.
- Producao continua no legado ate aprovacao manual.

## Evidencias

| Data | Evidencia | Resultado |
| --- | --- | --- |
| 2026-05-23 | F-01 rota hash/query | `App.tsx` separa query do hash; `npm run test:canva` e `npm run typecheck` passaram |
| 2026-05-23 | F-01 build/deploy | `npm run build` passou; deploy Vercel `dpl_H3satHsB3KaCSXLsy2DGsdjKW5Ji` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | F-02 screenshot fixture | `artifacts/canva-final-fixture-desktop.png` mostra banner da fixture, `QR assets faltando: 2` e ids `.icon`/`.qr` |
| 2026-05-23 | F-02 PNG fixture | `artifacts/canva-final-fixture-export.png` gerado via export do app com `1588x2246` e canto inferior direito branco |
| 2026-05-23 | F-02 PDF fixture tentativa inicial | Chrome headless nao disparou download/dataURL do `pdf.save`; substituido pelo hook oculto de export para teste |
| 2026-05-23 | Redeploy com plano atualizado | Deploy Vercel `dpl_E3Buk8LSQvRcdkhBzAYnS9wFLLYH` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Hook oculto de export para teste | `window.__velCanvaLabExportForTest` reutiliza `exportCanvasDocument` e `jsPDF`; `npm run test:canva`, `npm run typecheck`, `npm run build` passaram |
| 2026-05-23 | Deploy Vercel `dpl_2scKTEKtiCvdswrbN4ywgdZbKUpU` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | F-02/F-06 exports finais | `artifacts/canva-final-exports/`: normal PNG/PDF e fixture PNG/PDF gerados; PNGs `1588x2246`, canto branco, PDFs validos com 2 paginas |
| 2026-05-23 | Redeploy com evidencias F-02/F-06 | Deploy Vercel `dpl_7eFKkjAkpj9mXvuhvkEzAtHVcAc4` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Revisao F-02/F-06 antes da proxima frente | PDFs normal/fixture tem MediaBox A4 `595.28x841.89pt` em 2 paginas; PNGs mantem canto inferior direito branco; `npm run test:canva` passou |
| 2026-05-23 | Redeploy apos revisao F-02/F-06 | Deploy Vercel `dpl_EnrrBds5m9qmewMRJnQsCvfJyuns` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Achado F-03 pre-correcao | `artifacts/canva-mobile-isolation/`: export mudava hash e paginacao quando o documento era criado antes das fontes estabilizarem |
| 2026-05-23 | Correcao F-03 | `components/CanvaLabPage.tsx` passou a aguardar `waitForResumeFonts()` antes de montar/hidratar o `CanvasDocument`; `vite.config.ts` permite preview local do host `teste.velcurriculo.com.br` |
| 2026-05-23 | Validacao F-03 local build | `artifacts/canva-mobile-fontwait-local/fontwait-results.json`: normal e fixture geraram PNGs identicos entre desktop 1365, desktop 900, mobile DPR 1, mobile DPR 3 e mobile UA iOS; todos `1588x2246`, canto inferior direito branco, sem overflow |
| 2026-05-23 | Validacao PDF F-03 | `artifacts/canva-mobile-fontwait-local/pdf-results.json`: PDFs normal/fixture em mobile iOS DPR 3 tem 2 paginas A4 `595.28x841.89pt`; diagnosticos preservados |
| 2026-05-23 | Testes apos F-03 | `npm run test:canva`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | F-07/F-08/F-09 fixtures extremas | `scripts/canva-engine-smoke.ts` cobre experiencia longa, cursos longos, skills/idiomas, sem foto, sem QR, primeiro item alto, pagina 2 sem header e separadores antes do QR |
| 2026-05-23 | Correcao de itens altos | `services/canvaDocument.ts` calcula `companyY`, `descY`, `schoolY` e altura do bloco com base na altura real de titulo/instituicao |
| 2026-05-23 | Validacao apos fixtures | `npm run test:canva`, `npm run typecheck` e `npm run build` passaram; `artifacts/canva-mobile-after-fixtures/after-fixtures-results.json` confirma PNG normal/fixture identico entre desktop e mobile iOS |
| 2026-05-23 | Deploy apos F-03/F-07/F-08/F-09 | Deploy Vercel `dpl_CUZYFVz7jyBfEEbbgsxmXaBVBrec` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Validacao publica apos deploy | `artifacts/canva-public-after-deploy/public-normal.png`: export publico em `teste.velcurriculo.com.br/#/canva-lab` gerou PNG `1588x2246`, canto branco, sem assets faltantes e sem overflow |
| 2026-05-23 | Revisao antes da frente F-04/F-05 | Busca por pendencias confirmou que as lacunas abertas sao baseline/comparacao com legado; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram novamente |
| 2026-05-23 | Segunda revisao antes da F-04/F-05 | `npm run test:canva`, `npm run typecheck` e `npm run build` passaram; nenhum processo preview extra ficou ativo, apenas o Vite dev local existente na porta 3000 |
| 2026-05-23 | Hook de baseline legado | `window.__velLegacyExportForTest` habilitado apenas em teste/local para comparar o legado com o Canva Engine sem alterar producao |
| 2026-05-23 | F-04/F-05 baseline inicial | `artifacts/canva-legacy-baseline/` mostrou lacunas: terceiro curso ficou na pagina 2, skills viraram texto corrido e continuacao de secao nao repetia titulo |
| 2026-05-23 | Correcao de paridade QR/corpo | `services/canvaDocument.ts` passou a usar limite inferior especifico da primeira pagina, gap compacto em cursos, titulo de secao em continuacao, skills em pilulas e idiomas segmentados |
| 2026-05-23 | F-04/F-05 baseline final local | `artifacts/canva-legacy-baseline-final/`: legado e Canva com 2 paginas; terceira linha de cursos fica ao lado do QR na pagina 1; pagina 2 repete Cursos Complementares; skills aparecem em pilulas; diff pagina 1 `0.1455`, pagina 2 `0.0505` |
| 2026-05-23 | Validacao apos F-04/F-05 | `npm run test:canva`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | Deploy apos F-04/F-05 | Deploy Vercel `dpl_FNHd7e7CXCLY47LicYyqMUAWjuq3` pronto e aliasado para `teste.velcurriculo.com.br`; HTTP publico retornou 200 |
| 2026-05-23 | Redeploy apos limpeza F-04/F-05 | Deploy Vercel `dpl_F8R2Kb4UEcwyVAFfviGnhQBZaYVo` pronto e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Modo teste no fluxo principal local | `App.tsx` ativa Canva Engine apenas em `teste.velcurriculo.com.br` fora do Lab; `components/CanvaDocumentPreview.tsx` renderiza preview read-only; `window.__velCanvaMainExportForTest` exporta PNG/PDF |
| 2026-05-23 | Validacao browser fluxo principal teste | `artifacts/canva-main-test-flow/validation.json`: desktop e mobile geram 2 paginas `1588x2246`, sem assets faltantes, sem overflow, diagnostico visivel; `127.0.0.1` nao ativa Canva; Lab nao recebe hook principal |
| 2026-05-23 | Validacao raster fluxo principal teste | `artifacts/canva-main-test-flow/main-export-page-1.png` e `mobile-main-export-page-1.png`: canto inferior direito branco e bytes identicos entre desktop/mobile |
| 2026-05-23 | Correcao de mojibake Canva | `services/canvaDocument.ts` usa `SECTION_TITLES` nas secoes; `npm run test:canva` cobre marcador de mojibake em texto renderizado |
| 2026-05-23 | Rodada local apos modo teste | `npm run test:canva`, `npm run test:pdf`, `npm run test:security`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | Correcao de textos colados no fluxo Canva | `services/canvaDocument.ts` adiciona margem de seguranca na altura de texto; `scripts/canva-engine-smoke.ts` valida gap minimo entre titulo de secao e texto anterior |
| 2026-05-23 | Validacao visual apos colisao | `artifacts/canva-main-test-flow/main-export-page-1-after-collision-fix.png`: sem mojibake, sem sobreposicao nas secoes destacadas, A4 `1588x2246`, canto inferior direito branco |
| 2026-05-23 | Deploy apos correcao de colisao | Deploy Vercel `dpl_CisbFZYp7erVECPTn2ZvBs3gAbxd` pronto e aliasado para `teste.velcurriculo.com.br`; HTTP publico retornou 200 |
| 2026-10-07 | Vel: tocar no curriculo abre o card da parte | A previa Canva continua **somente leitura** (`listening={false}`, componentes compartilhados com o editor classico intactos). A interacao fica na camada da Vel: `features/vel/VelPreviewTargets.tsx` converte o ponteiro para px do A4, `services/canvaHitTest.ts` acha o campo pelo `binding` do no e `features/vel/velEditTarget.ts` mapeia `binding` -> card. `CanvasBinding.sourceId` (id do item) evita o indice da lista filtrada. `npm run test:vel:target` cobre os 3 templates, itens em branco, divisao de pagina e mutacoes |

## Proxima Frente Recomendada

Proxima frente: deployar o modo teste e validar publicamente o editor principal em `teste.velcurriculo.com.br`. Ainda nao promover para producao real; comparar export PDF do Canva e legado em dispositivo real antes de qualquer decisao.
