import { buildCanvasDocument, measureCanvasText, type CanvasNode, type CanvasTextNode } from '../services/canvaDocument.js';
import { qrModes, resumeFor, templates } from './canva-fuzz-fixtures.js';

/**
 * Triagem de colisao de texto: compara os **glifos de fato pintados**, e nao as caixas de
 * no. Para cada no, o intervalo horizontal ocupado depende do alinhamento e da largura
 * medida da maior linha.
 *
 * Historico util, porque o texto anterior deste comentario ficou obsoleto sem ninguem
 * notar: ele afirmava que `exp-date-N` (x=574, width=180, alinhado a direita) cruzava a
 * caixa da empresa "sempre que estao na mesma linha". Nao cruza mais — hoje `exp-title-N`
 * termina em x=510 e a data comeca em 574. O layout foi corrigido em algum momento e a
 * premissa do script morreu junto, o que fez a triagem passar a analisar ZERO pares e ainda
 * assim declarar "nenhuma colisao real". Dai as duas mudancas: o unico pre-filtro agora e
 * sobreposicao vertical (ver o laco), e ha guarda de vivacidade no fim.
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
  // NAO grampear em `node.width`. Um `Math.min(maior, node.width)` fazia todo texto que
  // transborda a propria caixa ser tratado como se coubesse nela — e transbordar e
  // justamente a forma mais comum de encostar no vizinho. A triagem herdava esse ponto
  // cego e classificava a colisao como falso positivo. A extensao pintada e a medida, e
  // quando ela passa da caixa isso e registrado para aparecer no relatorio.
  const largura = maior;
  const transbordou = maior > node.width + 0.5;
  if (node.align === 'right') return { esquerda: node.ax + node.width - largura, direita: node.ax + node.width, transbordou };
  if (node.align === 'center') return { esquerda: node.ax + (node.width - largura) / 2, direita: node.ax + (node.width + largura) / 2, transbordou };
  return { esquerda: node.ax, direita: node.ax + largura, transbordou };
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
/** Nos cujo texto pintado passa da propria caixa — o caso que o grampo antigo escondia. */
const transbordamentos = new Set<string>();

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

            // O pre-filtro por sobreposicao de CAIXA saiu daqui de proposito.
            //
            // Ele era `if (areaCaixa <= 6) continue`, o que so deixava passar pares cujas
            // caixas ja se cruzavam. Mas o texto pode transbordar a propria caixa — e um
            // texto que transborda e encosta no vizinho e colisao de verdade, com as caixas
            // sem se tocar. Esses pares eram descartados antes de qualquer medicao, entao
            // tirar o grampo de largura sozinho nao adiantaria nada: o ponto cego estava
            // aqui. Hoje o unico filtro e a sobreposicao vertical, e quem decide e a
            // extensao pintada.
            paresAnalisados += 1;
            const extA = extensaoDeTexto(a);
            const extB = extensaoDeTexto(b);
            if (extA.transbordou) transbordamentos.add(a.id);
            if (extB.transbordou) transbordamentos.add(b.id);
            const folga = sobreposicao(extA, extB);
            if (folga <= 0 && areaCaixa <= 6) continue;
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

console.log(`pares analisados (sobreposicao vertical): ${paresAnalisados}`);
console.log(`  nos cujo texto passa da propria caixa: ${transbordamentos.size}${transbordamentos.size ? ` (ex.: ${[...transbordamentos].slice(0, 4).join(', ')})` : ''}`);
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
// Vivacidade: sem nenhum par analisado, "nenhuma colisao real" nao e resultado, e ausencia
// de teste. O script declarava sucesso nessa situacao.
if (paresAnalisados === 0) {
  console.error('canva-overlap-triage: zero pares analisados — a triagem nao olhou nada e o verde nao significa nada.');
  process.exit(1);
}
if (reais.length > 0) {
  console.error(`canva-overlap-triage: ${reais.length} colisao(oes) real(is) de texto.`);
  process.exit(1);
}
console.log(`canva-overlap-triage: ${paresAnalisados} pares analisados, nenhuma colisao real de glifos (${falsosPositivos.length} par(es) com caixas cruzadas e textos separados).`);
