import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * As fontes padrao do PDF (Helvetica e familia) usam WinAnsiEncoding, que cobre 224 caracteres.
 * Tudo fora disso — setas, simbolos, emoji — sai como lixo no arquivo.
 *
 * Quem conserta isso e o saneamento em `pdfTextSanitizer.ts`, que troca o caractere por um
 * equivalente dentro do repertorio ativo. A Helvetica continua sendo o padrao **de proposito**:
 * embutir as TTF mudaria as metricas e, com elas, a paginacao do curriculo (a entrelinha da
 * Poppins e ~30% maior que a da Helvetica, o que chegou a somar 2 paginas em curriculo longo).
 *
 * `PDF_EMBEDDED_FONTS=on` liga o embedding para quem quiser a tipografia alinhada com o motor
 * Canva, aceitando a mudanca de paginacao.
 */

type FontPair = { normal: string; bold: string };

const FONT_FILES: Record<'Poppins' | 'Lato', FontPair> = {
  Poppins: { normal: 'Poppins-Regular.ttf', bold: 'Poppins-Bold.ttf' },
  Lato: { normal: 'Lato-Regular.ttf', bold: 'Lato-Bold.ttf' }
};

const FONT_DIR_SEGMENTS = ['public', 'fonts', 'docx'];

function candidateFontDirs(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return [
    path.resolve(process.cwd(), ...FONT_DIR_SEGMENTS),
    // `server/pdf` -> raiz do projeto
    path.resolve(here, '..', '..', ...FONT_DIR_SEGMENTS),
    path.resolve(here, '..', '..', '..', ...FONT_DIR_SEGMENTS)
  ];
}

function loadFontBuffers(): Record<string, Buffer> | null {
  // Desligado por padrao: embutir a fonte muda a paginacao do curriculo. Ver o cabecalho.
  if (process.env.PDF_EMBEDDED_FONTS !== 'on') return null;

  for (const dir of candidateFontDirs()) {
    const files = Object.values(FONT_FILES).flatMap(pair => [pair.normal, pair.bold]);
    if (!files.every(file => fs.existsSync(path.join(dir, file)))) continue;
    const buffers: Record<string, Buffer> = {};
    for (const file of files) buffers[file] = fs.readFileSync(path.join(dir, file));
    return buffers;
  }
  return null;
}

// Carregado uma unica vez: sao ~1,6 MB e o `PdfPrinter` e instanciado a cada render.
const fontBuffers = loadFontBuffers();

export const EMBEDDED_FONTS_AVAILABLE = fontBuffers !== null;

/** Familia usada por template, espelhando `services/canvaTemplateSpecs.ts`. */
export function pdfFontFamilyFor(template: string): string {
  if (!EMBEDDED_FONTS_AVAILABLE) return 'Helvetica';
  return template === 'template-minimalist' ? 'Lato' : 'Poppins';
}

export function pdfFontDescriptors(): Record<string, Record<string, Buffer | string>> {
  const helvetica = {
    Helvetica: {
      normal: 'Helvetica',
      bold: 'Helvetica-Bold',
      italics: 'Helvetica-Oblique',
      bolditalics: 'Helvetica-BoldOblique'
    }
  };

  if (!fontBuffers) return helvetica;

  const descriptors: Record<string, Record<string, Buffer | string>> = { ...helvetica };
  for (const [family, pair] of Object.entries(FONT_FILES)) {
    descriptors[family] = {
      normal: fontBuffers[pair.normal],
      bold: fontBuffers[pair.bold],
      // O curriculo nunca pede italico; mapear para o regular evita que um estilo herdado
      // derrube o render com "Font ... in style italics is not defined".
      italics: fontBuffers[pair.normal],
      bolditalics: fontBuffers[pair.bold]
    };
  }
  return descriptors;
}

/* ------------------------------------------------------------------ *
 * Cobertura de glifos                                                  *
 * ------------------------------------------------------------------ */

/** Le a tabela `cmap` da TTF e devolve os code points que a fonte realmente desenha. */
function readCmapCoverage(buffer: Buffer): Set<number> {
  const coverage = new Set<number>();
  const numTables = buffer.readUInt16BE(4);
  let cmapOffset = 0;
  for (let index = 0; index < numTables; index += 1) {
    const record = 12 + index * 16;
    if (buffer.toString('latin1', record, record + 4) === 'cmap') {
      cmapOffset = buffer.readUInt32BE(record + 8);
      break;
    }
  }
  if (!cmapOffset) return coverage;

  const subtableCount = buffer.readUInt16BE(cmapOffset + 2);
  const subtables: number[] = [];
  for (let index = 0; index < subtableCount; index += 1) {
    const record = cmapOffset + 4 + index * 8;
    subtables.push(cmapOffset + buffer.readUInt32BE(record + 4));
  }

  for (const offset of subtables) {
    const format = buffer.readUInt16BE(offset);
    if (format === 4) readCmapFormat4(buffer, offset, coverage);
    else if (format === 12) readCmapFormat12(buffer, offset, coverage);
  }
  return coverage;
}

function readCmapFormat4(buffer: Buffer, offset: number, coverage: Set<number>) {
  const segCount = buffer.readUInt16BE(offset + 6) / 2;
  const endBase = offset + 14;
  const startBase = endBase + segCount * 2 + 2;
  const deltaBase = startBase + segCount * 2;
  const rangeBase = deltaBase + segCount * 2;

  for (let seg = 0; seg < segCount; seg += 1) {
    const end = buffer.readUInt16BE(endBase + seg * 2);
    const start = buffer.readUInt16BE(startBase + seg * 2);
    if (start > end || start === 0xffff) continue;
    const rangeOffset = buffer.readUInt16BE(rangeBase + seg * 2);
    const delta = buffer.readInt16BE(deltaBase + seg * 2);

    for (let code = start; code <= end; code += 1) {
      let glyph: number;
      if (rangeOffset === 0) {
        glyph = (code + delta) & 0xffff;
      } else {
        const glyphIndex = rangeBase + seg * 2 + rangeOffset + (code - start) * 2;
        if (glyphIndex + 1 >= buffer.length) continue;
        glyph = buffer.readUInt16BE(glyphIndex);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) coverage.add(code);
    }
  }
}

function readCmapFormat12(buffer: Buffer, offset: number, coverage: Set<number>) {
  const groupCount = buffer.readUInt32BE(offset + 12);
  for (let group = 0; group < groupCount; group += 1) {
    const record = offset + 16 + group * 12;
    if (record + 12 > buffer.length) break;
    const start = buffer.readUInt32BE(record);
    const end = buffer.readUInt32BE(record + 4);
    // Faixas gigantes so aparecem em fontes CJK/emoji; nao e o caso aqui.
    for (let code = start; code <= end && code - start < 0x10000; code += 1) coverage.add(code);
  }
}

/**
 * Repertorio do WinAnsiEncoding, usado quando as TTF nao puderem ser carregadas.
 * Fora de 0x20-0xFF a Helvetica nao desenha nada aproveitavel.
 */
function winAnsiCoverage(): Set<number> {
  const coverage = new Set<number>();
  for (let code = 0x20; code <= 0x7e; code += 1) coverage.add(code);
  for (let code = 0xa0; code <= 0xff; code += 1) coverage.add(code);
  for (const code of [0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122, 0x0152, 0x0153, 0x0160, 0x0161, 0x0178, 0x017d, 0x017e, 0x0192, 0x02c6, 0x02dc]) {
    coverage.add(code);
  }
  return coverage;
}

/**
 * Intersecao das fontes ativas. Usar a intersecao (em vez da fonte de cada template) mantem
 * o mesmo texto nos tres templates: um caractere que so a Lato desenha viraria um retangulo
 * vazio no template que usa Poppins.
 */
const activeCoverage: Set<number> = (() => {
  if (!fontBuffers) return winAnsiCoverage();
  const sets = Object.values(FONT_FILES).flatMap(pair => [
    readCmapCoverage(fontBuffers[pair.normal]),
    readCmapCoverage(fontBuffers[pair.bold])
  ]);
  const [first, ...rest] = sets;
  const intersection = new Set<number>();
  for (const code of first) {
    if (rest.every(set => set.has(code))) intersection.add(code);
  }
  return intersection;
})();

export function pdfFontSupports(codePoint: number): boolean {
  return activeCoverage.has(codePoint);
}

/** Exposto para as assercoes da auditoria. */
export function pdfFontCoverageSize(): number {
  return activeCoverage.size;
}
