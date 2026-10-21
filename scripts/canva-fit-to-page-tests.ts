import { withResumeScales, isLegacyResumeFitEnabled } from '../shared/resumeLayoutSettings.js';
import { applyVelEdits } from '../shared/velChatEdits.js';
import { undoExecutionResume } from '../features/vel/velEditExecution.js';
import { stepsCoveredBy } from '../features/vel/velModel.js';
import assert from 'node:assert/strict';
import { analyzeCanvasPageAdjustment, buildCanvasDocument, getCanvasLayoutDiagnostics, hydrateCanvasDocumentAssets, type CanvasDocument, type CanvasNode } from '../services/canvaDocument.js';
import { CANVAS_TEMPLATE_SPECS } from '../services/canvaTemplateSpecs.js';
import { MIN_RESUME_FONT_SCALE, isSafeSinglePageCanvas } from '../services/canvaFitToPage.js';
import { PERFIS } from './resume-showcase-profiles.js';
import { resumeSnapshotKey } from '../services/resumeSnapshot.js';
import { hashResumeSnapshot } from '../server/security/resumeAuthorization.js';
import { isValidResumePayload } from '../server/http/guards.js';
import { buildCanvaModel } from '../server/canva/canvaFiles.js';
import type { ResumeData, Style } from '../types.js';

const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const flat = (nodes: CanvasNode[], x = 0, y = 0): CanvasNode[] => nodes.flatMap(node => node.type === 'group'
  ? flat(node.children, x + node.x, y + node.y)
  : [{ ...node, x: x + node.x, y: y + node.y }]);
const stableGeometry = (doc: CanvasDocument) => ({ pages: doc.pages, theme: doc.theme, title: doc.title });
const textByField = (doc: CanvasDocument) => {
  const values: Record<string, string> = {};
  for (const node of doc.pages.flatMap(page => flat(page.nodes))) {
    if (node.type === 'text' && node.binding?.source === 'resume') {
      const key = node.binding.path + ':' + (node.binding.sourceId || '');
      values[key] = (values[key] || '') + node.rawText.replace(/\s/g, '');
    }
  }
  return values;
};
function freezeDeep(value: object) {
  Object.values(value).forEach(child => { if (child && typeof child === 'object') freezeDeep(child); });
  Object.freeze(value);
}
freezeDeep(CANVAS_TEMPLATE_SPECS);
const specsBefore = JSON.stringify(CANVAS_TEMPLATE_SPECS);
let cases = 0, adjusted = 0, fallback = 0, spacesOnly = 0, fontsChanged = 0;
const started = performance.now();

function check(resume: ResumeData) {
  const inputBefore = JSON.stringify(resume);
  const original = buildCanvasDocument(resume);
  const enabled = { ...resume, style: { ...resume.style, fitToOnePage: true } };
  const fitted = buildCanvasDocument(enabled);
  const result = fitted.metadata.fitToOnePage!;
  assert(result);
  assert(result.attempts <= 20, 'Tentativas precisam ser limitadas');
  assert(result.fontScale >= MIN_RESUME_FONT_SCALE && result.fontScale <= 1);
  assert.deepEqual(textByField(fitted), textByField(original), 'Texto, bindings e IDs de origem preservados');
  const originalAssets = original.pages.flatMap(page => flat(page.nodes)).filter(node => node.type === 'image' || node.type === 'qrGroup');
  const fittedAssets = fitted.pages.flatMap(page => flat(page.nodes)).filter(node => node.type === 'image' || node.type === 'qrGroup');
  assert.deepEqual(fittedAssets, originalAssets, 'Foto e cartão QR, inclusive reserva, não mudam');
  assert.equal(JSON.stringify(resume), inputBefore, 'Builder não pode editar o currículo');
  const disabled: ResumeData = { ...enabled, style: { ...enabled.style } };
  delete disabled.style.fitToOnePage;
  assert.equal(resumeSnapshotKey(disabled), resumeSnapshotKey(resume), 'Desligar restaura snapshot antigo');
  assert.equal(hashResumeSnapshot(disabled), hashResumeSnapshot(resume), 'Desligar restaura hash pago antigo');
  assert.deepEqual(stableGeometry(buildCanvasDocument(disabled)), stableGeometry(original));
  assert.equal(getCanvasLayoutDiagnostics(fitted).fitToOnePage?.status, result.status);
  if (result.status === 'cannot-fit') {
    fallback++;
    assert.deepEqual(stableGeometry(fitted), stableGeometry(original), 'Falha devolve layout original');
    assert.equal(result.fontScale, 1);
  } else {
    assert.equal(fitted.pages.length, 1);
    assert.equal(fitted.pages[0].diagnostics.overflow, false);
    assert(isSafeSinglePageCanvas(fitted));
    if (result.status === 'adjusted') {
      adjusted++;
      if (result.fontScale === 1) spacesOnly++; else fontsChanged++;
    } else {
      assert.equal(result.attempts, 1);
      assert.deepEqual(stableGeometry(fitted), stableGeometry(original));
    }
  }
  cases++;
  return fitted;
}

for (const perfil of PERFIS) for (const template of templates) {
  const resume = structuredClone(perfil.resume);
  resume.style.template = template;
  check(resume);
}

for (const template of templates) for (const count of [1, 3, 4, 5, 10]) for (const hasPhoto of [false, true]) for (const qrCount of [0, 1, 2, 4]) {
  const resume = structuredClone(PERFIS[0].resume);
  resume.style.template = template;
  resume.personalInfo.profilePicture = hasPhoto ? photo : '';
  resume.style.showQRCode = qrCount > 0;
  resume.style.showLinkedinQr = qrCount > 1;
  if (qrCount === 4) resume.qrLinks = [
    { id: 'github-fit', platform: 'github', url: 'https://github.com/fit' },
    { id: 'instagram-fit', platform: 'instagram', url: 'https://instagram.com/fit' },
  ];
  resume.experiences = Array.from({ length: count }, (_, i) => ({ ...resume.experiences[0], id: `fit-exp-${i}` }));
  check(resume);
}

// Campos sem espaços, bullets, idiomas compridos, datas multilinha e cursos indivisíveis.
for (const template of templates) {
  const resume = structuredClone(PERFIS[0].resume);
  resume.style.template = template;
  resume.personalInfo.name = 'Nome extenso de pessoa para testar múltiplas linhas no cabeçalho';
  resume.personalInfo.jobTitle = 'Analista e coordenadora de operações administrativas e atendimento';
  resume.personalInfo.profilePicture = photo;
  resume.experiences[0].endDate = 'Atualmente em exercício desde janeiro';
  resume.experiences[0].description = '• Primeira atividade\n• Segunda atividade\n• Última atividade';
  resume.languages = [{ id: 'long-language', language: 'Português brasileiro e comunicação profissional', proficiency: 'Avançado' }];
  resume.skills = ['Competência longa '.repeat(20), 'A'.repeat(150), 'Excel'];
  check(resume);
}

const base = structuredClone(PERFIS[0].resume);
assert(isValidResumePayload(base));
assert(isValidResumePayload({ ...base, style: { ...base.style, fitToOnePage: true } }));
assert(isValidResumePayload({ ...base, style: { ...base.style, fitToOnePage: false } }));
assert(!isValidResumePayload({ ...base, style: { ...base.style, fitToOnePage: 'true' } }));
assert.equal(buildCanvasDocument({ ...base, style: { ...base.style, fitToOnePage: false } }).metadata.fitToOnePage, undefined);

// O detector precisa reprovar colisões que cabem nos limites da folha.
const specimen = buildCanvasDocument(base);
const collision = structuredClone(specimen);
const name = collision.pages[0].nodes.find(node => node.id === 'name')!;
const title = collision.pages[0].nodes.find(node => node.id === 'job-title')!;
title.x = name.x; title.y = name.y;
assert(!isSafeSinglePageCanvas(collision), 'Sobreposição dentro da página deve ser recusada');
const qrCollision = structuredClone(specimen);
const qr = qrCollision.pages[0].nodes.find(node => node.type === 'qrGroup')!;
const summary = qrCollision.pages[0].nodes.find(node => node.id === 'summary-text')!;
assert(qr.type === 'qrGroup' && summary);
summary.x = qr.metrics.safeZone.x; summary.y = qr.metrics.safeZone.y;
assert(!isSafeSinglePageCanvas(qrCollision), 'Reserva do QR não pode ser invadida');
const outsidePage = structuredClone(specimen);
outsidePage.pages[0].nodes.find(node => node.id === 'name')!.x = -10;
assert(!isSafeSinglePageCanvas(outsidePage), 'Limites físicos valem mesmo com diagnóstico antigo');

base.style.fitToOnePage = true;
base.experiences = Array.from({ length: 4 }, (_, i) => ({ ...base.experiences[0], id: `server-fit-${i}` }));
const sync = buildCanvasDocument(base);
const hydrated = await hydrateCanvasDocumentAssets(sync);
const server = await buildCanvaModel(base);
assert.deepEqual(stableGeometry(server), stableGeometry(hydrated), 'Servidor e navegador recebem a mesma composição');
assert.deepEqual(server.metadata.fitToOnePage, hydrated.metadata.fitToOnePage);
assert.equal(JSON.stringify(CANVAS_TEMPLATE_SPECS), specsBefore, 'Especificações globais intactas');
assert(adjusted > 0 && fallback > 0 && spacesOnly > 0 && fontsChanged > 0, 'Matriz precisa exercitar os quatro caminhos');
console.log(JSON.stringify({ cases, adjusted, fallback, spacesOnly, fontsChanged, elapsedMs: Math.round(performance.now() - started) }));

let manualCases = 0, suggestions = 0, limited = 0;
for (const template of templates) for (const count of [1, 4, 5, 6, 10]) {
  const resume = structuredClone(PERFIS[0].resume);
  resume.style.template = template;
  resume.personalInfo.profilePicture = photo;
  resume.experiences = Array.from({ length: count }, (_, i) => ({ ...resume.experiences[0], id: 'manual-' + i }));
  const original = buildCanvasDocument(resume);
  for (const scales of [{fontScale:1,spacingScale:.8},{fontScale:.95,spacingScale:1},{fontScale:.85,spacingScale:.8}]) {
    const changed = {...resume,style:withResumeScales(resume.style,scales)};
    assert(isValidResumePayload(changed));
    const doc = buildCanvasDocument(changed);
    assert.deepEqual(textByField(doc),textByField(original));
    const assets = (d:CanvasDocument) => d.pages.flatMap(p=>flat(p.nodes)).filter(n=>n.type==='image'||n.type==='qrGroup');
    assert.deepEqual(assets(doc),assets(original));
    assert.deepEqual(withResumeScales(changed.style,{fontScale:1,spacingScale:1}),resume.style);
    const serverManual = await buildCanvaModel(changed);
    assert.deepEqual(stableGeometry(serverManual),stableGeometry(await hydrateCanvasDocumentAssets(doc)));
    manualCases++;
  }
  const analysis = analyzeCanvasPageAdjustment(resume);
  if(original.pages.length===1) assert.equal(analysis.suggestion,undefined);
  if(analysis.suggestion){
    suggestions++;
    assert(analysis.suggestion.fontScale>=.9 && analysis.suggestion.spacingScale>=.8);
    const doc=buildCanvasDocument({...resume,style:withResumeScales(resume.style,analysis.suggestion)});
    assert(isSafeSinglePageCanvas(doc));
    assert.deepEqual(textByField(doc),textByField(original));
  }
  const legacy=buildCanvasDocument({...resume,style:{...resume.style,fitToOnePage:true}}).metadata.fitToOnePage!;
  if(legacy.status==='adjusted' && legacy.fontScale<.9){limited++;assert.equal(analysis.suggestion,undefined);}
}
for(const [field,min] of [['fontScale',.85],['spacingScale',.8]] as const){
  for(const invalid of [min-.01,1.01,NaN,Infinity,'0.9',null]) assert(!isValidResumePayload({...base,style:{...base.style,[field]:invalid}}));
}
const tooSmall = structuredClone(PERFIS[0].resume);
tooSmall.personalInfo.profilePicture=photo;
tooSmall.experiences=Array.from({length:4},(_,i)=>({...tooSmall.experiences[0],id:'limit-'+i}));
tooSmall.summary+=' Planejamento e atendimento.';
const oldFit=buildCanvasDocument({...tooSmall,style:{...tooSmall.style,fitToOnePage:true}}).metadata.fitToOnePage!;
assert.equal(oldFit.status,'adjusted');assert(oldFit.fontScale<.9);
assert.equal(analyzeCanvasPageAdjustment(tooSmall).suggestion,undefined);limited++;
assert(suggestions>0 && limited>0);
assert.equal(JSON.stringify(CANVAS_TEMPLATE_SPECS),specsBefore);
console.log({manualCases,suggestions,limited});

// A chave antiga nunca deve recuperar uma escala automática após um controle explícito.
const mixed = structuredClone(base);
mixed.style.fontScale = 1;
mixed.style.spacingScale = 1;
assert(!isLegacyResumeFitEnabled(mixed.style));
const mixedDoc = buildCanvasDocument(mixed);
const originalMixed = structuredClone(mixed);
delete originalMixed.style.fitToOnePage;
delete originalMixed.style.fontScale;
delete originalMixed.style.spacingScale;
assert.deepEqual(stableGeometry(mixedDoc), stableGeometry(buildCanvasDocument(originalMixed)));
assert.equal(mixedDoc.metadata.fitToOnePage, undefined);

const rejectedResume = structuredClone(PERFIS[0].resume);
rejectedResume.personalInfo.name = 'Texto longo '.repeat(120);
rejectedResume.style.fontScale = .85;
rejectedResume.style.spacingScale = .8;
const rejectedDoc = buildCanvasDocument(rejectedResume);
assert.equal(rejectedDoc.metadata.adjustment?.status, 'rejected');
assert.deepEqual(getCanvasLayoutDiagnostics(rejectedDoc).adjustment, rejectedDoc.metadata.adjustment);
assert(analyzeCanvasPageAdjustment(rejectedResume).rejected);
const restoredRejected = { ...rejectedResume, style: withResumeScales(rejectedResume.style, { fontScale: 1, spacingScale: 1 }) };
assert.deepEqual(stableGeometry(rejectedDoc), stableGeometry(buildCanvasDocument(restoredRejected)));

const changedStyle = { ...base.style, color: '#123456', template: 'template-classic' as const };
const update = withResumeScales(changedStyle, { fontScale: .95, spacingScale: .9 });
assert.equal(update.color, changedStyle.color);
assert.equal(update.template, changedStyle.template);
assert.equal(update.fitToOnePage, undefined);

// Cor/modelo editados pela assistente e desfazer não removem controles manuais.
const existing = structuredClone(PERFIS[0].resume);
const adjustedResume = { ...existing, style: withResumeScales(existing.style, { fontScale: .95, spacingScale: .8 }) };
assert.deepEqual(stepsCoveredBy(adjustedResume), stepsCoveredBy(existing), 'Ajuste não completa nem remove etapas');
const edited = applyVelEdits(adjustedResume, [{ op: 'style', color: '#123456', template: 'classic' }]).resume;
assert.equal(edited.style.fontScale, .95);
assert.equal(edited.style.spacingScale, .8);
assert.deepEqual(undoExecutionResume(edited, adjustedResume, edited).resume, adjustedResume);
const assistantBefore = applyVelEdits(existing, [{ op: 'style', color: '#123456' }]).resume;
const manualAfter = { ...assistantBefore, style: withResumeScales(assistantBefore.style, { fontScale: .9, spacingScale: .85 }) };
const undoAfterManual = undoExecutionResume(manualAfter, existing, assistantBefore).resume;
assert.equal(undoAfterManual.style.color, existing.style.color);
assert.equal(undoAfterManual.style.fontScale, .9);
assert.equal(undoAfterManual.style.spacingScale, .85);
assert.notEqual(hashResumeSnapshot(adjustedResume), hashResumeSnapshot(existing), 'Ajuste segue autorização por versão');
const restored = { ...adjustedResume, style: withResumeScales(adjustedResume.style, { fontScale: 1, spacingScale: 1 }) };
assert.equal(hashResumeSnapshot(restored), hashResumeSnapshot(existing), 'Restaurar recupera a versão anterior');
console.log('Canva fit-to-page tests passed');
