type PdfTextItemLike = {
  str?: unknown;
  transform?: unknown;
  width?: unknown;
};

type PositionedTextItem = {
  text: string;
  x: number;
  y: number;
  width: number;
};

type TextLine = {
  y: number;
  items: PositionedTextItem[];
};

const LINE_Y_TOLERANCE = 3;
const LARGE_X_GAP = 26;

const cleanPdfText = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();

const getTransformPoint = (item: PdfTextItemLike) => {
  const transform = Array.isArray(item.transform) ? item.transform : [];
  const x = Number(transform[4]);
  const y = Number(transform[5]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
};

const appendToNearestLine = (lines: TextLine[], item: PositionedTextItem) => {
  const line = lines.find(candidate => Math.abs(candidate.y - item.y) <= LINE_Y_TOLERANCE);
  if (line) {
    line.items.push(item);
    line.y = (line.y * (line.items.length - 1) + item.y) / line.items.length;
    return;
  }

  lines.push({ y: item.y, items: [item] });
};

export function formatPdfTextItems(items: PdfTextItemLike[]): string {
  const positioned: PositionedTextItem[] = [];
  const unpositioned: string[] = [];

  for (const item of items) {
    const text = cleanPdfText(item.str);
    if (!text) continue;

    const point = getTransformPoint(item);
    if (!point) {
      unpositioned.push(text);
      continue;
    }

    const width = Number(item.width);
    positioned.push({
      text,
      x: point.x,
      y: point.y,
      width: Number.isFinite(width) ? Math.max(0, width) : 0,
    });
  }

  const lines: TextLine[] = [];
  positioned
    .sort((a, b) => (b.y - a.y) || (a.x - b.x))
    .forEach(item => appendToNearestLine(lines, item));

  const renderedLines = lines
    .sort((a, b) => b.y - a.y)
    .map((line) => {
      let previousRight = 0;
      return line.items
        .sort((a, b) => a.x - b.x)
        .map((item, index) => {
          const gap = index === 0 ? 0 : item.x - previousRight;
          previousRight = item.x + item.width;
          return `${gap > LARGE_X_GAP ? '  ' : index > 0 ? ' ' : ''}${item.text}`;
        })
        .join('')
        .trim();
    })
    .filter(Boolean);

  return [...renderedLines, ...unpositioned].join('\n').trim();
}
