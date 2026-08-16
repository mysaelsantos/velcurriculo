import type { PdfTextItem } from '../server/pdf/pdfTextPositions.js';

export { extractPdfTextItems, type PdfTextItem } from '../server/pdf/pdfTextPositions.js';

/** Menor baseline (item mais proximo do rodape) de cada pagina. */
export function lowestBaselinePerPage(items: PdfTextItem[]): Map<number, number> {
  const lowest = new Map<number, number>();
  for (const item of items) {
    if (!item.text.trim()) continue;
    const current = lowest.get(item.page);
    if (current === undefined || item.y < current) lowest.set(item.page, item.y);
  }
  return lowest;
}

/** Baseline do primeiro item cujo texto casa com o padrao. */
export function baselineOf(items: PdfTextItem[], pattern: RegExp): number | null {
  const found = items.find(item => pattern.test(item.text));
  return found ? found.y : null;
}
