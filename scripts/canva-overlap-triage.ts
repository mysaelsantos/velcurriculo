import { buildCanvasDocument, measureCanvasText, type CanvasNode, type CanvasTextNode } from '../services/canvaDocument.js';
import { qrModes, resumeFor, templates } from './canva-fuzz-fixtures.js';

/**
 * Triagem das sobreposicoes reportadas por `canva-engine-extreme-audit`.
 *
 * Aquela auditoria compara **caixas de no**. A data (`exp-date-N`) nasce em x=574 com
 * width=180 e alinhamento a direita; a empresa nasce em largura cheia. As caixas se cruzam
 * sempre que estao na mesma linha, mesmo quando o texto visivel nem chega perto.
 *
 * Aqui a comparacao e entre os **glifos de fato pintados**: para cada no, o intervalo
 * horizontal ocupado depende do alinhamento e da largura medida da maior linha.
 */

type Posicionado = CanvasTextNode & { ax: number; ay: number };

const achatar = (nodes: CanvasNode[], ox = 0, oy = 0): Posicionado[] => nodes.flatMap(node => {
  if (node.visible === false) return [];
  const ax = ox + node.x;
  const ay = oy + node.y;
  if (node.type === 'text') return [{ ...node, ax, ay }];
  if (node.type === 'group') return achatar(node.children, ax, ay);
  return [];
});

/** Intervalo horizontal realmente pintado, conforme o alinhamento do no. */
const extensaoDeTexto = (node: Posicionado) => {
  const linhas = node.layout?.lines?.length ? node.layout.lines : String(node.text || '').split('\n');
  const maior = Math.max(0, ...linhas.map(linha => measureCanvasText(
    linha,
    node.fontSize,
    node.fontWeight,
    node.fontFamily,
    node.letterSpacing || 0,
  )));
  const largura = Math.min(maior, node.width);
  if (node.align === 'right') return { esquerda: node.ax + node.width - largura, direita: node.ax + node.width };
  if (node.align === 'center') return { esquerda: node.ax + (node.width - largura) / 2, direita: node.ax + (node.width + largura) / 2 };
  return { esquerda: node.ax, direita: node.ax + largura };
};

const sobreposicao = (a: { esquerda: number; direita: number }, b: { esquerda: number; direita: number }) => (
  Math.min(a.direita, b.direita) - Math.max(a.esquerda, b.esquerda)
);

const verticalSobrepoe = (a: Posicionado, b: Posicionado) => (
  Math.min(a.ay + a.height, b.ay + b.height) - Math.max(a.ay, b.ay)
);

type Caso = {
  rotulo: string;
  par: string;
  areaCaixa: number;
  folgaReal: number;
  vertical: number;
  esquerdoTexto: string;
  direitoTexto: string;
};

const reais: Caso[] = [];
const falsosPositivos: Caso[] = [];
let paresAnalisados = 0;

for (const template of templates) {
  for (const qrMode of qrModes) {
    for (let seed = 1; seed <= 70; seed += 1) {
      const doc = buildCanvasDocument(resumeFor(template, qrMode, seed));
      doc.pages.forEach((page, indice) => {
        const folhas = achatar(page.nodes);
        for (let i = 0; i < folhas.length; i += 1) {
          for (let j = i + 1; j < folhas.length; j += 1) {
            const a = folhas[i];
            const b = folhas[j];
            if (a.id.startsWith('contact-') && b.id.startsWith('contact-')) continue;

            const vertical = verticalSobrepoe(a, b);
            if (vertical <= 0) continue;
            const caixaH = Math.min(a.ax + a.width, b.ax + b.width) - Math.max(a.ax, b.ax);
            const areaCaixa = caixaH * vertical;
            if (areaCaixa <= 6) continue;

            paresAnalisados += 1;
            const folga = sobreposicao(extensaoDeTexto(a), extensaoDeTexto(b));
            const caso: Caso = {
              rotulo: `${template}/${qrMode}/seed-${seed} p${indice + 1}`,
              par: `${a.id} x ${b.id}`,
              areaCaixa: Math.round(areaCaixa),
              folgaReal: Math.round(folga * 10) / 10,
              vertical: Math.round(vertical),
              esquerdoTexto: String(a.text || '').split('\n')[0].slice(0, 34),
              direitoTexto: String(b.text || '').split('\n')[0].slice(0, 34),
            };
            (folga > 0 ? reais : falsosPositivos).push(caso);
          }
        }
      });
    }
  }
}

console.log(`pares com caixas sobrepostas: ${paresAnalisados}`);
console.log(`  colisao real de glifos : ${reais.length}`);
console.log(`  so as caixas se cruzam : ${falsosPositivos.length}`);

if (falsosPositivos.length) {
  const folgas = falsosPositivos.map(caso => -caso.folgaReal).sort((x, y) => x - y);
  console.log(`\nFalsos positivos — espaco livre entre os textos (px):`);
  console.log(`  minimo=${folgas[0].toFixed(1)}  mediana=${folgas[Math.floor(folgas.length / 2)].toFixed(1)}  maximo=${folgas[folgas.length - 1].toFixed(1)}`);
  console.log('  amostra:');
  falsosPositivos.slice(0, 5).forEach(caso => {
    console.log(`    ${caso.rotulo} ${caso.par}: caixa=${caso.areaCaixa}px2 mas sobra ${(-caso.folgaReal).toFixed(1)}px entre os textos`);
    console.log(`       "${caso.esquerdoTexto}" | "${caso.direitoTexto}"`);
  });
}

if (reais.length) {
  console.log(`\nCOLISOES REAIS (glifos se tocam):`);
  reais.slice(0, 15).forEach(caso => {
    console.log(`  ${caso.rotulo} ${caso.par}: ${caso.folgaReal}px de invasao`);
    console.log(`     "${caso.esquerdoTexto}" | "${caso.direitoTexto}"`);
  });
}

console.log('');
if (reais.length > 0) {
  console.error(`canva-overlap-triage: ${reais.length} colisao(oes) real(is) de texto.`);
  process.exit(1);
}
console.log('canva-overlap-triage: nenhuma colisao real; as caixas se cruzam mas os textos nao.');
