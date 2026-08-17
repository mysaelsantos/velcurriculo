import {
  buildCanvasDocument,
  getCanvasLayoutDiagnostics,
  hydrateCanvasDocumentAssets,
  measureCanvasText,
} from '../services/canvaDocument';
import {
  createCanvasQrContract,
  normalizeLinkedinUrl,
  normalizeWhatsappUrl,
} from '../services/canvaQrContract';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4';
import type { ResumeData, Style } from '../types';

import { qrModes, requiredTextRenderBuffer, resumeFor, templates, type QrMode } from './canva-fuzz-fixtures';


type AbsoluteNode = any & { ax: number; ay: number };

function walkLeaves(node: any, offsetX = 0, offsetY = 0, output: AbsoluteNode[] = []) {
  const ax = offsetX + node.x;
  const ay = offsetY + node.y;
  if (node.type === 'group') {
    node.children.forEach((child: any) => walkLeaves(child, ax, ay, output));
    return output;
  }
  output.push({ ...node, ax, ay });
  return output;
}

function box(node: AbsoluteNode) {
  if (node.type === 'line') {
    const stroke = Math.max(1, node.strokeWidth || 1);
    return { left: node.ax, top: node.ay - stroke / 2, right: node.ax + node.width, bottom: node.ay + stroke / 2 };
  }
  return { left: node.ax, top: node.ay, right: node.ax + node.width, bottom: node.ay + node.height };
}

const intersects = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => (
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
);

const overlapArea = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => (
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
);

function sectionPrefix(id: string) {
  if (id === 'summary-title') return 'summary';
  if (id === 'experience-title') return 'exp-';
  if (id === 'education-title') return 'edu-';
  if (id === 'courses-title') return 'course-';
  if (id === 'languages-title') return 'languages-text-';
  if (id === 'skills-title') return 'skills-';
  return '';
}

/**
 * Ids que terminam em `-title` mas NAO sao titulo de secao — ficar de fora da verificacao
 * de orfao e o comportamento certo para eles. A lista e explicita de proposito: qualquer
 * outro id desconhecido vira falha, entao renomear ou criar uma secao nao encolhe a
 * cobertura em silencio.
 */
const NAO_SAO_TITULOS_DE_SECAO = new Set(['job-title']);

/** Titulos de secao que passaram pela verificacao de orfao, e os que `sectionPrefix` nao conhece. */
let titulosVerificados = 0;
const titulosNaoReconhecidos = new Set<string>();

const stats = {
  docs: 0,
  pages: 0,
  maxPages: 0,
  qrItems: 0,
  pagesWithQr: 0,
  qrBandLeftContent: 0,
  minRuleGap: Number.POSITIVE_INFINITY,
};

const failures: string[] = [];

function assertDocument(documentModel: Awaited<ReturnType<typeof hydrateCanvasDocumentAssets>>, label: string) {
  const diagnostics = getCanvasLayoutDiagnostics(documentModel);
  stats.docs += 1;
  stats.pages += diagnostics.pageCount;
  stats.maxPages = Math.max(stats.maxPages, diagnostics.pageCount);
  stats.qrItems += diagnostics.assets.qrCount;

  if (diagnostics.overflowNodeIds.length) failures.push(`${label}: diagnostics overflow ${diagnostics.overflowNodeIds.join(',')}`);
  if (diagnostics.assets.qrMissingAssetIds.length) failures.push(`${label}: QR/assets faltando ${diagnostics.assets.qrMissingAssetIds.join(',')}`);

  documentModel.pages.forEach((page, pageIndex) => {
    const leaves = page.nodes
      .flatMap(node => walkLeaves(node))
      .filter(node => node.visible !== false && node.width >= 0 && node.height >= 0);
    const qr = leaves.find(node => node.type === 'qrGroup');

    if (qr) {
      stats.pagesWithQr += 1;
      const safe = {
        left: qr.metrics.safeZone.left,
        top: qr.metrics.safeZone.top,
        right: qr.metrics.safeZone.right,
        bottom: qr.metrics.safeZone.bottom,
      };
      let leftContentInQrBand = 0;
      leaves.forEach(node => {
        if (node.id === qr.id || node.type === 'qrGroup') return;
        const nodeBox = box(node);
        if (intersects(nodeBox, safe)) {
          failures.push(`${label} p${pageIndex + 1}: colisao safe-zone QR com ${node.id} ${JSON.stringify(nodeBox)} safe=${JSON.stringify(safe)}`);
        }
        if (nodeBox.top < safe.bottom && nodeBox.bottom > safe.top && nodeBox.right <= safe.left + 1) {
          leftContentInQrBand += 1;
        }
      });
      if (leftContentInQrBand > 0) stats.qrBandLeftContent += 1;
    }

    leaves.forEach(node => {
      const nodeBox = box(node);
      if (![nodeBox.left, nodeBox.top, nodeBox.right, nodeBox.bottom, node.width, node.height].every(Number.isFinite)) {
        failures.push(`${label} p${pageIndex + 1}: NaN/infinito em ${node.id}`);
      }
      if (nodeBox.left < -1 || nodeBox.top < -1 || nodeBox.right > A4_WIDTH_PX + 1 || nodeBox.bottom > A4_HEIGHT_PX + 1) {
        failures.push(`${label} p${pageIndex + 1}: fora do A4 ${node.id} ${JSON.stringify(nodeBox)}`);
      }
      if (node.type === 'text') {
        String(node.text || '').split('\n').forEach(line => {
          if (!line.trim()) return;
          const measured = measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0);
          const requiredWidth = measured + requiredTextRenderBuffer(node);
          if (requiredWidth > node.width + 0.5) {
            failures.push(`${label} p${pageIndex + 1}: linha sem folga de render ${node.id}: ${Math.round(requiredWidth)}>${Math.round(node.width)} "${line.slice(0, 80)}"`);
          }
        });
      }
    });

    const textLeaves = leaves.filter(node => node.type === 'text');
    for (let first = 0; first < textLeaves.length; first += 1) {
      for (let second = first + 1; second < textLeaves.length; second += 1) {
        const a = textLeaves[first];
        const b = textLeaves[second];
        if (a.id.startsWith('contact-') && b.id.startsWith('contact-')) continue;
        const area = overlapArea(box(a), box(b));
        if (area > 6) failures.push(`${label} p${pageIndex + 1}: textos sobrepostos ${a.id} x ${b.id} area=${Math.round(area)}`);
      }
    }

    textLeaves.filter(node => node.id.endsWith('-title')).forEach(title => {
      const prefix = sectionPrefix(title.id);
      // `sectionPrefix` devolve '' para id que ele nao conhece, e o `return` abaixo fazia
      // esse titulo sair da verificacao de orfao sem deixar rastro. Se uma secao for
      // renomeada, a cobertura encolhe em silencio — entao o desconhecido fica registrado.
      if (!prefix) {
        if (!NAO_SAO_TITULOS_DE_SECAO.has(title.id)) titulosNaoReconhecidos.add(title.id);
        return;
      }
      titulosVerificados += 1;
      const titleBox = box(title);
      const hasSectionContentAfter = leaves.some(node => (
        node.id !== title.id
        && node.id.startsWith(prefix)
        && box(node).top > titleBox.top + 1
        && !node.id.endsWith('-rule')
      ));
      if (!hasSectionContentAfter) failures.push(`${label} p${pageIndex + 1}: titulo orfao ${title.id}`);
    });

    leaves.filter(node => node.type === 'line' && node.id.endsWith('-rule')).forEach(rule => {
      const nextContent = leaves
        .filter(node => (
          node.type !== 'line'
          && node.type !== 'qrGroup'
          && node.id !== 'qr-card'
          && !node.id.endsWith('-title')
          && box(node).top >= rule.ay
        ))
        .sort((a, b) => box(a).top - box(b).top)[0];
      if (!nextContent) return;
      const gap = box(nextContent).top - rule.ay;
      if (gap < 8) failures.push(`${label} p${pageIndex + 1}: pouco respiro apos divisor ${rule.id}: ${Math.round(gap)}px antes de ${nextContent.id}`);
      stats.minRuleGap = Math.min(stats.minRuleGap, gap);
    });
  });
}

async function runQrMatrix() {
  const matrix: Array<[string, Partial<ResumeData['personalInfo']>, Partial<ResumeData['style']>, number]> = [
    ['none', { phone: '', whatsappPhone: '', linkedin: '' }, { showQRCode: false, showLinkedinQr: false }, 0],
    ['linkedin-only', { phone: '', whatsappPhone: '', linkedin: 'linkedin.com/in/teste' }, { showQRCode: false, showLinkedinQr: true }, 1],
    ['whatsapp-only', { phone: '(37) 98411-6034', whatsappPhone: '', linkedin: '' }, { showQRCode: true, showLinkedinQr: false }, 1],
    ['both', { phone: '(37) 98411-6034', whatsappPhone: '', linkedin: 'https://linkedin.com/in/teste' }, { showQRCode: true, showLinkedinQr: true }, 2],
    ['invalid-phone', { phone: '1234', whatsappPhone: '', linkedin: '' }, { showQRCode: true, showLinkedinQr: false }, 0],
  ];

  for (const template of templates) {
    for (const [name, personalInfo, style, expected] of matrix) {
      const resume = resumeFor(template, 'none', 999);
      resume.personalInfo = { ...resume.personalInfo, ...personalInfo };
      resume.style = { ...resume.style, ...style, template };
      const count = createCanvasQrContract(resume)?.items.length || 0;
      if (count !== expected) failures.push(`${template}/qr-matrix/${name}: esperado ${expected}, recebido ${count}`);
      assertDocument(await hydrateCanvasDocumentAssets(buildCanvasDocument(resume)), `${template}/qr-matrix/${name}`);
    }
  }

  if (normalizeLinkedinUrl('linkedin.com/in/abc') !== 'https://linkedin.com/in/abc') {
    failures.push('normalizeLinkedinUrl sem protocolo falhou');
  }
  if (!normalizeWhatsappUrl('(37) 98411-6034').startsWith('https://wa.me/55')) {
    failures.push('normalizeWhatsappUrl valido falhou');
  }
  if (normalizeWhatsappUrl('12345') !== '') {
    failures.push('normalizeWhatsappUrl invalido deveria sumir');
  }
}

async function runFuzzer() {
  for (const template of templates) {
    for (const qrMode of qrModes) {
      for (let seed = 1; seed <= 70; seed += 1) {
        assertDocument(
          await hydrateCanvasDocumentAssets(buildCanvasDocument(resumeFor(template, qrMode, seed))),
          `${template}/${qrMode}/seed-${seed}`,
        );
      }
    }
  }
}

await runQrMatrix();
await runFuzzer();

// Vivacidade: a auditoria roda 1000+ documentos e nao pode sair verde porque nada foi
// exercitado. Um fixture que parasse de gerar QR, ou uma renomeacao de secao, encolheria a
// cobertura sem mudar o resultado.
if (!stats.pagesWithQr) failures.push('vivacidade: nenhuma pagina teve cartao de QR; tudo que a auditoria afirma sobre o QR nao foi exercitado.');
if (!titulosVerificados) failures.push('vivacidade: nenhum titulo de secao passou pela verificacao de orfao.');
if (titulosNaoReconhecidos.size) {
  failures.push(`sectionPrefix nao reconhece ${[...titulosNaoReconhecidos].join(', ')} — esses titulos saem da verificacao de orfao em silencio.`);
}

const result = {
  docsTestados: stats.docs,
  titulosDeSecaoVerificados: titulosVerificados,
  paginasGeradas: stats.pages,
  maxPaginasEmUmCurriculo: stats.maxPages,
  qrItemsRenderizados: stats.qrItems,
  paginasComQr: stats.pagesWithQr,
  paginasComConteudoAoLadoEsquerdoDoQr: stats.qrBandLeftContent,
  menorRespiroAposLinhaDivisoriaPx: Number.isFinite(stats.minRuleGap) ? Math.round(stats.minRuleGap * 100) / 100 : null,
  falhas: failures.length,
};

console.log(JSON.stringify(result, null, 2));

if (failures.length) {
  console.error('FALHAS ENCONTRADAS:');
  failures.slice(0, 120).forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
  process.exit(1);
}
