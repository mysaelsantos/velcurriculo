# Canva Engine QR Action Plan

Documento vivo para guiar a estabilizacao do QR Code no motor deterministico do Canva Lab. Cada item so deve sair de pendente quando houver evidencia tecnica registrada.

## Decisoes

| Decisao | Status | Evidencia |
| --- | --- | --- |
| O modo de preenchimento do usuario nao muda | decidido | Fluxo continua `ResumeData -> CanvasDocument -> preview/export` |
| QR Code e contrato de motor, nao detalhe visual | decidido | `services/canvaQrContract.ts` centraliza itens, links, metricas e safe zone |
| Produção continua no legado | decidido | Canva Engine segue isolado no Lab |
| Template alvo atual cobre Modern, Classic e Minimalist no host de teste | decidido | `buildCanvasDocument` usa registry/specs para os tres templates |
| Safe zone do QR usa padding de 14px | decidido | Alinhado ao legado em `config/qrConfig.ts` |
| Preview e export devem renderizar pelas metricas do node | decidido | `CanvasQrGroupNode.metrics` e usado por Konva/export |

## Contrato QR

| Item | Valor |
| --- | --- |
| QR visual | `65x65px` |
| Icone PNG | `20x20px` |
| Padding interno | `10px` |
| Gap entre itens | `15px` |
| Gap icone/QR | `4px` |
| Card com 1 QR | `85x109px` |
| Card com 2 QRs | `165x109px` |
| Posicao modern | bottom `40px`, right `40px` |
| Safe padding | `14px` horizontal e vertical |
| Assets obrigatorios | `/linkedin.png`, `/whatsapp.png` |
| WhatsApp | `https://wa.me/55{telefone}?text={mensagem padrao}` |
| LinkedIn | preserva `http`; adiciona `https://` quando ausente |

## Achados E Plano De Acao

| Item | Status | Criterio de aceite | Evidencia |
| --- | --- | --- | --- |
| Documento vivo e checklist | concluido | Documento criado antes da validacao final | Este arquivo |
| Contrato unico do QR | concluido | Itens, links, card, posicao e safe zone em um contrato central | `services/canvaQrContract.ts`; `npm run test:canva` |
| Validacao de cenarios QR | concluido | 0, 1 e 2 QRs; links normalizados; telefone invalido; whatsappPhone | `scripts/canva-engine-smoke.ts`; `npm run test:canva` |
| Titulos orfaos | concluido automatizado | Secao nao fica sem conteudo na mesma pagina | `keepWithNext`; `npm run test:canva` |
| Blocos grandes nao divisiveis | concluido automatizado | Texto grande cria continuacao e nao estoura A4 | split textual inicial; `npm run test:canva` |
| QR avoidance por regiao real | concluido automatizado | Apenas nodes que cruzam a safe zone sao estreitados | `placeBlockAt`; `npm run test:canva` |
| Renderer usa metricas do node | concluido automatizado | Preview/export usam `CanvasQrGroupNode.metrics` | `components/CanvaLabPage.tsx`, `services/canvaExport.ts`; `npm run typecheck` |
| Diagnostico QR pronto para export | concluido automatizado | Motor detecta PNG e QR dataURL ausentes antes do export | `getCanvasLayoutDiagnostics`; `npm run test:canva` |
| Diagnostico visivel de assets faltantes | concluido automatizado | Painel/export mostram quais ids de QR/PNG faltaram | `components/CanvaLabPage.tsx`; `npm run typecheck` |
| Fallback de export para QR quebrado | concluido automatizado | Export usa ids `.icon`/`.qr` consistentes e placeholder visual para PNG ausente | `services/canvaExport.ts`, `services/canvaExportAssetIds.ts`; `npm run test:canva` |
| Fixture visual de QR quebrado | concluido automatizado | Lab possui rota oculta e preserva PNG/QR ausentes mesmo apos hidratacao/export | `#/canva-lab?qrFixture=missing-assets`; `npm run test:canva` |
| Reset do Lab com QR hidratado | concluido automatizado | Reset volta ao baseline hidratado e nao ao documento inicial sem QR dataURL | `components/CanvaLabPage.tsx`; `npm run typecheck` |
| Limpeza de normalizacao QR duplicada | concluido | Funcoes mortas antigas removidas do documento | `services/canvaDocument.ts`; `npm run typecheck` |
| Validacao visual Lab desktop | concluido local | Preview mostra conteudo ao lado do QR; export PNG sem assets faltando | Screenshot `artifacts/canva-engine-qr-validation.png`; export `1588x2246px` |
| Validacao visual Lab mobile | concluido local | Export normal e fixture batem entre desktop/mobile/DPR/iOS | `artifacts/canva-mobile-fontwait-local/fontwait-results.json` |
| Comparacao manual com legado | concluido local | QR, espacamentos e lado esquerdo do QR proximos ao legado | `artifacts/canva-legacy-baseline-final/`; cursos usam coluna livre ao lado do QR |
| QR no fluxo principal de teste | concluido local | Editor principal em teste usa mesmo `CanvasDocument`/export e diagnostico QR | `artifacts/canva-main-test-flow/validation.json`; assets faltando `0`, overflow `0` |
| Respiracao de layout perto do QR | concluido local | Correcoes de altura nao podem gerar colisao entre secoes nem invadir QR | `npm run test:canva`; export visual apos collision fix |
| Gate de template no preview principal | substituido | Gate temporario do Modern foi removido apos criacao do registry; os tres templates agora entram no Canva Engine no host teste | `scripts/canva-engine-smoke.ts`; `npm run test:canva` |
| Densidade do demo real na pagina 1 | concluido automatizado | Demo real do app mantem pelo menos 2 cursos na primeira pagina, sem overflow e sem colisao com QR | `scripts/canva-engine-smoke.ts`; `npm run test:canva` |
| Registry multi-template do Canva Engine | concluido automatizado | `buildCanvasDocument` escolhe Modern, Classic e Minimalist e preserva `theme.template` | `services/canvaTemplateSpecs.ts`; `scripts/canva-engine-smoke.ts`; `npm run test:canva` |
| Preview principal multi-template | concluido automatizado | Host de teste usa Canva Engine para os tres templates e nao troca template temporariamente no refresh | `App.tsx`; `components/CanvaEnginePreview.tsx`; `npm run typecheck` |
| Renderer generico por node | concluido automatizado | Preview/export usam borda/sombra/fonte do node, sem depender da spec modern para foto/texto | `components/CanvaDocumentPreview.tsx`; `services/canvaExport.ts`; `npm run build` |
| Stress test deterministico com 5.000 curriculos | concluido automatizado | Nenhuma colisao com QR, overflow A4, texto fora da caixa, titulo orfao ou asset QR faltante nos tres templates | `scripts/canva-engine-5000-audit.ts`; `npm run test:canva:5000` |

## Matriz De Cenarios QR

| Cenario | Status | Resultado esperado | Evidencia |
| --- | --- | --- | --- |
| LinkedIn + WhatsApp | concluido | 2 itens, card `165x109`, safe zone sem colisao | `npm run test:canva` |
| Apenas LinkedIn | concluido | 1 item, card `85x109` | `npm run test:canva` |
| Apenas WhatsApp | concluido | 1 item, card `85x109` | `npm run test:canva` |
| Nenhum QR | concluido | Node `qrGroup` ausente | `npm run test:canva` |
| Telefone invalido | concluido | WhatsApp nao gera item | `npm run test:canva` |
| `whatsappPhone` presente | concluido | WhatsApp usa numero dedicado | `npm run test:canva` |
| LinkedIn sem protocolo | concluido | URL recebe `https://` | `npm run test:canva` |
| LinkedIn com protocolo | concluido | URL e preservada | `npm run test:canva` |
| PNG ausente | concluido automatizado | Diagnostico nomeia asset `.icon` ausente | `npm run test:canva` |
| QR dataURL ausente | concluido automatizado | Diagnostico nomeia asset `.qr` ausente | `npm run test:canva` |

## Checklist Por Etapa

| Etapa | Status | Checklist |
| --- | --- | --- |
| 1. Documento vivo | concluido | Decisoes, achados, matriz QR e evidencias registradas |
| 2. Contrato QR | concluido | Normalizacao, itens ativos, metricas e safe zone centralizados |
| 3. Testes QR | concluido | `test:canva` cobre 0/1/2 QRs, links e safe zone |
| 4. Titulos orfaos | concluido automatizado | `keepWithNext` aplicado e coberto por smoke |
| 5. Split textual | concluido automatizado | Resumo longo gera continuacao sem overflow |
| 6. QR por regiao | concluido automatizado | Conteudo ao lado do QR e sem colisao |
| 7. Render por node | concluido automatizado | Preview/export leem `node.metrics` |
| 8. Diagnostico QR exportavel | concluido automatizado | Painel, export e smoke test acusam assets/dataURL faltantes com ids e fallback |
| 9. Validacao visual | concluido local | Desktop/mobile local, PNG/PDF, fixture quebrada e dados extremos cobertos; falta comparacao visual final com legado |
| 10. Comparacao legado | concluido local | Demo lado a lado antes de qualquer promocao; falta dispositivo real/PDF final |
| 11. Fluxo principal teste | concluido local | Preview/download do editor principal de teste usam o mesmo contrato QR e export deterministico |
| 12. Stress 5.000 curriculos | concluido automatizado | 12 arquetipos, 3 templates e 5 modos de QR passaram sem falhas |

## Evidencias

| Data | Evidencia | Resultado |
| --- | --- | --- |
| 2026-05-23 | `npm run test:canva` | Passou; 2 paginas, 2 QRs |
| 2026-05-23 | `npm run typecheck` | Passou |
| 2026-05-23 | `npm run build` | Passou |
| 2026-05-23 | `npm run test:security` | Passou |
| 2026-05-23 | Browser local `/#/canva-lab` | PNG export `1588x2246px`, assets faltando `0`, conteudo ao lado do QR |
| 2026-05-23 | Deploy Vercel `dpl_FdFDMAT4XqMvuqYfRG6TfRiK72vM` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | `npm run test:canva` apos diagnostico QR | Passou; cobre PNG `.icon` e QR `.qr` ausentes |
| 2026-05-23 | Browser local `/#/canva-lab` apos diagnostico QR | Painel mostrou `QR assets faltando: 0`, `Overflow: 0` |
| 2026-05-23 | Deploy Vercel `dpl_4tucTbtRH9t4V2pCTdLDrDjVrFpJ` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Diagnostico visivel de assets faltantes | Lab agora lista os ids faltantes no painel e no resultado de export |
| 2026-05-23 | `npm run test:canva`, `npm run typecheck`, `npm run build` apos diagnostico visivel | Passou |
| 2026-05-23 | Deploy Vercel `dpl_D3iijPZWZFUfC9Tkv32M5gZ7tfDk` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Fallback de export para QR quebrado | Export padroniza ids `.icon`/`.qr`; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | Deploy Vercel `dpl_BgfSdKcTYCGCuxJcPa8KSsg2r89r` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Fixture visual `#/canva-lab?qrFixture=missing-assets` | Smoke cobre fixture com 1 PNG e 1 QR dataURL ausentes; codigo morto de QR removido; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | Deploy Vercel `dpl_AzvesoYnWNtahvAnGPas17z5pdCG` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | HTTP publico do Lab normal e fixture QR quebrada | `/#/canva-lab` e `/#/canva-lab?qrFixture=missing-assets` retornaram 200 |
| 2026-05-23 | Revisao de lacunas da fixture/reset | Reset usa baseline hidratado; fixture preserva QR ausente apos hidratacao/export; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-23 | Deploy Vercel `dpl_4A5Ms3KoJ2CSfPFzx2BBxqCBFJGp` | Ready e aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | Correcao deterministica de fontes no Lab | `CanvasDocument` agora so e criado apos `waitForResumeFonts()`, removendo diferenca de paginacao entre viewports |
| 2026-05-23 | Validacao mobile QR/export | `artifacts/canva-mobile-fontwait-local/`: normal e fixture QR quebrada exportaram PNG identico entre desktop/mobile/DPR/iOS; PDFs mobile tem 2 paginas A4 |
| 2026-05-23 | Fixtures extremas QR/paginacao | `npm run test:canva` cobre cursos perto do QR, separadores antes da safe zone, primeiro item alto, sem foto e sem QR |
| 2026-05-23 | Validacao deterministica apos fixtures | `artifacts/canva-mobile-after-fixtures/`: PNG normal e fixture QR quebrada seguem identicos entre desktop e mobile iOS |
| 2026-05-23 | Deploy e validacao publica apos F-03/F-09 | Deploy `dpl_CUZYFVz7jyBfEEbbgsxmXaBVBrec` aliasado; `artifacts/canva-public-after-deploy/public-normal.png` confirmou PNG publico `1588x2246`, sem QR faltante e sem overflow |
| 2026-05-23 | Revisao antes da comparacao com legado | Sem nova lacuna P0/P1 no QR/export; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram novamente |
| 2026-05-23 | Segunda revisao antes da comparacao com legado | QR/export seguem sem nova lacuna P0/P1; `npm run test:canva`, `npm run typecheck` e `npm run build` passaram novamente |
| 2026-05-23 | Comparacao local com legado | `artifacts/canva-legacy-baseline-final/` confirma QR na mesma regiao, cursos preenchendo a esquerda do QR, sem colisao e com 2 paginas nos dois motores |
| 2026-05-23 | Deploy apos comparacao local | Deploy `dpl_FNHd7e7CXCLY47LicYyqMUAWjuq3` aliasado para `teste.velcurriculo.com.br`; HTTP publico retornou 200 |
| 2026-05-23 | Redeploy apos limpeza da frente | Deploy `dpl_F8R2Kb4UEcwyVAFfviGnhQBZaYVo` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-23 | QR no editor principal de teste local | `artifacts/canva-main-test-flow/validation.json`: PNG/PDF do fluxo principal com 2 QRs, assets faltantes `0`, overflow `0`, export desktop/mobile identico e canto branco |
| 2026-05-23 | Revisao de colisao textual no Canva | `main-export-page-1-after-collision-fix.png`: QR segue sem assets faltantes e sem overflow; texto nao cola nos titulos de secao |
| 2026-05-23 | Deploy apos revisao de colisao | Deploy `dpl_CisbFZYp7erVECPTn2ZvBs3gAbxd` aliasado para `teste.velcurriculo.com.br` |
| 2026-05-24 | Revisao de preview/template e densidade | Preview principal Canva limitado ao `template-modern`; demo real do App validado com 2 cursos na pagina 1, QR sem colisao e overflow `0`; `npm run test:canva` passou |
| 2026-05-24 | Deploy e validacao publica do gate por template | Deploy `dpl_26Rz8eSAJbPAx8iveWpFHffDoQQi` aliasado; em `teste.velcurriculo.com.br`, modern mostra engine Canva/canvas, classic volta ao preview legado sem diagnostico Canva |
| 2026-05-24 | Evidencia visual publica apos ajuste | Screenshot `artifacts/canva-main-template-density-fix/public-modern-after-fix.png`; modern no host teste com Canva ativo e cursos 1/2 na pagina 1 |
| 2026-05-24 | Estrutura multi-template local | `npm run test:canva`, `npm run test:pdf`, `npm run test:security`, `npm run typecheck` e `npm run build` passaram; Canva Engine agora gera Modern, Classic e Minimalist no fluxo principal de teste |
| 2026-05-24 | Deploy multi-template no host teste | Deploy `dpl_8PY54darqc4FnbqGMQXi1qL9xubX` aliasado; validação pública em `artifacts/canva-main-multitemplate/validation.json` confirmou `engine: canva` e 1 canvas para Modern, Classic e Minimalist |

| 2026-05-24 | Correcao de proporcao/determinismo do Canva Engine | Removida margem artificial de `4px` nos textos, reduzido espacamento duplicado de secoes, layout deixou de usar `canvas.measureText()` e preview/export usam `wrap: none`; `npm run test:canva`, `npm run typecheck`, `npm run test:pdf`, `npm run test:security` e `npm run build` passaram |
| 2026-05-24 | Deploy apos correcao de proporcao/determinismo | Deploy `dpl_9j5SU2jSB8WxkWCE5RieGjUHw7PJ` aliasado para `teste.velcurriculo.com.br`; HTTP publico retornou `200` |
| 2026-05-24 | Stress test com 5.000 curriculos gerados | `docsTestados: 5000`, `paginasGeradas: 20368`, `maxPaginasEmUmCurriculo: 16`, `qrItemsRenderizados: 3310`, `paginasComQr: 2672`, `paginasComConteudoAoLadoEsquerdoDoQr: 2060`, `falhas: 0` |
| 2026-05-24 | Suite apos stress 5.000 | `npm run test:canva`, `npm run test:canva:extreme`, `npm run test:pdf`, `npm run test:security`, `npm run typecheck` e `npm run build` passaram |
| 2026-05-24 | Revisao e deploy apos stress 5.000 | `npm run test:canva:5000`, `npm run test:canva`, `npm run test:canva:extreme`, `npm run test:pdf`, `npm run test:security`, `npm run typecheck` e `npm run build` passaram; deploy final `dpl_g8fiFsaMjQ37XXq6SzEYMVAS7cTT` pronto e aliasado para `teste.velcurriculo.com.br`; HTTP publico retornou `200` |

## Pendencias

- Validar PDF comparativo Canva vs legado.
- Validar em dispositivo real antes de qualquer promocao.
- Manter Canva Engine fora da producao ate aprovacao manual.
