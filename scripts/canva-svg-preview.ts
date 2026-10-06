import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ResumeData } from '../types.js';
import { buildCanvaModel } from '../server/canva/canvaFiles.js';
import { loadDocumentPhotos, pageSvg } from '../server/canva/svgRender.js';

/**
 * Renderiza o modelo do motor Canva em SVG, sem navegador (galeria/inspecao a olho nu).
 *
 * Desde 06/10/2026 e um invólucro de server/canva/svgRender.ts - o MESMO desenho que o
 * servidor rasteriza para o bot do WhatsApp. Antes havia aqui uma copia propria com tres
 * diferencas em relacao ao Konva (linha de base estimada, traco de icone afinado, espacos
 * colapsados); manter duas versoes deixaria a galeria mostrar algo que ninguem recebe.
 */

const fonteEmbutida = (arquivo: string) => readFileSync(resolve('public', 'fonts', 'docx', arquivo)).toString('base64');

const FACES = [
  { family: 'Poppins', weight: 400, arquivo: 'Poppins-Regular.ttf' },
  { family: 'Poppins', weight: 500, arquivo: 'Poppins-Medium.ttf' },
  { family: 'Poppins', weight: 600, arquivo: 'Poppins-SemiBold.ttf' },
  { family: 'Poppins', weight: 700, arquivo: 'Poppins-Bold.ttf' },
  { family: 'Lato', weight: 400, arquivo: 'Lato-Regular.ttf' },
  { family: 'Lato', weight: 700, arquivo: 'Lato-Bold.ttf' },
];

/** @font-face para quem abre o SVG num navegador (o resvg recebe as fontes direto). */
export const cssDasFontes = () => FACES.map(face => (
  `@font-face{font-family:'${face.family}';font-weight:${face.weight};font-style:normal;`
  + `src:url(data:font/ttf;base64,${fonteEmbutida(face.arquivo)}) format('truetype');}`
)).join('\n');

export const renderizarResumo = async (resume: ResumeData) => {
  const documentModel = await buildCanvaModel(resume);
  const fotos = await loadDocumentPhotos(documentModel);
  return {
    documentModel,
    paginas: documentModel.pages.map((_, indice) => pageSvg(documentModel, indice, fotos)),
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
