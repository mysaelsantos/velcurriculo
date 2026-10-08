import type { CanvasBinding, CanvasNode, CanvasPage } from './canvaDocument.js';

/**
 * Hit-test sobre o documento Canva: dado um ponto da pagina (em px do A4 a 96dpi, 794x1123),
 * descobre QUAL campo do curriculo esta ali, pelo `binding` do no.
 *
 * Existe porque a previa e um canvas Konva sem eventos (`listening={false}`): nao ha DOM por
 * campo. Como o `binding` e o mesmo nos tres templates — so a geometria muda —, resolver por
 * coordenada funciona em todos sem conhecer o layout de nenhum. Puro e sem DOM, para rodar em
 * `tsx` e dentro das funcoes da Vercel sem trazer nada do navegador.
 *
 * Premissa: nenhum no do builder e rotacionado (`rotation` e sempre 0); o teste afirma isso.
 */

export interface PageRect { left: number; top: number; right: number; bottom: number }

export interface PageHit {
  binding: CanvasBinding;
  /** Regiao do alvo: a uniao dos nos do mesmo item (ex.: titulo + data + empresa + descricao). Serve ao realce. */
  rect: PageRect;
  /** No que de fato foi atingido (ou o mais proximo). */
  nodeId: string;
  /** `exact`: ponto dentro do no; `near`: dentro da folga; `region`: no vao entre os nos do mesmo item. */
  via: 'exact' | 'near' | 'region' | 'backdrop';
}

/** Folga em volta de um no que ainda conta como toque nele (o dedo e impreciso). */
export const NEAR_PX = 8;
/** Folga da regiao de um item, para o toque no espaco entre as linhas dele. */
export const REGION_PAD_PX = 6;

interface Target {
  binding: CanvasBinding;
  nodeId: string;
  rect: PageRect;
  groupKey: string;
  /** Ordem de desenho: maior = mais por cima. */
  order: number;
  backdrop: boolean;
}

interface PageTargets {
  targets: Target[];
  regions: Map<string, PageRect>;
}

const COLLECTIONS = /^(experiences|education|courses|languages)\.(\d+)\./;

const groupKeyOf = (binding: CanvasBinding): string => {
  const item = COLLECTIONS.exec(binding.path);
  // Itens do mesmo curriculo: pelo id (estavel); sem id, pelo indice do documento.
  if (item) return `${item[1]}:${binding.sourceId ?? item[2]}`;
  // Todas as pilulas de habilidade formam uma regiao so.
  if (binding.path === 'skills' || binding.path.startsWith('skills.')) return 'skills';
  return `${binding.source}:${binding.path}`;
};

const union = (a: PageRect, b: PageRect): PageRect => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

const area = (r: PageRect) => (r.right - r.left) * (r.bottom - r.top);

function collect(page: CanvasPage): PageTargets {
  const targets: Target[] = [];
  let order = 0;

  const walk = (nodes: CanvasNode[], offsetX: number, offsetY: number) => {
    for (const node of nodes) {
      if (node.visible === false) continue;
      const x = offsetX + node.x;
      const y = offsetY + node.y;
      order += 1;

      if (node.binding && node.type !== 'line' && node.width > 0 && node.height > 0) {
        targets.push({
          binding: node.binding,
          nodeId: node.id,
          rect: { left: x, top: y, right: x + node.width, bottom: y + node.height },
          groupKey: groupKeyOf(node.binding),
          order,
          // A faixa do cabecalho (`theme`/`color`) e fundo: so vale quando nada mais esta perto.
          backdrop: node.binding.source === 'theme',
        });
        // Um grupo com binding (o contato: icone + texto) ja e o proprio alvo; os filhos repetem o mesmo.
        if (node.type === 'group') continue;
      }
      if (node.type === 'group') walk(node.children, x, y);
    }
  };
  walk(page.nodes, 0, 0);

  const regions = new Map<string, PageRect>();
  for (const target of targets) {
    const current = regions.get(target.groupKey);
    regions.set(target.groupKey, current ? union(current, target.rect) : { ...target.rect });
  }
  return { targets, regions };
}

const cache = new WeakMap<CanvasPage, PageTargets>();
const targetsOf = (page: CanvasPage): PageTargets => {
  let found = cache.get(page);
  if (!found) {
    found = collect(page);
    cache.set(page, found);
  }
  return found;
};

/** Distancia do ponto ao retangulo (0 se estiver dentro). */
const distance = (r: PageRect, x: number, y: number) => {
  const dx = Math.max(r.left - x, 0, x - r.right);
  const dy = Math.max(r.top - y, 0, y - r.bottom);
  return Math.hypot(dx, dy);
};

const contains = (r: PageRect, x: number, y: number, pad = 0) => (
  x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
);

export function hitTestPage(page: CanvasPage, x: number, y: number): PageHit | null {
  if (!(x >= 0 && y >= 0 && x <= page.width && y <= page.height)) return null;
  const { targets, regions } = targetsOf(page);

  // 1) O alvo mais perto, dentro ou ate NEAR_PX. Empate: o que esta por cima (o QR sobre um curso).
  let best: Target | null = null;
  let bestDistance = Infinity;
  for (const target of targets) {
    if (target.backdrop) continue;
    const d = distance(target.rect, x, y);
    if (d > NEAR_PX) continue;
    if (d < bestDistance || (d === bestDistance && best && target.order > best.order)) {
      best = target;
      bestDistance = d;
    }
  }
  if (best) {
    return { binding: best.binding, rect: regions.get(best.groupKey) ?? best.rect, nodeId: best.nodeId, via: bestDistance === 0 ? 'exact' : 'near' };
  }

  // 2) Vao entre as linhas de um mesmo item: a menor regiao que contem o ponto.
  let region: Target | null = null;
  let regionArea = Infinity;
  for (const target of targets) {
    if (target.backdrop) continue;
    const rect = regions.get(target.groupKey);
    if (!rect || !contains(rect, x, y, REGION_PAD_PX)) continue;
    const a = area(rect);
    if (a < regionArea || (a === regionArea && region && target.order > region.order)) {
      region = target;
      regionArea = a;
    }
  }
  if (region) {
    return { binding: region.binding, rect: regions.get(region.groupKey) as PageRect, nodeId: region.nodeId, via: 'region' };
  }

  // 3) Por ultimo o fundo (faixa colorida do cabecalho), se o ponto estiver nele.
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const target = targets[index];
    if (target.backdrop && contains(target.rect, x, y)) {
      return { binding: target.binding, rect: target.rect, nodeId: target.nodeId, via: 'backdrop' };
    }
  }
  return null;
};

/**
 * O retangulo esta inteiro sobre o fundo colorido do cabecalho (a faixa do Moderno)? O realce usa
 * isto para trocar de cor: um contorno azul some sobre uma faixa azul.
 */
export function isOverBackdrop(page: CanvasPage, rect: PageRect): boolean {
  return targetsOf(page).targets.some(target => (
    target.backdrop
    && rect.left >= target.rect.left - 1 && rect.top >= target.rect.top - 1
    && rect.right <= target.rect.right + 1 && rect.bottom <= target.rect.bottom + 1
  ));
}

/** Para o realce e para os testes: todos os alvos de uma pagina, com a regiao de cada um. */
export function listPageTargets(page: CanvasPage): Array<{ binding: CanvasBinding; nodeId: string; rect: PageRect; region: PageRect }> {
  const { targets, regions } = targetsOf(page);
  return targets.map(target => ({ binding: target.binding, nodeId: target.nodeId, rect: target.rect, region: regions.get(target.groupKey) ?? target.rect }));
}
