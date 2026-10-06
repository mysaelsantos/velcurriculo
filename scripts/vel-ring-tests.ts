import { isTransparentColor } from '../services/focusRingFade.js';
import { exigirVivacidade } from './audit-liveness.js';

/**
 * Anel de foco com fade: só se anima o que de fato tem um contorno visível. O contorno que o
 * navegador devolve como "transparente" não conta; uma cor cujo último canal é zero (amarelo,
 * laranja) é uma cor de verdade e conta.
 */

const falhas: string[] = [];
const registrarFalha = (m: string) => falhas.push(m);
let verificacoes = 0;
const igual = (nome: string, obtido: unknown, esperado: unknown) => {
  verificacoes++;
  if (JSON.stringify(obtido) !== JSON.stringify(esperado)) registrarFalha(`${nome}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`);
};

for (const c of ['transparent', 'rgba(0, 0, 0, 0)', 'rgba(255, 255, 255, 0)', 'rgb(0 0 0 / 0)', 'color(srgb 0 0 0 / 0)', 'rgba(10, 20, 30, 0.0)']) igual(`transparente: ${c}`, isTransparentColor(c), true);
for (const c of ['rgb(0, 86, 214)', 'rgb(60, 131, 246)', 'rgb(255, 255, 0)', 'rgb(255, 128, 0)', 'rgba(10, 20, 30, 0.5)', 'rgb(0 86 214 / 0.4)', 'rgb(0, 0, 0)']) igual(`visível: ${c}`, isTransparentColor(c), false);

exigirVivacidade(registrarFalha, 'verificações executadas', verificacoes, 10);
if (falhas.length) {
  console.log(`vel-ring: ${falhas.length} FALHA(S)`);
  for (const f of falhas) console.log(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`vel-ring: ${verificacoes} verificações PASS`);
