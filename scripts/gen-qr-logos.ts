import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { QR_PLATFORMS, QR_SITE_GLOBE_MARKUP, type QrPlatform } from '../shared/qrPlatforms.js';

/**
 * Gera as logos dos QR Codes extras:
 *  - `shared/qrPlatformGlyphs.ts`: o desenho (`path` 24x24) de cada plataforma, para a interface;
 *  - `public/qr/<id>.png`: o selo de 128 px (quadrado arredondado na cor da marca + desenho) que o
 *    cartao do QR mostra em cima do codigo, no mesmo estilo do selo do LinkedIn. PNG porque os
 *    tres desenhistas (Konva, SVG do servidor e pdfmake) aceitam PNG; SVG em arquivo o servidor
 *    nao aceita (`server/canva/svgRender.ts`).
 *
 * Fonte: simple-icons, CC0, FIXADO numa versao para o resultado ser reproduzivel. Rode so quando
 * o catalogo mudar: `npx tsx scripts/gen-qr-logos.ts`. Precisa de internet.
 */

const SIMPLE_ICONS_VERSION = '16.34.0';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'qr');
const GLYPHS_FILE = path.resolve(process.cwd(), 'shared', 'qrPlatformGlyphs.ts');

/** Selo de 128 px: 6 px de respiro, canto de 18, desenho de 72 px (3x a grade de 24) no centro. */
const SIZE = 128;

async function fetchGlyph(slug: string): Promise<string> {
  const url = `https://cdn.jsdelivr.net/npm/simple-icons@${SIMPLE_ICONS_VERSION}/icons/${slug}.svg`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${slug}: HTTP ${response.status} em ${url}`);
  const svg = await response.text();
  const start = svg.indexOf(' d="');
  if (start < 0) throw new Error(`${slug}: SVG sem <path d="...">`);
  const end = svg.indexOf('"', start + 4);
  return svg.slice(start + 4, end);
}

function badgeSvg(platform: QrPlatform, glyph: string | null): string {
  const art = glyph === null
    ? `<g transform="translate(28 28) scale(3)" fill="none" stroke="${platform.fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${QR_SITE_GLOBE_MARKUP}</g>`
    : `<g transform="translate(28 28) scale(3)"><path d="${glyph}" fill="${platform.fg}"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect x="6" y="6" width="${SIZE - 12}" height="${SIZE - 12}" rx="18" fill="${platform.hex}"/>${art}</svg>`;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const glyphs: Record<string, string> = {};

  for (const platform of QR_PLATFORMS) {
    const glyph = platform.slug ? await fetchGlyph(platform.slug) : null;
    if (glyph) glyphs[platform.id] = glyph;
    const png = await sharp(Buffer.from(badgeSvg(platform, glyph)), { density: 384 })
      .resize(SIZE, SIZE)
      .png({ compressionLevel: 9 })
      .toBuffer();
    writeFileSync(path.join(OUT_DIR, `${platform.id}.png`), png);
    console.log(`${platform.id.padEnd(14)} ${String(png.length).padStart(6)} bytes`);
  }

  const lines = Object.entries(glyphs).map(([id, d]) => `  ${id}: ${JSON.stringify(d)},`);
  writeFileSync(GLYPHS_FILE, [
    `// GERADO por scripts/gen-qr-logos.ts a partir do simple-icons ${SIMPLE_ICONS_VERSION} (CC0). Nao edite a mao.`,
    '// Cada valor e o `d` de um <path> na grade 24x24; "site" nao esta aqui (desenho proprio em qrPlatforms.ts).',
    'export const QR_GLYPHS: Record<string, string> = {',
    ...lines,
    '};',
    '',
  ].join('\n'));
  console.log(`\n${Object.keys(glyphs).length} desenhos em shared/qrPlatformGlyphs.ts, ${QR_PLATFORMS.length} PNGs em public/qr/`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
