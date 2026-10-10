/// <reference path="./fontkit.d.ts" />
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import fontkit, { type Font } from '@foliojs-fork/fontkit';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../../shared/a4.js';
import type { CanvasDocument, CanvasNode, CanvasTextNode } from '../../services/canvaDocument.js';
import { loadSafeProfileImage } from '../pdf/resumePdf.js';

/**
 * Desenha uma pagina do motor Canva em SVG, SEM navegador.
 *
 * O modelo do Canva ja traz a geometria final (posicoes, larguras e o texto ja quebrado em
 * linhas); aqui so reproduzimos o que o Konva desenha no navegador. Validado contra o Konva
 * real (Edge headless, mesmas fontes do site) em 06/10/2026: fundos do Word com <= 0,02% de
 * pixels diferentes e paginas completas entre 0,3% e 2,1% (deslocamento sub-pixel de glifos
 * do DirectWrite), contra 24% de um documento errado. Tres diferencas do preview antigo
 * (scripts/canva-svg-preview.ts) foram corrigidas aqui, cada uma medida:
 *   1. linha de base do texto pela metrica REAL da fonte (o preview estimava 0,35 * fontSize);
 *   2. espessura do traco dos icones igual a do Konva (strokeWidth / escala do grupo);
 *   3. espacos repetidos preservados (o SVG junta; o Konva nao: "Excel  •  Vendas").
 */

const FONTES_DIR = () => path.resolve(process.cwd(), 'public', 'fonts', 'docx');
const PUBLIC_DIR = () => path.resolve(process.cwd(), 'public');

/** Arquivos de fonte que o motor usa (os mesmos que o site carrega via @fontsource). */
export const FONT_FILES = [
  'Poppins-Regular.ttf',
  'Poppins-Medium.ttf',
  'Poppins-SemiBold.ttf',
  'Poppins-Bold.ttf',
  'Lato-Regular.ttf',
  'Lato-Bold.ttf',
] as const;

/**
 * Onde a linha de base fica em relacao ao meio da caixa em, em fracao do fontSize.
 *
 * O Konva desenha cada linha com textBaseline 'middle' no meio da altura da linha; no canvas,
 * 'middle' e o meio da caixa em (ascent/descent da tabela `hhea`), que fica
 * (asc - desc) / (2 * (asc + desc)) * fontSize ACIMA da baseline alfabetica.
 * Poppins = 0,2500; Lato = 0,3225.
 */
export function baselineOffsetFromHhea(bytes: Buffer): number {
  const tables = bytes.readUInt16BE(4);
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (bytes.toString('ascii', record, record + 4) === 'hhea') {
      const offset = bytes.readUInt32BE(record + 8);
      const ascent = bytes.readInt16BE(offset + 4);
      const descent = Math.abs(bytes.readInt16BE(offset + 6));
      return (ascent - descent) / (2 * (ascent + descent));
    }
  }
  throw new Error('Fonte sem tabela hhea.');
}

let offsets: Record<string, number> | null = null;
function baselineOffset(fontFamily: string): number {
  if (!offsets) {
    offsets = {
      Poppins: baselineOffsetFromHhea(readFileSync(path.join(FONTES_DIR(), 'Poppins-Regular.ttf'))),
      Lato: baselineOffsetFromHhea(readFileSync(path.join(FONTES_DIR(), 'Lato-Regular.ttf'))),
    };
  }
  const family = String(fontFamily || '').split(',')[0].replace(/['"]/g, '').trim();
  return offsets[family] ?? offsets.Poppins;
}

const escapeXml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const anchorFor = (align: string) => (align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start');

const lineX = (node: CanvasTextNode, x: number) => {
  if (node.align === 'right') return x + node.width;
  if (node.align === 'center') return x + node.width / 2;
  return x;
};

// Use the same six local fonts as the rasterizer. Fontkit is already used by
// pdfmake; cache font objects and a bounded set of glyph advances across requests.
const metricFonts = new Map<string, { font: Font; advances: Map<string, number> }>();
function textMetrics(node: CanvasTextNode) {
  const family = String(node.fontFamily).split(',')[0].replace(/['"]/g, '').trim() === 'Lato' ? 'Lato' : 'Poppins';
  const weight = Number(node.fontWeight);
  const variant = family === 'Lato' ? (weight >= 600 ? 'Bold' : 'Regular')
    : ({ 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold' }[node.fontWeight] || 'Regular');
  const file = `${family}-${variant}.ttf`;
  let metrics = metricFonts.get(file);
  if (!metrics) {
    metrics = { font: fontkit.create(readFileSync(path.join(FONTES_DIR(), file))), advances: new Map() };
    metricFonts.set(file, metrics);
  }
  const { font, advances } = metrics;
  return (text: string, glyph = false) => {
    let advance = glyph ? advances.get(text) : undefined;
    if (advance === undefined) {
      // Canvas shapes canonically equivalent Portuguese accents identically.
      // Fontkit 1.9 counts an unsupported decomposed Poppins mark as .notdef;
      // normalize only the measurement, preserving the original XML and data.
      advance = font.layout(text.normalize('NFC')).advanceWidth;
      if (glyph && advances.size < 2048 && text.length <= 64) advances.set(text, advance);
    }
    return advance / font.unitsPerEm * node.fontSize;
  };
}

// Match Konva 9.3's stringToArray: a combining accent belongs to the preceding
// character. Splitting by UTF-16 code units corrupts decomposed Portuguese names.
function konvaCharacters(text: string): string[] {
  return [...text].reduce<string[]>((result, char, index, chars) => {
    if (/\p{Emoji}/u.test(char)) {
      const next = chars[index + 1];
      if (next && /\p{Emoji_Modifier}|\u200D/u.test(next)) {
        result.push(char + next);
        chars[index + 1] = '';
      } else result.push(char);
    } else if (/\p{Regional_Indicator}{2}/u.test(char + (chars[index + 1] || ''))) {
      result.push(char + chars[index + 1]);
    } else if (index > 0 && /\p{Mn}|\p{Me}|\p{Mc}/u.test(char)) {
      result[result.length - 1] += char;
    } else if (char) result.push(char);
    return result;
  }, []);
}

// Linha justificada NAO e esticada: o Konva so distribui espaco em linha que nao termina
// paragrafo, e o motor entrega cada linha separada - o export do navegador tambem nao estica.
const textSvg = (node: CanvasTextNode, x: number, y: number) => {
  const lines = node.layout?.lines?.length ? node.layout.lines : String(node.text || '').split('\n');
  const lineHeight = node.fontSize * node.lineHeight;
  // Konva aligns the whole line block inside the box, including empty lines. Skill
  // pills keep a taller box for padding; ignoring this offset pins their text to the top.
  const remainingHeight = node.height - lines.length * lineHeight;
  const alignY = node.verticalAlign === 'middle' ? remainingHeight / 2
    : node.verticalAlign === 'bottom' ? remainingHeight : 0;
  const firstBaseline = y + alignY + lineHeight * 0.5 + node.fontSize * baselineOffset(node.fontFamily);
  // Konva draws characters individually for these nodes, without kerning or
  // ligatures between them. A single SVG text run can shrink the resulting text.
  const separateCharacters = Boolean(node.letterSpacing) || node.align === 'justify';
  const measure = separateCharacters ? textMetrics(node) : null;
  return lines.map((line, index) => {
    if (!line) return '';
    let content = escapeXml(line), textX = lineX(node, x);
    if (measure) {
      // Konva uses the width of the whole line + spacing * UTF-16 length for
      // alignment, then advances each character separately (including last gap).
      const width = measure(line) + (node.letterSpacing || 0) * line.length;
      textX = x + (node.align === 'right' ? node.width - width : node.align === 'center' ? (node.width - width) / 2 : 0);
      let glyphX = textX;
      content = konvaCharacters(line).map(char => {
        const span = `<tspan x="${glyphX.toFixed(3)}">${escapeXml(char)}</tspan>`;
        glyphX += measure(char, true) + (node.letterSpacing || 0);
        return span;
      }).join('');
    }
    return `<text xml:space="preserve" x="${textX.toFixed(2)}" y="${(firstBaseline + index * lineHeight).toFixed(2)}"`
      + ` font-family="${escapeXml(node.fontFamily)}" font-size="${node.fontSize}" font-weight="${node.fontWeight}"`
      + ` fill="${node.fill}" text-anchor="${measure ? 'start' : anchorFor(node.align)}">${content}</text>`;
  }).join('');
};

const LOCAL_IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const MAX_LOCAL_ASSET_BYTES = 2_000_000;

/** Icones fixos do site (logo do LinkedIn/WhatsApp do cartao de QR): so dentro de public/. */
function publicAssetDataUrl(src: string): string {
  if (src.startsWith('data:image/')) return src;
  if (!src.startsWith('/') || /^\/\//.test(src)) return '';
  const publicRoot = PUBLIC_DIR();
  const file = path.resolve(publicRoot, path.normalize(src.slice(1)));
  const type = LOCAL_IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!type || !file.startsWith(`${publicRoot}${path.sep}`) || !existsSync(file)) return '';
  if (statSync(file).size > MAX_LOCAL_ASSET_BYTES) return '';
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
}

let clipCounter = 0;

function nodeSvg(node: CanvasNode, ox: number, oy: number, opts: PageSvgOptions, photos: Map<string, string>): string {
  if (node.visible === false) return '';
  const x = ox + node.x;
  const y = oy + node.y;

  if (node.type === 'group') return node.children.map(child => nodeSvg(child, x, y, opts, photos)).join('');

  if (node.type === 'rect') {
    const stroke = node.stroke ? ` stroke="${node.stroke}" stroke-width="${node.strokeWidth || 1}"` : '';
    return `<rect x="${x}" y="${y}" width="${node.width}" height="${node.height}" fill="${node.fill}"`
      + `${node.cornerRadius ? ` rx="${node.cornerRadius}"` : ''}${stroke}/>`;
  }

  if (node.type === 'line') {
    return `<line x1="${x}" y1="${y}" x2="${x + node.width}" y2="${y}" stroke="${node.stroke}" stroke-width="${node.strokeWidth}"/>`;
  }

  if (node.type === 'text') return opts.hideText ? '' : textSvg(node, x, y);

  if (node.type === 'icon') {
    const [vx, vy, vw, vh] = node.viewBox;
    const scaleX = node.width / vw;
    const scaleY = node.height / vh;
    const scale = Math.max(scaleX, scaleY);
    // Konva: strokeWidth / escala dentro do grupo escalado = traco com a espessura nominal.
    return `<g transform="translate(${x} ${y}) scale(${scaleX} ${scaleY}) translate(${-vx} ${-vy})" fill="${node.fill || 'none'}"`
      + ` stroke="${node.stroke}" stroke-width="${(node.strokeWidth / scale).toFixed(4)}" stroke-linecap="round" stroke-linejoin="round">`
      + node.paths.map(d => `<path d="${d}"/>`).join('')
      + '</g>';
  }

  if (node.type === 'image') {
    const href = photos.get(node.src) ?? '';
    const border = node.borderWidth || 0;
    const clipId = `clip${clipCounter += 1}`;
    const radius = Math.min(node.width, node.height) / 2;
    const cx = x + node.width / 2;
    const cy = y + node.height / 2;
    if (!href) return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${node.fallbackFill || '#dbeafe'}"/>`;
    return `<defs><clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${radius - border}"/></clipPath></defs>`
      + `<image x="${x + border}" y="${y + border}" width="${node.width - border * 2}" height="${node.height - border * 2}"`
      + ` href="${href}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>`
      + (border ? `<circle cx="${cx}" cy="${cy}" r="${radius - border / 2}" fill="none" stroke="${node.borderColor}" stroke-width="${border}"/>` : '');
  }

  if (node.type === 'qrGroup') {
    const m = node.metrics;
    const parts = [
      `<rect x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="${m.radius}" fill="#ffffff" stroke="${m.borderColor}" stroke-width="1"/>`,
    ];
    node.items.forEach((item, index) => {
      const itemX = x + m.padding + index * (m.qrSize + m.gap);
      const iconY = y + m.padding;
      const qrY = iconY + m.itemIconSize + m.iconToQrGap;
      const icon = publicAssetDataUrl(item.iconSrc);
      if (icon) parts.push(`<image x="${itemX + (m.qrSize - m.itemIconSize) / 2}" y="${iconY}" width="${m.itemIconSize}" height="${m.itemIconSize}" href="${icon}"/>`);
      if (item.qrDataUrl) parts.push(`<image x="${itemX}" y="${qrY}" width="${m.qrSize}" height="${m.qrSize}" href="${item.qrDataUrl}" image-rendering="pixelated"/>`);
    });
    return parts.join('');
  }

  return '';
}

/**
 * Marca d'agua da previa: texto diagonal repetido por toda a pagina. Pensada para que a previa
 * nao sirva como curriculo final (cobre texto e fotos), sem impedir a leitura do conteudo.
 */
function watermarkSvg(label: string): string {
  const rows: string[] = [];
  for (let row = -2; row < 12; row++) {
    for (let col = -1; col < 3; col++) {
      rows.push(`<text x="${col * 420 + (row % 2) * 210}" y="${row * 150}" font-family="Poppins" font-weight="700" font-size="44">${escapeXml(label)}</text>`);
    }
  }
  // Duas camadas: a escura aparece no corpo branco; a clara, nos cabecalhos escuros (sem ela,
  // a marca sumia no azul do template Moderno e o cabecalho saia praticamente limpo).
  const rotate = `rotate(-30 ${A4_WIDTH_PX / 2} ${A4_HEIGHT_PX / 2})`;
  return `<g transform="${rotate}" fill="#1e3a8a" fill-opacity="0.12">${rows.join('')}</g>`
    + `<g transform="${rotate}" fill="#ffffff" fill-opacity="0.16">${rows.join('')}</g>`;
}

export type PageSvgOptions = {
  /** Sem os textos: fundo do Word (o texto vai em camada editavel por cima). */
  hideText?: boolean;
  /** Texto da marca d'agua; ausente = sem marca. */
  watermark?: string;
};

/** Carrega as fotos do documento pela politica de imagem do servidor (uma vez por documento). */
export async function loadDocumentPhotos(documentModel: CanvasDocument): Promise<Map<string, string>> {
  const photos = new Map<string, string>();
  const walk = (node: CanvasNode): string[] => (node.type === 'group' ? node.children.flatMap(walk) : node.type === 'image' ? [node.src] : []);
  const sources = [...new Set(documentModel.pages.flatMap(page => page.nodes.flatMap(walk)).filter(Boolean))];
  for (const src of sources) {
    const { dataUrl } = await loadSafeProfileImage(src);
    if (dataUrl) photos.set(src, dataUrl);
  }
  return photos;
}

export function pageSvg(documentModel: CanvasDocument, index: number, photos: Map<string, string>, opts: PageSvgOptions = {}): string {
  const page = documentModel.pages[index];
  return `<svg viewBox="0 0 ${A4_WIDTH_PX} ${A4_HEIGHT_PX}" width="${A4_WIDTH_PX}" height="${A4_HEIGHT_PX}" xmlns="http://www.w3.org/2000/svg">`
    + `<rect width="${A4_WIDTH_PX}" height="${A4_HEIGHT_PX}" fill="#ffffff"/>`
    + page.nodes.map(node => nodeSvg(node, 0, 0, opts, photos)).join('')
    + (opts.watermark ? watermarkSvg(opts.watermark) : '')
    + '</svg>';
}
