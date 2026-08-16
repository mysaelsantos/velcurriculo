import zlib from 'node:zlib';

export interface PdfTextItem {
  page: number;
  x: number;
  y: number;
  text: string;
}

/**
 * Le os operadores de texto de cada content stream do PDF gerado.
 * `y` esta no sistema do PDF (origem no rodape da pagina, valor maior = mais alto).
 *
 * Serve para conferir o resultado real do layout — o pdfmake nao expoe a altura final
 * dos nos, entao medir o binario e a unica forma de garantir que nada invadiu a area
 * reservada ao cartao de QR.
 */
export interface ExtractOptions {
  /**
   * Traduz os glyph ids das fontes embutidas (Identity-H) de volta para texto usando os
   * CMaps `/ToUnicode` do proprio PDF. Custa o parse dos CMaps, entao so vale quando o
   * conteudo do texto importa — conferir posicoes nao precisa disso.
   */
  decodeText?: boolean;
}

export function extractPdfTextItems(buffer: Buffer, options: ExtractOptions = {}): PdfTextItem[] {
  const latin = buffer.toString('latin1');
  const items: PdfTextItem[] = [];
  const toUnicode = options.decodeText ? buildToUnicodeMaps(latin) : null;
  const streamRe = /stream\r?\n?([\s\S]*?)endstream/g;
  let page = 0;
  let match: RegExpExecArray | null;

  while ((match = streamRe.exec(latin))) {
    const raw = Buffer.from(match[1], 'latin1');
    let content: string;
    try {
      content = zlib.inflateSync(raw).toString('latin1');
    } catch {
      content = raw.toString('latin1');
    }
    if (!/\bBT\b/.test(content)) continue;
    page += 1;

    let cursorX = 0;
    let cursorY = 0;
    let activeFont: Map<number, string> | null = null;
    const tokenRe = /([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+Tm|([\d.-]+)\s+([\d.-]+)\s+Td|(\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>)\s*Tj|\[((?:\\.|[^\]])*)\]\s*TJ|\/([A-Za-z0-9]+)\s+[\d.-]+\s+Tf/g;
    let token: RegExpExecArray | null;
    while ((token = tokenRe.exec(content))) {
      if (token[1] !== undefined) {
        cursorX = Number(token[5]);
        cursorY = Number(token[6]);
      } else if (token[7] !== undefined) {
        cursorX += Number(token[7]);
        cursorY += Number(token[8]);
      } else if (token[11] !== undefined) {
        activeFont = toUnicode?.get(token[11]) || null;
      } else {
        const chunks = token[9] !== undefined
          ? [token[9]]
          : (token[10] || '').match(/\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>/g) || [];
        items.push({ page, x: cursorX, y: cursorY, text: chunks.map(chunk => decodePdfString(chunk, activeFont)).join('') });
      }
    }
  }

  return items;
}

/**
 * Mapeia o nome do recurso de fonte (`/F1`) para o CMap `/ToUnicode` correspondente.
 * Os nomes de recurso sao unicos no documento inteiro nos PDFs que o pdfkit gera.
 */
function buildToUnicodeMaps(latin: string): Map<string, Map<number, string>> {
  const objects = new Map<string, string>();
  const objRe = /(\d+)\s+0\s+obj([\s\S]*?)endobj/g;
  let match: RegExpExecArray | null;
  while ((match = objRe.exec(latin))) objects.set(match[1], match[2]);

  const cmapCache = new Map<string, Map<number, string>>();
  const readCMap = (ref: string) => {
    if (cmapCache.has(ref)) return cmapCache.get(ref)!;
    const body = objects.get(ref) || '';
    const stream = /stream\r?\n?([\s\S]*?)endstream/.exec(body);
    let text = '';
    if (stream) {
      const raw = Buffer.from(stream[1], 'latin1');
      try {
        text = zlib.inflateSync(raw).toString('latin1');
      } catch {
        text = raw.toString('latin1');
      }
    }
    const parsed = parseToUnicodeCMap(text);
    cmapCache.set(ref, parsed);
    return parsed;
  };

  const byResourceName = new Map<string, Map<number, string>>();
  for (const body of objects.values()) {
    const fontDict = /\/Font\s*<<([\s\S]*?)>>/.exec(body);
    if (!fontDict) continue;
    const entryRe = /\/([A-Za-z0-9]+)\s+(\d+)\s+0\s+R/g;
    let entry: RegExpExecArray | null;
    while ((entry = entryRe.exec(fontDict[1]))) {
      const fontBody = objects.get(entry[2]) || '';
      const toUnicodeRef = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(fontBody);
      if (toUnicodeRef) byResourceName.set(entry[1], readCMap(toUnicodeRef[1]));
    }
  }
  return byResourceName;
}

function parseToUnicodeCMap(text: string): Map<number, string> {
  const map = new Map<number, string>();
  // Um destino pode ter mais de um code point — uma ligadura como "ti" sai como
  // `<0074 0069>`, com espaco entre as unidades. Por isso o espaco cai antes de agrupar.
  const utf16 = (hex: string) => {
    const units = (hex.replace(/\s+/g, '').match(/..../g) || []).map(unit => parseInt(unit, 16));
    return String.fromCharCode(...units);
  };

  const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let block: RegExpExecArray | null;
  while ((block = charRe.exec(text))) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F\s]+)>/g;
    let pair: RegExpExecArray | null;
    while ((pair = pairRe.exec(block[1]))) map.set(parseInt(pair[1], 16), utf16(pair[2]));
  }

  // Uma varredura unica, na ordem do arquivo. Duas varreduras separadas (forma simples e
  // forma de array) nao funcionam: a da forma simples casa com trios de dentro dos arrays e
  // grava faixas inexistentes por cima de entradas validas.
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((block = rangeRe.exec(text))) {
    const entryRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:\[([\s\S]*?)\]|<([0-9a-fA-F\s]+)>)/g;
    let entry: RegExpExecArray | null;
    while ((entry = entryRe.exec(block[1]))) {
      const start = parseInt(entry[1], 16);
      if (entry[3] !== undefined) {
        const values = entry[3].match(/<[0-9a-fA-F\s]+>/g) || [];
        values.forEach((value, index) => map.set(start + index, utf16(value.slice(1, -1))));
        continue;
      }
      const end = parseInt(entry[2], 16);
      const base = parseInt(entry[4], 16);
      for (let code = start; code <= end && code - start < 0x10000; code += 1) {
        map.set(code, String.fromCharCode(base + (code - start)));
      }
    }
  }

  return map;
}

/** Decodifica string literal `(...)` ou hexadecimal `<...>` do content stream. */
function decodePdfString(value: string, toUnicode: Map<number, string> | null): string {
  if (value.startsWith('<')) {
    const hex = value.slice(1, -1).replace(/\s+/g, '');
    // Fonte embutida: os bytes sao glyph ids de 2 bytes, traduzidos pelo CMap /ToUnicode.
    if (toUnicode) {
      return (hex.match(/..../g) || []).map(unit => toUnicode.get(parseInt(unit, 16)) ?? '').join('');
    }
    return (hex.match(/../g) || []).map(byte => winAnsiChar(parseInt(byte, 16))).join('');
  }

  return value.slice(1, -1).replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, escape: string) => {
    if (escape === 'n') return '\n';
    if (escape === 'r') return '\r';
    if (escape === 't') return '\t';
    if (escape === 'b') return '\b';
    if (escape === 'f') return '\f';
    if (escape === '(' || escape === ')' || escape === '\\') return escape;
    return winAnsiChar(parseInt(escape, 8));
  });
}

/**
 * Os 32 codigos em que WinAnsi difere de Latin-1. Fora dessa faixa os dois coincidem.
 */
const WIN_ANSI_HIGH_RANGE = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178
];

function winAnsiChar(code: number): string {
  if (code >= 0x80 && code <= 0x9f) return String.fromCharCode(WIN_ANSI_HIGH_RANGE[code - 0x80]);
  return String.fromCharCode(code);
}
