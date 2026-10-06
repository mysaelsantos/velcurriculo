/**
 * Matemática da transição de número da Vel (a "numericText" da Apple, no SwiftUI, e o plugin
 * `continuous` do NumberFlow): cada casa decimal é uma roda de dígitos que gira na vertical.
 * Sem DOM, para poder ser testada.
 */

/** Mudanças maiores que isso (digitar um número, trocar de dezena de uma vez) entram direto, sem girar. */
export const MAX_ROLL = 12;

export const digitAt = (value: number, place: number) => Math.floor(value / 10 ** place) % 10;

/** A casa só aparece quando o número chega nela (as dezenas somem de 5, mas as unidades ficam em 0). */
export const hasDigit = (value: number, place: number) => place === 0 || value >= 10 ** place;

export const wrap10 = (x: number) => ((x % 10) + 10) % 10;

/**
 * Quantas posições cada casa gira de `prev` para `value`, da maior para a menor (dezenas,
 * unidades). Cada casa gira quantas vezes o próprio valor mudou, como um odômetro: de 20 para 35
 * as unidades passam por todos os números do meio (+15) e as dezenas avançam uma (+1).
 */
export const rollDeltas = (prev: number, value: number, places = 2): number[] =>
  Array.from({ length: places }, (_, i) => {
    const f = 10 ** (places - 1 - i);
    return Math.floor(value / f) - Math.floor(prev / f);
  });

export type Spring = { pos: number; vel: number; target: number };

/** Muda o alvo no meio do giro sem tocar na velocidade: é o que mantém o movimento contínuo. */
export const retarget = (s: Spring, target: number): Spring => ({ ...s, target });

/**
 * Um passo de mola amortecida. `response` é o tempo (s) de um ciclo; `damping` 1 não repica. É a
 * mesma ideia das molas do SwiftUI: a velocidade sobrevive quando o alvo muda.
 */
export function springStep(s: Spring, dt: number, response = 0.4, damping = 1): Spring {
  const w = (2 * Math.PI) / response;
  const k = w * w;
  const c = 2 * damping * w;
  const h = dt / 4;
  let { pos, vel } = s;
  for (let i = 0; i < 4; i++) {
    vel += (k * (s.target - pos) - c * vel) * h;
    pos += vel * h;
  }
  return { pos, vel, target: s.target };
}

export const settled = (s: Spring) => Math.abs(s.target - s.pos) < 0.002 && Math.abs(s.vel) < 0.02;
