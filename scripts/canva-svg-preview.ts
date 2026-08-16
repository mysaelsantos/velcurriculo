import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildCanvasDocument,
  hydrateCanvasDocumentAssets,
  measureCanvasText,
  type CanvasDocument,
  type CanvasNode,
  type CanvasTextNode,
} from '../services/canvaDocument.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import type { ResumeData } from '../types.js';

/**
 * Renderiza o modelo do motor Canva em SVG, sem navegador.
 *
 * O modelo ja carrega a geometria final (posicao, largura e as linhas de texto ja quebradas),
 * entao o SVG reproduz o que o Konva desenharia. Serve para inspecionar o layout a olho nu.
 */

const escapar = (valor: string) => valor
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const fonteEmbutida = (arquivo: string) => readFileSync(resolve('public', 'fonts', 'docx', arquivo)).toString('base64');

const FACES = [
  { family: 'Poppins', weight: 400, arquivo: 'Poppins-Regular.ttf' },
  { family: 'Poppins', weight: 500, arquivo: 'Poppins-Medium.ttf' },
  { family: 'Poppins', weight: 600, arquivo: 'Poppins-SemiBold.ttf' },
  { family: 'Poppins', weight: 700, arquivo: 'Poppins-Bold.ttf' },
  { family: 'Lato', weight: 400, arquivo: 'Lato-Regular.ttf' },
  { family: 'Lato', weight: 700, arquivo: 'Lato-Bold.ttf' },
];

export const cssDasFontes = () => FACES.map(face => (
  `@font-face{font-family:'${face.family}';font-weight:${face.weight};font-style:normal;`
  + `src:url(data:font/ttf;base64,${fonteEmbutida(face.arquivo)}) format('truetype');}`
)).join('\n');

const ancoraDe = (align: string) => (align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start');

const xDaLinha = (node: CanvasTextNode, x: number) => {
  if (node.align === 'right') return x + node.width;
  if (node.align === 'center') return x + node.width / 2;
  return x;
};

/**
 * Justificado: o Konva distribui o espaco extra entre as palavras. Aqui isso vira
 * `textLength` na linha, que produz o mesmo efeito no SVG. A ultima linha nunca e esticada.
 */
const atributosDeJustificado = (node: CanvasTextNode, linha: string, ehUltima: boolean) => {
  if (node.align !== 'justify' || ehUltima || !linha.trim() || !linha.includes(' ')) return '';
  const medida = measureCanvasText(linha, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0);
  if (medida >= node.width || medida < node.width * 0.5) return '';
  return ` textLength="${node.width.toFixed(2)}" lengthAdjust="spacing"`;
};

const textoSvg = (node: CanvasTextNode, x: number, y: number) => {
  const linhas = node.layout?.lines?.length ? node.layout.lines : String(node.text || '').split('\n');
  const alturaLinha = node.fontSize * node.lineHeight;
  // O Konva alinha a primeira linha pelo topo da caixa; a baseline fica ~0,8em abaixo.
  const baseInicial = y + alturaLinha * 0.5 + node.fontSize * 0.35;
  const espacamento = node.letterSpacing ? ` letter-spacing="${node.letterSpacing}"` : '';

  return linhas.map((linha, indice) => {
    if (!linha) return '';
    const ehUltima = indice === linhas.length - 1;
    return `<text x="${xDaLinha(node, x).toFixed(2)}" y="${(baseInicial + indice * alturaLinha).toFixed(2)}"`
      + ` font-family="${node.fontFamily}" font-size="${node.fontSize}" font-weight="${node.fontWeight}"`
      + ` fill="${node.fill}" text-anchor="${ancoraDe(node.align)}"${espacamento}`
      + `${atributosDeJustificado(node, linha, ehUltima)}>${escapar(linha)}</text>`;
  }).join('');
};

const imagemDataUrl = (src: string) => {
  if (src.startsWith('data:')) return src;
  const limpo = src.replace(/^\//, '');
  try {
    const bytes = readFileSync(resolve(limpo.startsWith('public/') ? limpo : resolve('public', limpo)));
    const tipo = limpo.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `data:${tipo};base64,${bytes.toString('base64')}`;
  } catch {
    try {
      return `data:image/png;base64,${readFileSync(resolve(limpo)).toString('base64')}`;
    } catch {
      return '';
    }
  }
};

let contadorDeClip = 0;

const nodeSvg = (node: CanvasNode, ox: number, oy: number): string => {
  if (node.visible === false) return '';
  const x = ox + node.x;
  const y = oy + node.y;

  if (node.type === 'group') return node.children.map(filho => nodeSvg(filho, x, y)).join('');

  if (node.type === 'rect') {
    const traco = node.stroke ? ` stroke="${node.stroke}" stroke-width="${node.strokeWidth || 1}"` : '';
    return `<rect x="${x}" y="${y}" width="${node.width}" height="${node.height}" fill="${node.fill}"`
      + `${node.cornerRadius ? ` rx="${node.cornerRadius}"` : ''}${traco}/>`;
  }

  if (node.type === 'line') {
    return `<line x1="${x}" y1="${y}" x2="${x + node.width}" y2="${y}" stroke="${node.stroke}" stroke-width="${node.strokeWidth}"/>`;
  }

  if (node.type === 'text') return textoSvg(node, x, y);

  if (node.type === 'icon') {
    const [vx, vy, vw, vh] = node.viewBox;
    const escala = node.width / vw;
    return `<g transform="translate(${x} ${y}) scale(${escala}) translate(${-vx} ${-vy})" fill="${node.fill || 'none'}"`
      + ` stroke="${node.stroke}" stroke-width="${node.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">`
      + node.paths.map(d => `<path d="${d}"/>`).join('')
      + `</g>`;
  }

  if (node.type === 'image') {
    const href = imagemDataUrl(node.src);
    const borda = node.borderWidth || 0;
    const idClip = `clip${contadorDeClip += 1}`;
    const raio = Math.min(node.width, node.height) / 2;
    if (!href) {
      return `<circle cx="${x + node.width / 2}" cy="${y + node.height / 2}" r="${raio}" fill="${node.fallbackFill || '#dbeafe'}"/>`;
    }
    return `<defs><clipPath id="${idClip}"><circle cx="${x + node.width / 2}" cy="${y + node.height / 2}" r="${raio - borda}"/></clipPath></defs>`
      + `<image x="${x + borda}" y="${y + borda}" width="${node.width - borda * 2}" height="${node.height - borda * 2}"`
      + ` href="${href}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${idClip})"/>`
      + (borda ? `<circle cx="${x + node.width / 2}" cy="${y + node.height / 2}" r="${raio - borda / 2}" fill="none" stroke="${node.borderColor}" stroke-width="${borda}"/>` : '');
  }

  if (node.type === 'qrGroup') {
    const m = node.metrics;
    const partes = [
      `<rect x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="${m.radius}" fill="#ffffff" stroke="${m.borderColor}" stroke-width="1"/>`,
    ];
    node.items.forEach((item, indice) => {
      const itemX = x + m.padding + indice * (m.qrSize + m.gap);
      const iconeY = y + m.padding;
      const qrY = iconeY + m.itemIconSize + m.iconToQrGap;
      const icone = imagemDataUrl(item.iconSrc);
      if (icone) partes.push(`<image x="${itemX + (m.qrSize - m.itemIconSize) / 2}" y="${iconeY}" width="${m.itemIconSize}" height="${m.itemIconSize}" href="${icone}"/>`);
      if (item.qrDataUrl) partes.push(`<image x="${itemX}" y="${qrY}" width="${m.qrSize}" height="${m.qrSize}" href="${item.qrDataUrl}" image-rendering="pixelated"/>`);
    });
    return partes.join('');
  }

  return '';
};

export const paginaSvg = (documentModel: CanvasDocument, indice: number) => {
  const page = documentModel.pages[indice];
  return `<svg viewBox="0 0 ${A4_WIDTH_PX} ${A4_HEIGHT_PX}" xmlns="http://www.w3.org/2000/svg" role="img">`
    + `<rect width="${A4_WIDTH_PX}" height="${A4_HEIGHT_PX}" fill="#ffffff"/>`
    + page.nodes.map(node => nodeSvg(node, 0, 0)).join('')
    + `</svg>`;
};

export const renderizarResumo = async (resume: ResumeData) => {
  const documentModel = await hydrateCanvasDocumentAssets(buildCanvasDocument(resume));
  return {
    documentModel,
    paginas: documentModel.pages.map((_, indice) => paginaSvg(documentModel, indice)),
  };
};

if (process.argv[1]?.includes('canva-svg-preview')) {
  const { PERFIS } = await import('./resume-showcase-profiles.js');
  mkdirSync('artifacts/svg-preview', { recursive: true });
  for (const perfil of PERFIS) {
    const { paginas } = await renderizarResumo(perfil.resume);
    paginas.forEach((svg, indice) => {
      writeFileSync(`artifacts/svg-preview/${perfil.slug}-p${indice + 1}.svg`, svg);
    });
    console.log(`${perfil.nome.padEnd(34)} ${paginas.length} pagina(s)`);
  }
}
